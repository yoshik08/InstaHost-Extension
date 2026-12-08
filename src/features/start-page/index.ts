/**
 * Start page (FEATURES.md: nav.launch-tab). When Instagram is opened fresh at
 * its Home address, go to the page the user chose instead: the Following or
 * Favorites feed, Messages, Explore, Reels, your profile or Saved.
 *
 * Only once per page load, only on a plain navigation (not a reload or
 * back/forward), only while the address is still exactly "/", and only in
 * the first seconds after loading. Instagram's own Home button, typing the
 * address again later, and going back all still reach Home.
 *
 * Where a navigation link for the page is on screen it is clicked, so
 * Instagram switches pages without reloading; otherwise the address is
 * replaced, without adding a history entry.
 */
import type { FeatureContext, FeatureModule } from '../../core/feature';
import { SIMPLIFY as NAV } from '../../instagram/selectors';
import { START_PAGE } from '../catalog';

export interface StartTarget {
  label: string;
  /** The address to open, or null when it needs an account and none is confirmed. */
  path(account: string | null): string | null;
  /** A navigation link that opens it in place, when Instagram shows one. */
  link?(account: string): string;
}

/** Choice values (stored numbers) to pages. Keep the catalog's choices in step. */
export const START_TARGETS: Readonly<Record<number, StartTarget>> = {
  1: { label: 'Following feed', path: () => '/?variant=following' },
  2: { label: 'Favorites feed', path: () => '/?variant=favorites' },
  3: { label: 'Messages', path: () => '/direct/inbox/', link: () => NAV.messagesLink },
  4: { label: 'Explore', path: () => '/explore/', link: () => NAV.exploreLink },
  5: { label: 'Reels', path: () => '/reels/', link: () => NAV.reelsLink },
  6: { label: 'Your profile', path: (a) => (a ? `/${a}/` : null), link: (a) => `a[href="/${CSS.escape(a)}/"]` },
  7: { label: 'Saved', path: (a) => (a ? `/${a}/saved/` : null) },
};

/** How long after loading a redirect may still happen. Later, the user is already using Home. */
export const START_WINDOW_MS = 15_000;

export interface LoadFacts {
  /** PerformanceNavigationTiming.type, or null when the browser does not say. */
  type: string | null;
  /** The address the document was loaded at. */
  initial: URL;
  /** The address now. */
  current: URL;
  /** Milliseconds since the document started loading. */
  sinceLoad: number;
}

/** Whether this page load is a fresh visit to plain Home. */
export function isFreshHome(facts: LoadFacts): boolean {
  if (facts.type !== null && facts.type !== 'navigate') return false;
  if (facts.sinceLoad > START_WINDOW_MS) return false;
  const plain = (url: URL) => url.pathname === '/' && url.search === '';
  return plain(facts.initial) && plain(facts.current);
}

function loadFacts(win: Window): LoadFacts {
  const entry = win.performance?.getEntriesByType?.('navigation')?.[0] as PerformanceNavigationTiming | undefined;
  const current = new URL(win.location.href);
  let initial = current;
  try {
    if (entry?.name) initial = new URL(entry.name);
  } catch {
    // Keep the current address.
  }
  return { type: entry?.type ?? null, initial, current, sinceLoad: win.performance?.now?.() ?? 0 };
}

/** Documents this feature has already considered: one decision per page load. */
const decided = new WeakSet<Document>();

function startStartPage(ctx: FeatureContext): void {
  const { doc, win, values, account } = ctx;
  if (decided.has(doc)) return;
  if (!isFreshHome(loadFacts(win))) {
    decided.add(doc);
    return;
  }
  const target = START_TARGETS[Number(values[START_PAGE.page])];
  const path = target?.path(account);
  // Not decided yet without an account: the feature restarts when the account is confirmed.
  if (target && !path) return;
  decided.add(doc);
  if (!target || !path) return;
  // Targets that need an account returned above without one, so '' is never used in a selector.
  const selector = target.link?.(account ?? '');
  const link = selector ? doc.querySelector<HTMLAnchorElement>(selector) : null;
  if (link && !link.closest('[data-instahost]')) link.click();
  else win.location.replace(path);
}

/** For tests: forget which documents were decided. */
export function resetStartPageForTests(doc: Document): void {
  decided.delete(doc);
}

export const startPageModule: FeatureModule = {
  id: START_PAGE.id,
  start: startStartPage,
};
