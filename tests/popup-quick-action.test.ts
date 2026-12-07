import { describe, expect, it } from 'vitest';
import { resolveValues } from '../src/core/settings/resolve';
import type { ExtensionState } from '../src/core/settings/types';
import { ALL_SETTINGS, COPY_CLEAN_LINK } from '../src/features/catalog';
import { quickActionState } from '../src/features/copy-clean-link/quick-action';

const active: ExtensionState = {
  killSwitch: false,
  profileId: 'default',
  account: null,
  values: resolveValues({}, ALL_SETTINGS),
};

describe('popup quick action: Copy clean link', () => {
  it('offers the clean link of the active post or reel tab', () => {
    expect(
      quickActionState({
        tabUrl: 'https://www.instagram.com/reels/REEL123/?igsh=abc',
        hasHostAccess: true,
        state: active,
      }),
    ).toEqual({ kind: 'ready', url: 'https://www.instagram.com/reel/REEL123/' });
  });

  it('is unavailable while InstaHost is paused', () => {
    expect(
      quickActionState({
        tabUrl: 'https://www.instagram.com/p/ABC/',
        hasHostAccess: true,
        state: { ...active, killSwitch: true },
      }).kind,
    ).toBe('paused');
  });

  it('follows the feature master switch', () => {
    const off = { ...active, values: resolveValues({ [COPY_CLEAN_LINK.enabled]: false }, ALL_SETTINGS) };
    expect(quickActionState({ tabUrl: 'https://www.instagram.com/p/ABC/', hasHostAccess: true, state: off }).kind).toBe(
      'disabled',
    );
  });

  it('asks for host access when the tab URL is hidden and access is missing', () => {
    expect(quickActionState({ tabUrl: undefined, hasHostAccess: false, state: active }).kind).toBe('no-access');
  });

  it('explains when the tab is not a post or reel', () => {
    expect(
      quickActionState({ tabUrl: 'https://www.instagram.com/direct/inbox/', hasHostAccess: true, state: active }).kind,
    ).toBe('no-media');
    expect(quickActionState({ tabUrl: 'https://example.com/', hasHostAccess: true, state: active }).kind).toBe(
      'no-media',
    );
  });
});
