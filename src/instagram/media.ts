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
  /**
   * Recognize the post on its own page (/p/<code>/) and in the post dialog, which
   * have no <article> (seen live, 2026-12-11). For controls placed beside the
   * actions; filters leave the post a person opened alone.
   */
  includePostPages?: boolean;
}

/** A post's own time permalink (`<a href="/p/…"><time>`), which a post dialog or page always shows. */
const POST_TIME_LINK = 'a[href*="/p/"] time, a[href*="/reel/"] time, a[href*="/tv/"] time';

/** Post blocks found by postBlockFor; each one's post comes from the page or its dialog. */
const postBlocks = new WeakSet<Element>();

/**
 * A post shown without an <article>: the block around its action row that holds
 * exactly one Like (the post's own), so comment hearts and other posts stay out.
 * Starts from the post's Share icon or from anything inside that action row.
 * Only on a post's own page, or in a dialog that shows a post's time permalink:
 * other dialogs (the story viewer, share sheets) are not posts.
 */
export function postBlockFor(node: Element): Element | null {
  const doc = node.ownerDocument;
  const body = doc.body;
  if (node.closest(SELECTORS.postContainer)) return null;
  const path = doc.defaultView?.location.pathname ?? '';
  if (isReelsRoute(path) || /^\/stories(\/|$)/.test(path)) return null;
  const dialog = node.closest('[role="dialog"]');
  if (!parseMediaPath(path) && !dialog?.querySelector(POST_TIME_LINK)) return null;
  // The action row: the nearest ancestor with Like, Comment and Share.
  let row: Element | null = node;
  while (row && row !== body && row.querySelectorAll(SELECTORS.labelledIcon).length < ACTION_ROW_MIN_ICONS) row = row.parentElement;
  if (!row || row === body || !row.querySelector(SELECTORS.shareIcon)) return null;
  if (row.querySelectorAll(SELECTORS.likeIcon).length !== 1) return null;
  let block = row;
  for (let parent = block.parentElement; parent && parent !== body && !parent.matches('main, [role="main"], [role="dialog"]'); parent = parent.parentElement) {
    if (parent.querySelectorAll(SELECTORS.likeIcon).length > 1) break;
    block = parent;
  }
  postBlocks.add(block);
  return block;
}

/** A post block on a reel's own page (`/<user>/reel/<code>/` is not a Reels-viewer route) is a reel. */
function postBlockSurface(block: Element): UnitSurface {
  return parseMediaPath(block.ownerDocument.defaultView?.location.pathname ?? '')?.kind === 'reel' ? 'reels' : 'post';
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
    if (options.includePostPages && !options.includeReels) {
      // A re-rendered action row brings its Share icon along, so looking from Share is enough.
      const shares = root.matches(SELECTORS.shareIcon) ? [root] : Array.from(root.querySelectorAll(SELECTORS.shareIcon));
      for (const share of shares) {
        const block = postBlockFor(share);
        if (block) found.set(block, postBlockSurface(block));
      }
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
  const block = postBlockFor(control);
  if (block) return { element: block, surface: postBlockSurface(block) };
  const reel = reelUnitFor(control);
  return reel ? { element: reel, surface: 'reels' } : null;
}

/**
 * The number Instagram prints beside an action control (Share's count), when
 * it is a separate element right after it: at the control itself or one or two
 * levels up. Elements with an icon, button or link are never a count.
 */
export function countSiblingOf(control: Element): Element | null {
  // Instagram prints a count inside its own div[role="button"], so that role alone is not an action.
  const ACTION = 'svg, button, a';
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
 * The number printed right beside an action control, found by where it is on
 * screen instead of how the page nests it: directly under the control in a
 * column, or directly to its right in a row, and before the next action icon.
 * `box` is the control's rectangle, taken before anything hides it. Needs a
 * real layout, so it finds nothing where elements have no size.
 */
export function countByPosition(container: Element, control: Element, box: DOMRect): Element | null {
  if (box.width === 0 && box.height === 0) return null;
  const REACH = 56;
  const others = Array.from(container.querySelectorAll('svg')).filter((svg) => !control.contains(svg) && svg.getBoundingClientRect().width > 0);
  let best: { element: Element; gap: number } | null = null;
  for (const element of Array.from(container.querySelectorAll('*'))) {
    if (element.childElementCount > 0 || control.contains(element) || element.closest('[data-instahost]')) continue;
    if (!DISTRACTIONS.countPattern.test((element.textContent ?? '').trim())) continue;
    const r = element.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    const midX = r.left + r.width / 2;
    const midY = r.top + r.height / 2;
    const below = midX >= box.left - 8 && midX <= box.right + 8 && r.top >= box.bottom - 6 && r.top - box.bottom <= REACH;
    const beside = midY >= box.top - 8 && midY <= box.bottom + 8 && r.left >= box.right - 6 && r.left - box.right <= REACH;
    if (!below && !beside) continue;
    const gap = below ? r.top - box.bottom : r.left - box.right;
    // Another action's icon in between means the number belongs to that action.
    const blocked = others.some((svg) => {
      const s = svg.getBoundingClientRect();
      return below ? s.top >= box.bottom - 6 && s.top < r.top - 2 && Math.abs(s.left + s.width / 2 - midX) <= box.width : s.left >= box.right - 6 && s.left < r.left - 2 && Math.abs(s.top + s.height / 2 - midY) <= box.height;
    });
    if (!blocked && (!best || gap < best.gap)) best = { element, gap };
  }
  if (!best) return null;
  // Take the outermost wrapper that holds only this number, so no empty gap stays behind.
  let outer: Element = best.element;
  while (outer.parentElement && outer.parentElement !== container && !outer.parentElement.querySelector('svg') && (outer.parentElement.textContent ?? '').trim() === (best.element.textContent ?? '').trim()) {
    outer = outer.parentElement;
  }
  return outer;
}

/**
 * Mark a control placed in a vertical action column (the Reels side rail) so
 * it is centered with even spacing like its neighbors. Rows are left alone.
 */
export function markRail(control: HTMLElement, row: Element, win: Window): void {
  applyRail(control, row, isRailColumn(row, win));
}

/**
 * Whether an action row is a vertical column (the Reels side rail). Reads
 * layout only, so callers placing many controls can ask for every row first
 * and insert afterwards, instead of forcing a layout for each control.
 */
export function isRailColumn(row: Element, win: Window): boolean {
  const direction = win.getComputedStyle(row).flexDirection;
  if (direction === 'column' || direction === 'column-reverse') return true;
  // A plain block column: the first two children sit one under the other.
  const [first, second] = Array.from(row.children).filter((child) => !child.matches('[data-instahost], [data-instahost-control]'));
  if (!first || !second) return false;
  const a = first.getBoundingClientRect();
  return a.height > 0 && second.getBoundingClientRect().top >= a.bottom - 1;
}

/** Mark a control as placed in a rail column or not; writes only. */
export function applyRail(control: HTMLElement, row: Element, column: boolean): void {
  if (column) {
    control.setAttribute('data-rail', 'column');
    row.setAttribute('data-ih-rail', '');
  } else {
    control.removeAttribute('data-rail');
  }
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
  const shareCount = shareControl ? (countSiblingOf(shareControl) ?? countByPosition(element, shareControl, shareControl.getBoundingClientRect())) : null;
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
  if (postBlocks.has(unit.element)) {
    // A post without <article>: on its own page the address is the post; in a dialog, the post's own
    // time link (not a comment's /p/<code>/c/<id>/). The block itself may not hold that link.
    const fromPage = parseMediaPath(win.location.pathname);
    if (fromPage) return fromPage;
    for (const time of Array.from(unit.element.closest('[role="dialog"]')?.querySelectorAll(POST_TIME_LINK) ?? [])) {
      const href = time.closest('a')?.getAttribute('href') ?? '';
      if (!/^\/(?:[\w.]+\/)?(?:p|reel|tv)\/[\w-]+\/?$/.test(new URL(href, base).pathname)) continue;
      const ref = parseInstagramUrl(href, base);
      if (ref) return ref;
    }
    return null;
  }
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
