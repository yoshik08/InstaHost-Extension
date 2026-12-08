/**
 * Ghost mode end to end inside one page: the isolated-world feature (run by
 * the feature host) and the page-world shim, talking through DOM events.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ContentRuntime } from '../src/core/content-runtime';
import { FeatureHost } from '../src/core/feature-host';
import { resolveValues } from '../src/core/settings/resolve';
import type { ExtensionState } from '../src/core/settings/types';
import { ALL_SETTINGS, FEATURES, GHOST_MODE } from '../src/features/catalog';
import { ghostStatus, resetGhostStatus, shimPresent } from '../src/features/ghost-mode';
import { BLOCKED_EVENT, CONFIG_EVENT, encodeConfig, GHOST_OFF } from '../src/features/ghost-mode/protocol';
import { installGhostShim, type GhostShim } from '../src/features/ghost-mode/shim';
import { FEATURE_MODULES } from '../src/features/runtime';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { feedPageAs } from './fixtures/instagram';

const STORY = { method: 'POST', body: 'fb_api_req_friendly_name=PolarisStoriesV3SeenMutation' };
const READ = { method: 'POST', body: 'fb_api_req_friendly_name=useIGDMarkThreadAsReadMutation' };
const sent: string[] = [];
let page: Window & typeof globalThis;
let shim: GhostShim;
let host: FeatureHost;

const state = (overrides: Record<string, boolean> = {}, killSwitch = false): ExtensionState => ({
  killSwitch,
  profileId: 'default',
  account: 'fixture.user',
  values: resolveValues({ [GHOST_MODE.enabled]: true, ...overrides }, ALL_SETTINGS),
});

beforeAll(() => {
  // A page world sharing this document, with a fetch that records what reached the network.
  page = {
    document,
    location: { href: 'https://www.instagram.com/' },
    fetch: async (_url: string, init?: RequestInit) => {
      sent.push(String(init?.body));
      return new Response('network');
    },
    navigator: {},
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms) as unknown as number,
    clearTimeout: (id: number) => clearTimeout(id),
    CustomEvent,
    Event,
    Response,
  } as unknown as Window & typeof globalThis;
  shim = installGhostShim(page, { holdMaxMs: 50 });
});

beforeEach(() => {
  sent.length = 0;
  resetGhostStatus();
  host = new FeatureHost(FEATURE_MODULES, FEATURES, { doc: document, win: window }, { domDelayMs: 0 });
});

afterEach(() => {
  host.stopAll();
  host.idleAll();
});

describe('ghost mode in a page', () => {
  it('is off by default: the shim is told so and forwards story views', async () => {
    host.apply({ ...state(), values: resolveValues({}, ALL_SETTINGS) });
    expect(shim.config).toEqual(GHOST_OFF);
    await page.fetch('/api/graphql', STORY);
    expect(sent).toHaveLength(1);
  });

  it('holds back story views and read receipts and counts them for the popup', async () => {
    host.apply(state());
    expect(shim.config).toEqual({ storySeen: true, dmRead: true, typing: true, recentSearch: false });
    expect(await (await page.fetch('/api/graphql', STORY)).text()).toContain('"status":"ok"');
    await page.fetch('/api/graphql', READ);
    expect(sent).toEqual([]);
    expect(ghostStatus(document)).toEqual({
      shim: true,
      config: { storySeen: true, dmRead: true, typing: true, recentSearch: false },
      held: { storySeen: 1, dmRead: 1, typing: 0, recentSearch: 0 },
    });
  });

  it('follows each option live', async () => {
    host.apply(state());
    host.apply(state({ [GHOST_MODE.storySeen]: false }));
    await page.fetch('/api/graphql', STORY);
    await page.fetch('/api/graphql', READ);
    expect(sent).toEqual([STORY.body]);
    expect(ghostStatus(document).held).toEqual({ storySeen: 0, dmRead: 1, typing: 0, recentSearch: 0 });
  });

  it('the kill switch and turning it off let everything through again', async () => {
    host.apply(state());
    host.apply(state({}, true));
    expect(shim.config).toEqual(GHOST_OFF);
    await page.fetch('/api/graphql', STORY);
    host.apply(state());
    host.apply(state({ [GHOST_MODE.enabled]: false }));
    await page.fetch('/api/graphql', STORY);
    expect(sent).toHaveLength(2);
    expect(ghostStatus(document).config).toBeNull();
  });

  it('while features stop for an account change, signals wait for the next account’s settings', async () => {
    host.apply(state());
    host.stopAll();
    expect(shim.config).toBeNull();
    const pending = page.fetch('/api/graphql', STORY);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(shim.waiting).toBe(1);
    host.apply(state({}, false));
    await pending;
    expect(sent).toEqual([]);
  });

  it('when InstaHost unloads, the shim is told ghost mode is off', async () => {
    host.apply(state());
    host.stopAll();
    host.idleAll();
    expect(shim.config).toEqual(GHOST_OFF);
  });

  it('does not count events forged for options that are off', () => {
    host.apply(state({ [GHOST_MODE.typing]: false }));
    document.dispatchEvent(new CustomEvent(BLOCKED_EVENT, { detail: 'typing' }));
    document.dispatchEvent(new CustomEvent(BLOCKED_EVENT, { detail: 'nonsense' }));
    expect(ghostStatus(document).held).toEqual({ storySeen: 0, dmRead: 0, typing: 0, recentSearch: 0 });
  });

  it('tells when a page has no shim (a tab opened before installing or updating)', () => {
    expect(shimPresent(document.implementation.createHTMLDocument('old tab'))).toBe(false);
    expect(shimPresent(document)).toBe(true);
  });
});

describe('ghost mode with the content runtime', () => {
  beforeEach(() => fakeBrowser.reset());

  it('holds signals while the account is being detected, then applies that account’s settings', async () => {
    const { setSetting, recordAccountSeen } = await import('../src/core/settings/store');
    await recordAccountSeen('alice');
    await setSetting('default', GHOST_MODE.enabled, true);
    document.body.innerHTML = '<div id="ig-root"></div>';
    host.stopAll();
    // A freshly loaded page: the shim does not know the settings yet.
    document.dispatchEvent(new CustomEvent(CONFIG_EVENT, { detail: encodeConfig(null) }));
    const runtime = new ContentRuntime({
      doc: document,
      win: window,
      modules: FEATURE_MODULES,
      catalog: FEATURES,
      domDelayMs: 0,
      accountGraceMs: 10_000,
    });
    runtime.start();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(shim.config).toBeNull();
    const pending = page.fetch('/api/graphql', STORY);
    document.getElementById('ig-root')!.outerHTML = feedPageAs('alice');
    await pending;
    expect(sent).toEqual([]);
    expect(shim.config?.storySeen).toBe(true);
    runtime.stop();
    expect(shim.config).toEqual(GHOST_OFF);
  });
});
