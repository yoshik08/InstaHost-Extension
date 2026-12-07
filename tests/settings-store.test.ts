import { beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { blockingDependency, isSettingActive, resolveValues } from '../src/core/settings/resolve';
import {
  accountDataKey,
  createProfile,
  DEFAULT_PROFILE_ID,
  deleteProfile,
  forgetAccount,
  linkAccount,
  loadDirectory,
  loadSnapshot,
  loadState,
  recordAccountSeen,
  renameProfile,
  setKillSwitch,
  setSetting,
  watchState,
} from '../src/core/settings/store';
import { ALL_SETTINGS, COPY_CLEAN_LINK, GHOST_MODE, OLED_THEME, SETTINGS_BY_ID } from '../src/features/catalog';

beforeEach(() => {
  fakeBrowser.reset();
});

describe('settings store', () => {
  it('starts with defaults, the default profile and the kill switch off', async () => {
    const state = await loadState();
    expect(state.killSwitch).toBe(false);
    expect(state.profileId).toBe(DEFAULT_PROFILE_ID);
    expect(state.account).toBeNull();
    expect(state.values).toEqual({
      [COPY_CLEAN_LINK.enabled]: true,
      [COPY_CLEAN_LINK.inPosts]: true,
      [COPY_CLEAN_LINK.inReels]: true,
      // Appearance changes are opt-in; their options are ready once the feature is turned on.
      [OLED_THEME.enabled]: false,
      [OLED_THEME.fullBlack]: false,
      [OLED_THEME.extensionPages]: true,
      // Ghost mode is opt-in; once on, it hides every signal it knows unless an option is turned off.
      [GHOST_MODE.enabled]: false,
      [GHOST_MODE.storySeen]: true,
      [GHOST_MODE.dmRead]: true,
      [GHOST_MODE.typing]: true,
    });
  });

  it('persists settings under the profile key', async () => {
    await setSetting(DEFAULT_PROFILE_ID, COPY_CLEAN_LINK.inReels, false);
    expect((await loadState()).values[COPY_CLEAN_LINK.inReels]).toBe(false);
    const raw = await browser.storage.local.get('settings:default');
    expect(raw['settings:default']).toEqual({ [COPY_CLEAN_LINK.inReels]: false });
  });

  it('persists the kill switch outside every profile', async () => {
    await setKillSwitch(true);
    expect((await loadState()).killSwitch).toBe(true);
    const raw = await browser.storage.local.get('global');
    expect(raw.global).toEqual({ killSwitch: true });
  });

  it('rejects unknown settings, wrong value types and unknown profiles', async () => {
    await expect(setSetting(DEFAULT_PROFILE_ID, 'nope.enabled', true)).rejects.toThrow('Unknown setting');
    await expect(
      setSetting(DEFAULT_PROFILE_ID, COPY_CLEAN_LINK.enabled, 'yes' as unknown as boolean),
    ).rejects.toThrow('Wrong value type');
    await expect(setSetting('p-missing', COPY_CLEAN_LINK.enabled, false)).rejects.toThrow('Unknown profile');
    expect(await browser.storage.local.get('settings:p-missing')).toEqual({});
  });

  it('does not lose concurrent writes from one page', async () => {
    await Promise.all([
      setSetting(DEFAULT_PROFILE_ID, COPY_CLEAN_LINK.inPosts, false),
      setSetting(DEFAULT_PROFILE_ID, COPY_CLEAN_LINK.inReels, false),
      setKillSwitch(true),
      recordAccountSeen('first'),
    ]);
    const state = await loadState();
    expect(state.values[COPY_CLEAN_LINK.inPosts]).toBe(false);
    expect(state.values[COPY_CLEAN_LINK.inReels]).toBe(false);
    expect(state.killSwitch).toBe(true);
    expect((await loadDirectory()).lastAccount).toBe('first');
  });

  it('notifies watchers of changes and stops after stop()', async () => {
    const seen = vi.fn();
    const watch = watchState(seen, { immediate: true });
    await vi.waitFor(() => expect(seen).toHaveBeenCalledTimes(1));
    await setKillSwitch(true);
    await vi.waitFor(() =>
      expect(seen).toHaveBeenLastCalledWith(expect.objectContaining({ state: expect.objectContaining({ killSwitch: true }) })),
    );
    watch.stop();
    const calls = seen.mock.calls.length;
    await setKillSwitch(false);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(seen.mock.calls.length).toBe(calls);
  });

  it('ignores corrupt stored data', async () => {
    await browser.storage.local.set({
      global: 'broken',
      directory: { profiles: 'nope', accounts: { 'Bad Name': {}, ok: { profileId: 'gone' } }, lastAccount: 7 },
      'settings:default': { [COPY_CLEAN_LINK.enabled]: 'no', junk: 1 },
    });
    const { state, directory } = await loadSnapshot();
    expect(state.killSwitch).toBe(false);
    expect(state.values[COPY_CLEAN_LINK.enabled]).toBe(true);
    expect('junk' in state.values).toBe(false);
    expect(directory.profiles.map((p) => p.id)).toEqual([DEFAULT_PROFILE_ID]);
    expect(Object.keys(directory.accounts)).toEqual(['ok']);
    expect(directory.accounts.ok?.profileId).toBe(DEFAULT_PROFILE_ID);
    expect(directory.lastAccount).toBeNull();
  });
});

describe('accounts and profiles in storage', () => {
  it('keeps settings made before account detection for the first account (migration)', async () => {
    await browser.storage.local.set({ 'settings:default': { [COPY_CLEAN_LINK.inPosts]: false } });
    await recordAccountSeen('alice');
    const state = await loadState({ account: 'alice' });
    expect(state.profileId).toBe(DEFAULT_PROFILE_ID);
    expect(state.account).toBe('alice');
    expect(state.values[COPY_CLEAN_LINK.inPosts]).toBe(false);
  });

  it('isolates a second account: its own profile, defaults, and changes that stay its own', async () => {
    await recordAccountSeen('alice');
    await setSetting((await loadState({ account: 'alice' })).profileId, COPY_CLEAN_LINK.inPosts, false);
    await recordAccountSeen('bob');

    const bob = await loadState({ account: 'bob' });
    expect(bob.profileId).toBe('acct-bob');
    expect(bob.values[COPY_CLEAN_LINK.inPosts]).toBe(true);

    await setSetting(bob.profileId, COPY_CLEAN_LINK.inReels, false);
    const alice = await loadState({ account: 'alice' });
    expect(alice.values[COPY_CLEAN_LINK.inPosts]).toBe(false);
    expect(alice.values[COPY_CLEAN_LINK.inReels]).toBe(true);
    expect((await browser.storage.local.get('settings:acct-bob'))['settings:acct-bob']).toEqual({
      [COPY_CLEAN_LINK.inReels]: false,
    });
  });

  it('registers the same new account from two tabs at once without duplicates', async () => {
    await recordAccountSeen('alice');
    await Promise.all([recordAccountSeen('bob'), recordAccountSeen('bob')]);
    const directory = await loadDirectory();
    expect(directory.profiles.filter((p) => p.id === 'acct-bob')).toHaveLength(1);
  });

  it('without a confirmed account, loads the most recently seen account’s profile', async () => {
    await recordAccountSeen('alice');
    await recordAccountSeen('bob');
    const state = await loadState({ account: null });
    expect(state.profileId).toBe('acct-bob');
    expect(state.account).toBeNull();
  });

  it('links accounts to a shared profile, renames and deletes profiles', async () => {
    await recordAccountSeen('alice');
    await recordAccountSeen('bob');
    const work = await createProfile('  Work   time ');
    expect(work).toMatch(/^p-[a-z0-9]+$/);
    await linkAccount('alice', work);
    await linkAccount('bob', work);
    await setSetting(work, COPY_CLEAN_LINK.inReels, false);
    expect((await loadState({ account: 'alice' })).values[COPY_CLEAN_LINK.inReels]).toBe(false);
    expect((await loadState({ account: 'bob' })).values[COPY_CLEAN_LINK.inReels]).toBe(false);

    await renameProfile(work, 'Focus');
    expect((await loadDirectory()).profiles.find((p) => p.id === work)?.name).toBe('Focus');

    await deleteProfile(work);
    const directory = await loadDirectory();
    expect(directory.profiles.some((p) => p.id === work)).toBe(false);
    expect(directory.accounts.alice?.profileId).toBe(DEFAULT_PROFILE_ID);
    expect(directory.accounts.bob?.profileId).toBe(DEFAULT_PROFILE_ID);
    expect(await browser.storage.local.get(`settings:${work}`)).toEqual({});
    await expect(deleteProfile(DEFAULT_PROFILE_ID)).rejects.toThrow();
  });

  it('loading a deleted profile falls back to the default profile', async () => {
    const state = await loadState({ profileId: 'p-gone' });
    expect(state.profileId).toBe(DEFAULT_PROFILE_ID);
  });

  it('forgetting an account removes its link and its data, and nothing of other accounts', async () => {
    await recordAccountSeen('alice');
    await recordAccountSeen('bob');
    await browser.storage.local.set({
      [accountDataKey('bob', 'history').slice('local:'.length)]: [1, 2],
      [accountDataKey('bobby', 'history').slice('local:'.length)]: [3],
      [accountDataKey('alice', 'history').slice('local:'.length)]: [4],
    });
    await forgetAccount('bob');
    const all = await browser.storage.local.get(null);
    expect(Object.keys(all).filter((k) => k.startsWith('acct:')).sort()).toEqual([
      'acct:alice:history',
      'acct:bobby:history',
    ]);
    const directory = await loadDirectory();
    expect('bob' in directory.accounts).toBe(false);
    expect(directory.lastAccount).toBe('alice');
    // The profile stays and is reused if the account comes back.
    expect(directory.profiles.some((p) => p.id === 'acct-bob')).toBe(true);
  });

  it('watchers follow a changing target and ignore per-account data writes', async () => {
    await recordAccountSeen('alice');
    await recordAccountSeen('bob');
    let target: string | null = 'alice';
    const seen = vi.fn();
    const watch = watchState(seen, { immediate: true, target: () => ({ account: target }) });
    await vi.waitFor(() => expect(seen).toHaveBeenCalledTimes(1));
    expect(seen.mock.calls[0]?.[0].state.profileId).toBe(DEFAULT_PROFILE_ID);

    target = 'bob';
    watch.refresh();
    await vi.waitFor(() => expect(seen).toHaveBeenCalledTimes(2));
    expect(seen.mock.calls[1]?.[0].state.profileId).toBe('acct-bob');

    await browser.storage.local.set({ 'acct:bob:history': [1] });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(seen).toHaveBeenCalledTimes(2);
    watch.stop();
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
