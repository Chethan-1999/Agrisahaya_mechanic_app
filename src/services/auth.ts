import { signInWithCustomToken } from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';

import { auth, functions } from '../firebase';
import { activeOtpProvider, type OtpRequestResult } from './otp';
import type { MechanicForm } from '../types';
import type { PinStatus } from '../utils/pinRouting';

export type { PinStatus } from '../utils/pinRouting';

/** Starts phone verification for Forgot PIN: real SMS in production, a throwaway local code in dev. See services/otp/. */
export async function requestOtp(phoneE164: string): Promise<OtpRequestResult> {
  return activeOtpProvider.requestOtp(phoneE164);
}

const checkPinStatusFn = httpsCallable<{ phone: string }, { status: PinStatus }>(functions, 'checkPinStatus');

/** Whether this number has a PIN, is an older account without one (→ Forgot PIN), or has no account (→ Sign Up). */
export async function checkPinStatus(phone: string): Promise<PinStatus> {
  return (await checkPinStatusFn({ phone })).data.status;
}

export type VerifyPinResult =
  | { status: 'OK' }
  | { status: 'WRONG_PIN'; attemptsLeft: number }
  | { status: 'LOCKED'; lockedUntil: number }
  | { status: 'PIN_NOT_SET' | 'NO_ACCOUNT' | 'PIN_SET' };

const verifyPinFn = httpsCallable<
  { phone: string; pin: string },
  { status: VerifyPinResult['status']; customToken?: string; attemptsLeft?: number; lockedUntil?: number }
>(functions, 'verifyPin');

/** Login. On the right PIN this also signs in to Firebase with the token the server returned. */
export async function loginWithPin(phone: string, pin: string): Promise<VerifyPinResult> {
  const { data } = await verifyPinFn({ phone, pin });

  if (data.status === 'OK' && data.customToken) {
    await signInWithCustomToken(auth, data.customToken);
    return { status: 'OK' };
  }
  if (data.status === 'WRONG_PIN') return { status: 'WRONG_PIN', attemptsLeft: Number(data.attemptsLeft ?? 0) };
  if (data.status === 'LOCKED') return { status: 'LOCKED', lockedUntil: Number(data.lockedUntil ?? Date.now()) };
  if (data.status === 'OK') throw new Error('signInFailed');
  return { status: data.status } as VerifyPinResult;
}

export type SetPinResult = 'OK' | 'ACCOUNT_EXISTS';

const setPinFn = httpsCallable<
  { mode: 'new' | 'reset'; pin: string; phone?: string },
  { status: SetPinResult; customToken?: string }
>(functions, 'setPin');

/**
 * `new`: sign up, no OTP; `phone` is required. `reset`: Forgot PIN, only after the OTP has signed this phone in. The
 * server signs out every other session on a reset (this one included), so either way this signs in again with the
 * token it returns.
 */
export async function setPin(mode: 'new' | 'reset', pin: string, phone?: string): Promise<SetPinResult> {
  const { data } = await setPinFn({ mode, pin, phone });

  if (data.status === 'OK' && data.customToken) await signInWithCustomToken(auth, data.customToken);
  return data.status;
}

const completeSignupFn = httpsCallable<{ profile: Omit<MechanicForm, 'phoneNumber'> }, { status: string }>(
  functions,
  'completeSignup',
);

/** Creates the technician record, active straight away. Only callable once setPin (or Forgot PIN) has signed the caller in. */
export async function completeSignup(profile: Omit<MechanicForm, 'phoneNumber'>): Promise<void> {
  await completeSignupFn({ profile });
}
