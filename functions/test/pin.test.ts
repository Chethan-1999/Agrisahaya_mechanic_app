// Unit tests for the PIN rules and lockout arithmetic (src/lib/pin.ts). No emulator needed: `npm --prefix functions test`.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  afterWrongPin, CLEAR_LOCK, hashPin, isPinFormat, lockDurationMs, lockedUntil, readLockState, verifyPinHash,
  type LockState,
} from '../src/lib/pin';

const settings = { pinMaxWrongAttempts: 5, pinLockMinutes: 15, pinMaxLockHours: 24 };
const MIN = 60_000;

describe('PIN format', () => {
  it('accepts exactly four digits', () => {
    assert.equal(isPinFormat('4827'), true);
    for (const bad of ['482', '48271', 'abcd', '48 7', '', 4827, null]) assert.equal(isPinFormat(bad), false, String(bad));
  });

  it('accepts easy PINs too (no strength rule)', () => {
    for (const pin of ['0000', '1234', '1111', '9876']) assert.equal(isPinFormat(pin), true, pin);
  });
});

describe('verifyPin hashing', () => {
  it('verifies the right PIN and rejects a wrong one', async () => {
    const stored = await hashPin('4827');
    assert.match(stored, /^\$argon2id\$/);
    assert.equal(await verifyPinHash(stored, '4827'), true);
    assert.equal(await verifyPinHash(stored, '4828'), false);
  });

  it('treats a damaged hash as a wrong PIN instead of throwing', async () => {
    assert.equal(await verifyPinHash('not-a-hash', '4827'), false);
  });
});

describe('lockout', () => {
  it('counts down attempts before locking', () => {
    let state: LockState = CLEAR_LOCK;
    for (let left = 4; left >= 1; left--) {
      const next = afterWrongPin(state, 0, settings);
      assert.equal(next.attemptsLeft, left);
      assert.equal(next.state.lockedUntil, null);
      state = next.state;
    }
  });

  it('locks on the 5th wrong PIN for pinLockMinutes', () => {
    let state: LockState = { ...CLEAR_LOCK, failedAttempts: 4 };
    const next = afterWrongPin(state, 1_000, settings);
    assert.equal(next.attemptsLeft, 0);
    assert.equal(next.state.lockedUntil, 1_000 + 15 * MIN);
    assert.equal(next.state.failedAttempts, 0);
    state = next.state;
    assert.equal(lockedUntil(state, 1_000 + 14 * MIN), 1_000 + 15 * MIN);
    assert.equal(lockedUntil(state, 1_000 + 15 * MIN), null);
  });

  it('doubles the lock each time, up to pinMaxLockHours', () => {
    const minutes = [1, 2, 3, 4, 5, 6, 7, 10].map((n) => lockDurationMs(n, settings) / MIN);
    assert.deepEqual(minutes, [15, 30, 60, 120, 240, 480, 960, 1440]);
  });

  it('grows across consecutive locks until reset', () => {
    let state: LockState = CLEAR_LOCK;
    let now = 0;
    const locks: number[] = [];
    for (let lock = 0; lock < 3; lock++) {
      for (let i = 0; i < settings.pinMaxWrongAttempts; i++) state = afterWrongPin(state, now, settings).state;
      locks.push((state.lockedUntil! - now) / MIN);
      now = state.lockedUntil!; // wait the lock out
    }
    assert.deepEqual(locks, [15, 30, 60]);
    assert.equal(state.lockCount, 3);
  });

  it('a successful login or reset (CLEAR_LOCK) starts the next lock short again', () => {
    const state = afterWrongPin({ ...CLEAR_LOCK, failedAttempts: 4 }, 0, settings).state;
    assert.equal((state.lockedUntil! - 0) / MIN, 15);
  });

  it('reads missing fields as no lock', () => {
    assert.deepEqual(readLockState(undefined), CLEAR_LOCK);
    assert.deepEqual(readLockState({ failedAttempts: 2, lockCount: 1, lockedUntil: 5 }), { failedAttempts: 2, lockCount: 1, lockedUntil: 5 });
  });
});
