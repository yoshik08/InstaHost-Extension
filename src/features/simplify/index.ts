/**
 * Simplify Instagram (FEATURES.md: nav.simplify). Hides chosen parts of
 * Instagram with one attribute of its own (`data-instahost-trim`) and one
 * stylesheet, so stopping restores everything without a reload:
 *
 * - sidebar entries (nav.hide-tabs): Reels and Explore by href, Create by label;
 * - call buttons in conversations (dm.hide-call-buttons);
 * - Messages-only mode (msg.messages-only): every sidebar entry except
 *   Messages, the profile and the "More" group is hidden, and Home, Explore
 *   and Reels are covered by a note with "Open messages" (a click on
 *   Instagram's own Messages link, so navigation stays in the page) and
 *   "Show this page" (until the next navigation).
 */
import type { FeatureContext, FeatureModule } from '../../core/feature';
import { findNavigation } from '../../instagram/account';
import { countByPosition, countSiblingOf, isReelsRoute } from '../../instagram/media';
import { queryWithin } from '../../instagram/query';
import { NAV_ORDER, SIMPLIFY as SELECT } from '../../instagram/selectors';
import { coverStyles, PageCover } from '../../ui/page-cover';
import { NAV_ORDERS, SIMPLIFY } from '../catalog';
import { msUntilNextEdge, scheduleActive } from './schedule';

export const TRIM_ATTR = 'data-instahost-trim';
export const COVER_NAME = 'messages-only-note';
const COVER_HIDE_ATTR = 'data-instahost-trim-cover';

/** The nav item wrapping a link: widened while the wrapper holds no other control. */
export function navItemFor(control: Element, nav: Element): Element {
  let item = control;
  for (let depth = 0; depth < SELECT.itemMaxDepth; depth++) {
    const parent = item.parentElement;
    if (!parent || parent === nav || !nav.contains(parent)) break;
    if (parent.querySelectorAll(SELECT.clickable).length > 1) break;
    item = parent;
  }
  return item;
}

export const ORDER_ATTR = 'data-instahost-order';

/**
 * The element of the sidebar's entry list that holds `entry`: the ancestor
 * whose parent also holds other sidebar links. That parent is the flex list
 * Instagram lays the entries out in, so CSS order moves the entry within it.
 */
export function listChildOf(entry: Element, nav: Element): Element | null {
  let node: Element = entry;
  for (let depth = 0; depth < NAV_ORDER.maxDepth; depth++) {
    const parent = node.parentElement;
    if (!parent || !nav.contains(parent)) return null;
    const links = parent.querySelectorAll(SELECT.clickable).length;
    if (links > node.querySelectorAll(SELECT.clickable).length + (node.matches(SELECT.clickable) ? 1 : 0)) return node;
    node = parent;
  }
  return null;
}

const ORDER_STYLES = [0, 1, 2, 3].map((index) => `[${ORDER_ATTR}="${index}"] { order: ${index - 10} !important; }`).join('\n');

const STYLES = `[${TRIM_ATTR}] { display: none !important; }
${ORDER_STYLES}
${coverStyles(COVER_NAME, COVER_HIDE_ATTR)}`;

function startSimplify(ctx: FeatureContext): void {
  const { doc, scope, values, dom, nav } = ctx;
  const on = {
    reels: values[SIMPLIFY.reelsTab] === true,
    explore: values[SIMPLIFY.exploreTab] === true,
    create: values[SIMPLIFY.createTab] === true,
    calls: values[SIMPLIFY.callButtons] === true,
    messagesOnly: values[SIMPLIFY.messagesOnly] === true,
    repost: values[SIMPLIFY.repostButton] === true,
    save: values[SIMPLIFY.saveButton] === true,
    share: values[SIMPLIFY.shareButton] === true,
  };
  const schedule = Number(values[SIMPLIFY.messagesOnlySchedule] ?? 0);
  /** Messages-only mode is on and its schedule applies now. */
  let focus = on.messagesOnly && scheduleActive(schedule, new Date());
  let revealed = false;

  const hide = (element: Element) => element.setAttribute(TRIM_ATTR, '');
  scope.add(() => {
    for (const element of Array.from(doc.querySelectorAll(`[${TRIM_ATTR}]`))) element.removeAttribute(TRIM_ATTR);
  });

  const clickableOf = (node: Element) => node.closest(SELECT.clickable) ?? node;

  const trimNavigation = () => {
    const bar = findNavigation(doc);
    if (!bar) return;
    const targets: Element[] = [];
    const add = (selector: string, viaIcon = false) => {
      for (const node of Array.from(bar.querySelectorAll(selector))) targets.push(viaIcon ? clickableOf(node) : node);
    };
    if (on.reels || focus) add(SELECT.reelsLink);
    if (on.explore || focus) add(SELECT.exploreLink);
    if (on.create || focus) add(SELECT.createIcon, true);
    if (focus) {
      add(SELECT.homeLink);
      add(SELECT.searchIcon, true);
      add(SELECT.notificationsIcon, true);
    }
    for (const target of targets) {
      if (target.closest('[data-instahost]')) continue;
      hide(navItemFor(target, bar));
    }
  };

  // Sidebar order: the chosen entries get a negative CSS order, so they lead and the rest keep Instagram's order.
  const order = NAV_ORDERS.find((o) => o.value === Number(values[SIMPLIFY.navOrder] ?? 0))?.first ?? [];
  const orderNavigation = () => {
    if (order.length === 0) return;
    const bar = findNavigation(doc);
    if (!bar) return;
    const entryFor = (key: (typeof order)[number]): Element | null => {
      if (key === 'profile') return ctx.account ? bar.querySelector(`a[href="/${CSS.escape(ctx.account)}/"]`) : null;
      if (key === 'notifications') return bar.querySelector(NAV_ORDER.notifications)?.closest(SELECT.clickable) ?? null;
      return bar.querySelector(NAV_ORDER[key]);
    };
    order.forEach((key, index) => {
      const entry = entryFor(key);
      if (!entry || entry.closest('[data-instahost]')) return;
      const item = listChildOf(entry, bar);
      if (item && item.getAttribute(ORDER_ATTR) !== String(index)) item.setAttribute(ORDER_ATTR, String(index));
    });
  };
  if (order.length > 0) {
    scope.add(() => {
      for (const element of Array.from(doc.querySelectorAll(`[${ORDER_ATTR}]`))) element.removeAttribute(ORDER_ATTR);
    });
  }

  const trimReposts = (root: ParentNode) => {
    for (const icon of queryWithin(root, SELECT.repostIcon)) {
      const control = icon.closest(SELECT.clickable);
      if (control && !control.closest('[data-instahost]') && control.querySelectorAll('svg[aria-label]').length === 1) {
        // Find the number while the button is still on screen: hiding it moves everything.
        const box = control.getBoundingClientRect();
        let row: Element | null = control.parentElement;
        for (let depth = 0; row && depth < 6 && row.querySelectorAll('svg[aria-label]').length < 3; depth++) row = row.parentElement;
        const count = countSiblingOf(control) ?? (row ? countByPosition(row, control, box) : null);
        hide(control);
        // The repost count is its own element beside the button; hide it too, or a bare number stays behind.
        if (count) hide(count);
      }
    }
  };

  /** Save and Share: the control holding only that icon (ui.post-reel-buttons). */
  const trimActions = (root: ParentNode) => {
    const selectors: string[] = [];
    if (on.save) selectors.push(SELECT.saveIcon);
    if (on.share) selectors.push(SELECT.shareIcon);
    const bar = findNavigation(doc);
    for (const selector of selectors) {
      for (const icon of queryWithin(root, selector)) {
        const control = icon.closest(SELECT.clickable);
        if (!control || control.closest('[data-instahost]') || control.querySelectorAll('svg[aria-label]').length !== 1) continue;
        // A Share or Save inside the sidebar or a dialog's menu is not a post's action button.
        if (bar?.contains(control)) continue;
        hide(control);
      }
    }
  };

  const trimCalls = (root: ParentNode) => {
    for (const icon of queryWithin(root, SELECT.callIcon)) {
      const control = icon.closest(SELECT.clickable);
      if (control && !control.closest('[data-instahost]')) hide(control);
    }
  };

  const cover = on.messagesOnly
    ? new PageCover(doc, scope, {
        name: COVER_NAME,
        hideAttr: COVER_HIDE_ATTR,
        title: 'Messages-only mode',
        body: 'InstaHost is keeping your feed, Explore and Reels out of the way. Your messages are one click away.',
        actions: [
          {
            label: 'Open messages',
            primary: true,
            run: () => {
              const link = doc.querySelector<HTMLAnchorElement>(SELECT.messagesLink);
              if (link) link.click();
              else doc.defaultView?.location.assign('/direct/inbox/');
            },
          },
          {
            label: 'Show this page',
            run: () => {
              revealed = true;
              updateCover();
              doc.querySelector<HTMLElement>('main a[href], main button')?.focus();
            },
          },
        ],
      })
    : null;

  const updateCover = () => {
    if (!cover) return;
    const main = doc.querySelector('main');
    const active = focus && !revealed && main !== null && (SELECT.feedPaths as readonly string[]).includes(nav.url.pathname);
    if (active && main) cover.show(main);
    else if (cover.shown) cover.hide(doc);
  };

  const process = (roots: readonly Element[]) => {
    if (on.reels || on.explore || on.create || focus) trimNavigation();
    orderNavigation();
    if (on.calls) for (const root of roots) trimCalls(root);
    if (on.repost) for (const root of roots) trimReposts(root);
    if (on.save || on.share) for (const root of roots) trimActions(root);
    updateCover();
  };

  if (on.messagesOnly) {
    scope.add(
      nav.subscribe(() => {
        revealed = false;
        updateCover();
      }),
    );
    // One timer for the schedule's next edge, not a poll: then trim or restore the navigation again.
    const plan = () => {
      const wait = msUntilNextEdge(schedule, new Date());
      if (wait === null) return;
      scope.timeout(() => {
        const next = scheduleActive(schedule, new Date());
        if (next !== focus) {
          focus = next;
          for (const element of Array.from(doc.querySelectorAll(`[${TRIM_ATTR}]`))) element.removeAttribute(TRIM_ATTR);
          if (doc.body) process([doc.body]);
        }
        plan();
      }, Math.min(wait + 1000, 2 ** 31 - 1));
    };
    plan();
  }
  // Reels scroll lock: wheel and keys that would move to another reel are stopped on Reels pages only.
  if (values[SIMPLIFY.lockReels] === true) {
    /** A panel that scrolls on its own and holds no video (comments, a menu) keeps its wheel. */
    const insideOtherScroller = (target: Element | null): boolean => {
      for (let el = target; el && el !== doc.body && el !== doc.documentElement; el = el.parentElement) {
        if (el.scrollHeight <= el.clientHeight + 1) continue;
        const overflow = ctx.win.getComputedStyle(el).overflowY;
        if ((overflow === 'auto' || overflow === 'scroll') && !el.querySelector('video')) return true;
        if (el.querySelector('video')) return false;
      }
      return false;
    };
    const onReels = () => isReelsRoute(nav.url.pathname);
    const typing = (target: EventTarget | null) =>
      !!(target as Element | null)?.closest?.('input, textarea, select, [contenteditable="true"], [role="textbox"]');
    scope.listen(
      doc,
      'wheel',
      (event) => {
        if (!onReels() || (event.target as Element | null)?.closest?.('[role="dialog"], [data-instahost]')) return;
        if (insideOtherScroller(event.target as Element | null)) return;
        event.preventDefault();
        event.stopPropagation();
      },
      { capture: true, passive: false },
    );
    scope.listen(
      doc,
      'keydown',
      (event) => {
        const key = event as KeyboardEvent;
        if (!onReels() || typing(key.target) || key.ctrlKey || key.metaKey || key.altKey) return;
        if (!(SELECT.reelScrollKeys as readonly string[]).includes(key.key)) return;
        key.preventDefault();
        key.stopPropagation();
      },
      { capture: true },
    );
  }

  scope.add(dom.subscribe(process));
  if (doc.body) process([doc.body]);
}

export const simplifyModule: FeatureModule = {
  id: SIMPLIFY.id,
  styles: STYLES,
  start: startSimplify,
};
