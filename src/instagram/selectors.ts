/**
 * Every Instagram selector and accessible-label list lives here, so a layout
 * or wording change on instagram.com can be fixed in one place.
 * Labels are localized by Instagram; only English is listed so far
 * (see COMPATIBILITY.md).
 */

export const LIKE_LABELS = ['Like', 'Unlike'] as const;
export const SHARE_LABELS = ['Share', 'Share Post'] as const;

function labelled(tag: string, labels: readonly string[]): string {
  return labels.map((label) => `${tag}[aria-label="${label}"]`).join(', ');
}

export const SELECTORS = {
  /** Feed posts, post pages and post dialogs. */
  postContainer: 'article',
  likeIcon: labelled('svg', LIKE_LABELS),
  shareIcon: labelled('svg', SHARE_LABELS),
  /** Icons that mark an interactive action; used to recognize action rows. */
  labelledIcon: 'svg[aria-label]',
  permalinkAnchor: 'a[href*="/p/"], a[href*="/reel/"], a[href*="/reels/"], a[href*="/tv/"]',
  video: 'video',
  /** Everything InstaHost injects carries this attribute. */
  instahostNode: '[data-instahost]',
} as const;

/**
 * Signed-in account detection (src/instagram/account.ts). Instagram's own
 * navigation bar (the desktop sidebar or the narrow-window bottom bar) is the
 * smallest element holding both the Explore and the Reels link. Its profile
 * entry is a link to `/<username>/` that shows the profile picture. Hrefs are
 * not localized, so this works in every interface language.
 */
export const ACCOUNT_SELECTORS = {
  navAnchor: 'a[href="/explore/"]',
  navCompanion: 'a[href="/reels/"]',
  link: 'a[href]',
  avatar: 'img',
  /** A container holding any of these is page content, not the navigation bar. */
  notNavigation: 'main, article, [role="main"], [role="dialog"]',
} as const;

/** How far up from the Explore link to look for the navigation bar. */
export const NAV_MAX_DEPTH = 12;

/** Single-segment paths that are Instagram pages, not usernames. */
export const RESERVED_ROOT_PATHS: ReadonlySet<string> = new Set([
  'about',
  'accounts',
  'ai',
  'api',
  'ar',
  'challenge',
  'create',
  'developer',
  'direct',
  'directory',
  'emails',
  'explore',
  'graphql',
  'legal',
  'lite',
  'meta_ai',
  'notifications',
  'p',
  'privacy',
  'reel',
  'reels',
  'session',
  'stories',
  'terms',
  'threads',
  'tv',
  'web',
  'your_activity',
]);

/**
 * Instagram's color variables for the OLED dark theme (src/features/oled-theme).
 * Candidates only: names that the page does not define are skipped, and a
 * variable is changed only while its value is already dark. Unverified on
 * live Instagram (see COMPATIBILITY.md, "OLED dark").
 */
export const THEME_VARIABLES = {
  /** Decides whether Instagram is in its dark appearance. */
  pageBackground: '--ig-primary-background',
  /** Page and panel backgrounds: made pure black. */
  backgrounds: [
    '--ig-primary-background',
    '--ig-secondary-background',
    '--ig-banner-background',
    '--web-wash',
    '--surface-background',
    '--card-background',
  ],
  /** Menus, dialogs and popovers: a shade above black, or black with "Full OLED". */
  elevated: ['--ig-elevated-background', '--popover-background'],
} as const;

/** Elements that declare Instagram's dark colors themselves, below <html>. */
export const DARK_SCOPE_SELECTOR = '.__fb-dark-mode, .__ig-dark-mode';

/** Minimum labelled icons for an element to count as an action row. */
export const ACTION_ROW_MIN_ICONS = 3;

/** How far up from an action icon to look for a reel's video container. */
export const REEL_UNIT_MAX_DEPTH = 25;
