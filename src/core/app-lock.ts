/**
 * App lock (FEATURES.md: privacy.app-lock). With a passcode set, Instagram
 * tabs, the dashboard, the Gallery and the popup show a lock screen until the
 * passcode is entered on an extension page. Instagram's page never receives
 * it, because page scripts can read keys typed there.
 *
 * Stored in storage.local:
 * - `appLock`: the lock's settings. No passcode, only a PBKDF2 salt and a
 *   sealed check value that a correct passcode opens (src/core/gallery/crypto.ts),
 *   plus how long an unlock lasts. Absent when no lock is set.
 * - `appLockState`: when it was last unlocked; null while locked.
 *
 * It locks again on browser start (background), on Lock now, and when the
 * chosen time since unlocking has passed. This hides Instagram in this
 * browser from people nearby; it does not secure the account (COMPATIBILITY.md).
 */
import { storage } from 'wxt/utils/storage';
import { deriveKey, fromBase64, makeCheck, PBKDF2_ITERATIONS, randomBytes, toBase64, verifyCheck } from './gallery/crypto';

export const MIN_LOCK_PASSCODE = 4;
/** Minutes an unlock lasts; 0 means until the browser restarts or Lock now. */
export const AUTO_LOCK_CHOICES = [0, 5, 15, 60, 240] as const;

export interface LockConfig {
  salt: string;
  iterations: number;
  check: string;
  autoLockMinutes: number;
}

export interface LockState {
  unlockedAt: number | null;
}

export const lockConfigItem = storage.defineItem<LockConfig | null>('local:appLock', { fallback: null });
export const lockStateItem = storage.defineItem<LockState>('local:appLockState', { fallback: { unlockedAt: null } });

export function normalizeConfig(raw: unknown): LockConfig | null {
  const c = raw as Partial<LockConfig> | null;
  if (!c || typeof c.salt !== 'string' || typeof c.check !== 'string' || typeof c.iterations !== 'number') return null;
  const minutes = (AUTO_LOCK_CHOICES as readonly number[]).includes(Number(c.autoLockMinutes)) ? Number(c.autoLockMinutes) : 0;
  return { salt: c.salt, iterations: c.iterations, check: c.check, autoLockMinutes: minutes };
}

/** Whether the lock applies now. */
export function isLocked(config: LockConfig | null, state: LockState, now: number): boolean {
  if (!config) return false;
  if (state.unlockedAt === null || state.unlockedAt > now) return true;
  return config.autoLockMinutes > 0 && now - state.unlockedAt >= config.autoLockMinutes * 60_000;
}

/** Milliseconds until an unlock runs out, or null when it does not (no lock, locked, or no time limit). */
export function msUntilLock(config: LockConfig | null, state: LockState, now: number): number | null {
  if (!config || config.autoLockMinutes === 0 || isLocked(config, state, now) || state.unlockedAt === null) return null;
  return state.unlockedAt + config.autoLockMinutes * 60_000 - now;
}

export async function createLock(passcode: string, autoLockMinutes: number, iterations = PBKDF2_ITERATIONS): Promise<LockConfig> {
  if (passcode.length < MIN_LOCK_PASSCODE) throw new RangeError('passcode too short');
  const salt = randomBytes(16);
  const key = await deriveKey(passcode, salt, iterations);
  return { salt: toBase64(salt), iterations, check: await makeCheck(key), autoLockMinutes };
}

export async function passcodeMatches(config: LockConfig, passcode: string): Promise<boolean> {
  const key = await deriveKey(passcode, fromBase64(config.salt), config.iterations);
  return verifyCheck(key, config.check);
}

export async function loadLock(): Promise<{ config: LockConfig | null; state: LockState }> {
  const [config, state] = await Promise.all([lockConfigItem.getValue(), lockStateItem.getValue()]);
  return { config: normalizeConfig(config), state: { unlockedAt: typeof state?.unlockedAt === 'number' ? state.unlockedAt : null } };
}

/** Turn the lock on (or change the passcode); this browser stays unlocked until the next lock. */
export async function setLock(passcode: string, autoLockMinutes: number, iterations?: number): Promise<void> {
  await lockConfigItem.setValue(await createLock(passcode, autoLockMinutes, iterations));
  await lockStateItem.setValue({ unlockedAt: Date.now() });
}

export async function setAutoLock(autoLockMinutes: number): Promise<void> {
  const { config } = await loadLock();
  if (config) await lockConfigItem.setValue({ ...config, autoLockMinutes });
}

/** Unlock with the passcode. False when it is wrong. */
export async function unlock(passcode: string): Promise<boolean> {
  const { config } = await loadLock();
  if (!config) return true;
  if (!(await passcodeMatches(config, passcode))) return false;
  await lockStateItem.setValue({ unlockedAt: Date.now() });
  return true;
}

export async function lockNow(): Promise<void> {
  await lockStateItem.setValue({ unlockedAt: null });
}

/** Remove the lock; needs the passcode. */
export async function removeLock(passcode: string): Promise<boolean> {
  const { config } = await loadLock();
  if (!config) return true;
  if (!(await passcodeMatches(config, passcode))) return false;
  await lockConfigItem.removeValue();
  await lockStateItem.removeValue();
  return true;
}

/** Follow the lock: calls back now and on every change, and when an unlock runs out. Returns a stop function. */
export function watchLock(onChange: (locked: boolean, config: LockConfig | null) => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  const check = async () => {
    const { config, state } = await loadLock();
    if (stopped) return;
    clearTimeout(timer);
    const now = Date.now();
    onChange(isLocked(config, state, now), config);
    const wait = msUntilLock(config, state, now);
    if (wait !== null) timer = setTimeout(() => void check(), Math.min(wait + 50, 2 ** 31 - 1));
  };
  const unwatch = [lockConfigItem.watch(() => void check()), lockStateItem.watch(() => void check())];
  void check();
  return () => {
    stopped = true;
    clearTimeout(timer);
    for (const stop of unwatch) stop();
  };
}
