/**
 * Fewer distractions (FEATURES.md: filter.distractions). Each option on its own:
 * - counts: hides like, view, comment and share numbers and the "Liked by" line;
 * - autoplay: feed videos pause as they start unless the user just clicked or
 *   pressed a key inside that post;
 * - stories tray: hides the row of story circles at the top of Home;
 * - Explore grid: replaces the grid at /explore/ with a short note and a
 *   button that shows it until the next navigation.
 *
 * Hiding is one attribute of its own (not Clean feed's, whose cleanup would
 * otherwise undo it) plus one stylesheet, so stopping restores everything.
 * Only added subtrees are examined; Explore and the tray are re-checked on
 * navigation. Paused videos are not resumed when the feature stops.
 */
import type { FeatureContext, FeatureModule } from '../../core/feature';
import { DISTRACTIONS as SELECT, SELECTORS } from '../../instagram/selectors';
import { DISTRACTIONS } from '../catalog';

export const QUIET_ATTR = 'data-instahost-quiet';
export const EXPLORE_NOTE = 'explore-note';

export type QuietReason = 'count' | 'stories-tray' | 'explore' | 'highlights' | 'social';

export function isCountText(text: string): boolean {
  const trimmed = text.trim();
  return trimmed.length > 0 && trimmed.length <= 24 && SELECT.countPattern.test(trimmed);
}

/** The element to hide for a count text: its parent, when an action icon sits within a few levels and no media does. */
export function countElement(text: Text): Element | null {
  const element = text.parentElement;
  if (!element || element.closest('[data-instahost]') || element.querySelector('svg')) return null;
  let node: Element | null = element.parentElement;
  for (let depth = 0; node && depth < SELECT.countMaxDepth; depth++, node = node.parentElement) {
    if (node.matches(SELECTORS.postContainer) || node.querySelector('time, video, img')) return null;
    if (node.querySelector(SELECT.countActionIcon)) return element;
  }
  return null;
}

function wholeText(element: Element): string {
  return element.textContent?.replace(/\s+/g, ' ').trim() ?? '';
}

/** Cheap pre-checks on one text node before the line is measured. */
const SOCIAL_START = /^Followed by\b/i;
const SOCIAL_END = /\b(liked|commented on|shared|reposted) this$/i;

export function isSocialContextText(text: string): boolean {
  return text.length > 0 && text.length <= SELECT.socialContextMaxLength && SELECT.socialContextPattern.test(text);
}

/**
 * The element to hide for a social-context line ("Followed by alex and 3
 * others"): the largest element up to three levels above the text whose whole
 * text is the line, widened once more when its parent adds only pictures (the
 * small avatars Instagram shows beside the line). Never a post, link to a
 * post, or anything holding a video or a time.
 */
export function socialContextElement(text: Text): Element | null {
  let element = text.parentElement;
  if (!element || element.closest('[data-instahost]')) return null;
  let found: Element | null = null;
  for (let depth = 0; element && depth < 4; depth++, element = element.parentElement) {
    if (element.matches(`${SELECTORS.postContainer}, main, body, header, [role="main"], [role="dialog"]`)) break;
    if (element.querySelector('time, video, a[href*="/p/"], a[href*="/reel/"]')) break;
    if (!isSocialContextText(wholeText(element))) {
      if (found) break;
      continue;
    }
    found = element;
  }
  if (!found) return null;
  const parent = found.parentElement;
  if (
    parent &&
    !parent.matches(`${SELECTORS.postContainer}, main, body, header, [role="main"], [role="dialog"]`) &&
    wholeText(parent) === wholeText(found) &&
    parent.querySelector('img') &&
    !parent.querySelector('time, video, button, [role="button"]')
  ) {
    return parent;
  }
  return found;
}

/** The "1,234 likes" or "Liked by x and others" line a liked_by link belongs to. */
export function likedByLine(link: Element): Element {
  let target = link;
  let node = link.parentElement;
  for (let depth = 0; node && depth < SELECT.countMaxDepth; depth++, node = node.parentElement) {
    if (node.matches(SELECTORS.postContainer) || node.querySelector(`time, video, img, ${SELECT.countActionIcon}`)) break;
    const text = node.textContent?.trim() ?? '';
    if (!/^Liked by\b/i.test(text) && !isCountText(text)) break;
    target = node;
  }
  return target;
}

/** The stories tray: the common container of the story items, widened while it holds no post. */
export function storiesTray(items: readonly Element[]): Element | null {
  if (items.length < 2) return null;
  let tray: Element | null = items[0]!.parentElement;
  while (tray && !items.every((item) => tray!.contains(item))) tray = tray.parentElement;
  if (!tray || tray.matches('main, body, [role="main"]')) return null;
  for (let depth = 0; depth < SELECT.trayMaxDepth; depth++) {
    const parent: Element | null = tray.parentElement;
    if (!parent || parent.matches('main, body, [role="main"]') || parent.querySelector(SELECTORS.postContainer)) break;
    tray = parent;
  }
  return tray;
}

/**
 * The highlights row: the list holding the items, or their smallest common
 * container. Never widened (unlike the tray), so the profile's post grid
 * next to it stays.
 */
export function highlightsRow(items: readonly Element[]): Element | null {
  if (items.length === 0) return null;
  const list = items[0]!.closest('ul, [role="list"]');
  if (list && items.every((item) => list.contains(item))) return list;
  let row: Element | null = items[0]!.parentElement;
  while (row && !items.every((item) => row!.contains(item))) row = row.parentElement;
  if (!row || row.matches('main, body, [role="main"], header') || row.querySelector('a[href*="/p/"], a[href*="/reel/"]')) return null;
  return row;
}

const NOTE_SELECTOR = `[data-instahost-control="${EXPLORE_NOTE}"]`;

const STYLES = `
[${QUIET_ATTR}] { display: none !important; }
${NOTE_SELECTOR} {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  max-width: 420px;
  margin: 96px auto;
  padding: 0 24px;
  color: inherit;
  text-align: center;
  font: 400 14px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
}
${NOTE_SELECTOR} h2 { margin: 0; font-size: 16px; font-weight: 600; }
${NOTE_SELECTOR} p { margin: 0; opacity: 0.7; }
${NOTE_SELECTOR} button {
  all: unset;
  box-sizing: border-box;
  margin-top: 4px;
  padding: 0 16px;
  height: 36px;
  border-radius: 8px;
  border: 1px solid color-mix(in srgb, currentColor 30%, transparent);
  font-weight: 600;
  line-height: 34px;
  cursor: pointer;
  transition: opacity 140ms cubic-bezier(0.16, 1, 0.3, 1);
}
${NOTE_SELECTOR} button:hover { opacity: 0.7; }
${NOTE_SELECTOR} button:focus-visible { outline: 2px solid #4cb5f9; outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) { ${NOTE_SELECTOR} button { transition: none; } }
`;

function startDistractions(ctx: FeatureContext): void {
  const { doc, scope, values, dom, nav } = ctx;
  const on = {
    counts: values[DISTRACTIONS.counts] === true,
    autoplay: values[DISTRACTIONS.autoplay] === true,
    storiesTray: values[DISTRACTIONS.storiesTray] === true,
    exploreGrid: values[DISTRACTIONS.exploreGrid] === true,
    homeFeed: values[DISTRACTIONS.homeFeed] === true,
    highlights: values[DISTRACTIONS.highlights] === true,
    social: values[DISTRACTIONS.socialContext] === true,
  };

  const hide = (element: Element, reason: QuietReason) => {
    if (element.getAttribute(QUIET_ATTR) !== reason) element.setAttribute(QUIET_ATTR, reason);
  };
  const showAll = (reason?: QuietReason) => {
    const selector = reason ? `[${QUIET_ATTR}="${reason}"]` : `[${QUIET_ATTR}]`;
    for (const element of Array.from(doc.querySelectorAll(selector))) element.removeAttribute(QUIET_ATTR);
  };
  scope.add(() => showAll());

  // Counts: only in added subtrees.
  const hideCounts = (root: Element) => {
    const links = Array.from(root.querySelectorAll(SELECT.likedByLink));
    if (root.matches(SELECT.likedByLink)) links.push(root);
    for (const link of links) hide(likedByLine(link), 'count');
    const walker = doc.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!isCountText(node.textContent ?? '')) continue;
      const element = countElement(node as Text);
      if (element) hide(element, 'count');
    }
  };

  // Social context: lines naming people you know, only in added subtrees.
  const hideSocialContext = (root: Element) => {
    const walker = doc.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim() ?? '';
      if (!SOCIAL_START.test(text) && !SOCIAL_END.test(text)) continue;
      const element = socialContextElement(node as Text);
      if (element) hide(element, 'social');
    }
  };

  // Stories tray: Home only, re-found whenever story items appear.
  const isHome = () => nav.url.pathname === '/';
  const hideTray = () => {
    const items = Array.from(doc.querySelectorAll(SELECT.storyItem)).filter(
      (item) => !item.closest(`${SELECTORS.postContainer}, [role="dialog"], [data-instahost]`),
    );
    const tray = storiesTray(items);
    if (tray) hide(tray, 'stories-tray');
  };

  // Explore grid and Home feed: a note in their place until the user asks to see the page, for this visit only.
  let revealed = false;
  const COVERS = {
    explore: { title: 'Explore is hidden', body: 'Fewer distractions in InstaHost is hiding the Explore grid. Search still works.', show: 'Show Explore this time' },
    feed: { title: 'Your feed is hidden', body: 'Fewer distractions in InstaHost is hiding the Home feed. Messages, search and profiles still work.', show: 'Show the feed this time' },
  } as const;
  const note = doc.createElement('section');
  note.setAttribute('data-instahost', '');
  note.setAttribute('data-instahost-control', EXPLORE_NOTE);
  note.setAttribute('aria-labelledby', 'instahost-explore-note-title');
  const title = doc.createElement('h2');
  title.id = 'instahost-explore-note-title';
  const body = doc.createElement('p');
  const show = doc.createElement('button');
  show.type = 'button';
  note.append(title, body, show);
  scope.own(note);
  scope.listen(show, 'click', () => {
    revealed = true;
    updateExplore();
    doc.querySelector<HTMLElement>('main a[href], main button')?.focus();
  });
  const coverFor = (path: string): keyof typeof COVERS | null => {
    if (on.exploreGrid && (SELECT.explorePaths as readonly string[]).includes(path)) return 'explore';
    if (on.homeFeed && path === '/') return 'feed';
    return null;
  };
  const updateExplore = () => {
    const main = doc.querySelector('main');
    const kind = revealed || !main ? null : coverFor(nav.url.pathname);
    if (!kind || !main) {
      showAll('explore');
      note.remove();
      return;
    }
    const text = COVERS[kind];
    if (title.textContent !== text.title) {
      title.textContent = text.title;
      body.textContent = text.body;
      show.textContent = text.show;
    }
    for (const child of Array.from(main.children)) if (child !== note) hide(child, 'explore');
    if (note.parentElement !== main) main.prepend(note);
  };

  // Profile highlights: the row holding the highlight links, on any page.
  const hideHighlights = () => {
    const items = Array.from(doc.querySelectorAll(SELECT.highlightItem)).filter((item) => !item.closest('[role="dialog"], [data-instahost]'));
    const row = highlightsRow(items);
    if (row) hide(row, 'highlights');
  };

  const process = (roots: readonly Element[]) => {
    if (on.counts) for (const root of roots) hideCounts(root);
    if (on.social) for (const root of roots) hideSocialContext(root);
    if (on.storiesTray && isHome() && roots.some((root) => root.matches(SELECT.storyItem) || root.querySelector(SELECT.storyItem))) {
      hideTray();
    }
    if (on.exploreGrid || on.homeFeed) updateExplore();
    if (on.highlights && roots.some((root) => root.matches(SELECT.highlightItem) || root.querySelector(SELECT.highlightItem))) hideHighlights();
  };

  if (on.storiesTray || on.exploreGrid || on.homeFeed || on.highlights) {
    scope.add(
      nav.subscribe(() => {
        revealed = false;
        showAll('stories-tray');
        if (on.storiesTray && isHome()) hideTray();
        if (on.exploreGrid || on.homeFeed) updateExplore();
        if (on.highlights) hideHighlights();
      }),
    );
  }

  // Autoplay: a capture listener sees every video's play event, which does not bubble.
  if (on.autoplay) {
    let gesture: { at: number; target: Node } | null = null;
    const allowed = new WeakSet<HTMLVideoElement>();
    const recordGesture = (event: Event) => {
      if (event.target instanceof Node) gesture = { at: Date.now(), target: event.target };
    };
    scope.listen(doc, 'pointerdown', recordGesture, { capture: true });
    scope.listen(doc, 'keydown', recordGesture, { capture: true });
    const holdBack = (video: HTMLVideoElement) => {
      const post = video.closest(SELECTORS.postContainer);
      if (!post || allowed.has(video)) return;
      if (gesture && Date.now() - gesture.at < SELECT.gestureWindowMs && post.contains(gesture.target)) {
        allowed.add(video);
        return;
      }
      video.pause();
    };
    scope.listen(
      doc,
      'play',
      (event) => {
        if (event.target instanceof HTMLVideoElement) holdBack(event.target);
      },
      { capture: true },
    );
    // A recycled video element loading new content asks again.
    scope.listen(
      doc,
      'loadstart',
      (event) => {
        if (event.target instanceof HTMLVideoElement) allowed.delete(event.target);
      },
      { capture: true },
    );
    for (const video of Array.from(doc.querySelectorAll<HTMLVideoElement>(`${SELECTORS.postContainer} video`))) {
      if (!video.paused) video.pause();
    }
  }

  scope.add(dom.subscribe(process));
  if (doc.body) process([doc.body]);
  if (on.storiesTray && isHome()) hideTray();
}

export const distractionsModule: FeatureModule = {
  id: DISTRACTIONS.id,
  styles: STYLES,
  start: startDistractions,
};
