/**
 * What the popup and dashboard say about accounts and profiles. Pure, so the
 * wording and choices are tested without a browser.
 */
import type { ExtensionState } from '../settings/types';
import { accountsUsing, profileName, type Directory } from './directory';

export interface AccountView {
  /** The account whose settings are shown, or null when none has been seen. */
  account: { key: string; username: string; source: 'tab' | 'recent' } | null;
  profileId: string;
  profileName: string;
}

/**
 * The popup shows the account of the Instagram tab it is opened over. On any
 * other tab it shows the most recently seen account, whose profile the
 * settings in the popup then belong to (see profileForAccount).
 */
export function accountView(directory: Directory, state: ExtensionState, tabAccount: string | null): AccountView {
  const key = tabAccount ?? directory.lastAccount;
  return {
    account: key
      ? { key, username: directory.accounts[key]?.username ?? key, source: tabAccount ? 'tab' : 'recent' }
      : null,
    profileId: state.profileId,
    profileName: profileName(directory, state.profileId),
  };
}

export function handle(username: string): string {
  return `@${username}`;
}

/** "Used by @a and @b." */
export function usedByText(directory: Directory, profileId: string): string {
  const names = accountsUsing(directory, profileId).map((a) => handle(a.username));
  if (names.length === 0) return 'Not used by any account yet.';
  if (names.length === 1) return `Used by ${names[0]}.`;
  return `Used by ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}.`;
}
