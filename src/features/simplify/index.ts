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
import { countByPosition, countSiblingOf } from '../../instagram/media';
import { queryWithin } from '../../instagram/query';
import { SIMPLIFY as SELECT } from '../../instagram/selectors';
import { coverStyles, PageCover } from '../../ui/page-cover';
import { SIMPLIFY } from '../catalog';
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

const STYLES = `[${TRIM_ATTR}] { display: none !important; }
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
    if (on.calls) for (const root of roots) trimCalls(root);
    if (on.repost) for (const root of roots) trimReposts(root);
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
  scope.add(dom.subscribe(process));
  if (doc.body) process([doc.body]);
}

export const simplifyModule: FeatureModule = {
  id: SIMPLIFY.id,
  styles: STYLES,
  start: startSimplify,
};
