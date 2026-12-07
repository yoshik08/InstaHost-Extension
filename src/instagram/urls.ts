/**
 * Pure parsing and canonicalization of Instagram media permalinks.
 * No DOM access, so it is shared by the content script, popup and dashboard.
 */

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
