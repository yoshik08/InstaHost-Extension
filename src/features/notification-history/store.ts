/**
 * Notification history (FEATURES.md: notif.history), stored under
 * accountDataKey(account, 'notificationHistory'): newest first, bounded,
 * never without a confirmed account. Only the visible text of each
 * notification is kept, with when it was first seen.
 */
import { storage } from 'wxt/utils/storage';
import { accountDataKey } from '../../core/settings/store';

export const NOTIFICATION_LIMIT = 500;
export const TEXT_MAX = 300;
const USERNAME = /^[a-z0-9._]{1,30}$/;

export interface NotificationRecord {
  text: string;
  /** The account the notification is about. */
  username: string;
  /** First seen. */
  at: number;
}

export function notificationsKey(account: string) {
  return accountDataKey(account, 'notificationHistory');
}

/** The text without its age ("2h", "3d", "1w"), so a notification seen again matches itself. */
export function stableText(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,!?:;])/g, '$1')
    .trim()
    .replace(/\s*\b\d{1,3}\s?(s|m|h|d|w|y|sec|min|mins|hr|hrs|hours?|days?|weeks?)\.?$/i, '')
    .trim()
    .slice(0, TEXT_MAX);
}

export function normalizeNotifications(value: unknown): NotificationRecord[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: NotificationRecord[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue;
    const { text, username, at } = raw as Record<string, unknown>;
    if (typeof text !== 'string' || typeof username !== 'string' || typeof at !== 'number') continue;
    const clean = stableText(text);
    if (!clean || !USERNAME.test(username) || seen.has(clean)) continue;
    seen.add(clean);
    out.push({ text: clean, username, at });
  }
  return out.sort((a, b) => b.at - a.at).slice(0, NOTIFICATION_LIMIT);
}

export async function loadNotifications(account: string): Promise<NotificationRecord[]> {
  return normalizeNotifications(await storage.getItem<unknown>(notificationsKey(account)));
}

/** Add what is new; already known notifications keep their first-seen time. */
export async function addNotifications(account: string, records: readonly NotificationRecord[]): Promise<number> {
  const current = await loadNotifications(account);
  const known = new Set(current.map((r) => r.text));
  const fresh = normalizeNotifications(records).filter((r) => !known.has(r.text));
  if (fresh.length === 0) return 0;
  await storage.setItem(notificationsKey(account), normalizeNotifications([...fresh, ...current]));
  return fresh.length;
}

export async function clearNotifications(account: string): Promise<void> {
  await storage.removeItem(notificationsKey(account));
}

/** Typo-light search: every word of the query appears in the text or username, ignoring case and accents. */
export function searchNotifications(records: readonly NotificationRecord[], query: string): NotificationRecord[] {
  const fold = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...records];
  return records.filter((r) => {
    const hay = fold(`${r.username} ${r.text}`);
    return words.every((word) => hay.includes(word));
  });
}
