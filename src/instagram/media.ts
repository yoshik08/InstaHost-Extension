/**
 * Shared media discovery: finds media units (posts and Reels viewer items),
 * their action rows, and resolves which post or reel a unit shows.
 * Links are always resolved at the moment of use, because Instagram recycles
 * DOM nodes while scrolling.
 */
import { ACTION_ROW_MIN_ICONS, DISTRACTIONS, REEL_UNIT_MAX_DEPTH, SELECTORS } from './selectors';
import { parseInstagramUrl, parseMediaPath, type MediaRef } from './urls';

export type UnitSurface = 'post' | 'reels';

export interface MediaUnit {
  element: Element;
  surface: UnitSurface;
}

export interface ActionRowPlacement {
  row: Element;
  /** Insert after this direct child of `row`; append when null. */
  after: Element | null;
}

/** Nearest ancestor of `node` that contains a video, within a bounded depth. */
export function reelUnitFor(node: Element): Element | null {
  const body = node.ownerDocument.body;
  let element = node.parentElement;
  for (let depth = 0; element && element !== body && depth < REEL_UNIT_MAX_DEPTH; depth++) {
    if (element.querySelector(SELECTORS.video)) return element;
    element = element.parentElement;
  }
  return null;
}

/**
 * Routes that show the Reels viewer. Reels-viewer units are recognized only
 * here: elsewhere (e.g. Messages, whose composer has a "Like" heart) a Like
 * icon near a video is not a reel.
 */
export function isReelsRoute(pathname: string): boolean {
  return /^\/reels?(\/|$)/.test(pathname);
}

export interface FindUnitsOptions {
  /** Recognize Reels-viewer items. Pass isReelsRoute(location.pathname). */
  includeReels: boolean;
}

/** Media units inside or around the given roots, without duplicates. */
export function findUnits(roots: readonly Element[], options: FindUnitsOptions): MediaUnit[] {
  const found = new Map<Element, UnitSurface>();
  for (const root of roots) {
    const enclosing = root.closest(SELECTORS.postContainer);
    if (enclosing) found.set(enclosing, 'post');
    for (const article of Array.from(root.querySelectorAll(SELECTORS.postContainer))) {
      found.set(article, 'post');
    }
    if (!options.includeReels) continue;
    const icons = root.matches(SELECTORS.likeIcon)
      ? [root]
      : Array.from(root.querySelectorAll(SELECTORS.likeIcon));
    for (const icon of icons) {
      if (icon.closest(SELECTORS.postContainer)) continue;
      const unit = reelUnitFor(icon);
      if (unit && !found.has(unit)) found.set(unit, 'reels');
    }
  }
  return Array.from(found, ([element, surface]) => ({ element, surface }));
}

/** The media unit an injected control belongs to. */
export function unitForControl(control: Element): MediaUnit | null {
  const article = control.closest(SELECTORS.postContainer);
  if (article) return { element: article, surface: 'post' };
  const reel = reelUnitFor(control);
  return reel ? { element: reel, surface: 'reels' } : null;
}

/**
 * The number Instagram prints beside an action control (Share's count), when
 * it is a separate element right after it: at the control itself or one or two
 * levels up. Elements with an icon, button or link are never a count.
 */
export function countSiblingOf(control: Element): Element | null {
  const ACTION = 'svg, button, a, [role="button"]';
  /** The element after this one in document order, not entering it. */
  const after = (el: Element): Element | null => {
    for (let current: Element | null = el; current; current = current.parentElement) {
      if (current.nextElementSibling) return current.nextElementSibling;
    }
    return null;
  };
  // Walk forward a few elements. The first one that is a bare count is the control's count;
  // the first one that holds another action (an icon, button or link) ends the search.
  let node = after(control);
  for (let step = 0; node && step < 6; step++) {
    if (node.matches(ACTION) || node.querySelector(ACTION)) return null;
    const text = (node.textContent ?? '').trim();
    if (text && DISTRACTIONS.countPattern.test(text)) return node;
    node = node.firstElementChild ?? after(node);
  }
  return null;
}

/**
 * Mark a control placed in a vertical action column (the Reels side rail) so
 * it is centered with even spacing like its neighbors. Rows are left alone.
 */
export function markRail(control: HTMLElement, row: Element, win: Window): void {
  const direction = win.getComputedStyle(row).flexDirection;
  let column = direction === 'column' || direction === 'column-reverse';
  if (!column) {
    // A plain block column: the first two children sit one under the other.
    const [first, second] = Array.from(row.children);
    if (first && second) column = second.getBoundingClientRect().top >= first.getBoundingClientRect().bottom - 1 && first.getBoundingClientRect().height > 0;
  }
  if (column) control.setAttribute('data-rail', 'column');
  else control.removeAttribute('data-rail');
}

function directChildOf(ancestor: Element, node: Element): Element | null {
  let current: Element | null = node;
  while (current && current.parentElement !== ancestor) current = current.parentElement;
  return current;
}

/**
 * The row or column holding Like, Comment and Share, and the child to insert
 * after (the Share control). Null if no Like icon is recognized.
 */
export function findActionRow(unit: Element): ActionRowPlacement | null {
  const like = unit.querySelector(SELECTORS.likeIcon);
  if (!like) return null;
  let element = like.parentElement;
  while (element && element !== unit) {
    if (element.querySelectorAll(SELECTORS.labelledIcon).length >= ACTION_ROW_MIN_ICONS) break;
    element = element.parentElement;
  }
  if (!element) return null;
  const share = element.querySelector(SELECTORS.shareIcon);
  const shareControl = share ? directChildOf(element, share) : null;
  // Instagram prints Share's count after its icon: go after the count, so it stays with Share.
  const shareCount = shareControl ? countSiblingOf(shareControl) : null;
  // Go after the count's own child of the row; fall back to Share when the count is outside the row.
  const afterCount = shareCount ? directChildOf(element, shareCount) : null;
  return { row: element, after: afterCount ?? shareControl };
}

/** True when the element spans the vertical center of the viewport. */
export function isCenteredInViewport(element: Element, win: Window): boolean {
  const rect = element.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return false;
  const center = win.innerHeight / 2;
  return rect.top <= center && rect.bottom >= center;
}

/**
 * Which post or reel a unit currently shows:
 * 1. its timestamp permalink (the anchor wrapping a <time>);
 * 2. the page URL, when the page is a permalink and this unit is the centered one;
 * 3. the first other permalink inside the unit.
 */
export function resolveMediaRef(unit: MediaUnit, win: Window): MediaRef | null {
  const base = win.location.href;
  let firstOther: MediaRef | null = null;
  for (const anchor of Array.from(unit.element.querySelectorAll(SELECTORS.permalinkAnchor))) {
    if (anchor.closest(SELECTORS.instahostNode)) continue;
    const href = anchor.getAttribute('href');
    if (!href) continue;
    const ref = parseInstagramUrl(href, base);
    if (!ref) continue;
    if (anchor.querySelector('time')) return ref;
    firstOther ??= ref;
  }
  const fromPage = parseMediaPath(win.location.pathname);
  if (fromPage && isCenteredInViewport(unit.element, win)) return fromPage;
  return firstOther;
}
