/**
 * Notification history (FEATURES.md: notif.history). While Instagram's
 * Notifications panel is on screen, each notification row's text is kept for
 * the confirmed account (store.ts). Nothing is requested and nothing changes
 * on the page. Rows Instagram adds as you scroll are read as they arrive;
 * writes are batched to one per second at most.
 */
import type { FeatureContext, FeatureModule } from '../../core/feature';
import { ACCOUNT_SELECTORS, NOTIFICATIONS as SELECT, RESERVED_ROOT_PATHS } from '../../instagram/selectors';
import { NOTIFICATION_HISTORY } from '../catalog';
import { addNotifications, stableText, type NotificationRecord } from './store';

const USERNAME = /^[a-z0-9._]{1,30}$/;
const WRITE_DELAY_MS = 1000;

function profileOf(link: Element): string | null {
  const match = /^\/([^/?#]+)\/?$/.exec(link.getAttribute('href') ?? '');
  const name = match?.[1]?.toLowerCase();
  return name && USERNAME.test(name) && !RESERVED_ROOT_PATHS.has(name) ? name : null;
}

/** The Notifications panel holding `node`, or under `root`: the ancestor of its heading that holds profile links. */
export function findPanels(root: Element): Element[] {
  const panels = new Set<Element>();
  // Cheap first: most added subtrees (posts, reels) never mention the panel's heading.
  const text = root.textContent ?? '';
  if (!SELECT.titles.some((title) => text.includes(title))) return [];
  const headings = [root, ...Array.from(root.querySelectorAll(SELECT.headingCandidates))].filter(
    (el) =>
      el.childElementCount === 0 &&
      SELECT.titles.includes(el.textContent?.trim() ?? '') &&
      // The sidebar's own "Notifications" entry is a button or link, not the panel's heading.
      !el.closest('a, button, [role="button"], [role="link"]'),
  );
  for (const heading of headings) {
    let node: Element | null = heading.parentElement;
    for (let depth = 0; node && depth < SELECT.panelMaxDepth; depth++, node = node.parentElement) {
      if (node.matches('body, main, [role="main"]') || node.closest('[data-instahost]')) break;
      if (node.querySelector(ACCOUNT_SELECTORS.navAnchor)) break; // the navigation bar is never the panel
      if (node.querySelectorAll('a[href^="/"]').length >= 2) {
        panels.add(node);
        break;
      }
    }
  }
  return [...panels];
}

/** A row's own words: its text without buttons (Follow, Following) and without the age in <time>. */
export function rowText(row: Element): string {
  const parts: string[] = [];
  const walker = row.ownerDocument.createTreeWalker(row, 4 /* NodeFilter.SHOW_TEXT */);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    // Buttons (Follow, Confirm), the age, InstaHost's own nodes and icon titles ("Verified") are not words of the notification.
    if (node.parentElement?.closest('button, [role="button"], time, abbr, svg, [data-instahost]')) continue;
    parts.push(node.textContent ?? '');
  }
  return parts.join(' ');
}

/**
 * Notification rows in a panel. A row is the largest element around one age ("1h") that holds no
 * other age; it is about the first account it links to. Panels without ages fall back to the
 * largest element around one account's link with no other account in it.
 */
export function notificationRows(panel: Element): NotificationRecord[] {
  const ages = Array.from(panel.querySelectorAll(SELECT.age)).filter((el) => !el.closest('[data-instahost]'));
  return ages.length > 0 ? rowsByAge(panel, ages) : rowsByLink(panel);
}

function record(row: Element, user: string): NotificationRecord | null {
  const text = stableText(rowText(row));
  // A row that is only the username is a suggestion or a header, not a notification.
  if (!text || text.toLowerCase() === user || text.length > SELECT.maxText) return null;
  return { text, username: user, at: Date.now() };
}

function rowsByAge(panel: Element, ages: readonly Element[]): NotificationRecord[] {
  const out: NotificationRecord[] = [];
  const done = new Set<Element>();
  for (const age of ages) {
    let row: Element = age;
    for (let parent = row.parentElement; parent && parent !== panel && parent.querySelectorAll(SELECT.age).length === 1; parent = row.parentElement) {
      row = parent;
    }
    if (done.has(row)) continue;
    done.add(row);
    const user = Array.from(row.querySelectorAll('a[href^="/"]')).map(profileOf).find((name) => name !== null);
    if (!user) continue;
    const found = record(row, user);
    if (found) out.push(found);
  }
  return out;
}

function rowsByLink(panel: Element): NotificationRecord[] {
  const out: NotificationRecord[] = [];
  const done = new Set<Element>();
  for (const link of Array.from(panel.querySelectorAll('a[href^="/"]'))) {
    const user = profileOf(link);
    if (!user || link.closest('[data-instahost]')) continue;
    let row: Element = link;
    for (let depth = 0; depth < 8; depth++) {
      const parent: Element | null = row.parentElement;
      if (!parent || parent === panel) break;
      const others = Array.from(parent.querySelectorAll('a[href^="/"]')).some((a) => {
        const name = profileOf(a);
        return name !== null && name !== user;
      });
      if (others) break;
      row = parent;
    }
    if (done.has(row)) continue;
    done.add(row);
    const found = record(row, user);
    if (found) out.push(found);
  }
  return out;
}

function startNotificationHistory(ctx: FeatureContext): void {
  const { doc, scope, dom, account } = ctx;
  if (!account) return;
  let pending: NotificationRecord[] = [];
  let timer = false;

  const flush = () => {
    timer = false;
    const batch = pending;
    pending = [];
    if (batch.length === 0) return;
    void addNotifications(account, batch).catch(() => ctx.warn('notification history: not saved'));
  };
  const queue = (records: NotificationRecord[]) => {
    if (records.length === 0) return;
    pending.push(...records);
    if (!timer) {
      timer = true;
      scope.timeout(flush, WRITE_DELAY_MS);
    }
  };
  // Whatever was read but not yet written is written when the feature stops.
  scope.add(flush);

  /** Panels seen so far; rows added later inside one are read from it, without searching the page. */
  const known = new Set<Element>();
  const process = (roots: readonly Element[]) => {
    for (const panel of Array.from(known)) if (!panel.isConnected) known.delete(panel);
    const touched = new Set<Element>();
    for (const root of roots) {
      let inside = false;
      for (const panel of known) {
        if (panel.contains(root)) {
          touched.add(panel);
          inside = true;
        }
      }
      if (inside) continue;
      // A panel arrives as a whole subtree when it opens.
      for (const panel of findPanels(root)) {
        known.add(panel);
        touched.add(panel);
      }
    }
    for (const panel of touched) queue(notificationRows(panel));
  };
  scope.add(dom.subscribe(process));
  if (doc.body) process([doc.body]);
}

export const notificationHistoryModule: FeatureModule = {
  id: NOTIFICATION_HISTORY.id,
  start: startNotificationHistory,
};
