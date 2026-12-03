/**
 * End-to-end tests for checkPinStatus / verifyPin / setPin / completeSignup against the local emulators (Auth,
 * Firestore, Functions). Start the backend first:
 *
 *   docker compose up --detach --build --wait backend
 *   npm --prefix functions run test:integration
 *
 * Every test uses fresh random phone numbers, so it can run against an emulator that already holds data. It clears
 * only the `rateLimits` collection, so repeated runs don't trip the per-network limit.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { before, describe, it } from 'node:test';

const PROJECT = 'agrisahay-mechanic-app';
const FUNCTIONS = `http://localhost:5001/${PROJECT}/asia-south1`;
const AUTH = 'http://localhost:9099/identitytoolkit.googleapis.com/v1';
const FIRESTORE = `http://localhost:8080/v1/projects/${PROJECT}/databases/(default)/documents`;

type CallResult = { result?: any; error?: { status: string; message: string } };

async function call(name: string, data: unknown, headers: Record<string, string> = {}): Promise<CallResult> {
  const response = await fetch(`${FUNCTIONS}/${name}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ data }),
  });
  return response.json() as Promise<CallResult>;
}

/** Calls and expects success; returns the callable's result. */
async function ok(name: string, data: unknown, headers?: Record<string, string>) {
  const { result, error } = await call(name, data, headers);
  assert.equal(error, undefined, `${name} failed: ${JSON.stringify(error)}`);
  return result;
}

/** What the app does with a custom token: exchange it for an ID token (signInWithCustomToken). */
async function idTokenFor(customToken: string): Promise<{ idToken: string; uid: string }> {
  const response = await fetch(`${AUTH}/accounts:signInWithCustomToken?key=local`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token: customToken, returnSecureToken: true }),
  });
  const { idToken } = (await response.json()) as { idToken: string };
  const uid = JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url').toString()).user_id as string;
  return { idToken, uid };
}

const bearer = (idToken: string) => ({ authorization: `Bearer ${idToken}` });

async function readDoc(docPath: string): Promise<Record<string, { stringValue?: string }> | null> {
  const response = await fetch(`${FIRESTORE}/${docPath}`, { headers: { authorization: 'Bearer owner' } });
  if (response.status === 404) return null;
  return ((await response.json()) as { fields: Record<string, { stringValue?: string }> }).fields;
}

const randomPhone = () => `+917${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;
const profile = { fullName: 'Test Mechanic', village: 'Hosur', district: 'Mandya', state: 'Karnataka', machineExpertise: 'Tractor', experience: '5' };
const PIN = '4827';
const OTHER_PIN = '3916';

/** Sign up the new way: setPin (no OTP), sign in, completeSignup. */
async function signUp(phone: string, pin = PIN) {
  const result = await ok('setPin', { mode: 'new', phone, pin });
  assert.equal(result.status, 'OK');
  const session = await idTokenFor(result.customToken);
  assert.equal((await ok('completeSignup', { profile }, bearer(session.idToken))).status, 'created');
  return session;
}

/** Forgot PIN's OTP, as the local OTP provider does it: devSignIn's token stands in for Firebase Phone Auth. */
async function otpSignIn(phone: string) {
  return idTokenFor((await ok('devSignIn', { phone })).customToken);
}

/** The local auth header (lib/onCall.ts), or null when functions/.env.local doesn't set LOCAL_AUTH_TOKEN. */
function localAuthHeaders(uid: string): Record<string, string> | null {
  const file = path.resolve(__dirname, '../.env.local');
  const token = existsSync(file) ? /^LOCAL_AUTH_TOKEN=(.*)$/m.exec(readFileSync(file, 'utf8'))?.[1]?.trim() : undefined;
  return token ? { 'x-local-auth': token, 'x-local-uid': uid } : null;
}

before(async () => {
  try {
    await fetch(FUNCTIONS);
  } catch {
    throw new Error('The local backend is not running. Start it with: docker compose up --detach --build --wait backend');
  }
  // Clear the per-network counters left by earlier runs.
  const list = (await (await fetch(`${FIRESTORE}/rateLimits?pageSize=300`, { headers: { authorization: 'Bearer owner' } })).json()) as { documents?: Array<{ name: string }> };
  await Promise.all((list.documents ?? []).map((doc) =>
    fetch(`http://localhost:8080/v1/${doc.name}`, { method: 'DELETE', headers: { authorization: 'Bearer owner' } })));
});

describe('sign-up without OTP', () => {
  it('creates an active account from phone + PIN alone', async () => {
    const phone = randomPhone();
    assert.equal((await ok('checkPinStatus', { phone })).status, 'NO_ACCOUNT');

    const { uid } = await signUp(phone);

    const technician = await readDoc(`technicians/${uid}`);
    assert.equal(technician?.status?.stringValue, 'active', 'no admin approval: active straight away');
    assert.equal(technician?.phoneNumber?.stringValue, phone);
    assert.equal((await ok('checkPinStatus', { phone })).status, 'PIN_SET');
  });

  it('refuses a second sign-up for the same number', async () => {
    const phone = randomPhone();
    await signUp(phone);
    assert.equal((await ok('setPin', { mode: 'new', phone, pin: OTHER_PIN })).status, 'ACCOUNT_EXISTS');
  });

  it('accepts easy PINs', async () => {
    for (const pin of ['0000', '1234', '1111']) {
      assert.equal((await ok('setPin', { mode: 'new', phone: randomPhone(), pin })).status, 'OK', pin);
    }
  });

  it('lets a technician rejected by the old approval step sign up again', async () => {
    const phone = randomPhone();
    const { uid } = await signUp(phone);
    // Simulate a record from before approval was removed: rejected, with no PIN.
    await fetch(`${FIRESTORE}/technicians/${uid}?updateMask.fieldPaths=status`, {
      method: 'PATCH',
      headers: { authorization: 'Bearer owner', 'content-type': 'application/json' },
      body: JSON.stringify({ fields: { status: { stringValue: 'rejected' } } }),
    });
    await fetch(`${FIRESTORE}/pins/${uid}`, { method: 'DELETE', headers: { authorization: 'Bearer owner' } });

    assert.equal((await ok('checkPinStatus', { phone })).status, 'NO_ACCOUNT');
    const again = await signUp(phone);
    assert.equal(again.uid, uid, 'same account, not a new one');
    assert.equal((await readDoc(`technicians/${uid}`))?.status?.stringValue, 'active');
  });
});

describe('verifyPin', () => {
  it('signs in with the right PIN, as the same uid', async () => {
    const phone = randomPhone();
    const { uid } = await signUp(phone);

    const result = await ok('verifyPin', { phone, pin: PIN });
    assert.equal(result.status, 'OK');
    assert.equal((await idTokenFor(result.customToken)).uid, uid);
  });

  it('counts wrong PINs and locks after the limit, even for the right PIN', async () => {
    const phone = randomPhone();
    await signUp(phone);

    const first = await ok('verifyPin', { phone, pin: OTHER_PIN });
    assert.equal(first.status, 'WRONG_PIN');
    assert.equal(first.customToken, undefined);
    const max = first.attemptsLeft + 1;

    let last = first;
    for (let i = 2; i <= max; i++) last = await ok('verifyPin', { phone, pin: OTHER_PIN });
    assert.equal(last.status, 'LOCKED');
    assert.ok(last.lockedUntil > Date.now(), 'locked into the future');

    const whileLocked = await ok('verifyPin', { phone, pin: PIN });
    assert.equal(whileLocked.status, 'LOCKED', 'the right PIN is not checked during a lock');
    assert.equal(whileLocked.customToken, undefined);
  });

  it('a right PIN resets the wrong-PIN count', async () => {
    const phone = randomPhone();
    await signUp(phone);
    const first = await ok('verifyPin', { phone, pin: OTHER_PIN });
    await ok('verifyPin', { phone, pin: PIN });
    const after = await ok('verifyPin', { phone, pin: OTHER_PIN });
    assert.equal(after.attemptsLeft, first.attemptsLeft);
  });

  it('answers NO_ACCOUNT for an unknown number', async () => {
    assert.equal((await ok('verifyPin', { phone: randomPhone(), pin: PIN })).status, 'NO_ACCOUNT');
  });
});

describe('PIN_NOT_SET and Forgot PIN', () => {
  it('reports PIN_NOT_SET for an account created before PINs, then Forgot PIN sets one', async () => {
    // The old way: phone sign-in (OTP), then completeSignup, no PIN.
    const phone = randomPhone();
    const legacy = await otpSignIn(phone);
    await ok('completeSignup', { profile }, bearer(legacy.idToken));

    assert.equal((await ok('checkPinStatus', { phone })).status, 'PIN_NOT_SET');
    assert.equal((await ok('verifyPin', { phone, pin: PIN })).status, 'PIN_NOT_SET');

    const otp = await otpSignIn(phone);
    const reset = await ok('setPin', { mode: 'reset', pin: PIN }, bearer(otp.idToken));
    assert.equal(reset.status, 'OK');
    assert.equal((await idTokenFor(reset.customToken)).uid, legacy.uid);
    assert.equal((await ok('verifyPin', { phone, pin: PIN })).status, 'OK');
  });

  it('Forgot PIN clears a lock', async () => {
    const phone = randomPhone();
    await signUp(phone);
    let last;
    do last = await ok('verifyPin', { phone, pin: OTHER_PIN }); while (last.status === 'WRONG_PIN');
    assert.equal(last.status, 'LOCKED');

    const otp = await otpSignIn(phone);
    assert.equal((await ok('setPin', { mode: 'reset', pin: '7052' }, bearer(otp.idToken))).status, 'OK');
    assert.equal((await ok('verifyPin', { phone, pin: '7052' })).status, 'OK');
    assert.equal((await ok('verifyPin', { phone, pin: PIN })).status, 'WRONG_PIN', 'the old PIN no longer works');
  });

  it('refuses a reset without a fresh OTP sign-in', async () => {
    const phone = randomPhone();
    const { uid } = await signUp(phone);

    const anonymous = await call('setPin', { mode: 'reset', pin: OTHER_PIN });
    assert.equal(anonymous.error?.status, 'UNAUTHENTICATED');

    // Signed in, but by PIN (custom token), not by OTP.
    const pinSession = await idTokenFor((await ok('verifyPin', { phone, pin: PIN })).customToken);
    assert.equal((await call('setPin', { mode: 'reset', pin: OTHER_PIN }, bearer(pinSession.idToken))).error?.status, 'UNAUTHENTICATED');

    // Signed in by the local auth header (no OTP claim), when it's configured.
    const local = localAuthHeaders(uid);
    if (local) assert.equal((await call('setPin', { mode: 'reset', pin: OTHER_PIN }, local)).error?.status, 'UNAUTHENTICATED');
  });
});
