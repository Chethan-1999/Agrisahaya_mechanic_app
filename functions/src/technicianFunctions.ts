import { applicationDefault } from 'firebase-admin/app';
import { type DocumentData } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';

import { requireAdmin, requireUid } from './lib/authz';
import { auth, db } from './lib/firebaseAdmin';
import { onCall } from './lib/onCall';
import { currentProfileVersion, recordProfileEdit } from './lib/profileEdits';
import { requireString } from './lib/request';
import { getSettings } from './lib/settings';
import { technicianRef } from './lib/technicians';
import { needsSignup } from './shared/technicianStatus';
import { parseProfileUpdates, requireValidProfile, type ProfileField, type ProfileInput } from './lib/validation';

/** Self-service: a signed-in technician registers/refreshes their push token. */
export const updateDeviceInfo = onCall(async (request) => {
  const uid = requireUid(request);
  const fcmToken = requireString(request.data, 'fcmToken');

  await technicianRef(uid).update({
    fcmToken,
    updatedAt: new Date().toISOString(),
  });

  return { status: 'ok' };
});

/**
 * Revokes every refresh token issued before `validSince` (Unix seconds). The Admin SDK's
 * `revokeRefreshTokens` only ever uses "now", so this sets the same account field through the
 * Identity Toolkit API directly.
 */
async function revokeRefreshTokensBefore(uid: string, validSince: number): Promise<void> {
  const { access_token } = await applicationDefault().getAccessToken();
  const response = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${process.env.GCLOUD_PROJECT}/accounts:update`, {
    method: 'POST',
    headers: { authorization: `Bearer ${access_token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ localId: uid, validSince: String(validSince) }),
  });
  if (!response.ok) throw new Error(`accounts:update failed (${response.status}): ${await response.text()}`);
}

/**
 * Best-effort single-device enforcement: called once right after any
 * successful phone-OTP sign-in (fresh signup or returning login alike).
 * Revokes every refresh token issued before this sign-in (the caller's
 * `auth_time`), forcing any other device's session to re-authenticate on its
 * next token refresh.
 *
 * The cutoff is the caller's sign-in time, not "now": revoking at "now"
 * (`revokeRefreshTokens`) also revokes the refresh token this device was
 * issued a second or more earlier, and its next refresh then fails with
 * auth/user-token-expired — every login over a real network hit that.
 *
 * Accepted tradeoff, not closed here: revoking doesn't invalidate an
 * already-issued ID token — an old device's session can keep calling
 * functions for up to its ~1hr natural expiry. Checking `checkRevoked` on
 * every call would close this gap but adds an Auth/Firestore lookup to every
 * request in the app — not worth it at this app's scale/threat model.
 *
 * Best-effort like the push helpers in lib/push.ts: this single-device
 * enforcement is a nice-to-have, not the thing that authenticates the
 * caller, so a failure here (including, as observed, the Auth emulator
 * occasionally erroring on revokeRefreshTokens) must never block an
 * otherwise-successful sign-in.
 */
export const revokeOtherSessions = onCall(async (request) => {
  const uid = requireUid(request);

  try {
    // The emulator has no real Identity Toolkit endpoint to call; local sign-ins are one device anyway.
    if (process.env.FUNCTIONS_EMULATOR === 'true') await auth.revokeRefreshTokens(uid);
    else await revokeRefreshTokensBefore(uid, request.auth!.token.auth_time);
  } catch (err) {
    console.warn(`revokeOtherSessions failed for ${uid}:`, err);
  }

  return { status: 'ok' };
});

/**
 * Writes a profile edit and its version-history entry (lib/profileEdits.ts) in one transaction. `assertCanEdit` runs
 * against the current record before anything is written. Returns the record's profile version after the call —
 * unchanged when the edit didn't actually change any value.
 */
async function applyProfileEdit(
  technicianId: string,
  updates: Partial<Record<ProfileField, string>>,
  source: 'technician' | 'admin',
  editedBy: string,
  assertCanEdit?: (technician: DocumentData) => void,
) {
  const settings = await getSettings();
  const ref = technicianRef(technicianId);

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const before = snap.data();

    if (!before) {
      throw new HttpsError('not-found', 'Mechanic not found.');
    }
    assertCanEdit?.(before);
    requireValidProfile({ ...(before as ProfileInput), ...updates }, settings);

    const now = new Date().toISOString();
    const version = recordProfileEdit(tx, technicianId, before, updates, source, editedBy, now);

    if (version === null) {
      return { status: 'unchanged' as const, profileVersion: currentProfileVersion(before) };
    }

    tx.update(ref, { ...updates, profileVersion: version, editedBy, updatedAt: now });

    return { status: 'ok' as const, profileVersion: version };
  });
}

/** Admin edits a technician's profile fields (never phone number, status or paymentVerified — see parseProfileUpdates). */
export const adminUpdateProfile = onCall(async (request) => {
  const adminUid = await requireAdmin(request);
  const technicianId = requireString(request.data, 'technicianId', 'technicianId and profile are required.');
  const updates = parseProfileUpdates(request.data.profile);

  return applyProfileEdit(technicianId, updates, 'admin', adminUid);
});

/**
 * Technician edits their own profile fields — the same fields an admin can, nothing more (see parseProfileUpdates).
 * The target is always the caller's own record: the uid comes from the verified ID token, never from request.data, so
 * one technician can't write another's profile. A record left `rejected` by the old approval step is completed by
 * signing up again (completeSignup), not edited here.
 */
export const updateOwnProfile = onCall(async (request) => {
  const uid = requireUid(request);
  const updates = parseProfileUpdates(request.data?.profile);

  return applyProfileEdit(uid, updates, 'technician', uid, (technician) => {
    if (needsSignup(technician.status)) {
      throw new HttpsError('permission-denied', 'Please complete sign up first.');
    }
  });
});
