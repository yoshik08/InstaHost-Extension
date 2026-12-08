/**
 * Persistent settings. See ARCHITECTURE.md ("Settings storage" and
 * "Accounts and settings profiles").
 *
 * | Key                    | Contents                                         |
 * | ---------------------- | ------------------------------------------------ |
 * | `global`               | `{ killSwitch }`, outside every profile          |
 * | `directory`            | profiles, account → profile links, last account  |
 * | `settings:<profileId>` | setting values that differ from defaults         |
 * | `acct:<account>:<name>`| per-account data (history), see accountDataKey   |
 */
import { browser } from 'wxt/browser';
import { storage } from 'wxt/utils/storage';
import { ALL_SETTINGS, SETTINGS_BY_ID } from '../../features/catalog';
import * as dir from '../accounts/directory';
import { DEFAULT_PROFILE_ID, type Directory } from '../accounts/directory';
import { LIST_NAMES, mergeDirectory, type BackupData } from './backup';
import { listKey } from './lists';
import { isValidValue, resolveValues } from './resolve';
import type { ExtensionState, SettingValue } from './types';

export { DEFAULT_PROFILE_ID };

export interface GlobalState {
  killSwitch: boolean;
}

export type StoredValues = Record<string, SettingValue>;

type LocalKey = `local:${string}`;

export const globalItem = storage.defineItem<GlobalState>('local:global', {
  fallback: { killSwitch: false },
  version: 1,
});

export const directoryItem = storage.defineItem<Record<string, unknown>>('local:directory');

export function settingsKey(profileId: string): LocalKey {
  return `local:settings:${profileId}`;
}

/**
 * Storage key for data a feature keeps for one Instagram account (history,
 * archives). Forgetting the account removes every key with this prefix.
 * Never store such data when the feature context's account is null.
 */
export function accountDataKey(account: string, name: string): LocalKey {
  return `local:${accountDataPrefix(account)}${name}`;
}

function accountDataPrefix(account: string): string {
  return `acct:${account}:`;
}

/** Whose settings to load: the profile linked to an account (null: not confirmed), or a profile directly. */
export type StateTarget = { account: string | null } | { profileId: string };

export interface StateSnapshot {
  state: ExtensionState;
  directory: Directory;
}

let writeQueue: Promise<unknown> = Promise.resolve();

/** Serialize read-modify-write operations made from this page. */
function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const next = writeQueue.then(task, task);
  writeQueue = next.catch(() => undefined);
  return next;
}

function normalizeGlobal(value: GlobalState | null | undefined): GlobalState {
  return { killSwitch: value?.killSwitch === true };
}

export async function loadDirectory(): Promise<Directory> {
  return dir.normalizeDirectory(await directoryItem.getValue());
}

export async function loadSnapshot(target: StateTarget = { account: null }): Promise<StateSnapshot> {
  const [global, directory] = await Promise.all([globalItem.getValue(), loadDirectory()]);
  let account: string | null = null;
  let profileId: string;
  if ('profileId' in target) {
    profileId = dir.hasProfile(directory, target.profileId) ? target.profileId : DEFAULT_PROFILE_ID;
  } else {
    account = target.account;
    profileId = dir.profileForAccount(directory, account);
  }
  const stored = await storage.getItem<Record<string, unknown>>(settingsKey(profileId));
  return {
    state: {
      killSwitch: normalizeGlobal(global).killSwitch,
      profileId,
      account,
      values: resolveValues(stored, ALL_SETTINGS),
    },
    directory,
  };
}

export async function loadState(target?: StateTarget): Promise<ExtensionState> {
  return (await loadSnapshot(target)).state;
}

export function setKillSwitch(paused: boolean): Promise<void> {
  return enqueue(async () => {
    const current = normalizeGlobal(await globalItem.getValue());
    await globalItem.setValue({ ...current, killSwitch: paused });
  });
}

export function setSetting(profileId: string, id: string, value: SettingValue): Promise<void> {
  const def = SETTINGS_BY_ID.get(id);
  if (!def) return Promise.reject(new Error(`Unknown setting: ${id}`));
  if (!isValidValue(def, value)) {
    return Promise.reject(new Error(`Wrong value for ${id}`));
  }
  return enqueue(async () => {
    if (!dir.hasProfile(await loadDirectory(), profileId)) throw new Error('Unknown profile');
    const key = settingsKey(profileId);
    const stored = { ...(await storage.getItem<StoredValues>(key)) };
    stored[id] = value;
    await storage.setItem(key, stored);
  });
}

/** Apply a directory change and write it if anything changed. */
function updateDirectory(change: (directory: Directory) => dir.DirectoryChange): Promise<Directory> {
  return enqueue(async () => {
    const result = change(await loadDirectory());
    if (result.changed) await directoryItem.setValue(toStored(result.directory));
    return result.directory;
  });
}

function toStored(directory: Directory): Record<string, unknown> {
  return { profiles: directory.profiles, accounts: directory.accounts, lastAccount: directory.lastAccount };
}

/** Called by the content script when it detects the signed-in account. Writes only when something changed. */
export function recordAccountSeen(username: string, now = Date.now()): Promise<Directory> {
  return updateDirectory((d) => dir.registerAccount(d, username, now));
}

export function linkAccount(username: string, profileId: string): Promise<Directory> {
  return updateDirectory((d) => dir.linkAccount(d, username, profileId, Date.now()));
}

export async function createProfile(name: string): Promise<string> {
  const clean = dir.cleanProfileName(name);
  if (!clean) throw new Error('A profile needs a name');
  let id = '';
  await updateDirectory((d) => {
    do id = `p-${randomId()}`;
    while (dir.hasProfile(d, id));
    return dir.addProfile(d, id, clean);
  });
  return id;
}

export function renameProfile(id: string, name: string): Promise<Directory> {
  return updateDirectory((d) => dir.renameProfile(d, id, name));
}

/** Delete a profile and its settings. Accounts that used it move to the default profile. */
export function deleteProfile(id: string): Promise<void> {
  if (id === DEFAULT_PROFILE_ID) return Promise.reject(new Error('The default profile cannot be deleted'));
  return updateDirectory((d) => dir.removeProfile(d, id)).then(() =>
    enqueue(async () => {
      await storage.removeItem(settingsKey(id));
      // Lists that belong to the profile (src/core/settings/lists.ts).
      const all = await browser.storage.local.get(null);
      const lists = Object.keys(all).filter((key) => key.startsWith(`list:${id}:`));
      if (lists.length > 0) await browser.storage.local.remove(lists);
    }),
  );
}

/** Forget an account: its link and every key under accountDataKey(account, …). Its profile is kept. */
export function forgetAccount(account: string): Promise<void> {
  return updateDirectory((d) => dir.removeAccount(d, account)).then(() =>
    enqueue(async () => {
      const prefix = accountDataPrefix(account);
      const all = await browser.storage.local.get(null);
      const keys = Object.keys(all).filter((key) => key.startsWith(prefix));
      if (keys.length > 0) await browser.storage.local.remove(keys);
    }),
  );
}

function randomId(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 10);
}

function isStateKey(key: string): boolean {
  return key === 'global' || key === 'directory' || key.startsWith('settings:');
}

export interface StateWatch {
  /** Load again now, for example after the target changed. */
  refresh(): void;
  stop(): void;
}

/**
 * Call `callback` with the state and directory whenever the kill switch, the
 * directory or any profile's settings change, in this page or another
 * extension page. `target` is read on every load, so a caller can switch
 * accounts or profiles and call refresh(). A stale load never overwrites a
 * newer one, and nothing is delivered after stop().
 */
export function watchState(
  callback: (snapshot: StateSnapshot) => void,
  options: { immediate?: boolean; target?: () => StateTarget; onError?: (error: unknown) => void } = {},
): StateWatch {
  let version = 0;
  let stopped = false;
  const reload = () => {
    if (stopped) return;
    const mine = ++version;
    loadSnapshot(options.target?.()).then(
      (snapshot) => {
        if (mine === version && !stopped) callback(snapshot);
      },
      (error: unknown) => {
        if (mine === version && !stopped) options.onError?.(error);
      },
    );
  };
  const onChanged = (changes: Record<string, unknown>, area: string) => {
    if (area === 'local' && Object.keys(changes).some(isStateKey)) reload();
  };
  browser.storage.onChanged.addListener(onChanged);
  if (options.immediate) reload();
  return {
    refresh: reload,
    stop() {
      stopped = true;
      version++;
      browser.storage.onChanged.removeListener(onChanged);
    },
  };
}

/** Everything a settings backup holds: profiles, links and each profile's changed values. */
export async function exportSettings(): Promise<BackupData> {
  const directory = await loadDirectory();
  const settings: BackupData['settings'] = {};
  for (const profile of directory.profiles) {
    const stored = await storage.getItem<StoredValues>(settingsKey(profile.id));
    if (stored && Object.keys(stored).length > 0) settings[profile.id] = { ...stored };
  }
  const lists: NonNullable<BackupData['lists']> = {};
  for (const profile of directory.profiles) {
    for (const name of LIST_NAMES) {
      const items = await storage.getItem<string[]>(listKey(profile.id, name));
      if (Array.isArray(items) && items.length > 0) (lists[profile.id] ??= {})[name] = [...items];
    }
  }
  const data: BackupData = { directory: { profiles: directory.profiles, accounts: directory.accounts }, settings };
  if (Object.keys(lists).length > 0) data.lists = lists;
  return data;
}

/** Merge a validated backup (readBackupFile) into this browser's settings. */
export function importSettings(data: BackupData): Promise<void> {
  return enqueue(async () => {
    const merged = mergeDirectory(await loadDirectory(), data.directory);
    await directoryItem.setValue(toStored(merged));
    for (const [profileId, values] of Object.entries(data.settings)) {
      if (!dir.hasProfile(merged, profileId)) continue;
      await storage.setItem(settingsKey(profileId), { ...values });
    }
    for (const [profileId, lists] of Object.entries(data.lists ?? {})) {
      if (!dir.hasProfile(merged, profileId)) continue;
      for (const [name, items] of Object.entries(lists)) {
        if (items && items.length > 0) await storage.setItem(listKey(profileId, name as (typeof LIST_NAMES)[number]), [...items]);
      }
    }
  });
}

/** Apply several settings to one profile at once (presets). Values are validated like setSetting's. */
export function setSettings(profileId: string, values: Readonly<Record<string, SettingValue>>, reset = false): Promise<void> {
  for (const [id, value] of Object.entries(values)) {
    const def = SETTINGS_BY_ID.get(id);
    if (!def || !isValidValue(def, value)) return Promise.reject(new Error(`Wrong value for ${id}`));
  }
  return enqueue(async () => {
    if (!dir.hasProfile(await loadDirectory(), profileId)) throw new Error('Unknown profile');
    const key = settingsKey(profileId);
    const stored = reset ? {} : { ...(await storage.getItem<StoredValues>(key)) };
    Object.assign(stored, values);
    await storage.setItem(key, stored);
  });
}
