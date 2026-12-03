/**
 * Callables kept only for app versions already installed on phones, built when technicians still needed an admin's
 * approval and an admin could deactivate them. Current apps never call these. Every technician can now use the app,
 * so each one either makes the technician active or explains that the action is gone. Never remove a callable an
 * installed app still uses: the old app would fail with a raw "not found" error instead.
 *
 * Remove a function here only once no installed app version still calls it:
 *   - reapplySignup:       mechanic app, the Reapply screen shown to a technician the old review turned down
 *   - reviewSignup:        admin app, Approve / Reject on a pending technician
 *   - setTechnicianStatus: admin app, Activate / Deactivate in the Mechanics table
 *
 * Old apps only let a technician in when the stored status is exactly `active`, so the stored `pending` and `inactive`
 * values are changed to `active` once, after deploying: functions/scripts/migrate-technician-status.ts.
 */
import { HttpsError } from 'firebase-functions/v2/https';

import { requireAdmin } from './lib/authz';
import { requireDoc } from './lib/docHelpers';
import { onCall } from './lib/onCall';
import { requireString } from './lib/request';
import { technicianRef } from './lib/technicians';
import { needsSignup } from './shared/technicianStatus';
import { signUp } from './signupFunctions';

const UPDATE_ADMIN_APP = 'Every technician can now use the app, so this is no longer needed. Please update the admin app.';

/** Old mechanic app, Reapply: the same as signing up again, which makes the account active. */
export const reapplySignup = onCall(signUp);

/** Old admin app, Approve / Reject. Approving makes the technician active; rejecting is no longer possible. */
export const reviewSignup = onCall(async (request) => {
  const adminUid = await requireAdmin(request);
  const technicianId = requireString(request.data, 'technicianId', 'technicianId and a valid decision are required.');
  if (request.data?.decision !== 'approve') throw new HttpsError('failed-precondition', UPDATE_ADMIN_APP);

  await makeActive(technicianId, adminUid);
  return { status: 'ok', sms: null };
});

/** Old admin app, Activate / Deactivate. Activating makes the technician active; deactivating is no longer possible. */
export const setTechnicianStatus = onCall(async (request) => {
  const adminUid = await requireAdmin(request);
  const technicianId = requireString(request.data, 'technicianId', 'technicianId and a valid status are required.');
  if (request.data?.status !== 'active') throw new HttpsError('failed-precondition', UPDATE_ADMIN_APP);

  await makeActive(technicianId, adminUid);
  return { status: 'ok', released: 0 };
});

async function makeActive(technicianId: string, adminUid: string) {
  const ref = technicianRef(technicianId);
  const snap = await requireDoc(ref, 'Mechanic not found.');
  const status = snap.data()?.status;
  // A record the old review turned down has no profile to approve: the technician signs up again from the app.
  if (needsSignup(status)) throw new HttpsError('failed-precondition', 'This technician needs to sign up again from the app.');
  if (status === 'active') return;
  await ref.update({ status: 'active', approvedBy: adminUid, updatedAt: new Date().toISOString() });
}
