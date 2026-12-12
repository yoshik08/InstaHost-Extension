import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { emptyDirectory } from '../src/core/accounts/directory';
import {
  BackupError,
  createBackupFile,
  describeBackup,
  isEncryptedBackup,
  mergeDirectory,
  readBackupFile,
  type BackupData,
} from '../src/core/settings/backup';
import { createProfile, exportSettings, importSettings, linkAccount, loadDirectory, loadState, recordAccountSeen, setSetting } from '../src/core/settings/store';
import { loadList, saveList } from '../src/core/settings/lists';
import { ALL_SETTINGS, COPY_CLEAN_LINK, GHOST_MODE, REEL_LIMITS } from '../src/features/catalog';

const FAST = 100_000; // the lowest accepted iteration count, to keep tests quick

const sample = (): BackupData => ({
  directory: {
    profiles: [
      { id: 'default', name: 'Default' },
      { id: 'p-work', name: 'Work' },
    ],
    accounts: { alice: { username: 'Alice', profileId: 'p-work', firstSeen: 1, lastSeen: 2 } },
  },
  settings: { 'p-work': { [GHOST_MODE.enabled]: true, [REEL_LIMITS.weekdayMinutes]: 15 } },
});

beforeEach(() => fakeBrowser.reset());

describe('backup files', () => {
  it('round-trips without a password, readable as plain JSON', async () => {
    const text = await createBackupFile(sample());
    expect(isEncryptedBackup(text)).toBe(false);
    expect(JSON.parse(text).data.settings['p-work'][GHOST_MODE.enabled]).toBe(true);
    expect(await readBackupFile(text, '', ALL_SETTINGS)).toEqual(sample());
  });

  it('still imports backups saved before the rename to TheGram', async () => {
    const plain = JSON.parse(await createBackupFile(sample()));
    plain.format = 'instahost-settings';
    expect(await readBackupFile(JSON.stringify(plain), '', ALL_SETTINGS)).toEqual(sample());
    const locked = JSON.parse(await createBackupFile(sample(), 'pw', new Date(), FAST));
    locked.format = 'instahost-settings';
    expect(isEncryptedBackup(JSON.stringify(locked))).toBe(true);
    expect(await readBackupFile(JSON.stringify(locked), 'pw', ALL_SETTINGS)).toEqual(sample());
  });

  it('encrypts with a password: no setting or username readable, AES-GCM with PBKDF2', async () => {
    const text = await createBackupFile(sample(), 'correct horse', new Date(), FAST);
    expect(isEncryptedBackup(text)).toBe(true);
    expect(text).not.toContain('Alice');
    expect(text).not.toContain('ghostMode');
    const file = JSON.parse(text);
    expect(file.kdf).toMatchObject({ name: 'PBKDF2', hash: 'SHA-256', iterations: FAST });
    expect(file.cipher.name).toBe('AES-GCM');
    expect(await readBackupFile(text, 'correct horse', ALL_SETTINGS)).toEqual(sample());
  });

  it('refuses a wrong or missing password and an altered file', async () => {
    const text = await createBackupFile(sample(), 'correct horse', new Date(), FAST);
    await expect(readBackupFile(text, '', ALL_SETTINGS)).rejects.toMatchObject({ code: 'password-needed' });
    await expect(readBackupFile(text, 'wrong', ALL_SETTINGS)).rejects.toMatchObject({ code: 'wrong-password' });
    const file = JSON.parse(text);
    const bytes = atob(file.data).split('');
    bytes[0] = String.fromCharCode(bytes[0]!.charCodeAt(0) ^ 1);
    file.data = btoa(bytes.join(''));
    await expect(readBackupFile(JSON.stringify(file), 'correct horse', ALL_SETTINGS)).rejects.toBeInstanceOf(BackupError);
  });

  it('refuses other files, newer versions and absurd iteration counts', async () => {
    await expect(readBackupFile('not json', '', ALL_SETTINGS)).rejects.toMatchObject({ code: 'not-a-backup' });
    await expect(readBackupFile('{"format":"other"}', '', ALL_SETTINGS)).rejects.toMatchObject({ code: 'not-a-backup' });
    await expect(readBackupFile('{"format":"thegram-settings","version":99}', '', ALL_SETTINGS)).rejects.toMatchObject({ code: 'newer-version' });
    const text = JSON.parse(await createBackupFile(sample(), 'correct horse', new Date(), FAST));
    text.kdf.iterations = 1;
    await expect(readBackupFile(JSON.stringify(text), 'correct horse', ALL_SETTINGS)).rejects.toMatchObject({ code: 'damaged' });
  });

  it('drops unknown settings, wrong types, unlisted choices and malformed profiles', async () => {
    const dirty = {
      format: 'thegram-settings',
      version: 1,
      encrypted: false,
      data: {
        directory: { profiles: [{ id: 'default', name: 'Default' }, { id: '../x', name: 'Bad' }], accounts: { 'bad name!': {} } },
        settings: { default: { [COPY_CLEAN_LINK.enabled]: 'yes', [GHOST_MODE.enabled]: true, [REEL_LIMITS.weekdayMinutes]: 7, 'nope.x': true } },
      },
    };
    const data = await readBackupFile(JSON.stringify(dirty), '', ALL_SETTINGS);
    expect(data.directory.profiles.map((p) => p.id)).toEqual(['default']);
    expect(data.directory.accounts).toEqual({});
    expect(data.settings.default).toEqual({ [GHOST_MODE.enabled]: true });
  });

  it('describes a backup for the confirmation', () => {
    expect(describeBackup(sample())).toBe('2 settings profiles and 1 linked account');
  });
});

describe('merging', () => {
  it('replaces profiles with the same id, adds new ones, keeps local ones and relinks accounts', () => {
    const current = {
      ...emptyDirectory(),
      profiles: [{ id: 'default', name: 'Default' }, { id: 'p-home', name: 'Home' }, { id: 'p-work', name: 'Old work' }],
      accounts: { alice: { username: 'alice', profileId: 'default', firstSeen: 5, lastSeen: 9 } },
      lastAccount: 'alice',
    };
    const merged = mergeDirectory(current, sample().directory);
    expect(merged.profiles.map((p) => p.name)).toEqual(['Default', 'Home', 'Work']);
    expect(merged.accounts.alice).toEqual({ username: 'alice', profileId: 'p-work', firstSeen: 5, lastSeen: 9 });
    expect(merged.lastAccount).toBe('alice');
  });

  it('exports this browser’s settings and imports them into another', async () => {
    await recordAccountSeen('alice');
    const work = await createProfile('Work');
    await linkAccount('alice', work);
    await setSetting(work, GHOST_MODE.enabled, true);
    await saveList(work, 'hiddenWords', ['spoiler']);
    const text = await createBackupFile(await exportSettings(), 'correct horse', new Date(), FAST);

    fakeBrowser.reset();
    await importSettings(await readBackupFile(text, 'correct horse', ALL_SETTINGS));
    const directory = await loadDirectory();
    expect(directory.profiles.map((p) => p.name)).toContain('Work');
    expect((await loadState({ account: 'alice' })).values[GHOST_MODE.enabled]).toBe(true);
    expect(await loadList(work, 'hiddenWords')).toEqual(['spoiler']);
  });
});
