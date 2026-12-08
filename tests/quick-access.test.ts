import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { createQuickSection } from '../src/entrypoints/options/quick';
import { PRESETS, presetChanges } from '../src/core/settings/presets';
import { favoritesItem, normalizeFavorites, recentItem, RECENT_LIMIT, recordChange, toggleFavorite, withRecent } from '../src/core/settings/quick';
import { resolveValues } from '../src/core/settings/resolve';
import { loadState, setSetting, setSettings } from '../src/core/settings/store';
import type { ExtensionState } from '../src/core/settings/types';
import { ALL_SETTINGS, CLEAN_FEED, GHOST_MODE, REEL_LIMITS } from '../src/features/catalog';
import { saveSetting } from '../src/ui/components';

const flush = async () => {
  for (let i = 0; i < 8; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};
const preset = (id: string) => PRESETS.find((p) => p.id === id)!;

beforeEach(() => {
  fakeBrowser.reset();
  document.body.innerHTML = '';
});

describe('favorites and recent changes', () => {
  it('toggles favorites and ignores unknown features', async () => {
    expect(await toggleFavorite('ghostMode')).toEqual(['ghostMode']);
    expect(await toggleFavorite('downloads')).toEqual(['ghostMode', 'downloads']);
    expect(await toggleFavorite('ghostMode')).toEqual(['downloads']);
    expect(normalizeFavorites(['nope', 'downloads', 'downloads', 3])).toEqual(['downloads']);
  });

  it('keeps recent changes newest first, once each, bounded', () => {
    let list = withRecent([], 'a', 1);
    list = withRecent(list, 'b', 2);
    list = withRecent(list, 'a', 3);
    expect(list.map((r) => r.id)).toEqual(['a', 'b']);
    for (let i = 0; i < 20; i++) list = withRecent(list, `x${i}`, i);
    expect(list).toHaveLength(RECENT_LIMIT);
  });

  it('records a change made through a settings control', async () => {
    saveSetting('default', GHOST_MODE.enabled, true);
    await flush();
    expect((await recentItem.getValue()).map((r) => r.id)).toEqual([GHOST_MODE.enabled]);
    await recordChange('nope.x');
    expect((await recentItem.getValue()).map((r) => r.id)).toEqual([GHOST_MODE.enabled]);
  });
});

describe('presets', () => {
  it('lists only the settings a preset would change', () => {
    const values = resolveValues({}, ALL_SETTINGS);
    expect(presetChanges(preset('privacy'), values)).toEqual([GHOST_MODE.enabled, GHOST_MODE.recentSearch]);
    expect(presetChanges(preset('defaults'), values)).toEqual([]);
    expect(presetChanges(preset('defaults'), resolveValues({ [CLEAN_FEED.threads]: true }, ALL_SETTINGS))).toEqual([CLEAN_FEED.threads]);
  });

  it('every preset value is valid for its setting', async () => {
    for (const p of PRESETS) await expect(setSettings('default', p.values, p.reset)).resolves.toBeUndefined();
  });

  it('applies a preset in one write, and reset clears every change', async () => {
    await setSetting('default', CLEAN_FEED.threads, true);
    await setSettings('default', preset('focus').values);
    let values = (await loadState()).values;
    expect(values[REEL_LIMITS.enabled]).toBe(true);
    expect(values[CLEAN_FEED.threads]).toBe(true);
    await setSettings('default', {}, true);
    values = (await loadState()).values;
    expect(values).toEqual(resolveValues({}, ALL_SETTINGS));
    await expect(setSettings('default', { [REEL_LIMITS.weekdayMinutes]: 7 })).rejects.toThrow();
  });
});

describe('Quick access (dashboard)', () => {
  const state = (overrides: Record<string, boolean | number> = {}): ExtensionState => ({
    killSwitch: false,
    profileId: 'default',
    account: null,
    values: resolveValues(overrides, ALL_SETTINGS),
  });

  it('applies a preset only after confirming, saying how many settings change', async () => {
    const section = createQuickSection(() => undefined);
    document.body.append(section.element);
    section.update(state(), 'Default');
    const button = Array.from(section.element.querySelectorAll('button')).find((b) => b.textContent === 'Private browsing')!;
    button.click();
    expect(section.element.textContent).toContain('This changes 2 settings in “Default”.');
    expect((await loadState()).values[GHOST_MODE.enabled]).toBe(false);
    Array.from(section.element.querySelectorAll('button')).find((b) => b.textContent === 'Apply Private browsing')!.click();
    await flush();
    expect((await loadState()).values[GHOST_MODE.enabled]).toBe(true);
    expect(section.element.querySelector('[role="status"]')!.textContent).toBe('Private browsing applied to “Default”.');
  });

  it('shows favorite features’ switches and recently changed settings', async () => {
    await favoritesItem.setValue(['downloads']);
    await recordChange(CLEAN_FEED.threads);
    const section = createQuickSection(() => undefined);
    document.body.append(section.element);
    section.update(state(), 'Default');
    await flush();
    expect(section.element.querySelector('[data-setting="downloads.enabled"] [role="switch"]')).not.toBeNull();
    expect(section.element.querySelector(`[data-setting="${CLEAN_FEED.threads}"]`)).not.toBeNull();
    await favoritesItem.setValue([]);
    await flush();
    expect(section.element.querySelector('[data-setting="downloads.enabled"]')).toBeNull();
  });
});
