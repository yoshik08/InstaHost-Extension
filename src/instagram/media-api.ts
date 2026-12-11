/**
 * Instagram Web's own JSON endpoints, used on demand (a user's click) to find
 * the files behind a post, reel or profile picture. Instagram Web plays
 * videos from blob: URLs, so the page never holds a downloadable video file;
 * these endpoints are the same ones the page itself calls.
 *
 * Requests are same-origin GETs with the signed-in session's cookies, at most
 * one in flight per item, cached in a bounded map, and paused after a 429
 * (rate limited) answer. No credentials or tokens are read or stored.
 * Endpoint paths and field names are modeled, not captured from live
 * Instagram (TESTING.md, "Outstanding live checks").
 */
import { pageLookup, type PageLookup } from './page-cache-client';
import { MEDIA_API } from './selectors';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/**
 * A shortcode's numeric media id. Shortcodes are the id in URL-safe base64;
 * longer codes (private accounts' links) carry the id in their first 11
 * characters. Null for anything that is not a shortcode.
 */
export function shortcodeToPk(shortcode: string): string | null {
  const code = shortcode.length > 11 ? shortcode.slice(0, 11) : shortcode;
  if (!/^[A-Za-z0-9_-]+$/.test(code)) return null;
  let id = 0n;
  for (const char of code) id = id * 64n + BigInt(ALPHABET.indexOf(char));
  return id.toString();
}

export function pkToShortcode(pk: string): string {
  let id = BigInt(pk);
  let code = '';
  while (id > 0n) {
    code = ALPHABET[Number(id % 64n)] + code;
    id /= 64n;
  }
  return code || 'A';
}

export type MediaFileKind = 'image' | 'video' | 'audio';

export interface MediaFile {
  kind: MediaFileKind;
  url: string;
  width: number;
  height: number;
  /** File extension without the dot. */
  ext: string;
}

export interface MediaInfo {
  shortcode: string;
  /** Accounts mentioned (story mention stickers), lower-case usernames. */
  mentions: string[];
  /** Lower-case username of the owner, when the answer names one. */
  owner: string | null;
  /** One file per item, in carousel order. */
  files: MediaFile[];
  /** The audio-only track of a single video, from its DASH manifest, when it has one. */
  audio: MediaFile | null;
  /** Public numbers and time, when the answer carries them (profile grid overlays). */
  stats: { likes: number | null; comments: number | null; plays: number | null; takenAt: number | null };
  /** The song or original sound Instagram credits, when the answer names one. */
  music: MusicInfo | null;
}

export interface MusicInfo {
  /** 'music' for a licensed song, 'original' for a creator's own sound. */
  kind: 'music' | 'original';
  title: string;
  /** The artist, or the creator's username for an original sound. */
  artist: string | null;
}

const MUSIC_TEXT_MAX = 120;
/** Text from the answer, trimmed, without control characters, and bounded. */
function cleanText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const text = value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MUSIC_TEXT_MAX);
  return text || null;
}

/**
 * The credited music of a media item. Instagram's own answer names it (a
 * licensed song, or the creator's original sound); nothing is recognized from
 * the audio. Shapes modeled, not captured live.
 */
export function parseMusic(item: Record<string, unknown>): MusicInfo | null {
  const meta = item.clips_metadata as Record<string, unknown> | undefined;
  const assetOf = (holder: unknown) =>
    (holder as { music_info?: { music_asset_info?: Record<string, unknown> } } | undefined)?.music_info?.music_asset_info;
  const asset = assetOf(meta) ?? assetOf(item.music_metadata);
  const title = cleanText(asset?.title);
  if (title) return { kind: 'music', title, artist: cleanText(asset?.display_artist) };
  const original = (meta?.original_sound_info ?? undefined) as { original_audio_title?: unknown; ig_artist?: { username?: unknown } } | undefined;
  const originalTitle = cleanText(original?.original_audio_title);
  if (originalTitle) return { kind: 'original', title: originalTitle, artist: cleanText(original?.ig_artist?.username) };
  return null;
}

const numberOrNull = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null);

/** The audio-only file named in a DASH manifest (highest bandwidth), or null. */
export function audioFromManifest(manifest: unknown): MediaFile | null {
  if (typeof manifest !== 'string' || manifest.length > 200_000) return null;
  let best: { url: string; bandwidth: number } | null = null;
  const sets = manifest.match(/<AdaptationSet[^>]*>[\s\S]*?<\/AdaptationSet>/g) ?? [];
  for (const set of sets) {
    const open = /<AdaptationSet[^>]*>/.exec(set)?.[0] ?? '';
    if (!/contentType="audio"|mimeType="audio\//.test(open) && !/<Representation[^>]*mimeType="audio\//.test(set)) continue;
    for (const rep of set.match(/<Representation[\s\S]*?<\/Representation>/g) ?? []) {
      const base = /<BaseURL>([^<]+)<\/BaseURL>/.exec(rep)?.[1];
      if (!base) continue;
      const bandwidth = Number(/bandwidth="(\d+)"/.exec(rep)?.[1] ?? 0);
      const url = base.replace(/&amp;/g, '&').trim();
      if (!best || bandwidth > best.bandwidth) best = { url, bandwidth };
    }
  }
  return best ? { kind: 'audio', url: best.url, width: 0, height: 0, ext: 'm4a' } : null;
}

interface Candidate {
  url?: unknown;
  width?: unknown;
  height?: unknown;
}

function best(list: unknown): Candidate | null {
  if (!Array.isArray(list)) return null;
  let top: Candidate | null = null;
  let topArea = -1;
  for (const entry of list as Candidate[]) {
    if (!entry || typeof entry.url !== 'string') continue;
    const area = (Number(entry.width) || 0) * (Number(entry.height) || 0);
    if (area > topArea) {
      top = entry;
      topArea = area;
    }
  }
  return top;
}

export function extensionFor(url: string, kind: MediaFileKind): string {
  try {
    const parsed = new URL(url);
    // The CDN converts on the way out: `…/photo.heic?stp=dst-jpg_e35` sends a
    // JPEG (seen live, 2026-12-11), so the requested format wins over the path.
    const converted = /(?:^|[_,])dst-([a-z0-9]{2,6})(?:_|$)/i.exec(parsed.searchParams.get('stp') ?? '');
    const format = converted ? converted[1]!.toLowerCase() : '';
    // JPEG and its Ultra HDR form (`dst-jpegr`, still a JPEG file) save as .jpg; unknown tokens fall back to the path.
    if (/^jpe?g/.test(format)) return 'jpg';
    if (['webp', 'png', 'heic', 'avif', 'gif', 'mp4'].includes(format)) return format;
    const match = /\.([a-z0-9]{2,5})$/i.exec(parsed.pathname);
    if (match) return match[1]!.toLowerCase();
  } catch {
    // fall through
  }
  return kind === 'video' ? 'mp4' : 'jpg';
}

function fileFrom(item: Record<string, unknown>): MediaFile | null {
  const video = best(item.video_versions);
  if (video) {
    const url = video.url as string;
    return { kind: 'video', url, width: Number(video.width) || 0, height: Number(video.height) || 0, ext: extensionFor(url, 'video') };
  }
  const image = best((item.image_versions2 as { candidates?: unknown } | undefined)?.candidates);
  if (image) {
    const url = image.url as string;
    return { kind: 'image', url, width: Number(image.width) || 0, height: Number(image.height) || 0, ext: extensionFor(url, 'image') };
  }
  return null;
}

/** The largest version of each item in a media-info answer. */
export function parseMediaInfo(json: unknown, shortcode: string): MediaInfo | null {
  const item = (json as { items?: unknown[] } | null)?.items?.[0] as Record<string, unknown> | undefined;
  return parseMediaItem(item, shortcode);
}

/** One media item (a post, reel or story item) of any answer that lists them. */
export function parseMediaItem(item: Record<string, unknown> | undefined, shortcode: string): MediaInfo | null {
  if (!item || typeof item !== 'object') return null;
  const children = Array.isArray(item.carousel_media) ? (item.carousel_media as Record<string, unknown>[]) : [item];
  const files = children.map(fileFrom).filter((f): f is MediaFile => f !== null);
  if (files.length === 0) return null;
  const username = (item.user as { username?: unknown } | undefined)?.username;
  const mentions = (Array.isArray(item.reel_mentions) ? item.reel_mentions : [])
    .map((m) => (m as { user?: { username?: unknown } })?.user?.username)
    .filter((u): u is string => typeof u === 'string')
    .map((u) => u.toLowerCase());
  return {
    shortcode: typeof item.code === 'string' ? item.code : shortcode,
    mentions: [...new Set(mentions)],
    audio: children.length === 1 ? audioFromManifest(item.video_dash_manifest) : null,
    // An owner who hid like and view counts keeps them hidden here too.
    stats: {
      likes: item.like_and_view_counts_disabled === true ? null : numberOrNull(item.like_count),
      comments: item.comments_disabled === true ? null : numberOrNull(item.comment_count),
      plays: item.like_and_view_counts_disabled === true ? null : (numberOrNull(item.play_count) ?? numberOrNull(item.view_count)),
      takenAt: numberOrNull(item.taken_at),
    },
    owner: typeof username === 'string' ? username.toLowerCase() : null,
    music: parseMusic(item),
    files,
  };
}

/** The full-size profile picture in a web_profile_info answer. */
export function parseProfilePicture(json: unknown): MediaFile | null {
  const user = (json as { data?: { user?: Record<string, unknown> } } | null)?.data?.user;
  if (!user) return null;
  const hd = (user.hd_profile_pic_url_info as { url?: unknown; width?: unknown; height?: unknown } | undefined) ?? null;
  const url = typeof hd?.url === 'string' ? hd.url : typeof user.profile_pic_url_hd === 'string' ? user.profile_pic_url_hd : null;
  if (!url) return null;
  return { kind: 'image', url, width: Number(hd?.width) || 0, height: Number(hd?.height) || 0, ext: extensionFor(url, 'image') };
}

export interface ProfileInfo {
  /** Numeric account id, when the answer carries one. */
  id: string | null;
  username: string;
  fullName: string;
  biography: string;
  followers: number | null;
  following: number | null;
  posts: number | null;
  picture: MediaFile | null;
  /** Whether this account follows the signed-in viewer; null when the answer does not say. */
  followsViewer: boolean | null;
  /** The bio's links: the external URL and any further bio links, de-duplicated. */
  links: string[];
  /** Pronouns as Instagram lists them. */
  pronouns: string[];
  /** Whether the account is private; null when the answer does not say. */
  isPrivate: boolean | null;
  /**
   * The profile picture's file name, without the signed query: stable while
   * the picture is the same, different when it changes. Empty when unknown.
   */
  pictureId: string;
}

/** The file name of a CDN image URL (its last path segment), ignoring the signed query. */
export function pictureIdOf(url: unknown): string {
  if (typeof url !== 'string') return '';
  try {
    return new URL(url).pathname.split('/').pop() ?? '';
  } catch {
    return '';
  }
}

/** Name, bio, exact counts and picture from a web_profile_info answer. */
export function parseProfileInfo(json: unknown): ProfileInfo | null {
  const user = (json as { data?: { user?: Record<string, unknown> } } | null)?.data?.user;
  if (!user || typeof user.username !== 'string') return null;
  // REST answers give counts as edges; Instagram's GraphQL profiles give them as plain numbers.
  const count = (edge: unknown, plain?: unknown) => {
    if (typeof plain === 'number' && Number.isFinite(plain)) return plain;
    const value = (edge as { count?: unknown } | undefined)?.count;
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  };
  const rawId = user.id ?? user.pk;
  const id = typeof rawId === 'string' && /^\d+$/.test(rawId) ? rawId : typeof rawId === 'number' ? String(rawId) : null;
  return {
    id,
    username: user.username.toLowerCase(),
    fullName: typeof user.full_name === 'string' ? user.full_name : '',
    biography: typeof user.biography === 'string' ? user.biography : '',
    followers: count(user.edge_followed_by, user.follower_count),
    following: count(user.edge_follow, user.following_count),
    posts: count(user.edge_owner_to_timeline_media, user.media_count),
    picture: parseProfilePicture(json),
    followsViewer: typeof user.follows_viewer === 'boolean' ? user.follows_viewer : null,
    links: profileLinks(user),
    pronouns: Array.isArray(user.pronouns) ? user.pronouns.filter((p): p is string => typeof p === 'string') : [],
    isPrivate: typeof user.is_private === 'boolean' ? user.is_private : null,
    pictureId: pictureIdOf(user.profile_pic_url_hd ?? user.profile_pic_url),
  };
}

function profileLinks(user: Record<string, unknown>): string[] {
  const links: string[] = [];
  const add = (value: unknown) => {
    if (typeof value === 'string' && value.trim() && !links.includes(value.trim())) links.push(value.trim());
  };
  add(user.external_url);
  if (Array.isArray(user.bio_links)) for (const link of user.bio_links) add((link as { url?: unknown } | null)?.url);
  return links;
}

/**
 * `unavailable`: Instagram did not answer this endpoint at all (a web page
 * instead of data, or a 429 with no body), as its old REST endpoints do for
 * web sessions since late 2026. Unlike `not-found`, it says nothing about
 * whether the post or profile exists.
 */
export type ApiErrorCode = 'rate-limited' | 'not-found' | 'unavailable' | 'not-signed-in' | 'network' | 'unexpected';

export class MediaApiError extends Error {
  constructor(readonly code: ApiErrorCode) {
    super(code);
  }
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface MediaApiOptions {
  fetch: FetchLike;
  now?: () => number;
  /** Cached answers kept, at most. */
  cacheSize?: number;
  /** How long a cached answer is used, ms. Signed file URLs expire after some hours. */
  cacheMs?: number;
  /** Pause after a 429 answer, ms; doubles on each further 429. */
  backoffMs?: number;
  /**
   * What Instagram already loaded on this page (src/instagram/page-cache.ts),
   * asked before any request. Defaults to this page's cache in a page; pass
   * null to always request.
   */
  lookup?: PageLookup | null;
}

/**
 * The fetch to use from a content script: Firefox's `content.fetch` sends
 * the request as the page would; elsewhere the global fetch already does.
 */
export function pageFetch(): FetchLike {
  const content = (globalThis as { content?: { fetch?: FetchLike } }).content;
  const chosen = content?.fetch ?? globalThis.fetch;
  return chosen.bind(content?.fetch ? content : globalThis) as FetchLike;
}

export class MediaApi {
  readonly #fetch: FetchLike;
  readonly #now: () => number;
  readonly #cacheSize: number;
  readonly #cacheMs: number;
  readonly #baseBackoff: number;
  readonly #cache = new Map<string, { at: number; value: unknown }>();
  readonly #inflight = new Map<string, Promise<unknown>>();
  #pausedUntil = 0;
  #backoff: number;
  readonly #lookup: PageLookup | null;

  constructor(options: MediaApiOptions) {
    this.#lookup = options.lookup !== undefined ? options.lookup : typeof document !== 'undefined' ? pageLookup(document) : null;
    this.#fetch = options.fetch;
    this.#now = options.now ?? Date.now;
    this.#cacheSize = options.cacheSize ?? 50;
    this.#cacheMs = options.cacheMs ?? 10 * 60_000;
    this.#baseBackoff = options.backoffMs ?? 30_000;
    this.#backoff = this.#baseBackoff;
  }

  /** Requests made since creation; for tests and diagnostics. */
  requests = 0;

  /** Whether a 429 answer is still pausing requests. */
  get rateLimited(): boolean {
    return this.#now() < this.#pausedUntil;
  }

  /** Answers taken from the page's own data, without a request; for tests and diagnostics. */
  fromPage = 0;

  /** A media item Instagram already loaded on this page, parsed; null when it is not there. */
  #pageMedia(key: { code?: string; pk?: string }, shortcode: string): MediaInfo | null {
    const item = this.#lookup?.media(key) ?? null;
    const info = item ? parseMediaItem(item, shortcode) : null;
    if (info) this.fromPage++;
    return info;
  }

  async mediaInfo(shortcode: string): Promise<MediaInfo> {
    const pk = shortcodeToPk(shortcode);
    if (!pk) throw new MediaApiError('not-found');
    const cached = this.#pageMedia({ code: shortcode, pk }, shortcode);
    if (cached) return cached;
    const json = await this.#get(`media:${pk}`, MEDIA_API.mediaInfo(pk));
    const info = parseMediaInfo(json, shortcode);
    if (!info) throw new MediaApiError('unexpected');
    return info;
  }

  /** The files of a media id, such as a story item's id from its URL. */
  async mediaInfoByPk(pk: string, shortcode = pkToShortcode(pk)): Promise<MediaInfo> {
    if (!/^\d{1,25}$/.test(pk)) throw new MediaApiError('not-found');
    const cached = this.#pageMedia({ pk }, shortcode);
    if (cached) return cached;
    const json = await this.#get(`media:${pk}`, MEDIA_API.mediaInfo(pk));
    const info = parseMediaInfo(json, shortcode);
    if (!info) throw new MediaApiError('unexpected');
    return info;
  }

  /** A profile Instagram already loaded on this page, in web_profile_info's shape; null when it is not there. */
  #pageProfile(username: string): unknown {
    const user = this.#lookup?.user(username) ?? null;
    if (!user) return null;
    this.fromPage++;
    return { data: { user } };
  }

  async profilePicture(username: string): Promise<MediaFile> {
    const json = this.#pageProfile(username) ?? (await this.#get(`profile:${username}`, MEDIA_API.profileInfo(username)));
    const file = parseProfilePicture(json);
    if (!file) throw new MediaApiError('unexpected');
    return file;
  }

  async profileInfo(username: string): Promise<ProfileInfo> {
    const json = this.#pageProfile(username) ?? (await this.#get(`profile:${username}`, MEDIA_API.profileInfo(username)));
    const info = parseProfileInfo(json);
    if (!info) throw new MediaApiError('unexpected');
    return info;
  }

  async #get(key: string, path: string): Promise<unknown> {
    const cached = this.#cache.get(key);
    if (cached && this.#now() - cached.at < this.#cacheMs) return cached.value;
    const pending = this.#inflight.get(key);
    if (pending) return pending;
    if (this.rateLimited) throw new MediaApiError('rate-limited');
    const request = this.#request(path).then(
      (value) => {
        this.#inflight.delete(key);
        this.#cache.delete(key);
        this.#cache.set(key, { at: this.#now(), value });
        while (this.#cache.size > this.#cacheSize) this.#cache.delete(this.#cache.keys().next().value!);
        return value;
      },
      (error: unknown) => {
        this.#inflight.delete(key);
        throw error;
      },
    );
    this.#inflight.set(key, request);
    return request;
  }

  async #request(path: string): Promise<unknown> {
    this.requests++;
    let response: Response;
    try {
      response = await this.#fetch(path, {
        credentials: 'include',
        headers: { 'X-IG-App-ID': MEDIA_API.appId, 'X-Requested-With': 'XMLHttpRequest' },
      });
    } catch {
      throw new MediaApiError('network');
    }
    const isData = /json|javascript/i.test(response.headers.get('content-type') ?? '');
    // A web page instead of data: the endpoint is gone for this session, not the item.
    if (response.status === 404 && !isData) throw new MediaApiError('unavailable');
    if (response.status === 429) {
      this.#pausedUntil = this.#now() + this.#backoff;
      this.#backoff = Math.min(this.#backoff * 2, 15 * 60_000);
      throw new MediaApiError('rate-limited');
    }
    if (response.status === 401 || response.status === 403) throw new MediaApiError('not-signed-in');
    if (response.status === 404) throw new MediaApiError('not-found');
    if (!response.ok) throw new MediaApiError('unexpected');
    this.#backoff = this.#baseBackoff;
    try {
      return await response.json();
    } catch {
      throw new MediaApiError('unexpected');
    }
  }
}
