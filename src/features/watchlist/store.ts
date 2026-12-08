/**
 * Watchlist data, per Instagram account under accountDataKey(account,
 * 'watchlist'): the profiles you chose to watch, what InstaHost last saw on
 * each (name, bio, links, pronouns, privacy, picture), and the changes found
 * since. Never written without a confirmed account; nothing leaves the browser.
 *
 * Bounded: WATCH_LIMIT profiles, CHANGE_LIMIT changes each.
 */
import { storage } from 'wxt/utils/storage';
import { accountDataKey } from '../../core/settings/store';
import type { ProfileInfo } from '../../instagram/media-api';

export const WATCH_LIMIT = 50;
export const CHANGE_LIMIT = 20;
/** How long a check another tab started is respected before it may be retried. */
export const CLAIM_MS = 5 * 60_000;

export interface WatchedFields {
  fullName: string;
  biography: string;
  links: string[];
  pronouns: string[];
  isPrivate: boolean | null;
  pictureId: string;
}

export type ChangeField = keyof WatchedFields | 'missing' | 'found';

export interface WatchChange {
  at: number;
  field: ChangeField;
  before: string;
  after: string;
  seen: boolean;
}

export interface WatchEntry {
  username: string;
  addedAt: number;
  /** When the profile was last read successfully or found missing. */
  checkedAt: number | null;
  /** When a tab started a check; other tabs leave it alone for CLAIM_MS. */
  claimedAt: number | null;
  /** What was seen last; null before the first check. */
  fields: WatchedFields | null;
  /** Whether the last check found no such profile (renamed, deactivated, or not visible to you). */
  missing: boolean;
  changes: WatchChange[];
}

const USERNAME = /^[a-z0-9._]{1,30}$/;

/** "@Some.One " → "some.one", or null when it cannot be an Instagram username. */
export function normalizeUsername(input: string): string | null {
  let value = input.trim();
  const fromUrl = /instagram\.com\/([A-Za-z0-9._]{1,30})\/?/.exec(value);
  if (fromUrl) value = fromUrl[1]!;
  value = value.replace(/^@/, '').toLowerCase();
  return USERNAME.test(value) ? value : null;
}

export function watchKey(account: string) {
  return accountDataKey(account, 'watchlist');
}

export function fieldsOf(info: ProfileInfo): WatchedFields {
  return {
    fullName: info.fullName,
    biography: info.biography,
    links: [...info.links],
    pronouns: [...info.pronouns],
    isPrivate: info.isPrivate,
    pictureId: info.pictureId,
  };
}

const FIELD_ORDER: readonly (keyof WatchedFields)[] = ['fullName', 'biography', 'links', 'pronouns', 'isPrivate', 'pictureId'];

function show(field: keyof WatchedFields, value: WatchedFields[keyof WatchedFields]): string {
  if (field === 'isPrivate') return value === null ? '' : value ? 'Private' : 'Public';
  if (Array.isArray(value)) return value.join(', ');
  return String(value ?? '');
}

/** The fields that differ. A value Instagram did not send (empty picture, unknown privacy) is never a change. */
export function diffFields(before: WatchedFields, after: WatchedFields, at: number): WatchChange[] {
  const changes: WatchChange[] = [];
  for (const field of FIELD_ORDER) {
    if (field === 'pictureId' && (!before.pictureId || !after.pictureId)) continue;
    if (field === 'isPrivate' && (before.isPrivate === null || after.isPrivate === null)) continue;
    const a = show(field, before[field]);
    const b = show(field, after[field]);
    if (a !== b) changes.push({ at, field, before: field === 'pictureId' ? '' : a, after: field === 'pictureId' ? '' : b, seen: false });
  }
  return changes;
}

const isEntry = (value: unknown): value is WatchEntry => {
  const e = value as Partial<WatchEntry> | null;
  return !!e && typeof e.username === 'string' && USERNAME.test(e.username) && typeof e.addedAt === 'number' && Array.isArray(e.changes);
};

export async function loadWatchlist(account: string): Promise<WatchEntry[]> {
  const raw = await storage.getItem<unknown[]>(watchKey(account));
  if (!Array.isArray(raw)) return [];
  return raw.filter(isEntry).slice(0, WATCH_LIMIT).map((e) => ({
    username: e.username,
    addedAt: e.addedAt,
    checkedAt: typeof e.checkedAt === 'number' ? e.checkedAt : null,
    claimedAt: typeof e.claimedAt === 'number' ? e.claimedAt : null,
    fields: e.fields ?? null,
    missing: e.missing === true,
    changes: e.changes.slice(0, CHANGE_LIMIT),
  }));
}

/** Read-modify-write of the whole list. */
async function update(account: string, change: (list: WatchEntry[]) => WatchEntry[]): Promise<WatchEntry[]> {
  const next = change(await loadWatchlist(account)).slice(0, WATCH_LIMIT);
  await storage.setItem(watchKey(account), next);
  return next;
}

export type AddResult = 'added' | 'already' | 'full' | 'invalid';

export async function addWatch(account: string, input: string, now = Date.now()): Promise<AddResult> {
  const username = normalizeUsername(input);
  if (!username || username === account) return 'invalid';
  let result: AddResult = 'added';
  await update(account, (list) => {
    if (list.some((e) => e.username === username)) {
      result = 'already';
      return list;
    }
    if (list.length >= WATCH_LIMIT) {
      result = 'full';
      return list;
    }
    return [...list, { username, addedAt: now, checkedAt: null, claimedAt: null, fields: null, missing: false, changes: [] }];
  });
  return result;
}

export async function removeWatch(account: string, username: string): Promise<void> {
  await update(account, (list) => list.filter((e) => e.username !== username));
}

export async function isWatched(account: string, username: string): Promise<boolean> {
  return (await loadWatchlist(account)).some((e) => e.username === username);
}

/**
 * The profiles due a check (never checked, or checked longer than maxAgeMs ago, and not claimed by another
 * tab), up to `limit`, marked as claimed so other tabs skip them.
 */
export async function claimDue(account: string, now: number, maxAgeMs: number, limit: number, only?: string): Promise<string[]> {
  const claimed: string[] = [];
  const list = await loadWatchlist(account);
  const next = list.map((e) => {
    if (claimed.length >= limit || (only !== undefined && e.username !== only)) return e;
    const due = e.checkedAt === null || now - e.checkedAt >= maxAgeMs;
    const free = e.claimedAt === null || now - e.claimedAt >= CLAIM_MS;
    if (!due || !free) return e;
    claimed.push(e.username);
    return { ...e, claimedAt: now };
  });
  // Nothing due: no write, so visiting profiles and opening Instagram cost no storage writes.
  if (claimed.length) await storage.setItem(watchKey(account), next);
  return claimed;
}

/** Store a check's result. Returns the new changes (none on the first check, which only records). */
export async function recordCheck(account: string, username: string, result: WatchedFields | 'missing', now = Date.now()): Promise<WatchChange[]> {
  let found: WatchChange[] = [];
  await update(account, (list) =>
    list.map((e) => {
      if (e.username !== username) return e;
      if (result === 'missing') {
        found = e.missing || e.checkedAt === null ? [] : [{ at: now, field: 'missing', before: '', after: '', seen: false }];
        return { ...e, checkedAt: now, claimedAt: null, missing: true, changes: [...found, ...e.changes].slice(0, CHANGE_LIMIT) };
      }
      const back: WatchChange[] = e.missing ? [{ at: now, field: 'found', before: '', after: '', seen: false }] : [];
      found = [...back, ...(e.fields ? diffFields(e.fields, result, now) : [])];
      return { ...e, checkedAt: now, claimedAt: null, missing: false, fields: result, changes: [...found, ...e.changes].slice(0, CHANGE_LIMIT) };
    }),
  );
  return found;
}

/** Release a claim without a result (the check failed); the profile stays due. */
export async function releaseClaim(account: string, username: string): Promise<void> {
  await update(account, (list) => list.map((e) => (e.username === username ? { ...e, claimedAt: null } : e)));
}

/** Mark changes seen: one profile's, or all. */
export async function markSeen(account: string, username?: string): Promise<void> {
  await update(account, (list) =>
    list.map((e) => (username === undefined || e.username === username ? { ...e, changes: e.changes.map((c) => ({ ...c, seen: true })) } : e)),
  );
}

export function unseenCount(list: readonly WatchEntry[]): number {
  return list.reduce((n, e) => n + e.changes.filter((c) => !c.seen).length, 0);
}

const LABELS: Record<ChangeField, string> = {
  fullName: 'Name',
  biography: 'Bio',
  links: 'Links',
  pronouns: 'Pronouns',
  isPrivate: 'Account privacy',
  pictureId: 'Profile picture',
  missing: 'Profile',
  found: 'Profile',
};

/** One line describing a change, in plain language. */
export function describeChange(change: WatchChange): string {
  switch (change.field) {
    case 'pictureId':
      return 'Changed their profile picture';
    case 'missing':
      return 'Can no longer be found: renamed, deactivated, or not visible to you';
    case 'found':
      return 'Can be found again';
    case 'isPrivate':
      return `Account is now ${change.after.toLowerCase()}`;
    default: {
      const label = LABELS[change.field];
      if (!change.before) return `${label} added: ${change.after}`;
      if (!change.after) return `${label} removed (was: ${change.before})`;
      return `${label} changed from “${change.before}” to “${change.after}”`;
    }
  }
}
