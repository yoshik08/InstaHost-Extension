import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { FeatureHost } from '../src/core/feature-host';
import { resolveValues } from '../src/core/settings/resolve';
import type { ExtensionState } from '../src/core/settings/types';
import { ALL_SETTINGS, FEATURES, SIMPLIFY } from '../src/features/catalog';
import { COVER_NAME, TRIM_ATTR } from '../src/features/simplify';
import { msUntilNextEdge, scheduleActive, SCHEDULES } from '../src/features/simplify/schedule';
import { FEATURE_MODULES } from '../src/features/runtime';
import { feedPage, feedPost } from './fixtures/instagram';

// 2026-12-08 is a Tuesday; 2026-12-12 a Saturday.
const at = (day: number, hours: number, minutes = 0) => new Date(2026, 11, day, hours, minutes);

describe('focus schedules', () => {
  it('always applies without a window', () => {
    expect(scheduleActive(0, at(12, 3))).toBe(true);
    expect(msUntilNextEdge(0, at(8, 10))).toBeNull();
  });

  it('work hours: weekdays, start included, end excluded', () => {
    expect(scheduleActive(1, at(8, 8, 59))).toBe(false);
    expect(scheduleActive(1, at(8, 9))).toBe(true);
    expect(scheduleActive(1, at(8, 16, 59))).toBe(true);
    expect(scheduleActive(1, at(8, 17))).toBe(false);
    expect(scheduleActive(1, at(12, 10))).toBe(false);
  });

  it('evenings and nights run past midnight, belonging to the day they start', () => {
    expect(scheduleActive(3, at(8, 20, 59))).toBe(false);
    expect(scheduleActive(3, at(8, 21))).toBe(true);
    expect(scheduleActive(3, at(9, 6, 59))).toBe(true);
    expect(scheduleActive(3, at(9, 7))).toBe(false);
  });

  it('weekends: Saturday and Sunday all day', () => {
    expect(scheduleActive(4, at(12, 0))).toBe(true);
    expect(scheduleActive(4, at(13, 23, 59))).toBe(true);
    expect(scheduleActive(4, at(14, 0))).toBe(false);
  });

  it('finds the next edge', () => {
    expect(msUntilNextEdge(1, at(8, 10))).toBe(7 * 3_600_000);
    expect(msUntilNextEdge(1, at(8, 17))).toBe(16 * 3_600_000);
    expect(msUntilNextEdge(3, at(8, 22))).toBe(9 * 3_600_000);
  });

  it('has a schedule for every choice in the catalog', () => {
    const setting = ALL_SETTINGS.find((s) => s.id === SIMPLIFY.messagesOnlySchedule) as { choices: readonly { value: number }[] };
    expect(setting.choices.map((c) => c.value).sort()).toEqual(Object.keys(SCHEDULES).map(Number).sort());
  });
});

describe('Messages-only mode on a schedule', () => {
  let host: FeatureHost;
  const note = () => document.querySelector(`[data-instahost-control="${COVER_NAME}"]`);
  const homeHidden = () => !!document.querySelector('[data-test="nav"] a[href="/"]')?.closest(`[${TRIM_ATTR}]`);
  const state = (schedule: number): ExtensionState => ({
    killSwitch: false,
    profileId: 'default',
    account: 'alice',
    values: resolveValues({ [SIMPLIFY.enabled]: true, [SIMPLIFY.messagesOnly]: true, [SIMPLIFY.messagesOnlySchedule]: schedule }, ALL_SETTINGS),
  });

  beforeEach(() => {
    fakeBrowser.reset();
    history.pushState(null, '', '/');
    document.body.innerHTML = feedPage(feedPost('P1'));
    host = new FeatureHost(FEATURE_MODULES.filter((m) => m.id === SIMPLIFY.id), FEATURES, { doc: document, win: window }, { domDelayMs: 0 });
  });
  afterEach(() => {
    host.stopAll();
    vi.useRealTimers();
  });

  it('applies during work hours and lifts by itself when they end, then returns the next morning', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    vi.setSystemTime(at(8, 16, 30));
    host.apply(state(1));
    expect(note()).not.toBeNull();
    expect(homeHidden()).toBe(true);
    await vi.advanceTimersByTimeAsync(31 * 60_000);
    expect(note()).toBeNull();
    expect(homeHidden()).toBe(false);
    await vi.advanceTimersByTimeAsync(16 * 3_600_000);
    expect(note()).not.toBeNull();
    expect(homeHidden()).toBe(true);
  });

  it('does nothing outside its hours', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    vi.setSystemTime(at(12, 11));
    host.apply(state(1));
    expect(note()).toBeNull();
    expect(homeHidden()).toBe(false);
  });

  it('keeps the other trims when the schedule ends', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    vi.setSystemTime(at(8, 16, 59));
    host.apply({ ...state(1), values: resolveValues({ [SIMPLIFY.enabled]: true, [SIMPLIFY.messagesOnly]: true, [SIMPLIFY.messagesOnlySchedule]: 1, [SIMPLIFY.reelsTab]: true }, ALL_SETTINGS) });
    await vi.advanceTimersByTimeAsync(2 * 60_000);
    expect(homeHidden()).toBe(false);
    expect(!!document.querySelector('[data-test="nav"] a[href="/reels/"]')?.closest(`[${TRIM_ATTR}]`)).toBe(true);
  });
});
