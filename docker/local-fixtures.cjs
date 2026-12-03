// Test accounts for the LOCAL emulators only — never production. Applied by docker/seed-prod-data.cjs after every
// production snapshot load (which replaces all local data), and on demand to reset them:
//   docker compose exec backend node docker/local-fixtures.cjs
//
// Each run puts the account back in its starting state, so a flow can be repeated from the beginning.
//
// 9111100000 — an EXISTING, approved (active) technician with NO PIN: the state of a technician who signed up before
// PINs existed, or after logout/reinstall. Login routes them to Forgot PIN → OTP (code in the emulator UI,
// http://localhost:4000/auth) → set a new PIN → home.
const { createRequire } = require('node:module');
const { readFileSync } = require('node:fs');

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099';

const requireFn = createRequire('/workspace/functions/package.json');
const { initializeApp, getApps } = requireFn('firebase-admin/app');
const { getAuth } = requireFn('firebase-admin/auth');
const { getFirestore } = requireFn('firebase-admin/firestore');

const TEST_TECHNICIANS = [
  {
    uid: 'test-tech-9111100000',
    phoneNumber: '+919111100000',
    profile: {
      fullName: 'Test Technician',
      village: 'Test Village',
      district: 'Test District',
      state: 'Karnataka',
      pincode: '560001',
      address: 'Test address, for local testing only',
      landmark: null,
      machineExpertise: 'Tractor',
      experience: '5',
    },
  },
];

async function applyFixtures() {
  const project = JSON.parse(readFileSync('/workspace/.firebaserc', 'utf8')).projects.default;
  const app = getApps()[0] ?? initializeApp({ projectId: project });
  const auth = getAuth(app);
  const db = getFirestore(app);

  // Reviewed by the local admin when there is one, as a real approval would be.
  const admin = (await db.collection('admins').limit(1).get()).docs[0]?.id ?? 'local-fixtures';
  const now = new Date().toISOString();

  for (const t of TEST_TECHNICIANS) {
    // Free the number from any other account first: Auth allows one account per phone number.
    const holder = await auth.getUserByPhoneNumber(t.phoneNumber).catch(() => null);
    if (holder && holder.uid !== t.uid) await auth.deleteUser(holder.uid);
    const existing = await auth.getUser(t.uid).catch(() => null);
    if (existing) await auth.updateUser(t.uid, { phoneNumber: t.phoneNumber, disabled: false });
    else await auth.createUser({ uid: t.uid, phoneNumber: t.phoneNumber });

    await db.doc(`technicians/${t.uid}`).set({
      ...t.profile,
      phoneNumber: t.phoneNumber,
      status: 'active',
      paymentVerified: false,
      jobStats: { pending: 0, completed: 0, cancelled: 0, deleted: 0 },
      walletPoints: 0,
      profileVersion: 1,
      createdAt: now,
      updatedAt: now,
      reviewHistory: [{ decision: 'approve', by: admin, at: now, reason: null }],
      approvedBy: admin,
      reviewedBy: admin,
      reviewedAt: now,
      rejectionReason: null,
    });
    await db.doc(`profileEdits/${t.uid}_v1`).set({
      technicianId: t.uid,
      version: 1,
      source: 'signup',
      editedBy: t.uid,
      editedAt: now,
      changes: Object.fromEntries(Object.entries(t.profile).map(([k, v]) => [k, { from: null, to: v }])),
    });
    // No PIN and no lockout, so the login starts from Forgot PIN every time this runs.
    await db.doc(`pins/${t.uid}`).delete();
    console.log(`Local test technician ${t.phoneNumber.slice(3)} (${t.uid}): active, no PIN.`);
  }
}

module.exports = { applyFixtures };

if (require.main === module) {
  applyFixtures().catch((err) => {
    console.error('Could not apply the local test accounts:', err.message);
    process.exit(1);
  });
}
