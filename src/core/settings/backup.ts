/**
 * Settings backup (FEATURES.md: adv.settings-backup). A backup is a JSON file
 * holding the settings profiles, their values and the account → profile
 * links, never history, usage or anything read from Instagram. With a
 * password it is encrypted: PBKDF2-SHA-256 (600,000 iterations, random
 * 16-byte salt) derives an AES-GCM-256 key, used once with a random 12-byte
 * IV. The password and key are never stored.
 *
 * Importing merges: profiles in the backup replace profiles with the same id
 * (or are added), and accounts in the backup are linked to their profile.
 * Profiles and accounts only in this browser are kept.
 */
import { normalizeDirectory, type Directory } from '../accounts/directory';
import { resolveValues } from './resolve';
import { normalizeList, type ListName } from './lists';
import type { SettingDefinition, SettingValue } from './types';

export const BACKUP_FORMAT = 'thegram-settings';
/** Backups saved before the rename to TheGram carry this format name; they still import. */
const LEGACY_BACKUP_FORMATS: readonly string[] = ['instahost-settings'];

function isBackupFormat(format: unknown): boolean {
  return format === BACKUP_FORMAT || LEGACY_BACKUP_FORMATS.includes(format as string);
}
export const BACKUP_VERSION = 1;
export const PBKDF2_ITERATIONS = 600_000;

export interface BackupData {
  directory: { profiles: Directory['profiles']; accounts: Directory['accounts'] };
  /** Values that differ from defaults, per profile id. */
  settings: Record<string, Record<string, SettingValue>>;
  /** Hidden words and accounts, per profile id (absent in older backups). */
  lists?: Record<string, Partial<Record<ListName, string[]>>>;
}

export const LIST_NAMES: readonly ListName[] = ['hiddenWords', 'hiddenAccounts', 'dmTemplates', 'reelExempt', 'ghostStoryAllow', 'ghostChatAllow', 'pinnedRecipients'];

interface PlainFile {
  format: typeof BACKUP_FORMAT;
  version: number;
  created: string;
  encrypted: false;
  data: BackupData;
}

interface EncryptedFile {
  format: typeof BACKUP_FORMAT;
  version: number;
  created: string;
  encrypted: true;
  kdf: { name: 'PBKDF2'; hash: 'SHA-256'; iterations: number; salt: string };
  cipher: { name: 'AES-GCM'; iv: string };
  data: string;
}

export type BackupErrorCode = 'not-a-backup' | 'newer-version' | 'password-needed' | 'wrong-password' | 'damaged';

export class BackupError extends Error {
  constructor(readonly code: BackupErrorCode) {
    super(code);
  }
}

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const unb64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function deriveKey(password: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** Serialize a backup, encrypted when a non-empty password is given. */
export async function createBackupFile(data: BackupData, password = '', now = new Date(), iterations = PBKDF2_ITERATIONS): Promise<string> {
  const created = now.toISOString();
  if (!password) {
    const file: PlainFile = { format: BACKUP_FORMAT, version: BACKUP_VERSION, created, encrypted: false, data };
    return JSON.stringify(file, null, 2);
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, iterations);
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, new TextEncoder().encode(JSON.stringify(data)));
  const file: EncryptedFile = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    created,
    encrypted: true,
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations, salt: b64(salt) },
    cipher: { name: 'AES-GCM', iv: b64(iv) },
    data: b64(new Uint8Array(cipher)),
  };
  return JSON.stringify(file, null, 2);
}

/** Whether a file's text is an encrypted backup (so the password field is needed). */
export function isEncryptedBackup(text: string): boolean {
  try {
    const file = JSON.parse(text) as Partial<EncryptedFile>;
    return isBackupFormat(file.format) && file.encrypted === true;
  } catch {
    return false;
  }
}

/** Read and validate a backup file. Unknown settings, wrong types and malformed profiles are dropped. */
export async function readBackupFile(text: string, password: string, definitions: readonly SettingDefinition[]): Promise<BackupData> {
  let file: Record<string, unknown>;
  try {
    file = JSON.parse(text);
  } catch {
    throw new BackupError('not-a-backup');
  }
  if (!file || typeof file !== 'object' || !isBackupFormat(file.format)) throw new BackupError('not-a-backup');
  if (typeof file.version !== 'number' || file.version > BACKUP_VERSION) throw new BackupError('newer-version');
  let raw: unknown = file.data;
  if (file.encrypted === true) {
    if (!password) throw new BackupError('password-needed');
    const kdf = file.kdf as EncryptedFile['kdf'] | undefined;
    const cipher = file.cipher as EncryptedFile['cipher'] | undefined;
    if (!kdf || !cipher || typeof file.data !== 'string' || typeof kdf.iterations !== 'number' || kdf.iterations < 100_000 || kdf.iterations > 10_000_000) {
      throw new BackupError('damaged');
    }
    let plain: ArrayBuffer;
    try {
      const key = await deriveKey(password, unb64(kdf.salt), kdf.iterations);
      plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(cipher.iv) as BufferSource }, key, unb64(file.data) as BufferSource);
    } catch {
      // AES-GCM authentication fails for a wrong password and for altered files alike.
      throw new BackupError('wrong-password');
    }
    try {
      raw = JSON.parse(new TextDecoder().decode(plain));
    } catch {
      throw new BackupError('damaged');
    }
  }
  return sanitize(raw, definitions);
}

function sanitize(raw: unknown, definitions: readonly SettingDefinition[]): BackupData {
  const data = (raw ?? {}) as { directory?: unknown; settings?: unknown; lists?: unknown };
  const directory = normalizeDirectory(data.directory);
  const settings: BackupData['settings'] = {};
  const stored = (data.settings && typeof data.settings === 'object' ? data.settings : {}) as Record<string, unknown>;
  for (const profile of directory.profiles) {
    const values = stored[profile.id];
    if (!values || typeof values !== 'object') continue;
    const resolved = resolveValues(values as Record<string, unknown>, definitions);
    const kept: Record<string, SettingValue> = {};
    for (const def of definitions) {
      const value = (values as Record<string, unknown>)[def.id];
      if (value !== undefined && resolved[def.id] === value) kept[def.id] = value as SettingValue;
    }
    settings[profile.id] = kept;
  }
  const lists: NonNullable<BackupData['lists']> = {};
  const rawLists = (data.lists && typeof data.lists === 'object' ? data.lists : {}) as Record<string, unknown>;
  for (const profile of directory.profiles) {
    const entry = rawLists[profile.id] as Record<string, unknown> | undefined;
    if (!entry || typeof entry !== 'object') continue;
    for (const name of LIST_NAMES) {
      const items = entry[name];
      if (!Array.isArray(items)) continue;
      (lists[profile.id] ??= {})[name] = normalizeList(name, items);
    }
  }
  const result: BackupData = { directory: { profiles: directory.profiles, accounts: directory.accounts }, settings };
  if (Object.keys(lists).length > 0) result.lists = lists;
  return result;
}

/** The directory after merging a backup's profiles and accounts into the current one. */
export function mergeDirectory(current: Directory, backup: BackupData['directory']): Directory {
  const profiles = [...current.profiles];
  for (const profile of backup.profiles) {
    const index = profiles.findIndex((p) => p.id === profile.id);
    if (index >= 0) profiles[index] = profile;
    else profiles.push(profile);
  }
  const accounts = { ...current.accounts };
  for (const [key, record] of Object.entries(backup.accounts)) {
    const existing = accounts[key];
    accounts[key] = existing ? { ...existing, profileId: record.profileId } : record;
  }
  return normalizeDirectory({ profiles, accounts, lastAccount: current.lastAccount });
}

/** A short summary for the import confirmation. */
export function describeBackup(data: BackupData): string {
  const profiles = data.directory.profiles.length;
  const accounts = Object.keys(data.directory.accounts).length;
  return `${profiles === 1 ? '1 settings profile' : `${profiles} settings profiles`} and ${accounts === 1 ? '1 linked account' : `${accounts} linked accounts`}`;
}
