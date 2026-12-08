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

/**
 * Placement of InstaHost's ghost button in the bottom-left corner
 * (src/features/ghost-button). The navigation bar comes from
 * findNavigation(); these find the native controls below it in the sidebar
 * (such as More) so the button never covers them.
 */
export const DOCK_SELECTORS = {
  nativeControl: 'a[href], [role="button"], [role="link"], button',
  more: '[aria-label="More" i], [title="More" i], svg[aria-label="Settings" i]',
} as const;

/** An ancestor at least this share of the viewport's height is the sidebar column. */
export const SIDEBAR_HEIGHT_RATIO = 0.85;
/** How far up from the navigation bar to look for the sidebar column. */
export const SIDEBAR_MAX_DEPTH = 8;
/** Native controls inspected below the navigation bar, at most. */
export const SIDEBAR_MAX_CONTROLS = 40;

/**
 * Confirm actions (src/features/confirm-actions). Matched by accessible label
 * or button text, which Instagram localizes: English only so far.
 */
export const CONFIRM_SELECTORS = {
  /** Anything Instagram makes clickable. */
  clickable: 'button, [role="button"], a[role="link"]',
  likeIcon: 'svg[aria-label="Like"]',
  commentField: 'textarea[aria-label^="Add a comment"]',
  dialog: '[role="dialog"]',
  /** A control whose only labelled icon is one of these. */
  repostLabels: ['Repost'] as readonly string[],
  callLabels: ['Audio call', 'Video call', 'Start audio call', 'Start video call'] as readonly string[],
} as const;
/** A follow request row: accept and decline buttons side by side. */
export const ACCEPT_REQUEST_TEXTS: ReadonlySet<string> = new Set(['Confirm']);
export const DECLINE_REQUEST_TEXTS: ReadonlySet<string> = new Set(['Delete']);
export const FOLLOW_TEXTS: ReadonlySet<string> = new Set(['Follow', 'Follow Back']);
export const UNFOLLOW_TEXTS: ReadonlySet<string> = new Set(['Unfollow']);
export const POST_COMMENT_TEXTS: ReadonlySet<string> = new Set(['Post']);

/**
 * Clean feed (src/features/clean-feed). Labels Instagram prints on the items
 * it inserts; English only so far. Matched as the whole text of one element.
 */
export const CLEAN_FEED = {
  sponsoredLabels: ['Sponsored'],
  suggestedPostLabels: ['Suggested for you', 'Suggested posts', 'Suggested Posts'],
  suggestedAccountsLabels: ['Suggested for you', 'Suggestions for you', 'Suggested for You'],
  /** Text nodes read from the top of a post when looking for its label. */
  headerTextNodes: 40,
  /** How far up from a "Suggested for you" heading to look for the block it heads. */
  blockMaxDepth: 6,
  /** A suggestions block holds at least this many Follow buttons. */
  blockMinFollowButtons: 2,
  metaAi: '[aria-label*="Meta AI" i]',
  /** Instagram's sensitive-content cover: its heading and its reveal button. English only. */
  sensitiveLabels: ['Sensitive content', 'Sensitive Content'],
  sensitiveRevealTexts: ['See post', 'See photo', 'See video', 'See reel', 'See Post', 'See Photo', 'See Video', 'See Reel'],
  sensitiveMaxDepth: 4,
  /** Stories-tray items, and the badge Instagram puts on a live broadcast. English only. */
  trayItem: 'a[href^="/stories/"]:not([href^="/stories/highlights/"]), [role="button"][aria-label^="Story by"], button[aria-label^="Story by"]',
  liveLabels: ['LIVE', 'Live'],
  threadsLink: 'a[href*="threads.com"], a[href*="threads.net"]',
} as const;

/**
 * Video speed (src/features/video-speed). The button sits beside Instagram's
 * own audio (mute) control, found by its accessible label, so it stays clear
 * of the tagged-people button and the reel caption in the other corner.
 */
export const VIDEO_SELECTORS = {
  /** Only the mute toggle, never an audio credit link such as "Original audio". English labels. */
  audioControl:
    '[role="button"][aria-label="Toggle audio"], button[aria-label="Toggle audio"], svg[aria-label="Audio is muted"], svg[aria-label="Audio is playing"]',
} as const;
/** Gap between Instagram's audio control and the speed button, px. */
export const VIDEO_CONTROL_GAP = 8;

/**
 * Instagram Web's JSON endpoints (src/instagram/media-api.ts), called only on
 * a user's click. Modeled on what the web client requests; not captured live.
 * The app id is the public identifier Instagram Web sends with every API
 * request; it is not a credential.
 */
export const MEDIA_API = {
  appId: '936619743392459',
  mediaInfo: (pk: string) => `/api/v1/media/${encodeURIComponent(pk)}/info/`,
  profileInfo: (username: string) => `/api/v1/users/web_profile_info/?username=${encodeURIComponent(username)}`,
  userFeed: (userId: string, count: number, maxId: string | null) =>
    `/api/v1/feed/user/${encodeURIComponent(userId)}/?count=${count}${maxId ? `&max_id=${encodeURIComponent(maxId)}` : ''}`,
  userTags: (userId: string, count: number, maxId: string | null) =>
    `/api/v1/usertags/${encodeURIComponent(userId)}/feed/?count=${count}${maxId ? `&max_id=${encodeURIComponent(maxId)}` : ''}`,
  friendships: (userId: string, kind: 'followers' | 'following', count: number, maxId: string | null) =>
    `/api/v1/friendships/${encodeURIComponent(userId)}/${kind}/?count=${count}${maxId ? `&max_id=${encodeURIComponent(maxId)}` : ''}`,
} as const;

/**
 * Profile pages (src/features/profile-tools). Modeled, not captured. The
 * profile is read from the URL (not localized); the header is the page's
 * <header> inside <main>. Abbreviated counts ("12.5K") carry the exact number
 * in their title attribute.
 */
export const PROFILE = {
  header: 'main header, [role="main"] header',
  /** Elements that may hold the username as their whole text. */
  usernameCandidates: 'h2, h1, span, a, div',
  /** An exact count as Instagram writes it in a title: "12,534", "12.534", "12 534", "1042". */
  exactCount: /^\d{1,3}(?:[,.\u00a0\u202f ]\d{3})+$|^\d+$/,
  titled: '[title]',
  /** Highlight cover images on the profile. */
  highlightCover: 'a[href^="/stories/highlights/"] img',
  /** Second path segments that are still the profile page. */
  profileTabs: ['reels', 'tagged', 'saved', 'feed', 'igtv', 'guides'],
} as const;

/**
 * Simplify Instagram (src/features/simplify). Navigation entries are found by
 * href (not localized) inside the navigation bar from findNavigation(); Create
 * and the call buttons by English labels. Modeled, not captured.
 */
export const SIMPLIFY = {
  reelsLink: 'a[href="/reels/"]',
  exploreLink: 'a[href="/explore/"]',
  homeLink: 'a[href="/"]',
  messagesLink: 'a[href^="/direct/"]',
  createIcon: 'svg[aria-label="New post"], svg[aria-label="Create"]',
  searchIcon: 'svg[aria-label="Search"]',
  notificationsIcon: 'svg[aria-label="Notifications"]',
  callIcon: 'svg[aria-label="Audio call"], svg[aria-label="Video call"], svg[aria-label="Start audio call"], svg[aria-label="Start video call"]',
  clickable: 'a[href], button, [role="button"], [role="link"]',
  repostIcon: 'svg[aria-label="Repost"]',
  /** How far up from a nav link to widen to its item wrapper. */
  itemMaxDepth: 3,
  /** Pages Messages-only mode covers. */
  feedPaths: ['/', '/explore/', '/reels/'],
} as const;

/**
 * The story viewer (src/features/story-tools). Story items are read from the
 * URL: /stories/<username>/<media id>/ and /stories/highlights/<id>/. For
 * highlights the shown media element is the fallback. Modeled, not captured.
 */
export const STORIES = {
  /** Media shown in the viewer, largest first by area when several match. */
  media: '[role="dialog"] img[srcset], [role="dialog"] video, section img[srcset], section video',
} as const;

/**
 * The message box of a conversation (src/features/dm-templates): an editable
 * textbox in a thread. Matched by role and editability, then by an English
 * label when several exist. Modeled, not captured.
 */
export const COMPOSER = {
  textbox: '[role="textbox"][contenteditable="true"], div[contenteditable="true"][aria-label]',
  preferredLabel: /^message/i,
  /** Message boxes live on these paths only. */
  pathPrefix: '/direct/',
} as const;

/**
 * Instagram's own More menu (src/features/instagram-menu): the popup that
 * holds the Settings link (/accounts/edit/) and Your activity. Found by href,
 * which is not localized. Modeled, not captured.
 */
export const MORE_MENU = {
  settingsLink: 'a[href="/accounts/edit/"], a[href^="/accounts/edit"]',
  companion: 'a[href^="/your_activity"], a[href$="/saved/"]',
  /** How far up from the Settings link to look for the menu holding its companion. */
  maxDepth: 6,
  /** Containers that are page content, never the menu. */
  notMenu: 'body, main, [role="main"], article, header',
} as const;

/** Minimum labelled icons for an element to count as an action row. */
export const ACTION_ROW_MIN_ICONS = 3;

/** How far up from an action icon to look for a reel's video container. */
export const REEL_UNIT_MAX_DEPTH = 25;

/**
 * Fewer distractions (src/features/distractions). Modeled, not captured from
 * live Instagram. Paths are not localized; the count and story labels are
 * English only so far.
 */
export const DISTRACTIONS = {
  /** "1,234 likes", "Liked by x and others": both link to the post's liked_by page. */
  likedByLink: 'a[href*="/liked_by/"]',
  /** The whole text of a count Instagram prints: "1,204", "12.5K", "3 likes", "1,024 views". */
  countPattern: /^[\d][\d,. \s]*\s?[KMB]?(\s+(likes?|views?|plays?|comments?|reposts?))?$/i,
  /** Action icons whose count sits right beside them (reels column, post action row). */
  countActionIcon:
    'svg[aria-label="Like"], svg[aria-label="Unlike"], svg[aria-label="Comment"], svg[aria-label="Share"], svg[aria-label="Share Post"], svg[aria-label="Repost"]',
  /** How far up from a count to look for its action icon, and from a liked_by link for its line. */
  countMaxDepth: 3,
  /** Items in the stories tray at the top of Home. Highlights on profiles are excluded by path. */
  storyItem: 'a[href^="/stories/"]:not([href^="/stories/highlights/"]), [role="button"][aria-label^="Story by"], button[aria-label^="Story by"]',
  /** Story highlights on profiles. */
  highlightItem: 'a[href^="/stories/highlights/"]',
  /** How far up from the common ancestor of the story items the tray may extend. */
  trayMaxDepth: 3,
  /** The Explore grid lives at exactly this path; /explore/search/ and /explore/tags/… stay. */
  explorePaths: ['/explore/', '/explore'],
  /** A gesture inside a post this recently lets its video play. */
  gestureWindowMs: 1500,
} as const;
