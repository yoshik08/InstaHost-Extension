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

/** Minimum labelled icons for an element to count as an action row. */
export const ACTION_ROW_MIN_ICONS = 3;

/** How far up from an action icon to look for a reel's video container. */
export const REEL_UNIT_MAX_DEPTH = 25;
