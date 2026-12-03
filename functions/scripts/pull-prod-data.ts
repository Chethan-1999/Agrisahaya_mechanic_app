/**
 * Copies production data down for the LOCAL backend: every Firestore collection (subcollections included) and the
 * Auth accounts, into the repo-root .prod-data/snapshot.json (gitignored). Read-only against production.
 * The local backend loads a new snapshot into the emulators on its next start, or right away from
 * `make local-apks` (docker/seed-prod-data.cjs), replacing the local data.
 *
 * Auth accounts come along (uid, phone, email, name) because every document is keyed by the Auth uid — without them a
 * technician signing in locally would get a new uid and see none of the copied data. Passwords and PINs do not:
 * technicians set a new PIN through Forgot PIN (the OTP is in the emulator UI), admins sign in with LOCAL_ADMIN_PASSWORD.
 *
 * Left out so the local functions can't act on real people or secrets:
 *   - `pins` (PIN hashes) and `rateLimits` (transient counters)
 *   - every `fcmToken` / `fcmTokens` field, so a local job or announcement can't push to a real phone
 *
 * Local only, like settings.ts — needs the service account key in functions/.env.scripts.
 * Usage (from the repo root): make data-pull
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { config } from 'dotenv';

// NOT functions/.env — see create-admin.ts.
config({ path: path.resolve(__dirname, '../.env.scripts') });

import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { DocumentReference, GeoPoint, getFirestore, Timestamp, type CollectionReference, type Firestore } from 'firebase-admin/firestore';

const SNAPSHOT_DIR = path.resolve(__dirname, '../../.prod-data');
const SNAPSHOT_PATH = path.join(SNAPSHOT_DIR, 'snapshot.json');

const SKIPPED_COLLECTIONS = new Set(['pins', 'rateLimits']);
const STRIPPED_FIELDS = new Set(['fcmToken', 'fcmTokens']);

/** JSON can't hold Firestore's own types, so they're tagged here and rebuilt by docker/seed-prod-data.cjs. */
function encode(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (value instanceof Timestamp) return { __type: 'timestamp', seconds: value.seconds, nanoseconds: value.nanoseconds };
  if (value instanceof GeoPoint) return { __type: 'geopoint', latitude: value.latitude, longitude: value.longitude };
  if (value instanceof DocumentReference) return { __type: 'reference', path: value.path };
  if (value instanceof Uint8Array) return { __type: 'bytes', base64: Buffer.from(value).toString('base64') };
  if (Array.isArray(value)) return value.map(encode);
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, encode(v)]));
}

type SnapshotDoc = { path: string; data: unknown };

async function collectDocs(db: Firestore): Promise<SnapshotDoc[]> {
  const docs: SnapshotDoc[] = [];
  const walk = async (collections: CollectionReference[]) => {
    for (const collection of collections) {
      if (SKIPPED_COLLECTIONS.has(collection.id)) continue;
      // listDocuments also finds "missing" parents that exist only because they have subcollections.
      for (const ref of await collection.listDocuments()) {
        const snap = await ref.get();
        if (snap.exists) {
          const data = Object.fromEntries(Object.entries(snap.data() ?? {}).filter(([field]) => !STRIPPED_FIELDS.has(field)));
          docs.push({ path: ref.path, data: encode(data) });
        }
        await walk(await ref.listCollections());
      }
    }
  };
  await walk(await db.listCollections());
  return docs;
}

async function collectUsers() {
  const users = [];
  let pageToken: string | undefined;
  do {
    const page = await getAuth().listUsers(1000, pageToken);
    for (const u of page.users) {
      users.push({
        uid: u.uid,
        email: u.email,
        emailVerified: u.emailVerified,
        phoneNumber: u.phoneNumber,
        displayName: u.displayName,
        disabled: u.disabled,
        customClaims: u.customClaims,
      });
    }
    pageToken = page.pageToken;
  } while (pageToken);
  return users;
}

async function main() {
  if (process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_AUTH_EMULATOR_HOST) {
    throw new Error('An emulator host is set in this shell; unset FIRESTORE_EMULATOR_HOST / FIREBASE_AUTH_EMULATOR_HOST to read production.');
  }
  const app = initializeApp();
  const project = app.options.projectId ?? process.env.GCLOUD_PROJECT ?? '?';
  const [docs, users] = await Promise.all([collectDocs(getFirestore(app)), collectUsers()]);

  mkdirSync(SNAPSHOT_DIR, { recursive: true });
  writeFileSync(SNAPSHOT_PATH, JSON.stringify({ project, pulledAt: new Date().toISOString(), users, docs }));

  const perCollection = new Map<string, number>();
  for (const { path: p } of docs) perCollection.set(p.split('/')[0], (perCollection.get(p.split('/')[0]) ?? 0) + 1);
  const summary = [...perCollection].map(([name, n]) => `${name} ${n}`).join(', ');
  console.log(`Pulled ${docs.length} documents (${summary || 'none'}) and ${users.length} Auth accounts from ${project}`);
  console.log(`into ${SNAPSHOT_PATH}. The local backend loads it on its next start (make local-apks or make backend-restart),`);
  console.log('replacing the local emulator data.');
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
