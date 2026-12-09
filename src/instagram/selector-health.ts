/**
 * Selector health for the troubleshooting report (FEATURES.md: adv.logs,
 * PLANS.md P5). On request only, counts how many elements on the open page
 * match each selector and label InstaHost relies on. The result is numbers
 * only: no text, names, addresses or page content. Someone checking a live
 * page can paste it into an issue, and a selector that matches nothing where
 * it should shows which line of src/instagram/selectors.ts to fix.
 */
import { findNavigation } from './account';
import {
  ACCENT_VARIABLES,
  CHAT_TOOLS,
  CLEAN_FEED,
  COMPOSER,
  CONFIRM_SELECTORS,
  DISTRACTIONS,
  FOLLOW_STATE,
  GHOST_PAGE,
  NAV_ORDER,
  NOTIFICATIONS,
  PROFILE,
  SELECTORS,
  SIMPLIFY,
  THEME_VARIABLES,
  VIDEO_SELECTORS,
  VOICE_CLIP_LABELS,
} from './selectors';

export interface HealthLine {
  name: string;
  count: number;
}

/** Text nodes read at most, so a huge page cannot stall the report. */
const TEXT_NODE_LIMIT = 30_000;

const SELECTOR_CHECKS: ReadonlyArray<[string, string]> = [
  ['posts (article)', SELECTORS.postContainer],
  ['Like icons', SELECTORS.likeIcon],
  ['Share icons', SELECTORS.shareIcon],
  ['labelled icons', SELECTORS.labelledIcon],
  ['post permalinks', SELECTORS.permalinkAnchor],
  ['videos', SELECTORS.video],
  ['times with a date', 'time[datetime]'],
  ['mute toggles', VIDEO_SELECTORS.audioControl],
  ['stories-tray items', CLEAN_FEED.trayItem],
  ['highlights', DISTRACTIONS.highlightItem],
  ['liked_by links', DISTRACTIONS.likedByLink],
  ['Repost icons', SIMPLIFY.repostIcon],
  ['Save icons', SIMPLIFY.saveIcon],
  ['call icons', SIMPLIFY.callIcon],
  ['New post icons', SIMPLIFY.createIcon],
  ['profile headers', PROFILE.header],
  ['dialogs', CONFIRM_SELECTORS.dialog],
  ['comment fields', CONFIRM_SELECTORS.commentField],
  ['message boxes', COMPOSER.textbox],
  ['inbox rows', CHAT_TOOLS.inboxRow],
  ['story Next controls', GHOST_PAGE.storyNext],
  ['story reply fields', GHOST_PAGE.storyReplyField],
  ['Meta AI elements', CLEAN_FEED.metaAi],
  ['Threads links', CLEAN_FEED.threadsLink],
];

const LABEL_CHECKS: ReadonlyArray<[string, readonly string[]]> = [
  ['label "Sponsored"', CLEAN_FEED.sponsoredLabels],
  ['label "Suggested for you" (posts)', CLEAN_FEED.suggestedPostLabels],
  ['label "Suggested for you" (accounts)', CLEAN_FEED.suggestedAccountsLabels],
  ['label "Suggested reels"', CLEAN_FEED.suggestedReelLabels],
  ['label "AI info"', CLEAN_FEED.aiLabels],
  ['label "LIVE"', CLEAN_FEED.liveLabels],
  ['label "Sensitive content"', CLEAN_FEED.sensitiveLabels],
  ['label "Notifications"', NOTIFICATIONS.titles],
  ['label "Your note"', CHAT_TOOLS.notesLabels],
  ['label "Share" (dialog titles)', CHAT_TOOLS.shareTitles],
  ['label "Requested"', FOLLOW_STATE.requested],
  ['label "Following"', FOLLOW_STATE.following],
  ['label "Follow"', FOLLOW_STATE.follow],
];

/** Count, per label list, the elements whose whole text is one of its labels. One pass over the page's text. */
function countLabels(doc: Document): Map<string, number> {
  const counts = new Map<string, number>(LABEL_CHECKS.map(([name]) => [name, 0]));
  let followedBy = 0;
  const lookup = new Map<string, string[]>();
  for (const [name, labels] of LABEL_CHECKS) {
    for (const label of labels) lookup.set(label, [...(lookup.get(label) ?? []), name]);
  }
  if (!doc.body) return counts;
  const walker = doc.createTreeWalker(doc.body, 4 /* NodeFilter.SHOW_TEXT */);
  let seen = 0;
  for (let node = walker.nextNode(); node && seen < TEXT_NODE_LIMIT; node = walker.nextNode(), seen++) {
    const parent = node.parentElement;
    if (!parent || parent.closest('[data-instahost]')) continue;
    const text = node.textContent?.trim() ?? '';
    if (!text) continue;
    if (/^Followed by\b/i.test(text)) followedBy++;
    if (parent.childElementCount !== 0) continue;
    for (const name of lookup.get(text) ?? []) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  counts.set('lines "Followed by …"', followedBy);
  return counts;
}

export function selectorHealth(doc: Document): HealthLine[] {
  const lines: HealthLine[] = [];
  const count = (selector: string) => {
    try {
      return Array.from(doc.querySelectorAll(selector)).filter((el) => !el.closest('[data-instahost]')).length;
    } catch {
      return -1; // a selector the browser refuses: worth reporting too
    }
  };
  const nav = findNavigation(doc);
  lines.push({ name: 'navigation bar found', count: nav ? 1 : 0 });
  if (nav) {
    for (const [name, selector] of [
      ['nav: Home link', NAV_ORDER.home],
      ['nav: Explore link', NAV_ORDER.explore],
      ['nav: Reels link', NAV_ORDER.reels],
      ['nav: Messages link', NAV_ORDER.messages],
      ['nav: Notifications icon', NAV_ORDER.notifications],
    ] as const) {
      lines.push({ name, count: nav.querySelectorAll(selector).length });
    }
    const messages = nav.querySelector(NAV_ORDER.messages);
    let list: Element | null = messages?.parentElement ?? null;
    while (list && list !== nav && list.querySelectorAll('a[href]').length < 3) list = list.parentElement;
    const display = list ? (doc.defaultView?.getComputedStyle(list).display ?? '') : '';
    lines.push({ name: 'nav: entry list is flex or grid (Sidebar order)', count: /flex|grid/.test(display) ? 1 : 0 });
  }
  for (const [name, selector] of SELECTOR_CHECKS) lines.push({ name, count: count(selector) });
  for (const [name, n] of countLabels(doc)) lines.push({ name, count: n });
  const voice = Array.from(doc.querySelectorAll('svg[aria-label]')).filter((svg) => VOICE_CLIP_LABELS.includes(svg.getAttribute('aria-label') ?? '')).length;
  lines.push({ name: 'voice clip icons', count: voice });
  const style = doc.defaultView?.getComputedStyle(doc.documentElement);
  const defined = (names: readonly string[]) => names.filter((name) => (style?.getPropertyValue(name) ?? '').trim() !== '').length;
  lines.push({ name: `theme variables defined (of ${THEME_VARIABLES.backgrounds.length + THEME_VARIABLES.elevated.length})`, count: defined([...THEME_VARIABLES.backgrounds, ...THEME_VARIABLES.elevated]) });
  lines.push({ name: `accent variables defined (of ${ACCENT_VARIABLES.button.length})`, count: defined(ACCENT_VARIABLES.button) });
  return lines;
}
