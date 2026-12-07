import { describe, expect, it } from 'vitest';
import {
  accountKey,
  addProfile,
  DEFAULT_PROFILE_ID,
  emptyDirectory,
  linkAccount,
  normalizeDirectory,
  profileForAccount,
  registerAccount,
  removeAccount,
  removeProfile,
  renameProfile,
  SEEN_REFRESH_MS,
  type Directory,
} from '../src/core/accounts/directory';
import { accountView, usedByText } from '../src/core/accounts/view';
import type { ExtensionState } from '../src/core/settings/types';

const T0 = 1_700_000_000_000;

function withAccounts(...names: string[]): Directory {
  let directory = emptyDirectory();
  names.forEach((name, index) => {
    directory = registerAccount(directory, name, T0 + index).directory;
  });
  return directory;
}

describe('account keys', () => {
  it('accepts Instagram usernames and lower-cases them', () => {
    expect(accountKey('Some.User_1')).toBe('some.user_1');
    expect(accountKey('a'.repeat(30))).toBe('a'.repeat(30));
  });

  it('rejects anything that cannot be a username', () => {
    for (const bad of ['', 'two words', 'a'.repeat(31), 'emoji😀', 'semi;colon', '../x']) {
      expect(accountKey(bad)).toBeNull();
    }
  });
});

describe('registering accounts', () => {
  it('links the first account to the default profile, keeping earlier settings', () => {
    const { directory, changed } = registerAccount(emptyDirectory(), 'alice', T0);
    expect(changed).toBe(true);
    expect(directory.accounts.alice).toEqual({ username: 'alice', profileId: DEFAULT_PROFILE_ID, firstSeen: T0, lastSeen: T0 });
    expect(directory.lastAccount).toBe('alice');
    expect(directory.profiles).toHaveLength(1);
  });

  it('gives every later account its own profile named after it', () => {
    const directory = withAccounts('alice', 'Bob');
    expect(directory.accounts.bob?.profileId).toBe('acct-bob');
    expect(directory.profiles.map((p) => [p.id, p.name])).toEqual([
      [DEFAULT_PROFILE_ID, 'Default'],
      ['acct-bob', '@Bob'],
    ]);
    expect(directory.lastAccount).toBe('bob');
  });

  it('reuses an existing own profile when a forgotten account returns', () => {
    let directory = withAccounts('alice', 'bob');
    directory = removeAccount(directory, 'bob').directory;
    directory = registerAccount(directory, 'bob', T0 + 10).directory;
    expect(directory.accounts.bob?.profileId).toBe('acct-bob');
    expect(directory.profiles.filter((p) => p.id === 'acct-bob')).toHaveLength(1);
  });

  it('writes again only when the last account changes or lastSeen is stale', () => {
    const directory = withAccounts('alice', 'bob');
    expect(registerAccount(directory, 'bob', T0 + 1000).changed).toBe(false);
    expect(registerAccount(directory, 'alice', T0 + 1000).changed).toBe(true);
    const later = registerAccount(directory, 'bob', T0 + SEEN_REFRESH_MS + 1);
    expect(later.changed).toBe(true);
    expect(later.directory.accounts.bob?.lastSeen).toBe(T0 + SEEN_REFRESH_MS + 1);
  });

  it('ignores invalid usernames', () => {
    expect(registerAccount(emptyDirectory(), 'not valid', T0).changed).toBe(false);
  });
});

describe('choosing the profile', () => {
  it('uses the linked profile of a known account', () => {
    expect(profileForAccount(withAccounts('alice', 'bob'), 'bob')).toBe('acct-bob');
  });

  it('uses the default profile for a confirmed account that is not registered', () => {
    expect(profileForAccount(withAccounts('alice', 'bob'), 'carol')).toBe(DEFAULT_PROFILE_ID);
  });

  it('without a confirmed account, uses the most recently seen account’s profile', () => {
    expect(profileForAccount(withAccounts('alice', 'bob'), null)).toBe('acct-bob');
    expect(profileForAccount(emptyDirectory(), null)).toBe(DEFAULT_PROFILE_ID);
  });
});

describe('managing profiles and links', () => {
  it('links an account to another profile and registers unknown accounts', () => {
    let directory = addProfile(withAccounts('alice'), 'p-work', 'Work').directory;
    directory = linkAccount(directory, 'alice', 'p-work', T0).directory;
    expect(directory.accounts.alice?.profileId).toBe('p-work');
    const linked = linkAccount(directory, 'dave', 'p-work', T0 + 5);
    expect(linked.directory.accounts.dave).toMatchObject({ profileId: 'p-work', firstSeen: T0 + 5 });
    expect(linkAccount(directory, 'alice', 'p-missing', T0).changed).toBe(false);
  });

  it('cleans profile names and refuses empty or duplicate ones', () => {
    const directory = addProfile(emptyDirectory(), 'p-x', '  Late    night  ').directory;
    expect(directory.profiles[1]?.name).toBe('Late night');
    expect(addProfile(directory, 'p-x', 'Again').changed).toBe(false);
    expect(addProfile(directory, 'p-y', '   ').changed).toBe(false);
    expect(renameProfile(directory, 'p-x', 'x'.repeat(60)).directory.profiles[1]?.name).toHaveLength(40);
    expect(renameProfile(directory, 'p-x', '').changed).toBe(false);
  });

  it('removing a profile moves its accounts to the default profile; the default stays', () => {
    let directory = withAccounts('alice', 'bob');
    directory = removeProfile(directory, 'acct-bob').directory;
    expect(directory.accounts.bob?.profileId).toBe(DEFAULT_PROFILE_ID);
    expect(directory.profiles.map((p) => p.id)).toEqual([DEFAULT_PROFILE_ID]);
    expect(removeProfile(directory, DEFAULT_PROFILE_ID).changed).toBe(false);
  });

  it('removing the last account makes the next most recent one the last account', () => {
    const directory = withAccounts('alice', 'bob', 'carol');
    expect(removeAccount(directory, 'carol').directory.lastAccount).toBe('bob');
    expect(removeAccount(withAccounts('alice'), 'alice').directory.lastAccount).toBeNull();
  });
});

describe('normalizing stored data', () => {
  it('keeps a renamed default profile first and drops malformed entries', () => {
    const directory = normalizeDirectory({
      profiles: [
        { id: 'p-a', name: 'A' },
        { id: DEFAULT_PROFILE_ID, name: 'Everyday' },
        { id: 'BAD ID', name: 'x' },
        { id: 'p-a', name: 'duplicate' },
        { id: 'p-b', name: '' },
        'junk',
      ],
      accounts: {
        alice: { username: 'Alice', profileId: 'p-a', firstSeen: 1, lastSeen: 2 },
        bob: { username: 'mallory', profileId: 'p-a', firstSeen: 1, lastSeen: 2 },
        'not valid': { profileId: 'p-a' },
      },
      lastAccount: 'alice',
    });
    expect(directory.profiles).toEqual([
      { id: DEFAULT_PROFILE_ID, name: 'Everyday' },
      { id: 'p-a', name: 'A' },
    ]);
    expect(directory.accounts.alice?.username).toBe('Alice');
    // A display name that does not match its key is replaced by the key.
    expect(directory.accounts.bob?.username).toBe('bob');
    expect(Object.keys(directory.accounts)).toEqual(['alice', 'bob']);
    expect(directory.lastAccount).toBe('alice');
  });

  it('returns an empty directory for anything that is not an object', () => {
    for (const raw of [null, undefined, 'x', 3, []]) expect(normalizeDirectory(raw)).toEqual(emptyDirectory());
  });
});

describe('popup account view', () => {
  const state = (profileId: string): ExtensionState => ({ killSwitch: false, profileId, account: null, values: {} });

  it('shows the tab’s account when the tab answered', () => {
    const directory = withAccounts('alice', 'bob');
    expect(accountView(directory, state(DEFAULT_PROFILE_ID), 'alice')).toEqual({
      account: { key: 'alice', username: 'alice', source: 'tab' },
      profileId: DEFAULT_PROFILE_ID,
      profileName: 'Default',
    });
  });

  it('falls back to the most recently seen account, then to no account', () => {
    expect(accountView(withAccounts('alice', 'bob'), state('acct-bob'), null).account).toEqual({
      key: 'bob',
      username: 'bob',
      source: 'recent',
    });
    expect(accountView(emptyDirectory(), state(DEFAULT_PROFILE_ID), null).account).toBeNull();
  });

  it('lists who uses a profile in plain language', () => {
    let directory = withAccounts('alice', 'bob', 'carol');
    expect(usedByText(directory, 'acct-bob')).toBe('Used by @bob.');
    directory = linkAccount(directory, 'alice', 'acct-bob', T0).directory;
    directory = linkAccount(directory, 'carol', 'acct-bob', T0).directory;
    expect(usedByText(directory, 'acct-bob')).toBe('Used by @carol, @bob and @alice.');
    expect(usedByText(directory, DEFAULT_PROFILE_ID)).toBe('Not used by any account yet.');
  });
});
