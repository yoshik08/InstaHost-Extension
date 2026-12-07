/**
 * Settings profiles and the Instagram accounts linked to them. Pure functions
 * over a plain value, so every rule is testable without storage. See
 * ARCHITECTURE.md ("Accounts and settings profiles").
 *
 * - A profile holds setting values (stored under `settings:<profileId>`).
 * - Each Instagram account seen in this browser links to exactly one profile.
 * - The first account ever seen adopts the `default` profile, which keeps the
 *   settings made before account detection existed. Every later account gets
 *   its own profile, so configuration is isolated by account unless the user
 *   links two accounts to the same profile.
 */

export interface ProfileRecord {
  id: string;
  name: string;
}

export interface AccountRecord {
  /** Username as Instagram displays it. The record key is its lower-case form. */
  username: string;
  profileId: string;
  firstSeen: number;
  lastSeen: number;
}

export interface Directory {
  /** Always contains the default profile, first. */
  profiles: readonly ProfileRecord[];
  /** Keyed by lower-case username. */
  accounts: Readonly<Record<string, AccountRecord>>;
  /** The account most recently detected on an Instagram page. */
  lastAccount: string | null;
}

export const DEFAULT_PROFILE_ID = 'default';
export const DEFAULT_PROFILE_NAME = 'Default';
export const PROFILE_NAME_MAX = 40;
/** How stale `lastSeen` may get before a page visit rewrites it. Limits storage writes. */
export const SEEN_REFRESH_MS = 6 * 60 * 60 * 1000;

const PROFILE_ID_PATTERN = /^[a-z0-9._-]{1,64}$/;
const ACCOUNT_KEY_PATTERN = /^[a-z0-9._]{1,30}$/;

export function emptyDirectory(): Directory {
  return {
    profiles: [{ id: DEFAULT_PROFILE_ID, name: DEFAULT_PROFILE_NAME }],
    accounts: {},
    lastAccount: null,
  };
}

/** Lower-case key for a username, or null when it is not a valid Instagram username. */
export function accountKey(username: string): string | null {
  const key = username.trim().toLowerCase();
  return ACCOUNT_KEY_PATTERN.test(key) ? key : null;
}

/** Profile id used for an account's own profile. Deterministic, so two tabs registering the same account agree. */
export function ownProfileId(account: string): string {
  return `acct-${account}`;
}

export function cleanProfileName(name: string): string {
  return name.replace(/\s+/g, ' ').trim().slice(0, PROFILE_NAME_MAX);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Read a stored directory, dropping anything malformed. Never throws. */
export function normalizeDirectory(raw: unknown): Directory {
  const result = emptyDirectory();
  if (!isRecord(raw)) return result;

  const profiles: ProfileRecord[] = [];
  const seen = new Set<string>();
  let defaultName = DEFAULT_PROFILE_NAME;
  for (const entry of Array.isArray(raw.profiles) ? raw.profiles : []) {
    if (!isRecord(entry) || typeof entry.id !== 'string' || typeof entry.name !== 'string') continue;
    const name = cleanProfileName(entry.name);
    if (!PROFILE_ID_PATTERN.test(entry.id) || !name || seen.has(entry.id)) continue;
    seen.add(entry.id);
    if (entry.id === DEFAULT_PROFILE_ID) defaultName = name;
    else profiles.push({ id: entry.id, name });
  }
  const allProfiles = [{ id: DEFAULT_PROFILE_ID, name: defaultName }, ...profiles];
  const profileIds = new Set(allProfiles.map((p) => p.id));

  const accounts: Record<string, AccountRecord> = {};
  if (isRecord(raw.accounts)) {
    for (const [key, entry] of Object.entries(raw.accounts)) {
      if (!isRecord(entry) || accountKey(key) !== key) continue;
      const username = typeof entry.username === 'string' && accountKey(entry.username) === key ? entry.username : key;
      const profileId =
        typeof entry.profileId === 'string' && profileIds.has(entry.profileId) ? entry.profileId : DEFAULT_PROFILE_ID;
      const firstSeen = typeof entry.firstSeen === 'number' ? entry.firstSeen : 0;
      const lastSeen = typeof entry.lastSeen === 'number' ? entry.lastSeen : firstSeen;
      accounts[key] = { username, profileId, firstSeen, lastSeen };
    }
  }

  const lastAccount = typeof raw.lastAccount === 'string' && raw.lastAccount in accounts ? raw.lastAccount : null;
  return { profiles: allProfiles, accounts, lastAccount };
}

export function hasProfile(directory: Directory, profileId: string): boolean {
  return directory.profiles.some((p) => p.id === profileId);
}

export function profileName(directory: Directory, profileId: string): string {
  return directory.profiles.find((p) => p.id === profileId)?.name ?? DEFAULT_PROFILE_NAME;
}

/** Accounts linked to a profile, most recently seen first. */
export function accountsUsing(directory: Directory, profileId: string): AccountRecord[] {
  return Object.values(directory.accounts)
    .filter((a) => a.profileId === profileId)
    .sort((a, b) => b.lastSeen - a.lastSeen);
}

/**
 * The profile whose settings apply.
 * - A known account uses its linked profile.
 * - A confirmed account that is not registered yet uses the default profile.
 * - No confirmed account (`null`) uses the profile of the most recently seen
 *   account, because every tab of a browser profile shares Instagram's sign-in.
 */
export function profileForAccount(directory: Directory, account: string | null): string {
  if (account !== null) return directory.accounts[account]?.profileId ?? DEFAULT_PROFILE_ID;
  const last = directory.lastAccount ? directory.accounts[directory.lastAccount] : undefined;
  return last?.profileId ?? DEFAULT_PROFILE_ID;
}

export interface DirectoryChange {
  directory: Directory;
  changed: boolean;
}

/** Record that `username` was detected on an Instagram page at `now`. */
export function registerAccount(directory: Directory, username: string, now: number): DirectoryChange {
  const key = accountKey(username);
  if (!key) return { directory, changed: false };
  const existing = directory.accounts[key];
  if (existing) {
    const stale = now - existing.lastSeen >= SEEN_REFRESH_MS;
    const renamed = existing.username !== username;
    if (!stale && !renamed && directory.lastAccount === key) return { directory, changed: false };
    return {
      directory: {
        ...directory,
        accounts: {
          ...directory.accounts,
          [key]: { ...existing, username, lastSeen: stale ? now : existing.lastSeen },
        },
        lastAccount: key,
      },
      changed: true,
    };
  }

  const isFirstAccount = Object.keys(directory.accounts).length === 0;
  let profiles = directory.profiles;
  let profileId = DEFAULT_PROFILE_ID;
  if (!isFirstAccount) {
    profileId = ownProfileId(key);
    if (!hasProfile(directory, profileId)) {
      profiles = [...profiles, { id: profileId, name: cleanProfileName(`@${username}`) }];
    }
  }
  return {
    directory: {
      profiles,
      accounts: { ...directory.accounts, [key]: { username, profileId, firstSeen: now, lastSeen: now } },
      lastAccount: key,
    },
    changed: true,
  };
}

/** Link an account to a profile, registering the account if needed. */
export function linkAccount(directory: Directory, username: string, profileId: string, now: number): DirectoryChange {
  const key = accountKey(username);
  if (!key || !hasProfile(directory, profileId)) return { directory, changed: false };
  const existing = directory.accounts[key];
  if (existing?.profileId === profileId) return { directory, changed: false };
  const record: AccountRecord = existing
    ? { ...existing, profileId }
    : { username, profileId, firstSeen: now, lastSeen: now };
  return {
    directory: {
      ...directory,
      accounts: { ...directory.accounts, [key]: record },
      lastAccount: directory.lastAccount ?? key,
    },
    changed: true,
  };
}

export function addProfile(directory: Directory, id: string, name: string): DirectoryChange {
  const clean = cleanProfileName(name);
  if (!clean || !PROFILE_ID_PATTERN.test(id) || hasProfile(directory, id)) return { directory, changed: false };
  return { directory: { ...directory, profiles: [...directory.profiles, { id, name: clean }] }, changed: true };
}

export function renameProfile(directory: Directory, id: string, name: string): DirectoryChange {
  const clean = cleanProfileName(name);
  const current = directory.profiles.find((p) => p.id === id);
  if (!clean || !current || current.name === clean) return { directory, changed: false };
  return {
    directory: { ...directory, profiles: directory.profiles.map((p) => (p.id === id ? { ...p, name: clean } : p)) },
    changed: true,
  };
}

/** Remove a profile. Accounts that used it move to the default profile. The default profile cannot be removed. */
export function removeProfile(directory: Directory, id: string): DirectoryChange {
  if (id === DEFAULT_PROFILE_ID || !hasProfile(directory, id)) return { directory, changed: false };
  const accounts: Record<string, AccountRecord> = {};
  for (const [key, record] of Object.entries(directory.accounts)) {
    accounts[key] = record.profileId === id ? { ...record, profileId: DEFAULT_PROFILE_ID } : record;
  }
  return {
    directory: { ...directory, profiles: directory.profiles.filter((p) => p.id !== id), accounts },
    changed: true,
  };
}

/** Remove an account record. Its profile is kept. The next most recent account becomes the last account. */
export function removeAccount(directory: Directory, account: string): DirectoryChange {
  if (!(account in directory.accounts)) return { directory, changed: false };
  const accounts = { ...directory.accounts };
  delete accounts[account];
  let lastAccount = directory.lastAccount;
  if (lastAccount === account) {
    lastAccount = Object.entries(accounts).sort(([, a], [, b]) => b.lastSeen - a.lastSeen)[0]?.[0] ?? null;
  }
  return { directory: { ...directory, accounts, lastAccount }, changed: true };
}
