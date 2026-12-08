/**
 * Profile visit history, per Instagram account under
 * accountDataKey(account, 'profileVisits'), never without a confirmed account.
 * Usernames and times only; nothing leaves the browser.
 */
import { storage } from 'wxt/utils/storage';
import { accountDataKey } from '../../core/settings/store';

export interface ProfileVisit {
  username: string;
  /** Epoch ms of the first and the latest visit. */
  first: number;
  last: number;
  count: number;
}

export const VISITS_LIMIT = 200;
/** A repeat visit to the same profile within this window is not counted again. */
export const REPEAT_WINDOW_MS = 60_000;

export function visitsKey(account: string) {
  return accountDataKey(account, 'profileVisits');
}

export async function loadVisits(account: string): Promise<ProfileVisit[]> {
  const stored = await storage.getItem<ProfileVisit[]>(visitsKey(account));
  return Array.isArray(stored) ? stored.filter((v) => v && typeof v.username === 'string') : [];
}

/** Count a visit, newest first, dropping the least recent past the limit. */
export function withVisit(visits: readonly ProfileVisit[], username: string, now: number): ProfileVisit[] {
  const previous = visits.find((v) => v.username === username);
  const repeat = previous !== undefined && now - previous.last < REPEAT_WINDOW_MS;
  const visit: ProfileVisit = previous
    ? { ...previous, last: now, count: previous.count + (repeat ? 0 : 1) }
    : { username, first: now, last: now, count: 1 };
  return [visit, ...visits.filter((v) => v.username !== username)].slice(0, VISITS_LIMIT);
}

/** Visits are written one at a time per tab, so a read-modify-write is enough. */
export async function recordVisit(account: string, username: string, now = Date.now()): Promise<void> {
  await storage.setItem(visitsKey(account), withVisit(await loadVisits(account), username, now));
}

export async function clearVisits(account: string): Promise<void> {
  await storage.removeItem(visitsKey(account));
}

export async function forgetVisit(account: string, username: string): Promise<void> {
  const visits = await loadVisits(account);
  await storage.setItem(visitsKey(account), visits.filter((v) => v.username !== username));
}
