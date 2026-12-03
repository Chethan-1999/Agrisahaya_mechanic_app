import type { UserRecord } from 'firebase-admin/auth';
import type { CallableRequest } from 'firebase-functions/v2/https';
import { HttpsError } from 'firebase-functions/v2/https';

import { auth, db } from './lib/firebaseAdmin';
import { onCall } from './lib/onCall';
import { normalizePhone } from './lib/phone';
import {
  afterWrongPin, CLEAR_LOCK, hashPin, isPinFormat, lockedUntil, readLockState, verifyPinHash,
} from './lib/pin';
import { enforceIpRateLimit } from './lib/rateLimit';
import { getSettings } from './lib/settings';
import { technicianRef } from './lib/technicians';
import { needsSignup } from './shared/technicianStatus';

/**
 * Phone + 4-digit PIN sign-in. The technician still signs in to Firebase Auth: these functions check the PIN and hand
 * back a custom token for the same Auth user (same uid) the phone number already belongs to, which the app passes to
 * signInWithCustomToken. OTP is used only by Forgot PIN, through Firebase Phone Auth as before.
 *
 * PIN hashes live in pins/{uid}, which firestore.rules denies to every client. Fields: hash, phoneNumber,
 * failedAttempts, lockCount, lockedUntil (epoch ms), createdAt, updatedAt. Lockout arithmetic is in lib/pin.ts.
 *
 * Results that steer the app (PIN_NOT_SET, WRONG_PIN, LOCKED, ...) come back as a `status`, not as errors, so the app
 * can show them in the technician's language.
 */

const pinRef = (uid: string) => db.collection('pins').doc(uid);

/** How recent the OTP sign-in must be for Forgot PIN to set a new PIN with it. */
const OTP_FRESH_SECONDS = 10 * 60;

export type PinStatus = 'PIN_SET' | 'PIN_NOT_SET' | 'NO_ACCOUNT';

function requirePhone(raw: unknown): string {
  try {
    if (typeof raw !== 'string') throw new Error('invalid-phone');
    return normalizePhone(raw);
  } catch {
    throw new HttpsError('invalid-argument', 'Enter a valid 10-digit mobile number.');
  }
}

function requirePin(raw: unknown): string {
  if (!isPinFormat(raw)) throw new HttpsError('invalid-argument', 'Enter a 4-digit PIN.');
  return raw;
}

async function authUserByPhone(phone: string): Promise<UserRecord | null> {
  try {
    return await auth.getUserByPhoneNumber(phone);
  } catch (err) {
    if ((err as { code?: string }).code === 'auth/user-not-found') return null;
    throw err;
  }
}

async function rateLimit(request: CallableRequest) {
  await enforceIpRateLimit(request, 'pin', (await getSettings()).pinRequestsPerHourPerIp);
}

/** PIN_SET when a PIN exists, PIN_NOT_SET for an account that predates PINs, NO_ACCOUNT otherwise (including rejected signups). */
async function pinStatusFor(uid: string): Promise<PinStatus> {
  const [pin, technician] = await Promise.all([pinRef(uid).get(), technicianRef(uid).get()]);
  if (pin.exists) return 'PIN_SET';
  if (technician.exists && !needsSignup(technician.data()?.status)) return 'PIN_NOT_SET';
  return 'NO_ACCOUNT';
}

/** What the login screen should do with this number: ask for the PIN, open Forgot PIN, or go to Sign Up. */
export const checkPinStatus = onCall(async (request) => {
  await rateLimit(request);
  const phone = requirePhone(request.data?.phone);
  const user = await authUserByPhone(phone);

  return { status: user ? await pinStatusFor(user.uid) : ('NO_ACCOUNT' as PinStatus) };
});

/**
 * Login. On the right PIN, clears the lockout (so the next lock starts short again) and returns a custom token. A wrong
 * PIN counts towards the lock; a locked account isn't checked at all until the lock ends.
 */
export const verifyPin = onCall(async (request) => {
  await rateLimit(request);
  const phone = requirePhone(request.data?.phone);
  const pin = requirePin(request.data?.pin);
  const settings = await getSettings();
  const user = await authUserByPhone(phone);

  if (!user) return { status: 'NO_ACCOUNT' as const };

  const uid = user.uid;
  const result = await db.runTransaction(async (tx) => {
    const snap = await tx.get(pinRef(uid));
    const data = snap.data();

    if (!data) return { status: 'NO_PIN' as const };

    const now = Date.now();
    const state = readLockState(data);
    const until = lockedUntil(state, now);
    if (until !== null) return { status: 'LOCKED' as const, lockedUntil: until };

    if (await verifyPinHash(String(data.hash), pin)) {
      tx.update(snap.ref, { ...CLEAR_LOCK, lastLoginAt: new Date(now).toISOString() });
      return { status: 'OK' as const };
    }

    const next = afterWrongPin(state, now, settings);
    tx.update(snap.ref, { ...next.state, updatedAt: new Date(now).toISOString() });
    return next.state.lockedUntil !== null
      ? { status: 'LOCKED' as const, lockedUntil: next.state.lockedUntil }
      : { status: 'WRONG_PIN' as const, attemptsLeft: next.attemptsLeft };
  });

  if (result.status === 'NO_PIN') return { status: await pinStatusFor(uid) };
  if (result.status !== 'OK') return result;

  return { status: 'OK' as const, customToken: await auth.createCustomToken(uid) };
});

/** True when the caller signed in through Forgot PIN's OTP within the last few minutes. */
function signedInByFreshOtp(request: CallableRequest): boolean {
  const token = request.auth?.token;
  if (!token) return false;

  const fresh = Date.now() / 1000 - Number(token.auth_time ?? 0) <= OTP_FRESH_SECONDS;
  // Locally the OTP is checked by localOtpProvider and the session comes from devSignIn's custom token, which carries
  // this claim instead of the `phone` sign-in provider. Only honoured inside the emulator.
  const localOtp = process.env.FUNCTIONS_EMULATOR === 'true' && token.otpVerified === true;

  return fresh && (token.firebase?.sign_in_provider === 'phone' || localOtp);
}

/**
 * Sets a PIN. Two cases, chosen by `mode`:
 *  - `new`: sign up. No sign-in and no OTP; allowed only while the phone has no account (no PIN, and no technician
 *    record other than a rejected one). Creates the Auth user for the number if there isn't one yet.
 *  - `reset`: Forgot PIN. The caller must have just signed in with an OTP for this number. Clears the lockout and signs
 *    out every other session (revokeRefreshTokens), including this one — the returned token signs this phone back in.
 * Both return a custom token for the account.
 */
export const setPin = onCall(async (request) => {
  const mode = request.data?.mode;
  if (mode !== 'new' && mode !== 'reset') throw new HttpsError('invalid-argument', 'mode must be "new" or "reset".');

  const pin = requirePin(request.data?.pin);
  const now = new Date().toISOString();
  let uid: string;
  let phone: string;

  if (mode === 'new') {
    await rateLimit(request);
    phone = requirePhone(request.data?.phone);

    const existing = await authUserByPhone(phone);
    if (existing && (await pinStatusFor(existing.uid)) !== 'NO_ACCOUNT') return { status: 'ACCOUNT_EXISTS' as const };

    uid = existing?.uid ?? (await createPhoneUser(phone));
    const pinHash = await hashPin(pin);

    const created = await db.runTransaction(async (tx) => {
      const [pinSnap, technician] = await Promise.all([tx.get(pinRef(uid)), tx.get(technicianRef(uid))]);
      // Re-checked here: two sign-ups for the same number at once must not both set a PIN.
      if (pinSnap.exists || (technician.exists && !needsSignup(technician.data()?.status))) return false;
      tx.create(pinRef(uid), { hash: pinHash, phoneNumber: phone, ...CLEAR_LOCK, createdAt: now, updatedAt: now });
      return true;
    });
    if (!created) return { status: 'ACCOUNT_EXISTS' as const };
  } else {
    if (!request.auth?.uid || !signedInByFreshOtp(request)) {
      throw new HttpsError('unauthenticated', 'Verify your phone number with the OTP first.');
    }
    uid = request.auth.uid;
    const tokenPhone = request.auth.token.phone_number as string | undefined;
    phone = tokenPhone ?? (await auth.getUser(uid)).phoneNumber ?? '';

    // Sign out every session first: if that fails, the PIN is left as it was and the technician can simply try again.
    try {
      await auth.revokeRefreshTokens(uid);
    } catch (err) {
      console.error(`revokeRefreshTokens failed for ${uid}:`, err);
      throw new HttpsError('unavailable', 'Could not reset the PIN. Please try again.');
    }

    const pinHash = await hashPin(pin);
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(pinRef(uid));
      tx.set(pinRef(uid), {
        hash: pinHash,
        phoneNumber: phone,
        ...CLEAR_LOCK,
        createdAt: snap.data()?.createdAt ?? now,
        updatedAt: now,
        resetAt: now,
      });
    });
  }

  return { status: 'OK' as const, customToken: await auth.createCustomToken(uid) };
});

/** The Auth user real Phone Auth would have created, so its ID token carries `phone_number` (completeSignup needs it). */
async function createPhoneUser(phone: string): Promise<string> {
  try {
    return (await auth.createUser({ phoneNumber: phone })).uid;
  } catch (err) {
    // Created by a parallel request a moment ago.
    if ((err as { code?: string }).code === 'auth/phone-number-already-exists') return (await auth.getUserByPhoneNumber(phone)).uid;
    throw err;
  }
}
