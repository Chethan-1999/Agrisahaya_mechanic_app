/**
 * One-time data fix that goes with removing approval and deactivation: every technician stored as `pending` (never
 * reviewed) or `inactive` (deactivated) is changed to `active`.
 *
 * Current apps and functions already treat those values as active (functions/src/shared/technicianStatus.ts), but app
 * versions already installed on phones only let a technician in when the stored status is exactly `active`. Without
 * this, a technician still on an old app would stay on the "waiting for approval" screen.
 *
 * `rejected` records are left alone: those technicians sign up again (the old app's Reapply button does the same,
 * legacyFunctions.ts). Safe to run more than once. The previous value is kept in `statusBeforeMigration`.
 *
 * Usage (from the repo root):
 *   make migrate-status         production (also run by make deploy-prod, after the deploy)
 *   make migrate-status-local   the running local backend
 */
import path from 'node:path';

import { config } from 'dotenv';

// NOT functions/.env — see create-admin.ts. Not needed against the emulator (FIRESTORE_EMULATOR_HOST set).
config({ path: path.resolve(__dirname, '../.env.scripts') });

import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const MIGRATED_STATUSES = ['pending', 'inactive'];

async function main() {
  const target = process.env.FIRESTORE_EMULATOR_HOST ? `the local emulator (${process.env.FIRESTORE_EMULATOR_HOST})` : 'PRODUCTION';
  const db = getFirestore(initializeApp({ projectId: process.env.GCLOUD_PROJECT }));

  const snap = await db.collection('technicians').where('status', 'in', MIGRATED_STATUSES).get();
  const now = new Date().toISOString();
  const writer = db.bulkWriter();
  for (const doc of snap.docs) {
    writer.update(doc.ref, { status: 'active', statusBeforeMigration: doc.data().status, updatedAt: now });
    console.log(`  ${doc.id}  ${doc.data().fullName ?? ''}  ${doc.data().status} -> active`);
  }
  await writer.close();
  console.log(`Technician status migration on ${target}: ${snap.size} technician(s) changed to active.`);
}

main().catch((err) => {
  console.error('Technician status migration failed:', err.message);
  process.exit(1);
});
