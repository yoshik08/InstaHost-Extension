/**
 * The requests and WebSocket frames Instagram Web sends to report activity to
 * other people, for ghost mode (src/features/ghost-mode). Like selectors.ts,
 * this is the only place these identifiers live, so a rename on Instagram's
 * side is fixed here.
 *
 * Sources, read on 2026-12-07 and not verified on live Instagram (see
 * FEATURES.md, privacy.ghost-mode):
 * - https://github.com/Chocapikk/instagram-story-research (README)
 * - https://greasyfork.org/en/scripts/472077-instagram-blind-stories/code
 * - https://github.com/X2xuyu/Ghostory (README)
 */

export type GhostCategory = 'storySeen' | 'dmRead' | 'typing' | 'recentSearch';

export const GHOST_CATEGORIES: readonly GhostCategory[] = ['storySeen', 'dmRead', 'typing', 'recentSearch'];

/** GraphQL endpoints; a request is matched by its friendly name only on these paths. */
export const GRAPHQL_PATHS: ReadonlySet<string> = new Set(['/api/graphql', '/graphql/query']);

/** Header that carries a GraphQL request's friendly name (compared case-insensitively). */
export const FRIENDLY_NAME_HEADER = 'x-fb-friendly-name';

/** GraphQL friendly names, by category. */
export const FRIENDLY_NAMES: Readonly<Record<GhostCategory, readonly string[]>> = {
  storySeen: ['PolarisStoriesV3SeenMutation', 'PolarisAPIReelSeenMutation'],
  dmRead: ['useIGDMarkThreadAsReadMutation', 'useIGDMarkThreadAsReadValidationMutation'],
  typing: [],
  recentSearch: [],
};

/** REST paths that report activity on their own, by category. */
export const REST_PATHS: Readonly<Record<GhostCategory, readonly string[]>> = {
  storySeen: ['/api/v1/stories/reel/seen', '/stories/reel/seen'],
  dmRead: [],
  typing: [],
  /**
   * Saving a profile, tag or place to "Recent" in the search panel. Not a
   * signal to other people, but held back by the same mechanism
   * (search.no-recent). Path modeled on Instagram's private API; unverified.
   */
  recentSearch: ['/api/v1/fbsearch/register_recent_search_click/', '/api/v1/fbsearch/register_recent_search_click'],
};

/**
 * Markers of a typing signal in the realtime (MQTT over WebSocket) frames of
 * gateway.instagram.com and edge-chat.instagram.com. Matched only as a quoted
 * name followed by `:` or a closing quote, and never in a frame that carries
 * message text, so a message that mentions these words is still sent.
 */
export const TYPING_MARKERS: readonly string[] = ['is_typing', 'typing_activity', 'indicate_activity'];

/** A frame carrying any of these keys is a message, never a typing signal. */
export const MESSAGE_TEXT_KEYS: readonly string[] = ['text'];

/** Frames longer than this are not inspected (typing signals are small). */
export const MAX_INSPECTED_FRAME = 16 * 1024;
