// Unit tests for the app's PIN routing (src/utils/pinRouting.ts, shared by the mechanic app's auth screen).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { lockTimeLeft, pinEntryProblem, viewForPinStatus } from '../../src/utils/pinRouting';
import { isWorkingStatus, needsSignup } from '../src/shared/technicianStatus';

describe('PIN_NOT_SET routing', () => {
  it('opens Forgot PIN for an account without a PIN (logout or reinstall)', () => {
    assert.equal(viewForPinStatus('PIN_NOT_SET'), 'forgot');
  });

  it('moves an unknown number to Sign Up and keeps a PIN account on Login', () => {
    assert.equal(viewForPinStatus('NO_ACCOUNT'), 'signup');
    assert.equal(viewForPinStatus('PIN_SET'), 'login');
  });
});

describe('PIN entry', () => {
  it('needs four digits entered twice the same', () => {
    assert.equal(pinEntryProblem('48', '48'), 'pinInvalid');
    assert.equal(pinEntryProblem('4827', '4872'), 'pinMismatch');
    assert.equal(pinEntryProblem('4827', '4827'), null);
  });

  it('shows the lock in minutes, then hours', () => {
    assert.deepEqual(lockTimeLeft(15 * 60_000, 0), { unit: 'minutes', n: 15 });
    assert.deepEqual(lockTimeLeft(10, 0), { unit: 'minutes', n: 1 });
    assert.deepEqual(lockTimeLeft(16 * 3_600_000, 0), { unit: 'hours', n: 16 });
  });
});

describe('no approval gate', () => {
  it('lets pending (never reviewed) and inactive (deactivated) accounts work like active ones', () => {
    assert.equal(isWorkingStatus('active'), true);
    assert.equal(isWorkingStatus('pending'), true);
    assert.equal(isWorkingStatus('inactive'), true);
  });

  it('sends a rejected record back through sign-up', () => {
    assert.equal(needsSignup('rejected'), true);
    for (const status of ['active', 'pending', 'inactive']) assert.equal(needsSignup(status), false);
  });
});
