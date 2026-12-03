import { getApp, getApps, initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth } from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore, initializeFirestore } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions } from 'firebase/functions';

const env = import.meta.env;

// Which Firebase project this build talks to is entirely env-driven (see
// .env.example) so the frontend never hardcodes — and is decoupled from — a
// specific backend deployment. Fail fast with a clear error instead of
// silently booting against an empty config.
const requiredKeys = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_STORAGE_BUCKET',
  'VITE_FIREBASE_MESSAGING_SENDER_ID',
  'VITE_FIREBASE_APP_ID',
] as const;
const missingKeys = requiredKeys.filter((key) => !env[key]);
export const firebaseConfigured = missingKeys.length === 0;
if (!firebaseConfigured) {
  console.error(
    `Missing Firebase config env vars: ${missingKeys.join(', ')}. Copy .env.example to .env and fill in your Firebase project's values.`,
  );
}

const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
  measurementId: env.VITE_FIREBASE_MEASUREMENT_ID,
};
export const firebaseApp = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(firebaseApp);

// Baked in at build time by `npm run dev:local` (see scripts/local-dev.mjs) so a device hits this laptop's Firebase
// Emulator Suite instead of production Firebase. Unset in every normal build, so production is unaffected. Either a
// bare host (LAN IP, 10.0.2.2, localhost: each emulator on its own port over plain HTTP) or an https:// tunnel URL
// (ngrok): one HTTPS address in front of docker/tunnel-router.cjs, which sends each request to the right emulator.
const emulatorHost = import.meta.env.VITE_FIREBASE_EMULATOR_HOST;
const tunnelUrl = emulatorHost?.startsWith('https://') ? emulatorHost.replace(/\/+$/, '') : null;

// The connect*Emulator helpers for Firestore and Functions only use HTTPS on Google Cloud Workstations hosts, so
// through a tunnel they are pointed at it as a custom HTTPS endpoint instead.
export const db = tunnelUrl ? initializeFirestore(firebaseApp, { host: new URL(tunnelUrl).host, ssl: true }) : getFirestore(firebaseApp);
// Must match the region in functions/src/lib/firebaseAdmin.ts (next to Firestore, asia-south1). Through a tunnel the
// "region" is a custom domain: the Functions emulator's own /<project>/<region>/<name> path.
export const functions = getFunctions(
  firebaseApp,
  tunnelUrl ? `${tunnelUrl}/${firebaseConfig.projectId}/asia-south1` : 'asia-south1',
);

if (tunnelUrl) {
  connectAuthEmulator(auth, tunnelUrl, { disableWarnings: true });
} else if (emulatorHost) {
  connectAuthEmulator(auth, `http://${emulatorHost}:9099`, { disableWarnings: true });
  connectFirestoreEmulator(db, emulatorHost, 8080);
  connectFunctionsEmulator(functions, emulatorHost, 5001);
}