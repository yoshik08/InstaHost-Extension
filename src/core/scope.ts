/**
 * A Scope owns every resource a feature creates: listeners, observer
 * subscriptions, timers and injected nodes. Disposing the scope releases all
 * of them, so stopping a feature cannot leave work behind.
 */
export type Disposer = () => void;

let liveScopes = 0;

/** Number of scopes created and not yet disposed. Used by tests and diagnostics. */
export function getLiveScopeCount(): number {
  return liveScopes;
}

export class Scope {
  #disposers: Disposer[] = [];
  #controller = new AbortController();
  #disposed = false;
  #timers = new Set<ReturnType<typeof setTimeout>>();

  constructor() {
    liveScopes++;
  }

  get disposed(): boolean {
    return this.#disposed;
  }

  /** Aborted when the scope is disposed. Pass to addEventListener or fetch. */
  get signal(): AbortSignal {
    return this.#controller.signal;
  }

  /** Number of pending timers. Used by tests. */
  get pendingTimers(): number {
    return this.#timers.size;
  }

  /** Number of cleanups registered. Used by tests: it must not grow with page activity. */
  get registeredCount(): number {
    return this.#disposers.length;
  }

  /** Register cleanup. Runs immediately if the scope is already disposed. */
  add(disposer: Disposer): void {
    if (this.#disposed) {
      safeRun(disposer);
      return;
    }
    this.#disposers.push(disposer);
  }

  listen<K extends keyof DocumentEventMap>(
    target: Document,
    type: K,
    handler: (event: DocumentEventMap[K]) => void,
    options?: AddEventListenerOptions,
  ): void;
  listen<K extends keyof WindowEventMap>(
    target: Window,
    type: K,
    handler: (event: WindowEventMap[K]) => void,
    options?: AddEventListenerOptions,
  ): void;
  listen(
    target: EventTarget,
    type: string,
    handler: (event: Event) => void,
    options?: AddEventListenerOptions,
  ): void;
  listen(
    target: EventTarget,
    type: string,
    handler: (event: never) => void,
    options: AddEventListenerOptions = {},
  ): void {
    if (this.#disposed) return;
    const listener = handler as EventListener;
    target.addEventListener(type, listener, { ...options, signal: this.#controller.signal });
    // Explicit removal as well as the signal, for environments without signal support.
    this.#disposers.push(() => target.removeEventListener(type, listener, options));
  }

  timeout(callback: () => void, ms: number): ReturnType<typeof setTimeout> | undefined {
    if (this.#disposed) return undefined;
    const id = setTimeout(() => {
      this.#timers.delete(id);
      callback();
    }, ms);
    this.#timers.add(id);
    return id;
  }

  clearTimeout(id: ReturnType<typeof setTimeout> | undefined): void {
    if (id === undefined) return;
    clearTimeout(id);
    this.#timers.delete(id);
  }

  /** Track a node InstaHost inserted so it is removed on dispose. */
  own<T extends Node>(node: T): T {
    this.add(() => node.parentNode?.removeChild(node));
    return node;
  }

  /** Create a child scope that is disposed with this one. */
  child(): Scope {
    const child = new Scope();
    this.add(() => child.dispose());
    return child;
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    liveScopes--;
    for (const id of this.#timers) clearTimeout(id);
    this.#timers.clear();
    this.#controller.abort();
    const disposers = this.#disposers.splice(0).reverse();
    for (const disposer of disposers) safeRun(disposer);
  }
}

function safeRun(fn: Disposer): void {
  try {
    fn();
  } catch {
    // Cleanup must continue even if one disposer fails.
  }
}
