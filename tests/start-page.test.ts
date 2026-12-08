import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { FeatureHost } from '../src/core/feature-host';
import { resolveValues } from '../src/core/settings/resolve';
import type { ExtensionState } from '../src/core/settings/types';
import { ALL_SETTINGS, FEATURES, START_PAGE } from '../src/features/catalog';
import { isFreshHome, resetStartPageForTests, START_TARGETS, START_WINDOW_MS } from '../src/features/start-page';
import { FEATURE_MODULES } from '../src/features/runtime';
import { feedPage, FIXTURE_ACCOUNT } from './fixtures/instagram';

const BASE = 'https://www.instagram.com';
const url = (path: string) => new URL(path, BASE);
let host: FeatureHost;
let replace: ReturnType<typeof vi.fn>;
let navType: string | null;
let sinceLoad: number;
let initialPath: string;

const state = (page: number, account: string | null = 'alice', enabled = true): ExtensionState => ({
  killSwitch: false,
  profileId: 'default',
  account,
  values: resolveValues({ [START_PAGE.enabled]: enabled, [START_PAGE.page]: page }, ALL_SETTINGS),
});

/** A window whose load facts and location.replace the test controls; everything else is the real test window. */
function fakeWindow(): Window {
  return new Proxy(window, {
    get(target, key) {
      if (key === 'location') {
        return { get href() { return window.location.href; }, replace };
      }
      if (key === 'performance') {
        return {
          now: () => sinceLoad,
          getEntriesByType: (type: string) => (type === 'navigation' && navType ? [{ type: navType, name: `${BASE}${initialPath}` }] : []),
        };
      }
      const value = Reflect.get(target, key, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

const start = (s: ExtensionState) => {
  host = new FeatureHost(FEATURE_MODULES.filter((m) => m.id === START_PAGE.id), FEATURES, { doc: document, win: fakeWindow() }, { domDelayMs: 0 });
  host.apply(s);
};

beforeEach(() => {
  fakeBrowser.reset();
  window.history.replaceState(null, '', '/');
  document.body.innerHTML = feedPage();
  resetStartPageForTests(document);
  replace = vi.fn();
  navType = 'navigate';
  sinceLoad = 800;
  initialPath = '/';
});
afterEach(() => host?.stopAll());

describe('isFreshHome', () => {
  const facts = (over: Partial<Parameters<typeof isFreshHome>[0]> = {}) => ({ type: 'navigate', initial: url('/'), current: url('/'), sinceLoad: 500, ...over });
  it('is true only for a plain, fresh, recent visit to Home', () => {
    expect(isFreshHome(facts())).toBe(true);
    expect(isFreshHome(facts({ type: null }))).toBe(true);
    expect(isFreshHome(facts({ type: 'reload' }))).toBe(false);
    expect(isFreshHome(facts({ type: 'back_forward' }))).toBe(false);
    expect(isFreshHome(facts({ initial: url('/explore/') }))).toBe(false);
    expect(isFreshHome(facts({ current: url('/explore/') }))).toBe(false);
    expect(isFreshHome(facts({ initial: url('/?variant=following') }))).toBe(false);
    expect(isFreshHome(facts({ sinceLoad: START_WINDOW_MS + 1 }))).toBe(false);
  });
});

describe('Start page', () => {
  it('is off by default and then leaves Home alone', () => {
    start(state(3, 'alice', false));
    expect(replace).not.toHaveBeenCalled();
    expect(resolveValues({}, ALL_SETTINGS)[START_PAGE.enabled]).toBe(false);
  });

  it('opens the Following feed by replacing the address', () => {
    start(state(1));
    expect(replace).toHaveBeenCalledWith('/?variant=following');
  });

  it('clicks Instagram’s own Messages link when it is on screen, without reloading', () => {
    const clicks = vi.fn((event: Event) => event.preventDefault());
    document.querySelector('a[href="/direct/inbox/"]')!.addEventListener('click', clicks);
    start(state(3));
    expect(clicks).toHaveBeenCalledTimes(1);
    expect(replace).not.toHaveBeenCalled();
  });

  it('falls back to the address when the link is not rendered', () => {
    document.querySelector('a[href="/reels/"]')!.remove();
    start(state(5));
    expect(replace).toHaveBeenCalledWith('/reels/');
  });

  it('opens your own profile and Saved only with a confirmed account', () => {
    const clicks = vi.fn((event: Event) => event.preventDefault());
    document.querySelector('[data-test="nav-profile"]')!.addEventListener('click', clicks);
    start(state(6, FIXTURE_ACCOUNT));
    expect(clicks).toHaveBeenCalledTimes(1);
    host.stopAll();

    resetStartPageForTests(document);
    start(state(7, null));
    expect(replace).not.toHaveBeenCalled();
    host.stopAll();

    resetStartPageForTests(document);
    start(state(7));
    expect(replace).toHaveBeenCalledWith('/alice/saved/');
  });

  it('does nothing on a reload, back/forward, another page, or late', () => {
    for (const setup of [
      () => (navType = 'reload'),
      () => (navType = 'back_forward'),
      () => (initialPath = '/explore/'),
      () => (sinceLoad = START_WINDOW_MS + 100),
    ]) {
      navType = 'navigate';
      initialPath = '/';
      sinceLoad = 800;
      setup();
      resetStartPageForTests(document);
      start(state(1));
      host.stopAll();
    }
    expect(replace).not.toHaveBeenCalled();
  });

  it('waits for the account for Your profile, then opens it when the account is confirmed', () => {
    start(state(7, null));
    expect(replace).not.toHaveBeenCalled();
    host.apply(state(7, 'alice'));
    expect(replace).toHaveBeenCalledWith('/alice/saved/');
  });

  it('decides once per page load: turning it off and on, or an account change, does not redirect again', () => {
    start(state(1));
    expect(replace).toHaveBeenCalledTimes(1);
    host.apply(state(1, 'alice', false));
    host.apply(state(1, 'alice', true));
    host.apply(state(1, 'bob', true));
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it('has a page for every choice in the catalog', () => {
    const setting = ALL_SETTINGS.find((s) => s.id === START_PAGE.page)!;
    expect(setting.type).toBe('choice');
    const choices = (setting as { choices: readonly { value: number; label: string }[] }).choices;
    for (const c of choices) expect(START_TARGETS[c.value]?.label).toBe(c.label);
    expect(choices.map((c) => c.value).sort()).toEqual(Object.keys(START_TARGETS).map(Number).sort());
  });
});
