import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { FeatureHost } from '../src/core/feature-host';
import { getLiveScopeCount } from '../src/core/scope';
import { resolveValues } from '../src/core/settings/resolve';
import { accountDataKey } from '../src/core/settings/store';
import type { ExtensionState } from '../src/core/settings/types';
import { ALL_SETTINGS, CHAT_BACKGROUNDS, FEATURES } from '../src/features/catalog';
import { BG_ATTR, BUTTON_NAME, threadFromPath } from '../src/features/chat-backgrounds';
import { FEATURE_MODULES } from '../src/features/runtime';
import { navBar } from './fixtures/instagram';

let host: FeatureHost;
let baseline: number;
const state = (overrides: Record<string, boolean | number> = {}, killSwitch = false): ExtensionState => ({
  killSwitch,
  profileId: 'default',
  account: 'alice',
  values: resolveValues({ [CHAT_BACKGROUNDS.enabled]: true, ...overrides }, ALL_SETTINGS),
});
const thread = () => `<div id="ig-root">${navBar()}<main role="main"><div class="composer"><div class="holder"><div role="textbox" contenteditable="true" aria-label="Message"></div></div></div></main></div>`;
const main = () => document.querySelector('main')!;
const flush = async () => {
  for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0));
  host.dom.flushNow();
};
const menuItems = () => Array.from(document.querySelector('[data-instahost="chat-background-menu"]')!.shadowRoot!.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));

beforeEach(() => {
  fakeBrowser.reset();
  history.pushState(null, '', '/direct/t/111/');
  document.body.innerHTML = thread();
  baseline = getLiveScopeCount();
  host = new FeatureHost(FEATURE_MODULES.filter((m) => m.id === CHAT_BACKGROUNDS.id), FEATURES, { doc: document, win: window }, { domDelayMs: 0 });
});
afterEach(() => {
  host.stopAll();
  history.pushState(null, '', '/');
});

describe('Chat backgrounds', () => {
  it('reads the conversation from the path', () => {
    expect(threadFromPath('/direct/t/111/')).toBe('111');
    expect(threadFromPath('/direct/inbox/')).toBeNull();
  });

  it('is off by default', () => {
    expect(resolveValues({}, ALL_SETTINGS)[CHAT_BACKGROUNDS.enabled]).toBe(false);
  });

  it('applies the default background in conversations only', () => {
    host.apply(state());
    expect(main().getAttribute(BG_ATTR)).toBe('1');
    history.pushState(null, '', '/direct/inbox/');
    host.nav.check();
    expect(main().hasAttribute(BG_ATTR)).toBe(false);
  });

  it('keeps a per-chat choice for the account, from the button beside the message box', async () => {
    host.apply(state());
    const button = document.querySelector<HTMLButtonElement>(`[data-instahost-control="${BUTTON_NAME}"]`)!;
    expect(button.getAttribute('aria-label')).toBe('Chat background');
    button.click();
    menuItems().find((b) => b.textContent!.startsWith('Ocean'))!.click();
    await flush();
    expect(main().getAttribute(BG_ATTR)).toBe('5');
    expect(await fakeBrowser.storage.local.get(accountDataKey('alice', 'chatBackgrounds').replace('local:', ''))).toEqual({
      'acct:alice:chatBackgrounds': { '111': 5 },
    });
    // Another chat uses the default.
    history.pushState(null, '', '/direct/t/222/');
    host.nav.check();
    expect(main().getAttribute(BG_ATTR)).toBe('1');
  });

  it('removes everything when turned off', () => {
    host.apply(state());
    host.apply(state({ [CHAT_BACKGROUNDS.enabled]: false }));
    expect(document.querySelector(`[${BG_ATTR}], [data-instahost-control="${BUTTON_NAME}"]`)).toBeNull();
    expect(getLiveScopeCount()).toBe(baseline);
  });
});
