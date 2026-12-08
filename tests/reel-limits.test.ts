import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { FeatureHost } from '../src/core/feature-host';
import { getLiveScopeCount } from '../src/core/scope';
import { resolveValues } from '../src/core/settings/resolve';
import { setSetting, loadState } from '../src/core/settings/store';
import type { ExtensionState } from '../src/core/settings/types';
import { ALL_SETTINGS, FEATURES, REEL_LIMITS } from '../src/features/catalog';
import { COVER_NAME, FLUSH_MS, remainingText, TIMER_NAME } from '../src/features/reel-limits';
import { dayKey, emptyDay, limitState, loadUsage, minutesFor, withDelta, USAGE_DAYS } from '../src/features/reel-limits/usage';
import { FEATURE_MODULES } from '../src/features/runtime';
import { reelItem, reelsPage } from './fixtures/instagram';

let host: FeatureHost;
let baselineScopes: number;
// A Monday.
const MONDAY = new Date(2026, 11, 7, 12, 0, 0).getTime();
const state = (overrides: Record<string, boolean | number> = {}, account: string | null = 'alice', killSwitch = false): ExtensionState => ({
  killSwitch,
  profileId: 'default',
  account,
  values: resolveValues({ [REEL_LIMITS.enabled]: true, ...overrides }, ALL_SETTINGS),
});
const note = () => document.querySelector(`[data-instahost-control="${COVER_NAME}"]`);
const timer = () => document.querySelector(`[data-instahost-control="${TIMER_NAME}"]`);
const settle = async () => {
  for (let i = 0; i < 6; i++) await vi.advanceTimersByTimeAsync(0);
};
const watch = async (ms: number) => {
  await vi.advanceTimersByTimeAsync(ms);
  await settle();
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  vi.setSystemTime(MONDAY);
  fakeBrowser.reset();
  history.pushState(null, '', '/reels/R1/');
  document.body.innerHTML = reelsPage(reelItem('R1'), reelItem('R2'));
  baselineScopes = getLiveScopeCount();
  host = new FeatureHost(FEATURE_MODULES.filter((m) => m.id === REEL_LIMITS.id), FEATURES, { doc: document, win: window }, { domDelayMs: 0 });
});

afterEach(() => {
  host.stopAll();
  vi.useRealTimers();
  history.pushState(null, '', '/');
});

describe('usage rules', () => {
  it('uses the weekend allowance on Saturday and Sunday only', () => {
    const rule = { weekdayMinutes: 30, weekendMinutes: 60, reels: 0 };
    expect(minutesFor(rule, MONDAY)).toBe(30);
    expect(minutesFor(rule, new Date(2026, 11, 12, 12).getTime())).toBe(60);
    expect(minutesFor({ ...rule, weekendMinutes: -1 }, new Date(2026, 11, 13, 12).getTime())).toBe(30);
  });

  it('reaches the limit by time or by count, extra time raising both', () => {
    const rule = { weekdayMinutes: 10, weekendMinutes: -1, reels: 3 };
    const day = { ...emptyDay(), ms: 9 * 60_000, reels: 2 };
    expect(limitState(rule, day, MONDAY)).toEqual({ reached: false, remainingMs: 60_000, remainingReels: 1 });
    expect(limitState(rule, { ...day, ms: 10 * 60_000 }, MONDAY)).toEqual({ reached: true, reason: 'time' });
    expect(limitState(rule, { ...day, reels: 3 }, MONDAY)).toEqual({ reached: true, reason: 'count' });
    expect(limitState(rule, { ...day, reels: 3, extraMinutes: 5 }, MONDAY).reached).toBe(false);
    expect(limitState({ ...rule, weekdayMinutes: 0, reels: 0 }, { ...day, ms: 1e9 }, MONDAY).reached).toBe(false);
    expect(remainingText({ reached: false, remainingMs: 61_000, remainingReels: 1 })).toBe('2 minutes · 1 reel left today');
  });

  it('counts each reel once per day and keeps two weeks', () => {
    let log = withDelta({}, '2026-12-01', { reel: 'A' });
    log = withDelta(log, '2026-12-01', { reel: 'A', ms: 1000 });
    log = withDelta(log, '2026-12-01', { reel: 'B' });
    expect(log['2026-12-01']).toMatchObject({ reels: 2, ms: 1000 });
    for (let d = 2; d <= 20; d++) log = withDelta(log, `2026-12-${String(d).padStart(2, '0')}`, { ms: 1 });
    expect(Object.keys(log)).toHaveLength(USAGE_DAYS);
    expect(log['2026-12-01']).toBeUndefined();
  });
});

describe('Reel limits', () => {
  it('is off by default, and also choice settings validate their values', async () => {
    expect(resolveValues({}, ALL_SETTINGS)[REEL_LIMITS.enabled]).toBe(false);
    expect(resolveValues({ [REEL_LIMITS.weekdayMinutes]: 7 }, ALL_SETTINGS)[REEL_LIMITS.weekdayMinutes]).toBe(30);
    await expect(setSetting('default', REEL_LIMITS.weekdayMinutes, 7)).rejects.toThrow();
    await setSetting('default', REEL_LIMITS.weekdayMinutes, 45);
    expect((await loadState()).values[REEL_LIMITS.weekdayMinutes]).toBe(45);
  });

  it('counts visible time on Reels and distinct reels, for the signed-in account only', async () => {
    host.apply(state());
    await settle();
    await watch(FLUSH_MS * 2);
    history.pushState(null, '', '/reels/R2/');
    host.nav.check();
    await settle();
    const today = (await loadUsage('alice'))[dayKey(MONDAY)]!;
    expect(today.ms).toBeGreaterThanOrEqual(FLUSH_MS * 2);
    expect(today.reels).toBe(2);
    expect(await loadUsage('bob')).toEqual({});
  });

  it('does not count time while the tab is hidden or away from Reels', async () => {
    host.apply(state());
    await settle();
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    await watch(FLUSH_MS * 4);
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
    history.pushState(null, '', '/direct/inbox/');
    host.nav.check();
    await watch(FLUSH_MS * 4);
    expect((await loadUsage('alice'))[dayKey(MONDAY)]?.ms ?? 0).toBeLessThan(1000);
  });

  it('shows the time left, then covers Reels and pauses videos when the time is up', async () => {
    host.apply(state({ [REEL_LIMITS.weekdayMinutes]: 5 }));
    await settle();
    expect(timer()?.textContent).toBe('5 minutes left today');
    const video = document.querySelector('video')!;
    const pause = vi.spyOn(video, 'pause');
    await watch(5 * 60_000 + 1000);
    expect(note()).not.toBeNull();
    expect(timer()).toBeNull();
    expect(pause).toHaveBeenCalled();
    expect(document.querySelector('.scroller')!.hasAttribute('data-instahost-limit-cover')).toBe(true);
    // A video that tries to start stays paused.
    pause.mockClear();
    video.dispatchEvent(new Event('play'));
    expect(pause).toHaveBeenCalled();
  });

  it('allows 5 more minutes unless strict', async () => {
    host.apply(state({ [REEL_LIMITS.weekdayMinutes]: 5 }));
    await settle();
    await watch(5 * 60_000 + 1000);
    Array.from(note()!.querySelectorAll('button')).find((b) => b.textContent === '5 more minutes')!.click();
    await settle();
    expect(note()).toBeNull();
    expect((await loadUsage('alice'))[dayKey(MONDAY)]!.extraMinutes).toBe(5);

    host.apply(state({ [REEL_LIMITS.weekdayMinutes]: 5, [REEL_LIMITS.strict]: true }));
    await settle();
    await watch(6 * 60_000);
    expect(note()).not.toBeNull();
    expect(Array.from(note()!.querySelectorAll('button')).map((b) => b.textContent)).toEqual(['Go to Home']);
  });

  it('covers Reels once the reel count is used up', async () => {
    host.apply(state({ [REEL_LIMITS.weekdayMinutes]: 0, [REEL_LIMITS.reels]: 10 }));
    await settle();
    expect(timer()?.textContent).toBe('9 reels left today');
    for (let i = 2; i <= 10; i++) {
      history.pushState(null, '', `/reels/X${i}/`);
      host.nav.check();
      await settle();
    }
    expect(note()).not.toBeNull();
  });

  it('leaves other pages alone after the limit, and lifts everything when turned off or paused', async () => {
    host.apply(state({ [REEL_LIMITS.weekdayMinutes]: 5 }));
    await settle();
    await watch(5 * 60_000 + 1000);
    history.pushState(null, '', '/');
    host.nav.check();
    await settle();
    expect(note()).toBeNull();
    history.pushState(null, '', '/reels/');
    host.nav.check();
    await settle();
    expect(note()).not.toBeNull();
    host.apply(state({}, 'alice', true));
    expect(note()).toBeNull();
    expect(document.querySelector('[data-instahost-limit-cover]')).toBeNull();
    expect(getLiveScopeCount()).toBe(baselineScopes);
  });

  it('counts nothing without a confirmed account', async () => {
    host.apply(state({}, null));
    await watch(FLUSH_MS * 2);
    const all = await fakeBrowser.storage.local.get(null);
    expect(Object.keys(all).some((k) => k.endsWith(':reelUsage'))).toBe(false);
  });
});

describe('Reel limit exemptions', () => {
  it('stops the clock and the count while an exempt account’s reel is on screen', async () => {
    const { saveList } = await import('../src/core/settings/lists');
    host.stopAll();
    document.body.innerHTML = reelsPage(
      reelItem('R1', { selfHref: '/reel/R1/' }).replace('<div class="player">', '<a href="/teacher/">teacher</a><div class="player">'),
      reelItem('R2', { selfHref: '/reel/R2/' }).replace('<div class="player">', '<a href="/other/">other</a><div class="player">'),
    );
    await saveList('default', 'reelExempt', ['teacher']);
    host = new FeatureHost(FEATURE_MODULES.filter((m) => m.id === REEL_LIMITS.id), FEATURES, { doc: document, win: window }, { domDelayMs: 0 });
    host.apply(state());
    await settle();
    await watch(FLUSH_MS * 4);
    let today = (await loadUsage('alice'))[dayKey(MONDAY)];
    expect(today?.ms ?? 0).toBe(0);
    expect(today?.reels ?? 0).toBe(0);
    history.pushState(null, '', '/reels/R2/');
    host.nav.check();
    await settle();
    await watch(FLUSH_MS * 2);
    today = (await loadUsage('alice'))[dayKey(MONDAY)];
    expect(today!.ms).toBeGreaterThanOrEqual(FLUSH_MS);
    expect(today!.reels).toBe(1);
  });
});
