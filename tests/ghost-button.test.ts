/**
 * The ghost button on Instagram: shadow-root button and panel, settings
 * written to the active profile, live counts, placement, cleanup.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { FeatureHost } from '../src/core/feature-host';
import { getLiveScopeCount } from '../src/core/scope';
import { resolveValues } from '../src/core/settings/resolve';
import { loadState } from '../src/core/settings/store';
import type { ExtensionState } from '../src/core/settings/types';
import { ALL_SETTINGS, FEATURES, GHOST_BUTTON, GHOST_MODE, OLED_THEME } from '../src/features/catalog';
import { HOST_NAME, NAV_RESIZE_SETTLE_MS, statusLine, TEXT } from '../src/features/ghost-button';
import { resetGhostStatus } from '../src/features/ghost-mode';
import { BLOCKED_EVENT } from '../src/features/ghost-mode/protocol';
import { installGhostShim } from '../src/features/ghost-mode/shim';
import { FEATURE_MODULES } from '../src/features/runtime';
import { feedPage, feedPost } from './fixtures/instagram';

let host: FeatureHost;
let baselineScopes: number;

const state = (overrides: Record<string, boolean> = {}, killSwitch = false): ExtensionState => ({
  killSwitch,
  profileId: 'default',
  account: 'fixture.user',
  values: resolveValues(overrides, ALL_SETTINGS),
});
const hostEl = () => document.documentElement.querySelector<HTMLElement>(`[data-instahost="${HOST_NAME}"]`);
const shadow = () => hostEl()!.shadowRoot!;
const q = <T extends Element = HTMLElement>(selector: string) => shadow().querySelector<T>(selector)!;
const ghostButton = () => q<HTMLButtonElement>('.ghost');
const moreButton = () => q<HTMLButtonElement>('.more');
const panel = () => q<HTMLElement>('.panel');
const switchFor = (setting: string) => q<HTMLButtonElement>(`[data-setting="${setting}"]`);
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeAll(() => {
  // A page-world shim sharing this document, so the panel knows ghost mode can work here.
  installGhostShim(
    {
      document,
      location: { href: 'https://www.instagram.com/' },
      navigator: {},
      setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms) as unknown as number,
      clearTimeout: (id: number) => clearTimeout(id),
      CustomEvent,
      Event,
      Response,
    } as unknown as Window & typeof globalThis,
  );
});

beforeEach(() => {
  fakeBrowser.reset();
  resetGhostStatus();
  document.body.innerHTML = feedPage(feedPost('AAA111'));
  baselineScopes = getLiveScopeCount();
  host = new FeatureHost(FEATURE_MODULES, FEATURES, { doc: document, win: window }, { domDelayMs: 0 });
});

afterEach(() => {
  host.stopAll();
  host.idleAll();
});

describe('the ghost button', () => {
  it('is on by default, in a shadow root on <html>, outside Instagram’s page', () => {
    host.apply(state());
    expect(hostEl()).not.toBeNull();
    expect(hostEl()!.parentElement).toBe(document.documentElement);
    expect(ghostButton().getAttribute('aria-pressed')).toBe('false');
    expect(ghostButton().getAttribute('aria-label')).toBe('Ghost mode');
    expect(moreButton().getAttribute('aria-label')).toBe(TEXT.options);
    expect(panel().hidden).toBe(true);
  });

  it('one click turns ghost mode on in the active profile', async () => {
    host.apply(state());
    ghostButton().click();
    expect(ghostButton().getAttribute('aria-pressed')).toBe('true');
    await vi.waitFor(async () => expect((await loadState()).values[GHOST_MODE.enabled]).toBe(true));
  });

  it('shows ghost mode’s state and the signals held back on this tab, live', async () => {
    host.apply(state({ [GHOST_MODE.enabled]: true }));
    expect(hostEl()!.hasAttribute('data-on')).toBe(true);
    expect(ghostButton().getAttribute('aria-pressed')).toBe('true');
    document.dispatchEvent(new CustomEvent(BLOCKED_EVENT, { detail: 'storySeen' }));
    document.dispatchEvent(new CustomEvent(BLOCKED_EVENT, { detail: 'storySeen' }));
    document.dispatchEvent(new CustomEvent(BLOCKED_EVENT, { detail: 'typing' }));
    await tick();
    expect(q('.count').textContent).toBe('3');
    expect(q('[data-signal="storySeen"] .held').textContent).toBe('2');
    expect(q('#ghost-desc').textContent).toBe('On. Held back on this tab: 2 story views, 0 read receipts, 1 typing signal.');
  });

  it('follows settings changed elsewhere without rebuilding, so focus stays put', () => {
    host.apply(state());
    const button = ghostButton();
    button.focus();
    host.apply(state({ [GHOST_MODE.enabled]: true, [GHOST_MODE.typing]: false }));
    expect(ghostButton()).toBe(button);
    expect(shadow().activeElement).toBe(button);
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(switchFor(GHOST_MODE.typing).getAttribute('aria-checked')).toBe('false');
    expect(q('.status').textContent).toBe('Holding back story views and read receipts. Typing still shows.');
  });

  it('opens its panel from the chevron, focuses inside, and closes with Escape or a click outside', () => {
    host.apply(state());
    moreButton().click();
    expect(panel().hidden).toBe(false);
    expect(moreButton().getAttribute('aria-expanded')).toBe('true');
    expect(shadow().activeElement).toBe(switchFor(GHOST_MODE.enabled));
    shadow().activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }));
    expect(panel().hidden).toBe(true);
    expect(shadow().activeElement).toBe(moreButton());
    moreButton().click();
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
    expect(panel().hidden).toBe(true);
  });

  it('switches write each option; options wait for ghost mode; no OLED switch in the panel', async () => {
    host.apply(state());
    expect(switchFor(GHOST_MODE.storySeen).disabled).toBe(true);
    expect(q('.status').textContent).toBe(TEXT.off);
    host.apply(state({ [GHOST_MODE.enabled]: true }));
    switchFor(GHOST_MODE.dmRead).click();
    await vi.waitFor(async () => expect((await loadState()).values[GHOST_MODE.dmRead]).toBe(false));
    // Ghost mode itself and its four options.
    expect(shadow().querySelectorAll('[role="switch"]')).toHaveLength(5);
    expect(shadow().querySelector(`[data-setting="${OLED_THEME.enabled}"]`)).toBeNull();
    expect(q('.notice').textContent).toBe(TEXT.unverified);
  });

  it('keeps its clicks and keys away from Instagram’s own listeners', () => {
    const instagramClicks = vi.fn();
    const instagramKeys = vi.fn();
    document.addEventListener('click', instagramClicks);
    document.addEventListener('keydown', instagramKeys);
    host.apply(state());
    moreButton().click();
    switchFor(GHOST_MODE.enabled).dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, composed: true }));
    expect(instagramClicks).not.toHaveBeenCalled();
    expect(instagramKeys).not.toHaveBeenCalled();
    document.removeEventListener('click', instagramClicks);
    document.removeEventListener('keydown', instagramKeys);
  });

  it('turning it off, or pausing InstaHost, removes it and everything it watched', () => {
    host.apply(state());
    host.apply(state({ [GHOST_BUTTON.enabled]: false }));
    expect(hostEl()).toBeNull();
    host.apply(state());
    host.apply(state({}, true));
    expect(hostEl()).toBeNull();
    expect(host.dom.observing).toBe(false);
    expect(host.nav.active).toBe(false);
    expect(getLiveScopeCount()).toBe(baselineScopes);
  });
});

describe('placement on the page', () => {
  const rect = (left: number, top: number, width: number, height: number) =>
    ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;

  it('joins the sidebar above Instagram’s bottom controls, and opens its panel beside it', () => {
    const nav = document.querySelector('.sidebar-links') as HTMLElement;
    const column = document.querySelector('.sidebar') as HTMLElement;
    nav.getBoundingClientRect = () => rect(12, 80, 220, 420);
    column.getBoundingClientRect = () => rect(0, 0, 245, window.innerHeight);
    const more = document.querySelector('.sidebar-more [role="button"]') as HTMLElement;
    const threads = document.querySelector('.sidebar-more a') as HTMLElement;
    more.getBoundingClientRect = () => rect(12, window.innerHeight - 64, 220, 48);
    threads.getBoundingClientRect = () => rect(12, window.innerHeight - 116, 220, 48);
    host.apply(state());
    const el = hostEl()!;
    expect(el.getAttribute('data-layout')).toBe('sidebar');
    expect(el.style.getPropertyValue('--dock-left')).toBe('12px');
    expect(el.style.getPropertyValue('--dock-bottom')).toBe('124px');
    moreButton().click();
    expect(el.style.getPropertyValue('--panel-left')).toBe('257px');
  });

  it('steps aside while Instagram’s Search or Notifications panel replaces the rail, and comes back (live, 2026-12-10)', async () => {
    const nav = document.querySelector('.sidebar-links') as HTMLElement;
    const column = document.querySelector('.sidebar') as HTMLElement;
    nav.getBoundingClientRect = () => rect(12, 80, 220, 420);
    column.getBoundingClientRect = () => rect(0, 0, 245, window.innerHeight);
    const more = document.querySelector('.sidebar-more [role="button"]') as HTMLElement;
    more.getBoundingClientRect = () => rect(12, window.innerHeight - 64, 220, 48);
    host.apply(state());
    const el = hostEl()!;
    expect(el.getAttribute('data-layout')).toBe('sidebar');
    expect(el.hasAttribute('data-covered')).toBe(false);
    // Opening the panel: Instagram takes the icon rail out of the page.
    const parent = column.parentElement!;
    column.remove();
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 450));
    expect(el.hasAttribute('data-covered')).toBe(true);
    // Closing it: the rail comes back.
    parent.append(column);
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 450));
    expect(el.hasAttribute('data-covered')).toBe(false);
  });

  /** More is a child of the navigation list in this rail layout. */
  const rail = (columnWidth = 72) => {
    const nav = document.querySelector('.sidebar-links') as HTMLElement;
    const column = document.querySelector('.sidebar') as HTMLElement;
    const more = document.querySelector('.sidebar-more [role="button"]') as HTMLElement;
    nav.append(more);
    let width = columnWidth;
    let moreCenter = window.innerHeight - 48;
    let rowHeight = 40;
    nav.getBoundingClientRect = () => rect(12, 80, width - 24, window.innerHeight - 100);
    column.getBoundingClientRect = () => rect(0, 0, width, window.innerHeight);
    more.getBoundingClientRect = () => rect(12, moreCenter - rowHeight / 2, width - 24, rowHeight);
    more.querySelector('svg')!.getBoundingClientRect = () => rect(24, moreCenter - 12, 24, 24);
    return {
      resize: (wide: number, high: number) => {
        width = wide;
        rowHeight = high;
      },
      raiseMore: (px: number) => (moreCenter -= px),
      setVisible: (visible: boolean) => (more.style.visibility = visible ? '' : 'hidden'),
    };
  };

  it('anchors to More even when it is inside the main navigation list', () => {
    rail();
    host.apply(state());
    const el = hostEl()!;
    expect(el.getAttribute('data-layout')).toBe('sidebar');
    expect(el.style.getPropertyValue('--dock-left')).toBe('12px');
    expect(el.style.getPropertyValue('--dock-bottom')).toBe('88px');
  });

  it('anchors to an independent More control when the navigation links are absent', () => {
    rail();
    document.querySelector('.sidebar-links a[href="/explore/"]')!.remove();
    host.apply(state());
    expect(hostEl()!.getAttribute('data-layout')).toBe('sidebar');
    expect(hostEl()!.style.getPropertyValue('--dock-bottom')).toBe('88px');
  });

  describe('while the navigation bar resizes', () => {
    const observers: Array<{ fire: () => void }> = [];
    let original: unknown;
    beforeEach(() => {
      original = (window as unknown as Record<string, unknown>).ResizeObserver;
      (window as unknown as Record<string, unknown>).ResizeObserver = class {
        readonly #callback: () => void;
        constructor(callback: () => void) {
          this.#callback = callback;
          observers.push(this);
        }
        fire() {
          this.#callback();
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      };
    });
    afterEach(() => {
      (window as unknown as Record<string, unknown>).ResizeObserver = original;
      observers.length = 0;
    });
    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    const fireAll = () => observers.forEach((o) => o.fire());

    it('keeps the button and open panel steady through rail expansion and collapse', async () => {
      const page = rail();
      host.apply(state());
      moreButton().click();
      const el = hostEl()!;
      const initial = el.style.cssText;
      page.resize(245, 64);
      page.setVisible(false);
      fireAll();
      await wait(NAV_RESIZE_SETTLE_MS + 60);
      expect(el.style.cssText).toBe(initial);
      page.setVisible(true);
      fireAll();
      await wait(NAV_RESIZE_SETTLE_MS + 60);
      expect(el.style.cssText).toBe(initial);
      page.resize(72, 40);
      fireAll();
      await wait(NAV_RESIZE_SETTLE_MS + 60);
      expect(el.style.cssText).toBe(initial);
    });

    it('places once after resizing settles, not on every animation frame', async () => {
      const page = rail();
      host.apply(state());
      const setProperty = vi.spyOn(hostEl()!.style, 'setProperty');
      const placements = () => setProperty.mock.calls.filter(([name]) => name === '--dock-bottom').length;
      for (let i = 0; i < 5; i++) {
        page.raiseMore(8);
        fireAll();
      }
      expect(placements()).toBe(0);
      await wait(NAV_RESIZE_SETTLE_MS + 60);
      expect(placements()).toBe(1);
      expect(hostEl()!.style.getPropertyValue('--dock-bottom')).toBe('116px');
    });
  });

  it('uses the window corner when the page shows no navigation bar (story viewer)', () => {
    document.body.innerHTML = '<div id="viewer"></div>';
    host.apply(state());
    expect(hostEl()!.getAttribute('data-layout')).toBe('corner');
    expect(hostEl()!.style.getPropertyValue('--dock-bottom')).toBe('16px');
  });
});

describe('status line', () => {
  it('says plainly what is held back and what still shows', () => {
    expect(statusLine(false, { storySeen: true, dmRead: true, typing: true, recentSearch: false })).toBe(TEXT.off);
    expect(statusLine(true, { storySeen: true, dmRead: true, typing: true, recentSearch: false })).toBe(
      'Holding back story views, read receipts and typing.',
    );
    expect(statusLine(true, { storySeen: true, dmRead: true, typing: true, recentSearch: true })).toBe(
      'Holding back story views, read receipts, typing and saving recent searches.',
    );
    expect(statusLine(true, { storySeen: true, dmRead: false, typing: false, recentSearch: false })).toBe(
      'Holding back story views. Read receipts and typing still show.',
    );
    expect(statusLine(true, { storySeen: false, dmRead: false, typing: false, recentSearch: false })).toBe(
      'On, but every signal is allowed. Turn one on below.',
    );
  });
});
