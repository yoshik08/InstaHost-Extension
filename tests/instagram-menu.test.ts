import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { browser } from 'wxt/browser';
import { FeatureHost } from '../src/core/feature-host';
import { getLiveScopeCount } from '../src/core/scope';
import { resolveValues } from '../src/core/settings/resolve';
import { OPEN_DASHBOARD } from '../src/core/messages';
import type { ExtensionState } from '../src/core/settings/types';
import { ALL_SETTINGS, FEATURES, INSTAGRAM_MENU } from '../src/features/catalog';
import { ENTRY_NAME } from '../src/features/instagram-menu';
import { FEATURE_MODULES } from '../src/features/runtime';
import { feedPage } from './fixtures/instagram';

const ENTRY = `[data-instahost-control="${ENTRY_NAME}"]`;
let host: FeatureHost;
let baselineScopes: number;
const state = (killSwitch = false): ExtensionState => ({ killSwitch, profileId: 'default', account: 'alice', values: resolveValues({}, ALL_SETTINGS) });
const moreMenu = () => `<div role="dialog" data-test="more"><div class="list">
  <div><a href="/accounts/edit/" role="link" data-test="settings"><svg aria-label="Settings"></svg><span>Settings</span></a></div>
  <div><a href="/your_activity/" role="link"><span>Your activity</span></a></div>
  <div><a href="/fixture.user/saved/" role="link"><span>Saved</span></a></div></div></div>`;

beforeEach(() => {
  fakeBrowser.reset();
  document.body.innerHTML = feedPage();
  baselineScopes = getLiveScopeCount();
  host = new FeatureHost(FEATURE_MODULES.filter((m) => m.id === INSTAGRAM_MENU.id), FEATURES, { doc: document, win: window }, { domDelayMs: 0 });
});
afterEach(() => host.stopAll());

describe('InstaHost in Instagram’s menu', () => {
  it('adds one entry right after Settings when the More menu opens', async () => {
    host.apply(state());
    expect(document.querySelector(ENTRY)).toBeNull();
    document.body.insertAdjacentHTML('beforeend', moreMenu());
    await new Promise((resolve) => setTimeout(resolve, 0));
    host.dom.flushNow();
    const entry = document.querySelector(ENTRY)!;
    expect(entry.textContent).toBe('InstaHost settings');
    expect(entry.previousElementSibling?.querySelector('[data-test="settings"]')).not.toBeNull();
    host.dom.flushNow();
    expect(document.querySelectorAll(ENTRY)).toHaveLength(1);
  });

  it('asks the background to open the dashboard, without Instagram seeing the click', () => {
    document.body.insertAdjacentHTML('beforeend', moreMenu());
    const send = vi.spyOn(browser.runtime, 'sendMessage').mockResolvedValue(undefined);
    host.apply(state());
    const instagram = vi.fn();
    document.querySelector('[data-test="more"]')!.addEventListener('click', instagram);
    document.querySelector<HTMLElement>(`${ENTRY} a`)!.click();
    expect(send).toHaveBeenCalledWith({ type: OPEN_DASHBOARD });
    expect(instagram).not.toHaveBeenCalled();
  });

  it('ignores a Settings link outside a menu with Your activity or Saved, and cleans up', () => {
    document.body.insertAdjacentHTML('beforeend', '<div><a href="/accounts/edit/">Edit profile</a></div>' + moreMenu());
    document.querySelector('main')!.insertAdjacentHTML('beforeend', '<header><div><a href="/accounts/edit/">Edit profile</a></div><a href="/fixture.user/saved/">Saved</a></header>');
    host.apply(state());
    expect(document.querySelectorAll(ENTRY)).toHaveLength(1);
    host.apply(state(true));
    expect(document.querySelector(ENTRY)).toBeNull();
    expect(getLiveScopeCount()).toBe(baselineScopes);
  });
});
