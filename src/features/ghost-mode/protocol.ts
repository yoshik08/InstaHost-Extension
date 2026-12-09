/**
 * Events between ghost mode's two halves on an Instagram page: the shim in
 * the page's own world (shim.ts) and the feature in InstaHost's isolated
 * content script (index.ts). Details are JSON strings, which cross between
 * worlds unchanged in both browsers.
 *
 * Instagram's page can see and send these events too. That gives it no power
 * it lacks anyway: it controls its own page.
 */
import { GHOST_CATEGORIES, type GhostCategory } from '../../instagram/signals';

export type GhostConfig = Readonly<Record<GhostCategory, boolean>>;

export const GHOST_OFF: GhostConfig = { storySeen: false, dmRead: false, typing: false, recentSearch: false };

/** Isolated → page: the config to apply, or `null` while the account's settings are not known yet. */
export const CONFIG_EVENT = 'instahost:ghost-config';
/** Page → isolated: one signal was held back; detail is its category. */
export const BLOCKED_EVENT = 'instahost:ghost-blocked';
/** Isolated → page, answered synchronously by PONG_EVENT: is the shim installed in this page? */
export const PING_EVENT = 'instahost:ghost-ping';
export const PONG_EVENT = 'instahost:ghost-pong';

/**
 * Isolated → page, answered synchronously by RELEASED_EVENT: send one held-back
 * signal after all (stories.manual-seen, dm.manual-seen). Detail: JSON
 * `{ category, match }`; the newest held signal of that category whose address
 * or body contains `match` is sent as Instagram made it.
 */
export const RELEASE_EVENT = 'instahost:ghost-release';
/** Page → isolated: detail JSON `{ category, sent }`. */
export const RELEASED_EVENT = 'instahost:ghost-released';

export interface ReleaseRequest {
  category: GhostCategory;
  /** Text the held signal must contain, such as a story's media id or a chat's thread id. Empty: the newest. */
  match: string;
}

export function encodeRelease(request: ReleaseRequest): string {
  return JSON.stringify(request);
}

export function parseRelease(detail: unknown): ReleaseRequest | null {
  if (typeof detail !== 'string' || detail.length > 1000) return null;
  try {
    const value = JSON.parse(detail) as Record<string, unknown>;
    if (!value || !isGhostCategory(value.category) || typeof value.match !== 'string') return null;
    if (value.match.length > 200) return null;
    return { category: value.category, match: value.match };
  } catch {
    return null;
  }
}

export function encodeConfig(config: GhostConfig | null): string {
  return JSON.stringify(config);
}

/** A config, `null` (not known yet), or `undefined` when the detail is malformed and must be ignored. */
export function parseConfig(detail: unknown): GhostConfig | null | undefined {
  if (typeof detail !== 'string') return undefined;
  let value: unknown;
  try {
    value = JSON.parse(detail);
  } catch {
    return undefined;
  }
  if (value === null) return null;
  if (typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  if (!GHOST_CATEGORIES.every((c) => typeof record[c] === 'boolean')) return undefined;
  return { storySeen: record.storySeen === true, dmRead: record.dmRead === true, typing: record.typing === true, recentSearch: record.recentSearch === true };
}

export function isGhostCategory(value: unknown): value is GhostCategory {
  return typeof value === 'string' && (GHOST_CATEGORIES as readonly string[]).includes(value);
}

export function anyEnabled(config: GhostConfig): boolean {
  return GHOST_CATEGORIES.some((c) => config[c]);
}
