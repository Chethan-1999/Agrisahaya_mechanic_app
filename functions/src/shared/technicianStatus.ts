/**
 * Technician status rules, shared by the Cloud Functions and both apps. Keep this file free of imports: it is compiled
 * by two separate TypeScript projects.
 *
 * Every technician can use the app: there is no admin approval and no deactivation any more. new accounts are `active` from the start. Records written before that change can
 * still say `pending` (never reviewed) or `rejected` (turned down by the old review). The stored value is left as it is:
 *  - `pending` counts as active.
 *  - `rejected` counts as "no account yet": the technician signs up again, which overwrites the record as `active`.
 *  - `inactive` (deactivated by an admin before Activate/Deactivate was removed) counts as active too.
 */

/** Statuses that can be assigned jobs, refer farmers and receive announcements. */
export const WORKING_STATUSES = ['active', 'pending', 'inactive'] as const;

export function isWorkingStatus(status: unknown): boolean {
  return (WORKING_STATUSES as readonly unknown[]).includes(status);
}

/** A record with this status is treated as if the phone had no account: the sign-up flow starts again. */
export function needsSignup(status: unknown): boolean {
  return status === 'rejected';
}
