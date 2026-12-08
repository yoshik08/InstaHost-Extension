/**
 * Pure parsing and canonicalization of Instagram media permalinks.
 * No DOM access, so it is shared by the content script, popup and dashboard.
 */

import { RESERVED_ROOT_PATHS } from './selectors';

export type MediaKind = 'p' | 'reel' | 'tv';

export interface MediaRef {
  kind: MediaKind;
  shortcode: string;
}

const INSTAGRAM_HOSTS = new Set([
  'instagram.com',
  'www.instagram.com',
  'm.instagram.com',
  'instagr.am',
  'www.instagr.am',
]);

const KIND_SEGMENTS: Readonly<Record<string, MediaKind>> = {
  p: 'p',
  reel: 'reel',
  reels: 'reel',
  tv: 'tv',
};

/** Path segments that can follow a kind segment but are not shortcodes. */
const NON_SHORTCODES = new Set(['audio', 'explore', 'create', 'tagged', 'saved']);

const SHORTCODE = /^[A-Za-z0-9_-]{1,64}$/;
const USERNAME = /^[A-Za-z0-9._]{1,30}$/;

function refFrom(kindSegment: string | undefined, code: string | undefined): MediaRef | null {
  if (kindSegment === undefined || code === undefined) return null;
  const kind = KIND_SEGMENTS[kindSegment];
  if (!kind) return null;
  if (NON_SHORTCODES.has(code.toLowerCase()) || !SHORTCODE.test(code)) return null;
  return { kind, shortcode: code };
}

/**
 * Parse a pathname such as `/p/ABC/`, `/user/reel/ABC/`, `/reels/ABC/` or
 * `/p/ABC/comments/`. Returns null for anything that is not a media permalink.
 */
export function parseMediaPath(pathname: string): MediaRef | null {
  const segments = pathname.split('/').filter(Boolean);
  const direct = refFrom(segments[0], segments[1]);
  if (direct) return direct;
  // Username-prefixed form: /<username>/p/<code>/ and /<username>/reel/<code>/
  const first = segments[0];
  if (first !== undefined && USERNAME.test(first) && segments[1] !== 'reels') {
    return refFrom(segments[1], segments[2]);
  }
  return null;
}

/** Parse an absolute or relative Instagram URL into a media reference. */
export function parseInstagramUrl(input: string, base = 'https://www.instagram.com/'): MediaRef | null {
  let text = input.trim();
  // A pasted link without a scheme ("instagram.com/p/…") names a host, not a path.
  if (!/^[a-z][a-z0-9+.-]*:/i.test(text) && /^[a-z0-9-]+(\.[a-z0-9-]+)+\//i.test(text)) {
    text = `https://${text}`;
  }
  let url: URL;
  try {
    url = new URL(text, base);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (!INSTAGRAM_HOSTS.has(url.hostname.toLowerCase())) return null;
  return parseMediaPath(url.pathname);
}

/** Canonical link with no query string or fragment, so no tracking parameters. */
export function canonicalUrl(ref: MediaRef): string {
  return `https://www.instagram.com/${ref.kind}/${ref.shortcode}/`;
}

/** Clean an Instagram post or reel link. Returns null if it is not one. */
export function cleanInstagramLink(input: string, base?: string): string | null {
  const ref = parseInstagramUrl(input, base);
  return ref ? canonicalUrl(ref) : null;
}

export interface OpenTarget {
  /** Clean https://www.instagram.com/… address, without tracking parameters. */
  url: string;
  /** What to call it: "@name", "post ABC", "reel ABC". */
  label: string;
}

const PROFILE_NAME = /^[A-Za-z0-9._]{1,30}$/;
const STORY_PATH = /^\/stories\/([A-Za-z0-9._]{1,30})\/(\d{1,25})\/?$/;

/**
 * What a pasted Instagram link or typed "@username" opens: a post, reel,
 * story or profile, as a clean address. Null for anything else, including a
 * bare word (which is a settings search, not a username).
 */
export function openTarget(input: string): OpenTarget | null {
  const text = input.trim();
  const handle = /^@([A-Za-z0-9._]{1,30})$/.exec(text);
  if (handle) {
    const name = handle[1]!.toLowerCase();
    return RESERVED_ROOT_PATHS.has(name) ? null : { url: `https://www.instagram.com/${name}/`, label: `@${name}` };
  }
  const media = parseInstagramUrl(text);
  if (media) return { url: canonicalUrl(media), label: `${media.kind === 'p' ? 'post' : media.kind === 'reel' ? 'reel' : 'video'} ${media.shortcode}` };
  if (!/^(https?:\/\/)?([a-z0-9-]+\.)*(instagram\.com|instagr\.am)\//i.test(text)) return null;
  let url: URL;
  try {
    url = new URL(/^https?:/i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (!INSTAGRAM_HOSTS.has(url.hostname.toLowerCase())) return null;
  const story = STORY_PATH.exec(url.pathname);
  if (story) return { url: `https://www.instagram.com/stories/${story[1]!.toLowerCase()}/${story[2]}/`, label: `story by @${story[1]!.toLowerCase()}` };
  const segments = url.pathname.split('/').filter(Boolean);
  const name = segments[0];
  if (segments.length === 1 && name && PROFILE_NAME.test(name) && !RESERVED_ROOT_PATHS.has(name.toLowerCase())) {
    return { url: `https://www.instagram.com/${name.toLowerCase()}/`, label: `@${name.toLowerCase()}` };
  }
  return null;
}

/** The kind of Instagram page a path shows, for diagnostics: never the address itself. */
export function pageKind(pathname: string): 'home' | 'reels' | 'explore' | 'messages' | 'stories' | 'post' | 'profile' | 'settings' | 'other' {
  if (pathname === '/' || pathname === '') return 'home';
  if (/^\/reels?(\/|$)/.test(pathname) && !parseMediaPath(pathname)) return 'reels';
  if (parseMediaPath(pathname)) return 'post';
  if (pathname.startsWith('/explore')) return 'explore';
  if (pathname.startsWith('/direct')) return 'messages';
  if (pathname.startsWith('/stories')) return 'stories';
  if (pathname.startsWith('/accounts')) return 'settings';
  const first = pathname.split('/').filter(Boolean)[0];
  return first && /^[A-Za-z0-9._]{1,30}$/.test(first) && !RESERVED_ROOT_PATHS.has(first.toLowerCase()) ? 'profile' : 'other';
}
