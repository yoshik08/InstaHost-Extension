/**
 * The signed-in account's own follower and following lists, read page by page
 * from Instagram Web's friendships endpoints with conservative pacing:
 * PAGE_DELAY_MS (plus jitter) between pages, a growing pause after a 429,
 * a hard cap on list length, and cancellation at any point. Started only by
 * the user (Follower analysis). Endpoint and field names are modeled, not
 * captured (TESTING.md, "Outstanding live checks").
 */
import type { FetchLike } from './media-api';
import { MEDIA_API } from './selectors';

export type ListKind = 'followers' | 'following';

export interface FriendUser {
  pk: string;
  username: string;
  fullName: string;
}

export interface FriendPage {
  users: FriendUser[];
  next: string | null;
}

export const PAGE_SIZE = 50;
export const PAGE_DELAY_MS = 2500;
export const MAX_USERS = 10_000;
export const RATE_LIMIT_PAUSES = [60_000, 180_000, 600_000];

export function parseFriendPage(json: unknown): FriendPage {
  const body = (json ?? {}) as { users?: unknown; next_max_id?: unknown; big_list?: unknown };
  const users: FriendUser[] = [];
  for (const raw of Array.isArray(body.users) ? body.users : []) {
    const user = raw as { pk?: unknown; pk_id?: unknown; id?: unknown; username?: unknown; full_name?: unknown };
    const pk = user.pk ?? user.pk_id ?? user.id;
    if ((typeof pk !== 'string' && typeof pk !== 'number') || typeof user.username !== 'string') continue;
    users.push({ pk: String(pk), username: user.username.toLowerCase(), fullName: typeof user.full_name === 'string' ? user.full_name : '' });
  }
  const next = body.next_max_id;
  return { users, next: typeof next === 'string' || typeof next === 'number' ? String(next) : null };
}

export interface ScanOptions {
  fetch: FetchLike;
  userId: string;
  kind: ListKind;
  signal: AbortSignal;
  sleep(ms: number, signal: AbortSignal): Promise<void>;
  onProgress?(count: number): void;
  random?: () => number;
}

export class ScanError extends Error {
  constructor(
    readonly code: 'cancelled' | 'rate-limited' | 'too-large' | 'not-signed-in' | 'unexpected' | 'network',
    readonly partial: FriendUser[] = [],
  ) {
    super(code);
  }
}

/** Abortable delay. */
export function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new ScanError('cancelled'));
    const id = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(id);
      reject(new ScanError('cancelled'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/** Read a whole list, page by page. */
export async function scanList(options: ScanOptions): Promise<FriendUser[]> {
  const { signal, kind, userId } = options;
  const random = options.random ?? Math.random;
  const users = new Map<string, FriendUser>();
  let next: string | null = null;
  let pauses = 0;
  const partial = () => [...users.values()];
  const wait = async (ms: number) => {
    try {
      await options.sleep(ms, signal);
    } catch {
      throw new ScanError('cancelled', partial());
    }
  };
  for (let page = 0; ; page++) {
    if (signal.aborted) throw new ScanError('cancelled', partial());
    if (page > 0) await wait(PAGE_DELAY_MS + Math.round(random() * 1000));
    let response: Response;
    try {
      response = await options.fetch(MEDIA_API.friendships(userId, kind, PAGE_SIZE, next), {
        credentials: 'include',
        headers: { 'X-IG-App-ID': MEDIA_API.appId, 'X-Requested-With': 'XMLHttpRequest' },
        signal,
      });
    } catch {
      if (signal.aborted) throw new ScanError('cancelled', partial());
      throw new ScanError('network', partial());
    }
    if (response.status === 429) {
      const pause = RATE_LIMIT_PAUSES[pauses++];
      if (pause === undefined) throw new ScanError('rate-limited', partial());
      await wait(pause);
      page--; // try the same page again
      continue;
    }
    if (response.status === 401 || response.status === 403) throw new ScanError('not-signed-in', partial());
    if (!response.ok) throw new ScanError('unexpected', partial());
    let json: unknown;
    try {
      json = await response.json();
    } catch {
      throw new ScanError('unexpected', partial());
    }
    const parsed = parseFriendPage(json);
    for (const user of parsed.users) users.set(user.pk, user);
    options.onProgress?.(users.size);
    if (users.size > MAX_USERS) throw new ScanError('too-large', partial());
    if (!parsed.next || parsed.users.length === 0) return partial();
    next = parsed.next;
  }
}
