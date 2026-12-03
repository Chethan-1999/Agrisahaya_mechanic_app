import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';

import { db } from './lib/firebaseAdmin';
import { EMPTY_JOB_STATS } from './lib/jobStats';
import * as notify from './lib/notifications';
import { onCall } from './lib/onCall';
import { currentProfileVersion, recordProfileEdit } from './lib/profileEdits';
import { pushToAdmins } from './lib/push';
import { getSettings } from './lib/settings';
import { technicianRef } from './lib/technicians';
import { parseProfile } from './lib/validation';
import { needsSignup } from './shared/technicianStatus';

/**
 * Creates the technician record for the signed-in phone number, active straight away (there is no admin approval).
 *
 * The caller is signed in with the custom token setPin returned at sign-up (pinFunctions.ts), or by Forgot PIN's
 * OTP. Either way `request.auth.token.phone_number` comes from the Auth user record, set by the server, so it can be
 * trusted. Sign-up does not prove the technician owns the number; whoever does can take the account over with
 * Forgot PIN, which does.
 */
export const completeSignup = onCall(signUp);

/** Also answers `reapplySignup` from app versions that still have the old Reapply screen (legacyFunctions.ts). */
export async function signUp(request: CallableRequest) {
  const uid = request.auth?.uid;
  const phone = request.auth?.token?.phone_number as string | undefined;

  if (!uid || !phone) {
    throw new HttpsError('unauthenticated', 'Verify your phone number first.');
  }

  const profile = parseProfile(request.data?.profile, await getSettings());
  const ref = technicianRef(uid);

  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const before = snap.data();

    // A record turned down by the old admin review counts as no account: signing up again replaces it (the history in
    // profileEdits keeps what it said before). Anything else means the profile is already there.
    if (before && !needsSignup(before.status)) {
      throw new HttpsError('already-exists', 'A profile already exists for this account.');
    }

    const now = new Date().toISOString();
    // Version 1 of the profile is the signup itself (lib/profileEdits.ts).
    const profileVersion = recordProfileEdit(tx, uid, before, profile, before ? 'reapply' : 'signup', uid, now)
      ?? (before ? currentProfileVersion(before) : 1);

    const record = {
      ...profile,
      phoneNumber: phone,
      // No admin approval: an account can take jobs from the moment it is created.
      status: 'active',
      paymentVerified: before?.paymentVerified ?? false,
      fcmToken: before?.fcmToken ?? null,
      jobStats: before?.jobStats ?? EMPTY_JOB_STATS,
      walletPoints: before?.walletPoints ?? 0,
      profileVersion,
      createdAt: before?.createdAt ?? now,
      updatedAt: now,
      approvedBy: null,
      rejectionReason: null,
    };

    if (before) tx.set(ref, { ...record, reappliedAt: now }, { merge: true });
    else tx.create(ref, record);
  });

  await pushToAdmins(notify.newSignup(uid, profile));

  return { status: 'created' };
}
