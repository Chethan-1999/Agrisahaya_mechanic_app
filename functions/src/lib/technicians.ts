import type { DocumentSnapshot } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';

import { isWorkingStatus } from '../shared/technicianStatus';
import { db } from './firebaseAdmin';

export const technicianRef = (id: string) => db.collection('technicians').doc(id);

/** Throws unless `technician` exists and is active (or pending from before approval was removed) — the one condition a job can be assigned into (or a farmer referred by). */
export function assertActiveTechnician(
  technician: DocumentSnapshot | null,
  message = 'Only an active mechanic can be assigned a job.',
): void {
  if (!technician?.exists || !isWorkingStatus(technician.data()?.status)) {
    throw new HttpsError('failed-precondition', message);
  }
}

/** A technician's display name for admin-facing messages. */
export const technicianName = (technician: DocumentSnapshot) => String(technician.data()?.fullName ?? 'A mechanic');
