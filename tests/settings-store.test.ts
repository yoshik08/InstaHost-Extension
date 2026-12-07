import { beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { blockingDependency, isSettingActive, resolveValues } from '../src/core/settings/resolve';
import { loadState, setKillSwitch, setSetting, watchState } from '../src/core/settings/store';
import { ALL_SETTINGS, COPY_CLEAN_LINK, SETTINGS_BY_ID } from '../src/features/catalog';

beforeEach(() => {
  fakeBrowser.reset();
});

describe('settings store', () => {
  it('starts with defaults and the kill switch off', async () => {
    const state = await loadState();
    expect(state.killSwitch).toBe(false);
    expect(state.values).toEqual({
      [COPY_CLEAN_LINK.enabled]: true,
      [COPY_CLEAN_LINK.inPosts]: true,
      [COPY_CLEAN_LINK.inReels]: true,
    });
  });

  it('persists settings in the default profile key', async () => {
    await setSetting(COPY_CLEAN_LINK.inReels, false);
    expect((await loadState()).values[COPY_CLEAN_LINK.inReels]).toBe(false);
    const raw = await browser.storage.local.get('settings:default');
    expect(raw['settings:default']).toEqual({ [COPY_CLEAN_LINK.inReels]: false });
  });

  it('persists the kill switch outside the settings profile', async () => {
    await setKillSwitch(true);
    expect((await loadState()).killSwitch).toBe(true);
    const raw = await browser.storage.local.get('global');
    expect(raw.global).toEqual({ killSwitch: true });
  });

  it('rejects unknown settings and wrong value types', async () => {
    await expect(setSetting('nope.enabled', true)).rejects.toThrow('Unknown setting');
    await expect(setSetting(COPY_CLEAN_LINK.enabled, 'yes' as unknown as boolean)).rejects.toThrow(
      'Wrong value type',
    );
  });

  it('does not lose concurrent writes from one page', async () => {
    await Promise.all([
      setSetting(COPY_CLEAN_LINK.inPosts, false),
      setSetting(COPY_CLEAN_LINK.inReels, false),
      setKillSwitch(true),
    ]);
    const state = await loadState();
    expect(state.values[COPY_CLEAN_LINK.inPosts]).toBe(false);
    expect(state.values[COPY_CLEAN_LINK.inReels]).toBe(false);
    expect(state.killSwitch).toBe(true);
  });

  it('notifies watchers of changes and stops after unsubscribe', async () => {
    const seen = vi.fn();
    const unwatch = watchState(seen, { immediate: true });
    await vi.waitFor(() => expect(seen).toHaveBeenCalledTimes(1));
    await setKillSwitch(true);
    await vi.waitFor(() => expect(seen).toHaveBeenLastCalledWith(expect.objectContaining({ killSwitch: true })));
    unwatch();
    const calls = seen.mock.calls.length;
    await setKillSwitch(false);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(seen.mock.calls.length).toBe(calls);
  });

  it('ignores corrupt stored data', async () => {
    await browser.storage.local.set({ global: 'broken', 'settings:default': { [COPY_CLEAN_LINK.enabled]: 'no', junk: 1 } });
    const state = await loadState();
    expect(state.killSwitch).toBe(false);
    expect(state.values[COPY_CLEAN_LINK.enabled]).toBe(true);
    expect('junk' in state.values).toBe(false);
  });
});

describe('dependencies', () => {
  const values = resolveValues({ [COPY_CLEAN_LINK.enabled]: false }, ALL_SETTINGS);

  it('treats an option as inactive when the setting it requires is off', () => {
    expect(values[COPY_CLEAN_LINK.inPosts]).toBe(true);
    expect(isSettingActive(COPY_CLEAN_LINK.inPosts, values, SETTINGS_BY_ID)).toBe(false);
    expect(blockingDependency(COPY_CLEAN_LINK.inPosts, values, SETTINGS_BY_ID)?.id).toBe(COPY_CLEAN_LINK.enabled);
  });

  it('reports no blocker when the chain is on', () => {
    const on = resolveValues({}, ALL_SETTINGS);
    expect(blockingDependency(COPY_CLEAN_LINK.inPosts, on, SETTINGS_BY_ID)).toBeUndefined();
  });

  it('treats a dependency cycle as off', () => {
    const defs = new Map([
      ['a', { id: 'a', featureId: 'x', type: 'toggle' as const, default: true, label: 'A', description: '', requires: 'b' }],
      ['b', { id: 'b', featureId: 'x', type: 'toggle' as const, default: true, label: 'B', description: '', requires: 'a' }],
    ]);
    expect(isSettingActive('a', { a: true, b: true }, defs)).toBe(false);
  });
});
