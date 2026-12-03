import { hash, verify } from '@node-rs/argon2';

/**
 * PIN rules and lockout arithmetic. Everything except hashPin/verifyPinHash is pure, so it can be unit-tested without
 * Firestore (functions/test/pin.test.ts). The callables that use it are in pinFunctions.ts.
 */

export const PIN_LENGTH = 4;

/** The PIN document's lockout fields, as stored in pins/{uid}. Times are epoch milliseconds. */
export type LockState = {
  failedAttempts: number;
  /** How many locks in a row since the last successful login or reset. Sets the next lock's length. */
  lockCount: number;
  lockedUntil: number | null;
};

export type LockSettings = { pinMaxWrongAttempts: number; pinLockMinutes: number; pinMaxLockHours: number };

export const CLEAR_LOCK: LockState = { failedAttempts: 0, lockCount: 0, lockedUntil: null };

export const isPinFormat = (pin: unknown): pin is string => typeof pin === 'string' && /^\d{4}$/.test(pin);

export function readLockState(data: Record<string, unknown> | undefined): LockState {
  return {
    failedAttempts: Number(data?.failedAttempts ?? 0),
    lockCount: Number(data?.lockCount ?? 0),
    lockedUntil: typeof data?.lockedUntil === 'number' ? data.lockedUntil : null,
  };
}

/** When the account unlocks, or null when it isn't locked at `now`. */
export const lockedUntil = (state: LockState, now: number): number | null =>
  state.lockedUntil !== null && state.lockedUntil > now ? state.lockedUntil : null;

/** Length of the `lockNumber`-th lock in a row: pinLockMinutes, then doubling each time, capped at pinMaxLockHours. */
export function lockDurationMs(lockNumber: number, settings: LockSettings): number {
  const base = settings.pinLockMinutes * 60_000;
  const cap = settings.pinMaxLockHours * 3_600_000;
  return Math.min(cap, base * 2 ** Math.min(Math.max(lockNumber - 1, 0), 30));
}

/**
 * The state after one wrong PIN. Reaching pinMaxWrongAttempts locks the account, starts a fresh count of attempts for
 * after the lock, and makes the next lock twice as long. `attemptsLeft` is 0 when this attempt caused a lock.
 */
export function afterWrongPin(state: LockState, now: number, settings: LockSettings): { state: LockState; attemptsLeft: number } {
  const failedAttempts = state.failedAttempts + 1;

  if (failedAttempts < settings.pinMaxWrongAttempts) {
    return { state: { ...state, failedAttempts, lockedUntil: null }, attemptsLeft: settings.pinMaxWrongAttempts - failedAttempts };
  }

  const lockCount = state.lockCount + 1;
  return { state: { failedAttempts: 0, lockCount, lockedUntil: now + lockDurationMs(lockCount, settings) }, attemptsLeft: 0 };
}

/** argon2id with the library defaults (19 MiB, 2 passes), the OWASP-recommended minimum. */
export const hashPin = (pin: string) => hash(pin);

export async function verifyPinHash(storedHash: string, pin: string): Promise<boolean> {
  try {
    return await verify(storedHash, pin);
  } catch {
    return false;
  }
}
