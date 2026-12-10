/**
 * Quick access (dashboard and popup): favorite features and recently changed
 * settings. Interface preferences of this browser, not part of any settings
 * profile, so they are kept outside profiles and backups.
 */
import { storage } from 'wxt/utils/storage';
import { FEATURES_BY_ID, SETTINGS_BY_ID } from '../../features/catalog';

export const RECENT_LIMIT = 8;

export interface RecentChange {
  id: string;
  at: number;
}

export const favoritesItem = storage.defineItem<string[]>('local:quick:favorites', { fallback: [] });
export const recentItem = storage.defineItem<RecentChange[]>('local:quick:recent', { fallback: [] });
/**
 * First-run welcome: 'pending' from a fresh install (set by the background)
 * until the person picks a starting point or skips it. Updates never set it.
 */
export const welcomeItem = storage.defineItem<'pending' | 'done' | null>('local:quick:welcome', { fallback: null });

export function normalizeFavorites(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((id): id is string => typeof id === 'string' && FEATURES_BY_ID.has(id)))];
}

export function normalizeRecent(raw: unknown): RecentChange[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((r): r is RecentChange => !!r && typeof r.id === 'string' && typeof r.at === 'number' && SETTINGS_BY_ID.has(r.id))
    .slice(0, RECENT_LIMIT);
}

export async function toggleFavorite(featureId: string): Promise<string[]> {
  const current = normalizeFavorites(await favoritesItem.getValue());
  const next = current.includes(featureId) ? current.filter((id) => id !== featureId) : [...current, featureId];
  await favoritesItem.setValue(next);
  return next;
}

/** Newest first, one entry per setting. */
export function withRecent(list: readonly RecentChange[], id: string, at: number): RecentChange[] {
  return [{ id, at }, ...list.filter((r) => r.id !== id)].slice(0, RECENT_LIMIT);
}

export async function recordChange(id: string, at = Date.now()): Promise<void> {
  if (!SETTINGS_BY_ID.has(id)) return;
  await recentItem.setValue(withRecent(normalizeRecent(await recentItem.getValue()), id, at));
}
