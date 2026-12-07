/**
 * Detects Instagram's client-side navigation without timer polling:
 * `popstate`, the Navigation API when present, and a location comparison
 * after each DOM-watcher flush (Instagram re-renders on every route change).
 * Listeners are attached only while there are subscribers.
 */
import type { DomWatcher } from './dom-watcher';

export type NavigationListener = (url: URL, previous: URL) => void;

interface NavigationLike extends EventTarget {}

export class NavigationWatcher {
  readonly #win: Window;
  readonly #dom: DomWatcher;
  #listeners = new Set<NavigationListener>();
  #href: string;
  #teardown: (() => void) | null = null;

  constructor(win: Window, dom: DomWatcher) {
    this.#win = win;
    this.#dom = dom;
    this.#href = win.location.href;
  }

  get url(): URL {
    return new URL(this.#win.location.href);
  }

  get active(): boolean {
    return this.#teardown !== null;
  }

  subscribe(listener: NavigationListener): () => void {
    this.#listeners.add(listener);
    if (!this.#teardown) this.#attach();
    return () => {
      this.#listeners.delete(listener);
      if (this.#listeners.size === 0) {
        this.#teardown?.();
        this.#teardown = null;
      }
    };
  }

  /** Compare the current location with the last one seen and notify on change. */
  check(): void {
    const href = this.#win.location.href;
    if (href === this.#href) return;
    const previous = new URL(this.#href);
    this.#href = href;
    const current = new URL(href);
    for (const listener of Array.from(this.#listeners)) {
      // Skip listeners removed by an earlier listener of the same notification.
      if (this.#listeners.has(listener)) listener(current, previous);
    }
  }

  #attach(): void {
    this.#href = this.#win.location.href;
    const onChange = () => this.check();
    this.#win.addEventListener('popstate', onChange);
    const navigation = (this.#win as Window & { navigation?: NavigationLike }).navigation;
    navigation?.addEventListener('navigatesuccess', onChange);
    const unsubscribeDom = this.#dom.subscribe(onChange);
    this.#teardown = () => {
      this.#win.removeEventListener('popstate', onChange);
      navigation?.removeEventListener('navigatesuccess', onChange);
      unsubscribeDom();
    };
  }
}
