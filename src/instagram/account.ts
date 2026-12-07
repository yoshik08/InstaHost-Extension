/**
 * Detects the signed-in Instagram account from the page's own navigation bar.
 * Never reads cookies, storage or network responses. See ARCHITECTURE.md
 * ("Accounts and settings profiles") and COMPATIBILITY.md ("Account detection").
 */
import { accountKey } from '../core/accounts/directory';
import type { DomWatcher } from './dom-watcher';
import { ACCOUNT_SELECTORS, NAV_MAX_DEPTH, RESERVED_ROOT_PATHS } from './selectors';

const INSTAGRAM_HOSTS = new Set(['www.instagram.com', 'instagram.com']);

/** Lower-case username when `href` is a link to an Instagram profile root, else null. */
export function usernameFromHref(href: string): string | null {
  let url: URL;
  try {
    url = new URL(href, 'https://www.instagram.com/');
  } catch {
    return null;
  }
  if (!INSTAGRAM_HOSTS.has(url.hostname)) return null;
  const match = /^\/([^/]+)\/?$/.exec(url.pathname);
  if (!match?.[1]) return null;
  const key = accountKey(decodeURIComponentSafe(match[1]));
  if (!key || RESERVED_ROOT_PATHS.has(key)) return null;
  return key;
}

function decodeURIComponentSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** The navigation bar: the smallest ancestor of an Explore link that also holds a Reels link. */
export function findNavigation(doc: Document): Element | null {
  for (const anchor of Array.from(doc.querySelectorAll(ACCOUNT_SELECTORS.navAnchor))) {
    let node = anchor.parentElement;
    for (let depth = 0; node && depth < NAV_MAX_DEPTH; depth++, node = node.parentElement) {
      if (!node.querySelector(ACCOUNT_SELECTORS.navCompanion)) continue;
      if (node.matches(ACCOUNT_SELECTORS.notNavigation) || node.querySelector(ACCOUNT_SELECTORS.notNavigation)) break;
      return node;
    }
  }
  return null;
}

export interface DetectedAccount {
  account: string;
  /** The profile link it was read from; used to skip work while it is unchanged. */
  anchor: Element;
}

/**
 * The signed-in account, or null when it cannot be told with certainty: no
 * navigation bar (login page, full-screen story viewer), no profile link, or
 * links to more than one profile.
 */
export function detectAccountIn(doc: Document): DetectedAccount | null {
  const nav = findNavigation(doc);
  if (!nav) return null;
  let found: DetectedAccount | null = null;
  for (const link of Array.from(nav.querySelectorAll(ACCOUNT_SELECTORS.link))) {
    if (!link.querySelector(ACCOUNT_SELECTORS.avatar)) continue;
    const account = usernameFromHref(link.getAttribute('href') ?? '');
    if (!account) continue;
    if (found && found.account !== account) return null;
    found ??= { account, anchor: link };
  }
  return found;
}

export function detectAccount(doc: Document): string | null {
  return detectAccountIn(doc)?.account ?? null;
}

/**
 * Follows the signed-in account while started. Re-checks after each batch of
 * DOM changes; while the profile link it last read is still in the page with
 * the same href, a check costs two attribute reads.
 *
 * Detection is sticky: once an account is seen, losing the navigation bar
 * (for example in the story viewer) keeps it. Only a different account
 * changes it.
 */
export class AccountWatcher {
  readonly #doc: Document;
  readonly #dom: DomWatcher;
  readonly #onChange: (account: string) => void;
  #current: string | null = null;
  #anchor: Element | null = null;
  #anchorHref: string | null = null;
  #unsubscribe: (() => void) | null = null;

  constructor(doc: Document, dom: DomWatcher, onChange: (account: string) => void) {
    this.#doc = doc;
    this.#dom = dom;
    this.#onChange = onChange;
  }

  get current(): string | null {
    return this.#current;
  }

  get running(): boolean {
    return this.#unsubscribe !== null;
  }

  /** Start following and check once now. */
  start(): void {
    if (!this.#unsubscribe) this.#unsubscribe = this.#dom.subscribe(() => this.check());
    this.check();
  }

  stop(): void {
    this.#unsubscribe?.();
    this.#unsubscribe = null;
    this.#anchor = null;
    this.#anchorHref = null;
  }

  check(): void {
    if (this.#anchor?.isConnected && this.#anchor.getAttribute('href') === this.#anchorHref) return;
    const detected = detectAccountIn(this.#doc);
    if (!detected) {
      this.#anchor = null;
      return;
    }
    this.#anchor = detected.anchor;
    this.#anchorHref = detected.anchor.getAttribute('href');
    if (detected.account === this.#current) return;
    this.#current = detected.account;
    this.#onChange(detected.account);
  }
}
