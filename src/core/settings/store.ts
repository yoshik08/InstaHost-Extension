/**
 * Persistent settings. See ARCHITECTURE.md ("Settings storage").
 * The kill switch is global; option values belong to a settings profile.
 * Only the `default` profile exists until account detection lands.
 */
import { storage } from 'wxt/utils/storage';
import { ALL_SETTINGS, SETTINGS_BY_ID } from '../../features/catalog';
import { resolveValues } from './resolve';
import type { ExtensionState, SettingValue } from './types';

export interface GlobalState {
  killSwitch: boolean;
}

export type StoredValues = Record<string, SettingValue>;

export const DEFAULT_PROFILE_ID = 'default';

export const globalItem = storage.defineItem<GlobalState>('local:global', {
  fallback: { killSwitch: false },
  version: 1,
});

export const settingsItem = storage.defineItem<StoredValues>(
  `local:settings:${DEFAULT_PROFILE_ID}`,
  { fallback: {}, version: 1 },
);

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

export async function loadState(): Promise<ExtensionState> {
  const [global, stored] = await Promise.all([globalItem.getValue(), settingsItem.getValue()]);
  return {
    killSwitch: normalizeGlobal(global).killSwitch,
    values: resolveValues(stored, ALL_SETTINGS),
  };
}

export function setKillSwitch(paused: boolean): Promise<void> {
  return enqueue(async () => {
    const current = normalizeGlobal(await globalItem.getValue());
    await globalItem.setValue({ ...current, killSwitch: paused });
  });
}

export function setSetting(id: string, value: SettingValue): Promise<void> {
  const def = SETTINGS_BY_ID.get(id);
  if (!def) return Promise.reject(new Error(`Unknown setting: ${id}`));
  if (typeof value !== typeof def.default) {
    return Promise.reject(new Error(`Wrong value type for ${id}`));
  }
  return enqueue(async () => {
    const stored = { ...(await settingsItem.getValue()) };
    stored[id] = value;
    await settingsItem.setValue(stored);
  });
}

/**
 * Call `callback` with the full state whenever the kill switch or any setting
 * changes, in this page or another extension page. With `immediate`, it is
 * also called once with the current state. A stale load never overwrites a
 * newer one. Returns an unsubscribe.
 */
export function watchState(
  callback: (state: ExtensionState) => void,
  options: { immediate?: boolean } = {},
): () => void {
  let version = 0;
  const reload = () => {
    const mine = ++version;
    void loadState().then((state) => {
      if (mine === version) callback(state);
    });
  };
  const unwatchGlobal = globalItem.watch(reload);
  const unwatchSettings = settingsItem.watch(reload);
  if (options.immediate) reload();
  return () => {
    version++;
    unwatchGlobal();
    unwatchSettings();
  };
}
