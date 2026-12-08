/**
 * Follower snapshots, per Instagram account under
 * accountDataKey(account, 'followSnapshots'): the last SNAPSHOT_LIMIT scans of
 * the account's own followers and following, as compact [id, username]
 * pairs. Nothing leaves the browser; forgetting the account deletes them.
 *
 * Alongside them, under accountDataKey(account, 'followCounts'), the follower
 * and following count of every scan (up to COUNT_LIMIT), for the growth chart.
 * Counts are a few bytes each, so they outlive the three full snapshots.
 */
import { storage } from 'wxt/utils/storage';
import { accountDataKey } from '../../core/settings/store';
import type { FriendUser } from '../../instagram/friendships';

export type Pair = [pk: string, username: string];

export interface Snapshot {
  at: number;
  followers: Pair[];
  following: Pair[];
}

export const SNAPSHOT_LIMIT = 3;

export function snapshotsKey(account: string) {
  return accountDataKey(account, 'followSnapshots');
}

const isPair = (value: unknown): value is Pair =>
  Array.isArray(value) && value.length === 2 && typeof value[0] === 'string' && typeof value[1] === 'string';

export async function loadSnapshots(account: string): Promise<Snapshot[]> {
  const raw = await storage.getItem<unknown[]>(snapshotsKey(account));
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry) => entry as Partial<Snapshot>)
    .filter((s) => typeof s.at === 'number' && Array.isArray(s.followers) && Array.isArray(s.following))
    .map((s) => ({ at: s.at!, followers: s.followers!.filter(isPair), following: s.following!.filter(isPair) }));
}

export const toPairs = (users: readonly FriendUser[]): Pair[] => users.map((u) => [u.pk, u.username]);

export async function addSnapshot(account: string, snapshot: Snapshot): Promise<Snapshot[]> {
  const previous = await loadSnapshots(account);
  const next = [snapshot, ...previous].slice(0, SNAPSHOT_LIMIT);
  // Counts of the earlier snapshots too: scans made before counts were kept would otherwise drop out of the chart.
  const counts = mergeCounts(await loadStoredCounts(account), [snapshot, ...previous].map(countOf));
  await storage.setItem(snapshotsKey(account), next);
  await storage.setItem(countsKey(account), counts);
  return next;
}

export async function clearSnapshots(account: string): Promise<void> {
  await storage.removeItem(snapshotsKey(account));
  await storage.removeItem(countsKey(account));
}

/** One scan's totals. */
export interface ScanCount {
  at: number;
  followers: number;
  following: number;
}

export const COUNT_LIMIT = 200;

export function countsKey(account: string) {
  return accountDataKey(account, 'followCounts');
}

const countOf = (s: Snapshot): ScanCount => ({ at: s.at, followers: s.followers.length, following: s.following.length });

const isCount = (value: unknown): value is ScanCount => {
  const c = value as Partial<ScanCount> | null;
  return (
    !!c &&
    [c.at, c.followers, c.following].every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0)
  );
};

/** Oldest first, one entry per scan time, the newest COUNT_LIMIT kept. */
export function mergeCounts(...lists: ReadonlyArray<readonly ScanCount[]>): ScanCount[] {
  const byTime = new Map<number, ScanCount>();
  for (const list of lists) for (const c of list) byTime.set(c.at, { at: c.at, followers: c.followers, following: c.following });
  return [...byTime.values()].sort((a, b) => a.at - b.at).slice(-COUNT_LIMIT);
}

async function loadStoredCounts(account: string): Promise<ScanCount[]> {
  const raw = await storage.getItem<unknown[]>(countsKey(account));
  return Array.isArray(raw) ? raw.filter(isCount) : [];
}

/** Every scan's counts, oldest first, including scans that only exist as snapshots. */
export async function loadCounts(account: string): Promise<ScanCount[]> {
  return mergeCounts(await loadStoredCounts(account), (await loadSnapshots(account)).map(countOf));
}

export interface Analysis {
  /** You follow them; they do not follow you. */
  notFollowingBack: Pair[];
  /** They follow you; you do not follow them. */
  fans: Pair[];
  /** Since the previous snapshot. Null without one. */
  newFollowers: Pair[] | null;
  lostFollowers: Pair[] | null;
}

function minus(a: readonly Pair[], b: readonly Pair[]): Pair[] {
  const ids = new Set(b.map((p) => p[0]));
  return a.filter((p) => !ids.has(p[0])).sort((x, y) => x[1].localeCompare(y[1]));
}

export function analyze(current: Snapshot, previous: Snapshot | null): Analysis {
  return {
    notFollowingBack: minus(current.following, current.followers),
    fans: minus(current.followers, current.following),
    newFollowers: previous ? minus(current.followers, previous.followers) : null,
    lostFollowers: previous ? minus(previous.followers, current.followers) : null,
  };
}
