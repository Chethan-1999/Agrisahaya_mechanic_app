// Loads a production snapshot (.prod-data/snapshot.json, written by `make data-pull` — functions/scripts/pull-prod-data.ts)
// into the local Auth and Firestore emulators, REPLACING what they hold, then renames it to snapshot.applied.json so
// later restarts keep whatever was changed locally. Nothing pending: only sets the copied admins' password to
// LOCAL_ADMIN_PASSWORD, so changing it in .env takes effect on `make backend-restart` without replacing the data.
// Run by docker/backend.sh once the emulators answer, and by scripts/local-dev.mjs when the backend was already up.
// Runs inside the backend container; only ever talks to the emulators.
const { createRequire } = require('node:module');
const { execFileSync } = require('node:child_process');
const { existsSync, readFileSync, renameSync } = require('node:fs');

const ROOT = '/workspace';
const PENDING = `${ROOT}/.prod-data/snapshot.json`;
const APPLIED = `${ROOT}/.prod-data/snapshot.applied.json`;

// Set before firebase-admin loads, so it can only reach the emulators.
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099';

const requireFn = createRequire(`${ROOT}/functions/package.json`);
const { initializeApp } = requireFn('firebase-admin/app');
const { getAuth } = requireFn('firebase-admin/auth');
const { getFirestore, Timestamp, GeoPoint } = requireFn('firebase-admin/firestore');

const project = JSON.parse(readFileSync(`${ROOT}/.firebaserc`, 'utf8')).projects.default;
// Admin accounts get this password locally; production password hashes are never copied.
const adminPassword = process.env.LOCAL_ADMIN_PASSWORD || 'agrisahaya-local';

async function main() {
  const snapshot = JSON.parse(readFileSync(PENDING, 'utf8'));
  const app = initializeApp({ projectId: project });
  const db = getFirestore(app);
  const auth = getAuth(app);

  const decode = (value) => {
    if (value === null || typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map(decode);
    switch (value.__type) {
      case 'timestamp': return new Timestamp(value.seconds, value.nanoseconds);
      case 'geopoint': return new GeoPoint(value.latitude, value.longitude);
      case 'reference': return db.doc(value.path);
      case 'bytes': return Buffer.from(value.base64, 'base64');
      default: return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, decode(v)]));
    }
  };

  // The emulators' own "clear everything" endpoints.
  for (const url of [
    `http://127.0.0.1:8080/emulator/v1/projects/${project}/databases/(default)/documents`,
    `http://127.0.0.1:9099/emulator/v1/projects/${project}/accounts`,
  ]) {
    const res = await fetch(url, { method: 'DELETE' });
    if (!res.ok) throw new Error(`Clearing ${url} failed: ${res.status} ${await res.text()}`);
  }

  for (const u of snapshot.users) {
    await auth.createUser({
      uid: u.uid,
      email: u.email,
      emailVerified: u.emailVerified,
      phoneNumber: u.phoneNumber,
      displayName: u.displayName,
      disabled: u.disabled,
      ...(u.email ? { password: adminPassword } : {}),
    });
    if (u.customClaims) await auth.setCustomUserClaims(u.uid, u.customClaims);
  }

  const writer = db.bulkWriter();
  for (const { path, data } of snapshot.docs) writer.set(db.doc(path), decode(data));
  await writer.close();

  // The local-only test accounts (docker/local-fixtures.cjs) go back on top of every fresh copy.
  await require('./local-fixtures.cjs').applyFixtures();

  renameSync(PENDING, APPLIED);
  console.log(
    `Loaded the production snapshot from ${snapshot.pulledAt}: ${snapshot.docs.length} documents and ${snapshot.users.length} Auth accounts ` +
      `(local data replaced). Admins sign in with LOCAL_ADMIN_PASSWORD${process.env.LOCAL_ADMIN_PASSWORD ? '' : ` ("${adminPassword}")`}; ` +
      'technicians set a new PIN through Forgot PIN (OTP codes are in the emulator UI, http://localhost:4000/auth).',
  );

  // Clearing Firestore removed config/app; put the business settings back.
  execFileSync('node', [`${ROOT}/docker/seed-settings.cjs`, project, '/tmp/settings-seeded'], { stdio: 'inherit' });
}

// The admin accounts copied in the last snapshot get the current LOCAL_ADMIN_PASSWORD. Admins added locally with
// `make admin` keep their own password.
async function syncAdminPasswords() {
  const { users } = JSON.parse(readFileSync(APPLIED, 'utf8'));
  const auth = getAuth(initializeApp({ projectId: project }));
  let updated = 0;
  for (const u of users.filter((user) => user.email)) {
    if (!(await auth.getUser(u.uid).catch(() => null))) continue; // removed locally since
    await auth.updateUser(u.uid, { password: adminPassword });
    updated += 1;
  }
  console.log(`Local admin password set from LOCAL_ADMIN_PASSWORD for ${updated} copied admin account(s).`);
}

if (existsSync(PENDING)) {
  main().catch((err) => {
    console.error('Could not load the production snapshot:', err.message);
    process.exit(1);
  });
} else if (existsSync(APPLIED) && process.env.LOCAL_ADMIN_PASSWORD) {
  syncAdminPasswords().catch((err) => {
    console.error('Could not update the local admin password:', err.message);
    process.exit(1);
  });
}
