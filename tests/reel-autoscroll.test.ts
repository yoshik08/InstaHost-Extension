import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { FeatureHost } from '../src/core/feature-host';
import { getLiveScopeCount } from '../src/core/scope';
import { resolveValues } from '../src/core/settings/resolve';
import type { ExtensionState } from '../src/core/settings/types';
import { ALL_SETTINGS, FEATURES, REEL_AUTOSCROLL } from '../src/features/catalog';
import { isSponsored } from '../src/features/reel-autoscroll';
import { FEATURE_MODULES } from '../src/features/runtime';
import { reelItem, reelsPage } from './fixtures/instagram';

let host: FeatureHost;
let baseline: number;
const state = (overrides: Record<string, boolean | number> = {}, killSwitch = false): ExtensionState => ({
  killSwitch,
  profileId: 'default',
  account: 'alice',
  values: resolveValues({ [REEL_AUTOSCROLL.enabled]: true, ...overrides }, ALL_SETTINGS),
});
const reel = (id: string) => document.querySelector<HTMLElement>(`[data-test="reel-${id}"]`)!;
const video = (id: string) => reel(id).querySelector('video')!;
let scrolled: string[];

function playable(el: HTMLVideoElement, duration = 10): { time: number } {
  const state = { time: 0 };
  Object.defineProperty(el, 'duration', { configurable: true, get: () => duration });
  Object.defineProperty(el, 'currentTime', { configurable: true, get: () => state.time, set: (v: number) => (state.time = v) });
  Object.defineProperty(el, 'paused', { configurable: true, get: () => false });
  return state;
}
const tick = (el: HTMLVideoElement, clock: { time: number }, time: number, type = 'timeupdate') => {
  clock.time = time;
  el.dispatchEvent(new Event(type));
};

beforeEach(() => {
  fakeBrowser.reset();
  history.pushState(null, '', '/reels/R1/');
  document.body.innerHTML = reelsPage(reelItem('R1'), reelItem('R2').replace('Original audio', 'Original audio</a><span>Sponsored</span><a href="#">'), reelItem('R3'));
  scrolled = [];
  for (const id of ['R1', 'R2', 'R3']) reel(id).scrollIntoView = vi.fn(() => void scrolled.push(id));
  baseline = getLiveScopeCount();
  host = new FeatureHost(FEATURE_MODULES.filter((m) => m.id === REEL_AUTOSCROLL.id), FEATURES, { doc: document, win: window }, { domDelayMs: 0 });
});
afterEach(() => {
  host.stopAll();
  history.pushState(null, '', '/');
});

describe('Reels auto-scroll', () => {
  it('is off by default', () => {
    expect(resolveValues({}, ALL_SETTINGS)[REEL_AUTOSCROLL.enabled]).toBe(false);
  });

  it('recognizes sponsored reels by their label', () => {
    expect(isSponsored(reel('R2'))).toBe(true);
    expect(isSponsored(reel('R1'))).toBe(false);
  });

  it('moves to the next reel after a loop, skipping a sponsored one', () => {
    host.apply(state());
    const clock = playable(video('R1'));
    tick(video('R1'), clock, 5);
    tick(video('R1'), clock, 9.6);
    tick(video('R1'), clock, 0.2);
    expect(scrolled).toEqual(['R3']);
  });

  it('counts a loop that restarts by seeking, without double counting, and waits for the chosen number of plays', () => {
    host.apply(state({ [REEL_AUTOSCROLL.plays]: 2, [REEL_AUTOSCROLL.skipSponsored]: false }));
    const el = video('R1');
    el.loop = true;
    const clock = playable(el);
    tick(el, clock, 9.7);
    tick(el, clock, 0, 'seeking');
    tick(el, clock, 0.3);
    expect(scrolled).toEqual([]);
    tick(el, clock, 9.8);
    tick(el, clock, 0, 'seeking');
    expect(scrolled).toEqual(['R2']);
  });

  it('ignores a seek by the user, a paused reel, and pages other than Reels', () => {
    host.apply(state());
    const el = video('R1');
    const clock = playable(el);
    tick(el, clock, 9.7);
    tick(el, clock, 0.1, 'seeking'); // not looping: the user's seek
    tick(el, clock, 0.4);
    expect(scrolled).toEqual([]);
    Object.defineProperty(el, 'paused', { configurable: true, get: () => true });
    tick(el, clock, 9.7);
    tick(el, clock, 0.2);
    expect(scrolled).toEqual([]);
    history.pushState(null, '', '/');
    Object.defineProperty(el, 'paused', { configurable: true, get: () => false });
    tick(el, clock, 9.7);
    tick(el, clock, 0.2);
    expect(scrolled).toEqual([]);
  });

  it('releases its listeners when turned off', () => {
    host.apply(state());
    host.apply(state({ [REEL_AUTOSCROLL.enabled]: false }));
    const clock = playable(video('R1'));
    tick(video('R1'), clock, 9.7);
    tick(video('R1'), clock, 0.2);
    expect(scrolled).toEqual([]);
    expect(getLiveScopeCount()).toBe(baseline);
  });
});

/** PLANS.md P2 item 2: the scroller path fixed on 2026-12-08 (never parked above the first reel). */
describe('Reels auto-scroll: where it scrolls', () => {
  const rect = (top: number, height = 800) => () => ({ top, bottom: top + height, left: 0, right: 400, width: 400, height, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
  const loop = (id: string) => {
    const clock = playable(video(id));
    tick(video(id), clock, 9.6);
    tick(video(id), clock, 0.2);
  };
  const defined: Array<[object, string]> = [];
  const define = (target: object, name: string, value: unknown) => {
    Object.defineProperty(target, name, { configurable: true, get: () => value });
    defined.push([target, name]);
  };
  afterEach(() => {
    for (const [target, name] of defined.splice(0)) delete (target as Record<string, unknown>)[name];
    vi.restoreAllMocks();
  });

  it('scrolls the reels’ own scroller by the next reel’s offset, and nothing else', () => {
    const scroller = document.querySelector<HTMLElement>('.scroller')!;
    scroller.style.overflowY = 'auto';
    define(scroller, 'scrollHeight', 3000);
    define(scroller, 'clientHeight', 800);
    scroller.scrollTop = 50;
    scroller.getBoundingClientRect = rect(100);
    reel('R3').getBoundingClientRect = rect(900);
    const scrollTo = vi.fn();
    scroller.scrollTo = scrollTo as never;
    const pageScroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    host.apply(state());
    loop('R1');
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo.mock.calls[0]![0]).toMatchObject({ top: 850 });
    expect(pageScroll).not.toHaveBeenCalled();
    expect(scrolled).toEqual([]);
  });

  it('scrolls the page when the page itself scrolls and no container does', () => {
    const root = document.scrollingElement ?? document.documentElement;
    define(root, 'scrollHeight', 5000);
    define(root, 'clientHeight', 800);
    reel('R3').getBoundingClientRect = rect(1200);
    const pageScroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    host.apply(state());
    loop('R1');
    expect(pageScroll).toHaveBeenCalledTimes(1);
    expect(pageScroll.mock.calls[0]![0]).toMatchObject({ top: window.scrollY + 1200 });
    expect(scrolled).toEqual([]);
  });

  it('falls back to scrollIntoView when nothing scrolls', () => {
    host.apply(state());
    loop('R1');
    expect(scrolled).toEqual(['R3']);
  });

  it('treats a unit nested inside the playing reel as the same reel, and never moves from the last reel', () => {
    // A Like heart inside each player makes the player its own unit, nested in the reel item.
    for (const id of ['R1', 'R2', 'R3']) {
      reel(id).querySelector('.player')!.insertAdjacentHTML('beforeend', '<div role="button"><svg aria-label="Like"></svg></div>');
      reel(id).querySelector<HTMLElement>('.player')!.scrollIntoView = vi.fn(() => void scrolled.push(`${id}-player`));
    }
    host.apply(state({ [REEL_AUTOSCROLL.skipSponsored]: false }));
    loop('R1');
    expect(scrolled).toEqual(['R2']);
    scrolled.length = 0;
    loop('R3');
    expect(scrolled).toEqual([]);
  });
});
