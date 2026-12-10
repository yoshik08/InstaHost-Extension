/**
 * The media and profiles Instagram itself has loaded on this page, for
 * Downloads, Story tools, Profile tools and the reel's date and song.
 *
 * Seen live on 2026-12-09: Instagram Web no longer answers its old REST
 * endpoints (`/api/v1/media/<id>/info/`, `/api/v1/users/web_profile_info/`)
 * for signed-in web sessions (404, or 429 with no body). It loads posts,
 * reels, stories and profiles through its own GraphQL requests, whose items
 * have the same shape the REST answers had (`code`, `pk`, `image_versions2`,
 * `video_versions`, `carousel_media`, `user`, `clips_metadata`,
 * `video_dash_manifest`).
 *
 * This runs in the page's own world (src/entrypoints/ghost.content.ts),
 * watches the answers to Instagram's GraphQL requests, and keeps a compact,
 * bounded copy of each media item and each profile it sees. InstaHost's
 * isolated world asks for one with a synchronous DOM event, like Ghost mode's
 * ping. Nothing is requested and nothing is sent anywhere: InstaHost reads
 * only what Instagram already loaded for this page, and the copy lives as
 * long as the page.
 *
 * No extension APIs here: this file runs in the page's world.
 */

export const CACHE_REQUEST = 'instahost:page-cache-request';
export const CACHE_ANSWER = 'instahost:page-cache-answer';

/** Media items and profiles kept, at most; the oldest are dropped first. */
export const MEDIA_LIMIT = 600;
export const USER_LIMIT = 200;
/** Answers larger than this are not read (Instagram's feed pages are about 250 KB). */
const MAX_TEXT = 6 * 1024 * 1024;
/** How deep into an answer the search for items goes. */
const MAX_DEPTH = 24;
/** A DASH manifest larger than this is not kept (the audio button reads small ones). */
const MAX_MANIFEST = 200_000;

const INSTALLED = Symbol.for('instahost.page-cache');

export type CacheRequest = { kind: 'media'; code?: string; pk?: string } | { kind: 'user'; username: string };

export function parseCacheRequest(detail: unknown): CacheRequest | null {
  if (typeof detail !== 'string' || detail.length > 300) return null;
  try {
    const value = JSON.parse(detail) as Record<string, unknown>;
    if (value?.kind === 'media') {
      const code = typeof value.code === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(value.code) ? value.code : undefined;
      const pk = typeof value.pk === 'string' && /^\d{1,25}$/.test(value.pk) ? value.pk : undefined;
      return code || pk ? { kind: 'media', code, pk } : null;
    }
    if (value?.kind === 'user' && typeof value.username === 'string' && /^[a-z0-9._]{1,30}$/.test(value.username)) {
      return { kind: 'user', username: value.username };
    }
  } catch {
    // malformed
  }
  return null;
}

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The fields of a media item InstaHost reads, and nothing else (captions and comments are left out). */
export function compactMedia(item: Json, depth = 0): Json {
  const out: Json = {};
  for (const key of ['code', 'pk', 'id', 'taken_at', 'media_type', 'product_type', 'like_count', 'comment_count', 'play_count', 'view_count', 'like_and_view_counts_disabled', 'comments_disabled']) {
    if (item[key] !== undefined && (typeof item[key] !== 'object' || item[key] === null)) out[key] = item[key];
  }
  const user = isObject(item.user) ? item.user : isObject(item.owner) ? item.owner : null;
  if (user) out.user = { username: user.username, pk: user.pk ?? user.id, id: user.id ?? user.pk };
  const candidates = (item.image_versions2 as { candidates?: unknown } | undefined)?.candidates;
  if (Array.isArray(candidates)) out.image_versions2 = { candidates: candidates.filter(isObject).slice(0, 4).map((c) => ({ url: c.url, width: c.width, height: c.height })) };
  if (Array.isArray(item.video_versions)) out.video_versions = item.video_versions.filter(isObject).slice(0, 3).map((v) => ({ url: v.url, width: v.width, height: v.height, type: v.type }));
  if (depth === 0 && Array.isArray(item.carousel_media)) out.carousel_media = item.carousel_media.filter(isObject).slice(0, 20).map((child) => compactMedia(child, 1));
  if (typeof item.video_dash_manifest === 'string' && item.video_dash_manifest.length <= MAX_MANIFEST) out.video_dash_manifest = item.video_dash_manifest;
  const meta = isObject(item.clips_metadata) ? item.clips_metadata : null;
  if (meta) {
    const asset = (meta.music_info as { music_asset_info?: Json } | undefined)?.music_asset_info;
    const original = isObject(meta.original_sound_info) ? meta.original_sound_info : null;
    out.clips_metadata = {
      ...(asset ? { music_info: { music_asset_info: { title: asset.title, display_artist: asset.display_artist } } } : {}),
      ...(original ? { original_sound_info: { original_audio_title: original.original_audio_title, ig_artist: { username: (original.ig_artist as Json | undefined)?.username } } } : {}),
    };
  }
  if (Array.isArray(item.reel_mentions)) {
    out.reel_mentions = item.reel_mentions.filter(isObject).slice(0, 30).map((m) => ({ user: { username: (m.user as Json | undefined)?.username } }));
  }
  return out;
}

/** The fields of a profile InstaHost reads. */
export function compactUser(user: Json): Json {
  const out: Json = {};
  for (const key of ['username', 'pk', 'id', 'full_name', 'biography', 'is_private', 'follower_count', 'following_count', 'media_count', 'external_url', 'profile_pic_url', 'profile_pic_url_hd', 'follows_viewer']) {
    if (user[key] !== undefined && (typeof user[key] !== 'object' || user[key] === null)) out[key] = user[key];
  }
  if (isObject(user.hd_profile_pic_url_info)) out.hd_profile_pic_url_info = { url: user.hd_profile_pic_url_info.url, width: user.hd_profile_pic_url_info.width, height: user.hd_profile_pic_url_info.height };
  for (const edge of ['edge_followed_by', 'edge_follow', 'edge_owner_to_timeline_media']) {
    const count = (user[edge] as { count?: unknown } | undefined)?.count;
    if (typeof count === 'number') out[edge] = { count };
  }
  if (Array.isArray(user.bio_links)) out.bio_links = user.bio_links.filter(isObject).slice(0, 10).map((l) => ({ url: l.url }));
  if (Array.isArray(user.pronouns)) out.pronouns = user.pronouns.filter((p) => typeof p === 'string').slice(0, 5);
  const friendship = isObject(user.friendship_status) ? user.friendship_status : null;
  if (friendship && typeof friendship.followed_by === 'boolean' && out.follows_viewer === undefined) out.follows_viewer = friendship.followed_by;
  return out;
}

const isMedia = (o: Json) =>
  typeof o.code === 'string' && (isObject(o.image_versions2) || Array.isArray(o.video_versions) || Array.isArray(o.carousel_media));
/** A full profile, not the few fields Instagram attaches to every post's author. */
const isProfile = (o: Json) => typeof o.username === 'string' && (typeof o.biography === 'string' || typeof o.follower_count === 'number' || isObject(o.edge_followed_by));
/** A story item: no code, but a numeric id and its files. */
const isStoryItem = (o: Json) => o.code === undefined && typeof o.pk === 'string' && /^\d+$/.test(o.pk) && (isObject(o.image_versions2) || Array.isArray(o.video_versions));

export class PageCache {
  readonly media = new Map<string, Json>();
  readonly users = new Map<string, Json>();

  /** Every media item and profile in one parsed answer. */
  collect(value: unknown, depth = 0): void {
    if (depth > MAX_DEPTH || value === null || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      for (const entry of value) this.collect(entry, depth + 1);
      return;
    }
    const object = value as Json;
    if (isMedia(object) || isStoryItem(object)) {
      this.putMedia(compactMedia(object));
      // A carousel's children are reached through it; their own keys are not needed.
      for (const key of Object.keys(object)) if (key !== 'carousel_media') this.collect(object[key], depth + 1);
      return;
    }
    if (isProfile(object)) this.putUser(compactUser(object));
    for (const key of Object.keys(object)) this.collect(object[key], depth + 1);
  }

  /** Read one answer's text: Instagram may send several JSON documents, one per line. */
  collectText(text: string): void {
    if (text.length > MAX_TEXT) return;
    if (!text.includes('image_versions2') && !text.includes('"biography"') && !text.includes('follower_count')) return;
    for (const line of text.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('{')) continue;
      try {
        this.collect(JSON.parse(trimmed));
      } catch {
        // not JSON: ignore
      }
    }
  }

  putMedia(item: Json): void {
    const keys: string[] = [];
    if (typeof item.code === 'string') keys.push(`code:${item.code}`);
    const pk = typeof item.pk === 'string' ? item.pk : typeof item.id === 'string' ? item.id.split('_')[0] : null;
    if (pk && /^\d+$/.test(pk)) keys.push(`pk:${pk}`);
    for (const key of keys) {
      this.media.delete(key);
      this.media.set(key, item);
    }
    while (this.media.size > MEDIA_LIMIT * 2) this.media.delete(this.media.keys().next().value!);
  }

  putUser(user: Json): void {
    const name = typeof user.username === 'string' ? user.username.toLowerCase() : null;
    if (!name) return;
    // Merge: one answer may carry the bio, another the counts.
    const merged = { ...(this.users.get(name) ?? {}), ...user };
    this.users.delete(name);
    this.users.set(name, merged);
    while (this.users.size > USER_LIMIT) this.users.delete(this.users.keys().next().value!);
  }

  answer(request: CacheRequest): Json | null {
    if (request.kind === 'user') return this.users.get(request.username) ?? null;
    return (request.code ? this.media.get(`code:${request.code}`) : undefined) ?? (request.pk ? this.media.get(`pk:${request.pk}`) : undefined) ?? null;
  }
}

/** Answers Instagram's own data requests are read from. */
function isDataUrl(url: string, base: string): boolean {
  try {
    const parsed = new URL(url, base);
    if (parsed.hostname !== 'www.instagram.com' && parsed.hostname !== 'instagram.com') return false;
    return /^\/(graphql\/query|api\/graphql|api\/v1\/)/.test(parsed.pathname);
  } catch {
    return false;
  }
}

type CacheWindow = Window & typeof globalThis;

export function installPageCache(win: CacheWindow): PageCache {
  const host = win as CacheWindow & { [INSTALLED]?: PageCache };
  if (host[INSTALLED]) return host[INSTALLED]!;
  const cache = new PageCache();
  const doc = win.document;
  const safe = (fn: () => void) => {
    try {
      fn();
    } catch {
      // Never let InstaHost's code break Instagram's.
    }
  };

  /* XMLHttpRequest: Instagram's GraphQL requests (seen live). */
  const Xhr = win.XMLHttpRequest;
  if (typeof Xhr === 'function') {
    const proto = Xhr.prototype;
    const { open, send } = proto;
    const urls = new WeakMap<XMLHttpRequest, string>();
    proto.open = function (this: XMLHttpRequest, ...args: unknown[]) {
      safe(() => urls.set(this, String(args[1])));
      return Reflect.apply(open, this, args);
    } as typeof proto.open;
    proto.send = function (this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null) {
      safe(() => {
        const url = urls.get(this);
        if (!url || !isDataUrl(url, win.location.href)) return;
        this.addEventListener('load', () =>
          safe(() => {
            if (this.responseType !== '' && this.responseType !== 'text') return;
            if (this.status < 200 || this.status >= 300) return;
            cache.collectText(this.responseText);
          }),
        );
      });
      return Reflect.apply(send, this, [body]);
    };
  }

  /* fetch: read a copy of data answers, never delaying Instagram's own. */
  const originalFetch = win.fetch;
  if (typeof originalFetch === 'function') {
    win.fetch = function fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
      const pending = Reflect.apply(originalFetch, win, [input, init]) as Promise<Response>;
      safe(() => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (!isDataUrl(url, win.location.href)) return;
        void pending.then((response) => {
          if (!response.ok) return;
          response.clone().text().then((text) => safe(() => cache.collectText(text)), () => undefined);
        }, () => undefined);
      });
      return pending;
    };
  }

  /* The first items of a page may come embedded in its HTML as JSON script blocks: read them once. */
  const readEmbedded = () =>
    safe(() => {
      for (const script of Array.from(doc.querySelectorAll('script[type="application/json"]'))) {
        const text = script.textContent ?? '';
        // One document per block: join its lines so collectText reads it as one.
        if (text.includes('image_versions2') || text.includes('"biography"')) cache.collectText(text.replace(/\n/g, ' '));
      }
    });
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', readEmbedded, { once: true });
  else readEmbedded();

  doc.addEventListener(CACHE_REQUEST, (event) => {
    let answer: Json | null = null;
    safe(() => {
      const request = parseCacheRequest((event as CustomEvent).detail);
      if (request) answer = cache.answer(request);
    });
    safe(() => doc.dispatchEvent(new win.CustomEvent(CACHE_ANSWER, { detail: JSON.stringify(answer) })));
  });

  Object.defineProperty(host, INSTALLED, { value: cache });
  return cache;
}
