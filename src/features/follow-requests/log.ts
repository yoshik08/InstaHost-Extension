/**
 * The follow requests log (FEATURES.md: profile.follow-requests-log), stored
 * under accountDataKey(account, 'followRequests') and never without a
 * confirmed account. Newest first, bounded.
 */
import { storage } from 'wxt/utils/storage';
import { accountDataKey } from '../../core/settings/store';

export const REQUEST_LIMIT = 300;
const USERNAME = /^[a-z0-9._]{1,30}$/;

export type RequestState = 'pending' | 'accepted' | 'ended';

export interface FollowRequest {
  username: string;
  /** When the request was sent. */
  at: number;
  state: RequestState;
  /** When InstaHost saw it accepted or no longer pending. */
  changedAt?: number;
}

export function requestsKey(account: string) {
  return accountDataKey(account, 'followRequests');
}

export function normalizeRequests(value: unknown): FollowRequest[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: FollowRequest[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue;
    const { username, at, state, changedAt } = raw as Record<string, unknown>;
    if (typeof username !== 'string' || !USERNAME.test(username) || seen.has(username)) continue;
    if (typeof at !== 'number' || !Number.isFinite(at)) continue;
    if (state !== 'pending' && state !== 'accepted' && state !== 'ended') continue;
    seen.add(username);
    out.push({ username, at, state, ...(typeof changedAt === 'number' ? { changedAt } : {}) });
    if (out.length >= REQUEST_LIMIT) break;
  }
  return out.sort((a, b) => b.at - a.at);
}

export async function loadRequests(account: string): Promise<FollowRequest[]> {
  return normalizeRequests(await storage.getItem<unknown>(requestsKey(account)));
}

async function save(account: string, list: FollowRequest[]): Promise<FollowRequest[]> {
  const normalized = normalizeRequests(list);
  if (normalized.length === 0) await storage.removeItem(requestsKey(account));
  else await storage.setItem(requestsKey(account), normalized);
  return normalized;
}

/** Log a request just sent: a new entry, or a fresh one replacing an older entry for the same account. */
export async function recordRequest(account: string, username: string, at = Date.now()): Promise<FollowRequest[]> {
  const list = (await loadRequests(account)).filter((r) => r.username !== username);
  return save(account, [{ username, at, state: 'pending' }, ...list]);
}

/** Mark a pending request accepted or ended. Returns the entry after the change, or null when there is none. */
export async function settleRequest(account: string, username: string, state: Exclude<RequestState, 'pending'>, at = Date.now()): Promise<FollowRequest | null> {
  const list = await loadRequests(account);
  const entry = list.find((r) => r.username === username);
  if (!entry) return null;
  if (entry.state === state) return entry;
  const next = { ...entry, state, changedAt: at };
  await save(account, list.map((r) => (r.username === username ? next : r)));
  return next;
}

export async function forgetRequest(account: string, username: string): Promise<void> {
  await save(account, (await loadRequests(account)).filter((r) => r.username !== username));
}

export async function clearRequests(account: string): Promise<void> {
  await storage.removeItem(requestsKey(account));
}
