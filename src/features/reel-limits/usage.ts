/**
 * Reel usage per Instagram account and local day, under
 * accountDataKey(account, 'reelUsage'). Time watched, the number of distinct
 * reels, and extra time granted, for the last USAGE_DAYS days. Never written
 * without a confirmed account; nothing leaves the browser.
 */
import { storage } from 'wxt/utils/storage';
import { accountDataKey } from '../../core/settings/store';

export interface DayUsage {
  /** Milliseconds spent on Reels pages while the tab was visible. */
  ms: number;
  /** Distinct reels opened. */
  reels: number;
  /** Extra minutes granted with "5 more minutes". */
  extraMinutes: number;
  /** Recent shortcodes, to count each reel once (bounded). */
  seen: string[];
}

export type UsageLog = Record<string, DayUsage>;

export const USAGE_DAYS = 14;
const SEEN_LIMIT = 300;

export function usageKey(account: string) {
  return accountDataKey(account, 'reelUsage');
}

/** Local calendar day, "2026-12-08". */
export function dayKey(time: number): string {
  const d = new Date(time);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function emptyDay(): DayUsage {
  return { ms: 0, reels: 0, extraMinutes: 0, seen: [] };
}

function normalizeDay(raw: unknown): DayUsage {
  const d = (raw ?? {}) as Partial<DayUsage>;
  return {
    ms: typeof d.ms === 'number' && d.ms >= 0 ? d.ms : 0,
    reels: typeof d.reels === 'number' && d.reels >= 0 ? d.reels : 0,
    extraMinutes: typeof d.extraMinutes === 'number' && d.extraMinutes >= 0 ? d.extraMinutes : 0,
    seen: Array.isArray(d.seen) ? d.seen.filter((s) => typeof s === 'string').slice(-SEEN_LIMIT) : [],
  };
}

export async function loadUsage(account: string): Promise<UsageLog> {
  const raw = await storage.getItem<Record<string, unknown>>(usageKey(account));
  const log: UsageLog = {};
  if (raw && typeof raw === 'object') for (const [day, value] of Object.entries(raw)) if (/^\d{4}-\d{2}-\d{2}$/.test(day)) log[day] = normalizeDay(value);
  return log;
}

export interface UsageDelta {
  ms?: number;
  reel?: string;
  extraMinutes?: number;
}

/** Apply a delta to one day and drop days older than USAGE_DAYS. */
export function withDelta(log: UsageLog, day: string, delta: UsageDelta): UsageLog {
  const current = log[day] ? normalizeDay(log[day]) : emptyDay();
  if (delta.ms) current.ms += Math.max(0, delta.ms);
  if (delta.extraMinutes) current.extraMinutes += Math.max(0, delta.extraMinutes);
  if (delta.reel && !current.seen.includes(delta.reel)) {
    current.seen = [...current.seen, delta.reel].slice(-SEEN_LIMIT);
    current.reels += 1;
  }
  const next: UsageLog = { ...log, [day]: current };
  const days = Object.keys(next).sort().reverse();
  for (const old of days.slice(USAGE_DAYS)) delete next[old];
  return next;
}

/** Read-modify-write; each tab adds only its own deltas, so tabs do not overwrite each other's time. */
export async function addUsage(account: string, day: string, delta: UsageDelta): Promise<DayUsage> {
  const next = withDelta(await loadUsage(account), day, delta);
  await storage.setItem(usageKey(account), next);
  return next[day]!;
}

export async function clearUsage(account: string): Promise<void> {
  await storage.removeItem(usageKey(account));
}

export interface LimitRule {
  /** Minutes per day on weekdays; 0 means no time limit. */
  weekdayMinutes: number;
  /** Minutes on Saturday and Sunday; -1 means the weekday limit. */
  weekendMinutes: number;
  /** Distinct reels per day; 0 means no count limit. */
  reels: number;
}

export function minutesFor(rule: LimitRule, time: number): number {
  const day = new Date(time).getDay();
  const weekend = day === 0 || day === 6;
  return weekend && rule.weekendMinutes >= 0 ? rule.weekendMinutes : rule.weekdayMinutes;
}

export type LimitState = { reached: false; remainingMs: number | null; remainingReels: number | null } | { reached: true; reason: 'time' | 'count' };

/** Whether today's usage has reached the rule. */
export function limitState(rule: LimitRule, usage: DayUsage, time: number): LimitState {
  const minutes = minutesFor(rule, time);
  const allowedMs = minutes > 0 ? (minutes + usage.extraMinutes) * 60_000 : null;
  if (allowedMs !== null && usage.ms >= allowedMs) return { reached: true, reason: 'time' };
  const allowedReels = rule.reels > 0 ? rule.reels + Math.round(usage.extraMinutes) : null;
  if (allowedReels !== null && usage.reels >= allowedReels) return { reached: true, reason: 'count' };
  return {
    reached: false,
    remainingMs: allowedMs === null ? null : allowedMs - usage.ms,
    remainingReels: allowedReels === null ? null : allowedReels - usage.reels,
  };
}
