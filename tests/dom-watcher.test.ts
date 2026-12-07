import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DomWatcher } from '../src/instagram/dom-watcher';
import { NavigationWatcher } from '../src/instagram/navigation';

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

let watcher: DomWatcher;

beforeEach(() => {
  document.body.innerHTML = '<main id="root"></main>';
  history.replaceState(null, '', '/');
  watcher = new DomWatcher(document, { delayMs: 0 });
});

afterEach(() => {
  history.replaceState(null, '', '/');
});

describe('DomWatcher', () => {
  it('observes only while subscribed', () => {
    expect(watcher.observing).toBe(false);
    const unsubscribe = watcher.subscribe(() => undefined);
    expect(watcher.observing).toBe(true);
    unsubscribe();
    expect(watcher.observing).toBe(false);
  });

  it('delivers only the top-most added elements, batched', async () => {
    const batches: Element[][] = [];
    const unsubscribe = watcher.subscribe((roots) => batches.push([...roots]));
    const root = document.getElementById('root')!;
    const outer = document.createElement('section');
    const inner = document.createElement('article');
    root.append(outer);
    outer.append(inner);
    await tick();
    watcher.flushNow();
    const delivered = batches.flat();
    expect(delivered).toContain(outer);
    expect(delivered).not.toContain(inner);
    unsubscribe();
  });

  it('ignores nodes InstaHost injected', async () => {
    const listener = vi.fn();
    const unsubscribe = watcher.subscribe(listener);
    const own = document.createElement('button');
    own.setAttribute('data-instahost', '');
    document.body.append(own);
    await tick();
    watcher.flushNow();
    expect(listener).not.toHaveBeenCalled();
    unsubscribe();
  });

  it('collapses an oversized batch into one body delivery', async () => {
    const small = new DomWatcher(document, { delayMs: 0, maxPending: 3 });
    const batches: Element[][] = [];
    const unsubscribe = small.subscribe((roots) => batches.push([...roots]));
    for (let i = 0; i < 10; i++) document.body.append(document.createElement('div'));
    await tick();
    small.flushNow();
    expect(batches.flat()).toEqual([document.body]);
    unsubscribe();
  });

  it('keeps delivering to other subscribers when one throws', async () => {
    const onError = vi.fn();
    const safe = new DomWatcher(document, { delayMs: 0, onError });
    const good = vi.fn();
    const a = safe.subscribe(() => {
      throw new Error('boom');
    });
    const b = safe.subscribe(good);
    document.body.append(document.createElement('div'));
    await tick();
    safe.flushNow();
    expect(onError).toHaveBeenCalled();
    expect(good).toHaveBeenCalled();
    a();
    b();
  });
});

describe('DomWatcher: listeners removed during a flush', () => {
  it('does not call a listener that an earlier listener unsubscribed in the same flush', async () => {
    const late = vi.fn();
    let unsubscribeLate: () => void = () => undefined;
    // The first subscriber stops the second, as an account change stops every feature.
    const unsubscribeFirst = watcher.subscribe(() => unsubscribeLate());
    unsubscribeLate = watcher.subscribe(late);
    document.getElementById('root')!.append(document.createElement('section'));
    await tick();
    watcher.flushNow();
    expect(late).not.toHaveBeenCalled();
    unsubscribeFirst();
  });
});

describe('NavigationWatcher', () => {
  it('does not call a listener that an earlier listener unsubscribed for the same navigation', () => {
    const nav = new NavigationWatcher(window, watcher);
    const late = vi.fn();
    let unsubscribeLate: () => void = () => undefined;
    const unsubscribeFirst = nav.subscribe(() => unsubscribeLate());
    unsubscribeLate = nav.subscribe(late);
    history.pushState(null, '', '/explore/');
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(late).not.toHaveBeenCalled();
    unsubscribeFirst();
  });

  it('detects client-side navigation on the next DOM flush, without timers', async () => {
    const nav = new NavigationWatcher(window, watcher);
    const seen: string[] = [];
    const unsubscribe = nav.subscribe((url) => seen.push(url.pathname));
    history.pushState(null, '', '/reels/ABC/');
    document.body.append(document.createElement('div')); // Instagram re-renders on navigation
    await tick();
    watcher.flushNow();
    expect(seen).toEqual(['/reels/ABC/']);
    unsubscribe();
    expect(nav.active).toBe(false);
    expect(watcher.observing).toBe(false);
  });

  it('detects back and forward navigation via popstate', () => {
    const nav = new NavigationWatcher(window, watcher);
    const listener = vi.fn();
    const unsubscribe = nav.subscribe(listener);
    history.pushState(null, '', '/direct/inbox/');
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    history.pushState(null, '', '/');
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
