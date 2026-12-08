/**
 * Numbers on the post grid (FEATURES.md: profile.tools, profile.grid-overlays).
 * On a profile page, each post in the grid gets a small overlay with its
 * likes (plays for reels), comments and date. The numbers come from the
 * profile's user feed, 12 posts per request, fetched only while grid posts
 * without numbers are on the page, PAGE_DELAY_MS apart, at most MAX_PAGES per
 * profile visit. Counts the owner hid are not shown.
 */
import type { Scope } from '../../core/scope';
import { PAGE_DELAY_MS } from '../../instagram/friendships';
import type { FetchLike, MediaApi, MediaInfo } from '../../instagram/media-api';
import { MEDIA_API } from '../../instagram/selectors';
import { parseFeedPage, FEED_PAGE_SIZE } from '../../instagram/user-feed';
import { parseInstagramUrl } from '../../instagram/urls';

export const GRID_STAT = 'grid-stat';
const STAT_SELECTOR = `[data-instahost-control="${GRID_STAT}"]`;
export const GRID_ANCHOR_ATTR = 'data-instahost-grid';
export const MAX_PAGES = 10;
const GRID_LINKS = 'main a[href*="/p/"], main a[href*="/reel/"]';

export const GRID_STYLES = `
[${GRID_ANCHOR_ATTR}] { position: relative; }
${STAT_SELECTOR} {
  position: absolute;
  left: 6px;
  bottom: 6px;
  z-index: 1;
  display: flex;
  flex-wrap: wrap;
  gap: 2px 8px;
  max-width: calc(100% - 12px);
  padding: 3px 7px;
  border-radius: 8px;
  background: rgba(0, 0, 0, 0.72);
  color: #fff;
  font: 600 12px/16px system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  font-variant-numeric: tabular-nums;
  pointer-events: none;
}
${STAT_SELECTOR} .ih-date { font-weight: 400; opacity: 0.85; }
`;

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const dateFormat = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', year: 'numeric' });

/** Short visible parts and the full sentence read by screen readers. */
export function statText(stats: MediaInfo['stats'], isReel: boolean): { parts: string[]; date: string | null; spoken: string } {
  const parts: string[] = [];
  const spoken: string[] = [];
  const views = isReel ? stats.plays : null;
  if (views !== null) {
    parts.push(`▶ ${compact.format(views)}`);
    spoken.push(`${views.toLocaleString('en-US')} plays`);
  } else if (stats.likes !== null) {
    parts.push(`♥ ${compact.format(stats.likes)}`);
    spoken.push(`${stats.likes.toLocaleString('en-US')} likes`);
  }
  if (stats.comments !== null) {
    parts.push(`💬 ${compact.format(stats.comments)}`);
    spoken.push(`${stats.comments.toLocaleString('en-US')} comments`);
  }
  const date = stats.takenAt !== null ? dateFormat.format(new Date(stats.takenAt * 1000)) : null;
  if (date) spoken.push(`posted ${date}`);
  return { parts, date, spoken: spoken.join(', ') };
}

export class GridStats {
  readonly #doc: Document;
  readonly #scope: Scope;
  readonly #api: MediaApi;
  readonly #fetch: FetchLike;
  #username: string | null = null;
  #userId: string | null = null;
  #next: string | null = null;
  #done = false;
  #pages = 0;
  #loading = false;
  #stats = new Map<string, MediaInfo['stats']>();

  constructor(doc: Document, scope: Scope, api: MediaApi, fetch: FetchLike) {
    this.#doc = doc;
    this.#scope = scope;
    this.#api = api;
    this.#fetch = fetch;
    scope.add(() => this.clear());
  }

  /** Requests made, for tests and diagnostics. */
  pagesLoaded = 0;

  /** Called on navigation: a new profile (or none) starts over. */
  setProfile(username: string | null): void {
    if (username === this.#username) return;
    this.clear();
    this.#username = username;
    this.#userId = null;
    this.#next = null;
    this.#done = false;
    this.#pages = 0;
    this.#stats = new Map();
  }

  clear(): void {
    for (const stat of Array.from(this.#doc.querySelectorAll(STAT_SELECTOR))) stat.remove();
    for (const anchor of Array.from(this.#doc.querySelectorAll(`[${GRID_ANCHOR_ATTR}]`))) anchor.removeAttribute(GRID_ANCHOR_ATTR);
  }

  /** Label the grid posts we have numbers for; load another page if some have none. */
  refresh(): void {
    if (!this.#username) return;
    let missing = false;
    for (const anchor of Array.from(this.#doc.querySelectorAll<HTMLAnchorElement>(GRID_LINKS))) {
      if (anchor.closest('header, [data-instahost], [role="dialog"]')) continue;
      const ref = parseInstagramUrl(anchor.getAttribute('href') ?? '');
      if (!ref) continue;
      const stats = this.#stats.get(ref.shortcode);
      if (!stats) {
        missing = true;
        continue;
      }
      if (anchor.querySelector(STAT_SELECTOR)) continue;
      const text = statText(stats, ref.kind === 'reel');
      if (text.parts.length === 0 && !text.date) continue;
      anchor.setAttribute(GRID_ANCHOR_ATTR, '');
      const stat = this.#doc.createElement('span');
      stat.setAttribute('data-instahost', '');
      stat.setAttribute('data-instahost-control', GRID_STAT);
      const visible = this.#doc.createElement('span');
      visible.setAttribute('aria-hidden', 'true');
      visible.textContent = text.parts.join('  ');
      stat.append(visible);
      if (text.date) {
        const date = this.#doc.createElement('span');
        date.className = 'ih-date';
        date.setAttribute('aria-hidden', 'true');
        date.textContent = text.date;
        stat.append(date);
      }
      const spoken = this.#doc.createElement('span');
      spoken.className = 'ih-sr-only';
      spoken.textContent = `, ${text.spoken}`;
      stat.append(spoken);
      anchor.append(stat);
    }
    if (missing) this.#loadMore();
  }

  #loadMore(): void {
    if (this.#loading || this.#done || this.#pages >= MAX_PAGES || !this.#username) return;
    this.#loading = true;
    const username = this.#username;
    const delay = this.#pages === 0 ? 0 : PAGE_DELAY_MS;
    this.#scope.timeout(() => void this.#load(username), delay);
  }

  async #load(username: string): Promise<void> {
    try {
      if (!this.#userId) this.#userId = (await this.#api.profileInfo(username)).id;
      if (!this.#userId || this.#scope.disposed || username !== this.#username) return;
      const response = await this.#fetch(MEDIA_API.userFeed(this.#userId, FEED_PAGE_SIZE, this.#next), {
        credentials: 'include',
        headers: { 'X-IG-App-ID': MEDIA_API.appId, 'X-Requested-With': 'XMLHttpRequest' },
      });
      this.pagesLoaded++;
      this.#pages++;
      if (!response.ok) {
        // Including 429: stop for this profile visit rather than retry.
        this.#done = true;
        return;
      }
      const page = parseFeedPage(await response.json());
      if (this.#scope.disposed || username !== this.#username) return;
      for (const post of page.posts) this.#stats.set(post.shortcode, post.stats);
      this.#next = page.next;
      if (!page.next || page.posts.length === 0) this.#done = true;
    } catch {
      this.#done = true;
    } finally {
      this.#loading = false;
    }
    if (!this.#scope.disposed && username === this.#username) this.refresh();
  }
}
