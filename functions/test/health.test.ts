import assert from 'node:assert/strict';
import { test } from 'node:test';

import { failedChecks } from '../src/lib/health';

const ok = async () => 'fine';

test('no failures when every check answers', async () => {
  assert.deepEqual(await failedChecks({ firestore: ok, auth: ok }, 1000), {});
});

test('names only the check that failed', async () => {
  const error = new Error('down');
  const failures = await failedChecks({ firestore: ok, auth: async () => { throw error; } }, 1000);
  assert.deepEqual(failures, { auth: error });
});

test('reports every failure, including a synchronous throw', async () => {
  const failures = await failedChecks(
    { firestore: () => { throw new Error('a'); }, auth: () => Promise.reject(new Error('b')) },
    1000,
  );
  assert.deepEqual(Object.keys(failures).sort(), ['auth', 'firestore']);
});

test('a check that never answers counts as failed', async () => {
  const failures = await failedChecks({ firestore: () => new Promise(() => {}), auth: ok }, 20);
  assert.deepEqual(Object.keys(failures), ['firestore']);
});
