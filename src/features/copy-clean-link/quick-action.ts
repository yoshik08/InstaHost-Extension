/**
 * Popup quick action for links.copy-clean-link: decides what the popup can
 * offer for the active tab. Pure, so it is tested without a browser.
 */
import { isSettingActive } from '../../core/settings/resolve';
import type { ExtensionState } from '../../core/settings/types';
import { cleanInstagramLink } from '../../instagram/urls';
import { COPY_CLEAN_LINK, SETTINGS_BY_ID } from '../catalog';

export type QuickActionState =
  | { kind: 'ready'; url: string }
  | { kind: 'paused' }
  | { kind: 'disabled' }
  | { kind: 'no-access' }
  | { kind: 'no-media' };

export interface QuickActionInput {
  /** The active tab's URL; undefined when the browser does not expose it. */
  tabUrl: string | undefined;
  /** Whether InstaHost holds the instagram.com host permission. */
  hasHostAccess: boolean;
  state: ExtensionState;
}

export function quickActionState({ tabUrl, hasHostAccess, state }: QuickActionInput): QuickActionState {
  if (state.killSwitch) return { kind: 'paused' };
  if (!isSettingActive(COPY_CLEAN_LINK.enabled, state.values, SETTINGS_BY_ID)) {
    return { kind: 'disabled' };
  }
  const url = tabUrl ? cleanInstagramLink(tabUrl) : null;
  if (url) return { kind: 'ready', url };
  if (!hasHostAccess) return { kind: 'no-access' };
  return { kind: 'no-media' };
}

export const QUICK_ACTION_TEXT: Record<Exclude<QuickActionState['kind'], 'ready'>, string> = {
  paused: 'InstaHost is paused. Resume it to use quick actions.',
  disabled: 'Copy clean link is turned off in settings.',
  'no-access': 'Allow InstaHost to run on instagram.com to use this on the current tab.',
  'no-media': 'Open a post or reel on instagram.com to copy its clean link.',
};
