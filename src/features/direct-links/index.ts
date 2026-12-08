/**
 * Direct outside links (FEATURES.md: links.strip-tracking-opened). Instagram
 * Web sends links to other sites through its redirect,
 * https://l.instagram.com/?u=<address>&e=<token>, which records the click.
 * With this on, those links go straight to the address, optionally with
 * tracking parameters removed.
 *
 * The redirect also screens links against Meta's list of harmful sites;
 * skipping it skips that check, which is why this is off by default and the
 * dashboard says so. Only http and https addresses are ever used.
 *
 * Links are rewritten as they appear (so hovering, copying and middle-clicking
 * show the real address), and a capture-phase click handler opens the real
 * address even if Instagram rendered the link again in the meantime.
 */
import type { FeatureContext, FeatureModule } from '../../core/feature';
import { queryWithin } from '../../instagram/query';
import { DIRECT_LINKS } from '../catalog';

const SHIM_HOSTS = new Set(['l.instagram.com', 'l.facebook.com']);
export const REWRITTEN_ATTR = 'data-instahost-direct';

/** Query parameters that only identify a click or a campaign. */
export const TRACKING_PARAMS: readonly string[] = [
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'utm_id', 'utm_name',
  'fbclid', 'gclid', 'igshid', 'igsh', 'mibextid', 'mc_cid', 'mc_eid', '_hsenc', '_hsmi', 'si',
];

/** The address an Instagram redirect link points to, or null when it is not one (or not http/https). */
export function unshim(href: string): string | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  const isShim = SHIM_HOSTS.has(url.hostname) || (url.hostname === 'www.instagram.com' && url.pathname.startsWith('/linkshim/'));
  if (!isShim) return null;
  const target = url.searchParams.get('u');
  if (!target) return null;
  try {
    const out = new URL(target);
    return out.protocol === 'https:' || out.protocol === 'http:' ? out.href : null;
  } catch {
    return null;
  }
}

/** The address without tracking parameters (others, the path and the fragment are kept). */
export function stripTracking(href: string): string {
  try {
    const url = new URL(href);
    // forEach, not the keys() iterator: Firefox content scripts cannot spread that iterator (it throws).
    const names: string[] = [];
    url.searchParams.forEach((_value, name) => names.push(name));
    for (const name of names) {
      if (TRACKING_PARAMS.includes(name.toLowerCase())) url.searchParams.delete(name);
    }
    return url.href;
  } catch {
    return href;
  }
}

function startDirectLinks(ctx: FeatureContext): void {
  const { doc, win, scope, values, dom } = ctx;
  const strip = values[DIRECT_LINKS.stripTracking] !== false;
  const direct = (href: string) => {
    const target = unshim(href);
    return target ? (strip ? stripTracking(target) : target) : null;
  };

  /** Original hrefs, to put back when the feature stops. */
  const originals = new WeakMap<HTMLAnchorElement, string>();
  const rewritten = new Set<HTMLAnchorElement>();
  const SHIM_LINKS = 'a[href*="l.instagram.com"], a[href*="/linkshim/"], a[href*="l.facebook.com"]';
  const rewrite = (root: ParentNode) => {
    for (const link of queryWithin<HTMLAnchorElement>(root, SHIM_LINKS)) {
      if (link.closest('[data-instahost]')) continue;
      const target = direct(link.href);
      if (!target) continue;
      originals.set(link, link.getAttribute('href') ?? link.href);
      link.setAttribute('href', target);
      link.setAttribute(REWRITTEN_ATTR, '');
      rewritten.add(link);
    }
  };

  // Clicks on a link Instagram rendered again (with the redirect) still go straight to the address.
  scope.listen(
    doc,
    'click',
    (event) => {
      if (event.defaultPrevented || event.button !== 0) return;
      const link = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!link || link.closest('[data-instahost]')) return;
      const target = direct(link.href);
      if (!target) return;
      event.preventDefault();
      event.stopPropagation();
      win.open(target, '_blank', 'noopener,noreferrer');
    },
    { capture: true },
  );

  rewrite(doc);
  scope.add(
    dom.subscribe((roots) => {
      for (const link of rewritten) if (!link.isConnected) rewritten.delete(link);
      for (const root of roots) rewrite(root);
    }),
  );
  scope.add(() => {
    for (const link of rewritten) {
      const original = originals.get(link);
      if (original) link.setAttribute('href', original);
      link.removeAttribute(REWRITTEN_ATTR);
    }
    rewritten.clear();
  });
}

export const directLinksModule: FeatureModule = {
  id: DIRECT_LINKS.id,
  start: startDirectLinks,
};
