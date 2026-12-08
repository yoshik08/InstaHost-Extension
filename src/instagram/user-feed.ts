/**
 * A profile's posts, newest first, read page by page from Instagram Web's
 * user feed endpoint for "Download all posts" (Profile tools). Same pacing
 * and rate-limit handling as the follower lists (friendships.ts). Endpoint
 * and fields are modeled, not captured.
 */
import { PAGE_DELAY_MS, RATE_LIMIT_PAUSES, ScanError } from './friendships';
import { parseMediaItem, type FetchLike, type MediaInfo } from './media-api';
import { MEDIA_API } from './selectors';

export const FEED_PAGE_SIZE = 12;
/** "All posts" stops here. */
export const MAX_POSTS = 500;

export function parseFeedPage(json: unknown): { posts: MediaInfo[]; next: string | null } {
  const body = (json ?? {}) as { items?: unknown; next_max_id?: unknown; more_available?: unknown };
  const posts: MediaInfo[] = [];
  for (const raw of Array.isArray(body.items) ? body.items : []) {
    const item = raw as Record<string, unknown>;
    const code = typeof item.code === 'string' ? item.code : null;
    if (!code) continue;
    const info = parseMediaItem(item, code);
    if (info) posts.push(info);
  }
  const next = body.more_available === false ? null : body.next_max_id;
  return { posts, next: typeof next === 'string' || typeof next === 'number' ? String(next) : null };
}

export interface FeedScanOptions {
  fetch: FetchLike;
  userId: string;
  limit: number;
  /** The profile's own posts (default) or the posts it is tagged in. */
  source?: 'posts' | 'tagged';
  signal: AbortSignal;
  sleep(ms: number, signal: AbortSignal): Promise<void>;
  onProgress?(count: number): void;
  random?: () => number;
}

export async function scanUserFeed(options: FeedScanOptions): Promise<MediaInfo[]> {
  const { signal } = options;
  const limit = Math.min(options.limit, MAX_POSTS);
  const random = options.random ?? Math.random;
  const posts: MediaInfo[] = [];
  const wait = async (ms: number) => {
    try {
      await options.sleep(ms, signal);
    } catch {
      throw new ScanError('cancelled');
    }
  };
  let next: string | null = null;
  let pauses = 0;
  for (let page = 0; posts.length < limit; page++) {
    if (signal.aborted) throw new ScanError('cancelled');
    if (page > 0) await wait(PAGE_DELAY_MS + Math.round(random() * 1000));
    let response: Response;
    try {
      const path = options.source === 'tagged' ? MEDIA_API.userTags(options.userId, FEED_PAGE_SIZE, next) : MEDIA_API.userFeed(options.userId, FEED_PAGE_SIZE, next);
      response = await options.fetch(path, {
        credentials: 'include',
        headers: { 'X-IG-App-ID': MEDIA_API.appId, 'X-Requested-With': 'XMLHttpRequest' },
        signal,
      });
    } catch {
      throw new ScanError(signal.aborted ? 'cancelled' : 'network');
    }
    if (response.status === 429) {
      const pause = RATE_LIMIT_PAUSES[pauses++];
      if (pause === undefined) throw new ScanError('rate-limited');
      await wait(pause);
      page--;
      continue;
    }
    if (response.status === 401 || response.status === 403) throw new ScanError('not-signed-in');
    if (!response.ok) throw new ScanError('unexpected');
    let json: unknown;
    try {
      json = await response.json();
    } catch {
      throw new ScanError('unexpected');
    }
    const parsed = parseFeedPage(json);
    posts.push(...parsed.posts);
    options.onProgress?.(Math.min(posts.length, limit));
    if (!parsed.next || parsed.posts.length === 0) break;
    next = parsed.next;
  }
  return posts.slice(0, limit);
}
