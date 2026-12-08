/**
 * Regression test for CLAUDE.md "bounded caches" and "release observers and
 * listeners": a running feature's scope must not collect more cleanups as the
 * page changes. Each feature runs alone through rounds of new posts and reels
 * and client-side navigation (Home, Reels, Messages), like the perf workload;
 * its registered cleanups after 12 rounds must equal those after 4.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { FeatureHost } from '../src/core/feature-host';
import { resolveValues } from '../src/core/settings/resolve';
import type { ExtensionState } from '../src/core/settings/types';
import { ALL_SETTINGS, FEATURES } from '../src/features/catalog';
import { FEATURE_MODULES } from '../src/features/runtime';
import { feedPage, feedPost, reelItem, videoPost } from './fixtures/instagram';

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
let host: FeatureHost | null = null;

beforeEach(() => {
  fakeBrowser.reset();
  globalThis.fetch = vi.fn(async () => new Response('{}', { status: 200 })) as never;
  window.history.replaceState(null, '', '/');
  document.body.innerHTML = feedPage(feedPost('START'));
});
afterEach(() => {
  host?.stopAll();
  host = null;
  vi.useRealTimers();
});

async function round(n: number): Promise<void> {
  const main = document.querySelector('main')!;
  const posts = [feedPost(`P${n}a`), feedPost(`P${n}b`), videoPost(`V${n}`), reelItem(`R${n}`, { withCaptionOverlay: true })].join('');
  document.querySelector('.feed')?.insertAdjacentHTML('beforeend', posts);
  await tick();
  host!.dom.flushNow();
  for (const path of ['/reels/', '/direct/inbox/', '/']) {
    window.history.pushState(null, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
    main.innerHTML = path === '/' ? `<div class="feed">${posts}</div>` : `<section>${path}</section>`;
    await tick();
    host!.dom.flushNow();
  }
}

const switchable = FEATURES.filter((f) => f.masterSetting);

describe('bounded scopes', () => {
  it.each(switchable.map((f) => [f.id, f.masterSetting!] as const))('%s does not collect cleanups as the page changes', async (id, master) => {
    // Start page would navigate away from Home: it decides once, before any round.
    const values = resolveValues(Object.fromEntries([...switchable.map((f) => [f.masterSetting!, false]), [master, true]]), ALL_SETTINGS);
    const state: ExtensionState = { killSwitch: false, profileId: 'default', account: 'fixture.user', values };
    host = new FeatureHost(FEATURE_MODULES.filter((m) => m.id === id), FEATURES, { doc: document, win: window }, { domDelayMs: 0 });
    host.apply(state);
    for (let n = 0; n < 4; n++) await round(n);
    const early = host.registeredCounts()[id];
    for (let n = 4; n < 12; n++) await round(n);
    const late = host.registeredCounts()[id];
    expect({ id, late }).toEqual({ id, late: early });
  });
});

describe('bounded scopes, every feature together', () => {
  it('no running feature collects cleanups as the page changes', async () => {
    const values = resolveValues(
      Object.fromEntries(switchable.filter((f) => !['startPage', 'reelAutoScroll'].includes(f.id)).map((f) => [f.masterSetting!, true])),
      ALL_SETTINGS,
    );
    host = new FeatureHost(FEATURE_MODULES, FEATURES, { doc: document, win: window }, { domDelayMs: 0 });
    host.apply({ killSwitch: false, profileId: 'default', account: 'fixture.user', values });
    for (let n = 0; n < 4; n++) await round(n);
    const early = host.registeredCounts();
    for (let n = 4; n < 12; n++) await round(n);
    expect(host.registeredCounts()).toEqual(early);
  });
});
