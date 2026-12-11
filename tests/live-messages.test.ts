/**
 * Chat tools and Ghost mode on Messages as live Instagram drew it on
 * 2026-12-09 (tests/fixtures/instagram.ts liveMessagesPage): rows without
 * links, matched by title; the chat bar beside the header's call buttons; the
 * Notes tray before the "Messages" heading; call labels with a capital C.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { storage } from 'wxt/utils/storage';
import { FeatureHost } from '../src/core/feature-host';
import { resolveValues } from '../src/core/settings/resolve';
import type { ExtensionState, SettingValue } from '../src/core/settings/types';
import { ALL_SETTINGS, CHAT_TOOLS, CONFIRM_ACTIONS, FEATURES, GHOST_MODE, SIMPLIFY } from '../src/features/catalog';
import { HIDDEN_CHAT_ATTR, hiddenChatsKey, NOTES_ATTR, PIN_ATTR, pinnedNamesKey } from '../src/features/chat-tools';
import { saveList } from '../src/core/settings/lists';
import { HOST_NAME as CONFIRM_HOST } from '../src/features/confirm-actions';
import { LOCAL_READ_ATTR, READ_BUTTON } from '../src/features/ghost-mode/page';
import { FEATURE_MODULES } from '../src/features/runtime';
import { TRIM_ATTR } from '../src/features/simplify';
import { inboxRows, notesTray, threadHeader } from '../src/instagram/direct';
import { FIXTURE_ACCOUNT, liveMessagesPage } from './fixtures/instagram';

let host: FeatureHost | null = null;
const state = (values: Record<string, SettingValue>): ExtensionState => ({ killSwitch: false, profileId: 'default', account: FIXTURE_ACCOUNT, values: resolveValues(values, ALL_SETTINGS) });
const start = (...ids: string[]) => {
  host = new FeatureHost(FEATURE_MODULES.filter((m) => ids.includes(m.id)), FEATURES, { doc: document, win: window }, { domDelayMs: 0 });
  return host;
};
const flush = async () => {
  for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0));
  host?.dom.flushNow();
  host?.nav.check();
  for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0));
  host?.dom.flushNow();
};

beforeEach(() => {
  fakeBrowser.reset();
  history.pushState(null, '', '/direct/t/17840000000000001/');
});
afterEach(() => {
  host?.stopAll();
  host = null;
});

describe('reading the live Messages markup', () => {
  it('finds the header, its title and buttons, the Notes tray, and rows by title (not the tray)', () => {
    document.body.innerHTML = liveMessagesPage();
    const header = threadHeader(document)!;
    expect(header.title).toBe('Ava Stone');
    expect(header.buttons?.getAttribute('data-test')).toBe('header-buttons');
    expect(notesTray(document)?.getAttribute('data-test')).toBe('notes-tray');
    expect(inboxRows(document).map((r) => [r.id, r.title])).toEqual([[null, 'Ava Stone'], [null, 'Ben Moss']]);
  });
});

describe('Chat tools on the live markup', () => {
  it('puts Hide this chat beside the call buttons, remembers the title, and hides the row by title', async () => {
    document.body.innerHTML = liveMessagesPage();
    start(CHAT_TOOLS.id).apply(state({}));
    await flush();
    const button = document.querySelector<HTMLButtonElement>('[data-instahost-control="hide-chat"]')!;
    expect(button.closest('[data-test="header-buttons"]')).not.toBeNull();
    button.click();
    await flush();
    expect(await storage.getItem(hiddenChatsKey(FIXTURE_ACCOUNT))).toEqual([expect.objectContaining({ title: 'Ava Stone', peer: 'ava.stone' })]);
    expect(document.querySelector('[data-test="live-row-0"]')!.hasAttribute(HIDDEN_CHAT_ATTR)).toBe(true);
    expect(document.querySelector('[data-test="live-row-1"]')!.hasAttribute(HIDDEN_CHAT_ATTR)).toBe(false);
    expect(document.querySelector('[data-instahost-control="hidden-chats-note"]')?.textContent).toContain('1 chat hidden');
  });

  it('learns a pinned person’s name in their chat and pins their name-only Share row (live, 2026-12-10)', async () => {
    await saveList('default', 'pinnedRecipients', ['ben.moss', 'ava.stone']);
    document.body.innerHTML = liveMessagesPage();
    start(CHAT_TOOLS.id).apply(state({}));
    await flush();
    expect(await storage.getItem(pinnedNamesKey(FIXTURE_ACCOUNT))).toEqual({ 'ava.stone': 'Ava Stone' });
    document.body.insertAdjacentHTML('beforeend', `<div role="dialog" aria-label="Share"><h1>Share</h1><div style="display: flex">
      <div role="button" data-test="share-ben"><img alt="User avatar" src="data:,"><span>Ben Moss</span></div>
      <div role="button" data-test="share-ava"><img alt="User avatar" src="data:,"><span>Ava Stone</span></div></div></div>`);
    await flush();
    // Ava is pinned second; Ben's name was never learned, so his row is left alone.
    expect(document.querySelector('[data-test="share-ava"]')!.getAttribute(PIN_ATTR)).toBe('1');
    expect(document.querySelector('[data-test="share-ben"]')!.hasAttribute(PIN_ATTR)).toBe(false);
    // Unpinning forgets the name.
    await saveList('default', 'pinnedRecipients', ['ben.moss']);
    await flush();
    expect(document.querySelector('[data-test="share-ava"]')!.hasAttribute(PIN_ATTR)).toBe(false);
    host!.apply(state({ [CHAT_TOOLS.pinned]: false }));
    await flush();
    expect(document.querySelector(`[${PIN_ATTR}]`)).toBeNull();
  });

  it('learns no names while pinning is off or nobody in the chat is pinned', async () => {
    await saveList('default', 'pinnedRecipients', ['ben.moss']);
    document.body.innerHTML = liveMessagesPage();
    start(CHAT_TOOLS.id).apply(state({}));
    await flush();
    expect(await storage.getItem(pinnedNamesKey(FIXTURE_ACCOUNT))).toBeNull();
  });

  it('hides the live Notes tray and nothing else', async () => {
    document.body.innerHTML = liveMessagesPage({ open: null });
    history.pushState(null, '', '/direct/inbox/');
    start(CHAT_TOOLS.id).apply(state({ [CHAT_TOOLS.hideNotes]: true }));
    await flush();
    expect(document.querySelector('[data-test="notes-tray"]')!.hasAttribute(NOTES_ATTR)).toBe(true);
    expect(document.querySelectorAll(`[${NOTES_ATTR}]`)).toHaveLength(1);
  });
});

describe('Ghost mode on the live markup', () => {
  it('puts Mark as read first in the same bar as Hide this chat, beside the call buttons', async () => {
    document.body.innerHTML = liveMessagesPage();
    start(CHAT_TOOLS.id, GHOST_MODE.id).apply(state({ [GHOST_MODE.enabled]: true }));
    await flush();
    const bars = document.querySelectorAll('[data-instahost-control="chat-bar"]');
    expect(bars).toHaveLength(1);
    expect(bars[0]!.closest('[data-test="header-buttons"]')).not.toBeNull();
    expect([...bars[0]!.querySelectorAll('button')].map((b) => b.getAttribute('data-instahost-control'))).toEqual([READ_BUTTON, 'hide-chat']);
    // Ghost mode off: its button leaves, Chat tools' stays in the bar.
    host!.apply(state({}));
    await flush();
    expect([...document.querySelectorAll('[data-instahost-control="chat-bar"] button')].map((b) => b.getAttribute('data-instahost-control'))).toEqual(['hide-chat']);
    // Both off: no empty bar is left behind.
    host!.apply(state({ [CHAT_TOOLS.enabled]: false }));
    await flush();
    expect(document.querySelector('[data-instahost-control="chat-bar"]')).toBeNull();
  });

  it('places no chat bar over the loading skeleton after a restart into a chat, then places it in the header (live, 2026-12-11)', async () => {
    // Instagram's skeleton: a main with placeholder blocks, no header, no message box.
    document.body.innerHTML = '<main data-test="skeleton"><div><div></div><div></div></div></main>';
    start(CHAT_TOOLS.id, GHOST_MODE.id).apply(state({ [GHOST_MODE.enabled]: true }));
    await flush();
    expect(document.querySelector('[data-instahost-control="chat-bar"]')).toBeNull();
    document.body.innerHTML = liveMessagesPage();
    await flush();
    const bars = document.querySelectorAll('[data-instahost-control="chat-bar"]');
    expect(bars).toHaveLength(1);
    expect(bars[0]!.closest('[data-test="header-buttons"]')).not.toBeNull();
    expect(bars[0]!.querySelectorAll('button')).toHaveLength(2);
  });

  it('shows the opened chat as read while its row is unchanged, and unread again when a new message changes it', async () => {
    document.body.innerHTML = liveMessagesPage();
    start(GHOST_MODE.id).apply(state({ [GHOST_MODE.enabled]: true }));
    await flush();
    const row = () => document.querySelector('[data-test="live-row-0"]')!;
    expect(row().hasAttribute(LOCAL_READ_ATTR)).toBe(true);
    expect(document.querySelector('[data-test="live-row-1"]')!.hasAttribute(LOCAL_READ_ATTR)).toBe(false);
    row().querySelectorAll('span')[1]!.textContent = 'A new message · now';
    await flush();
    expect(row().hasAttribute(LOCAL_READ_ATTR)).toBe(false);
  });
});

describe('call buttons with the live labels', () => {
  it('Simplify hides "Audio Call" and "Video Call", and Confirm actions asks before them', async () => {
    document.body.innerHTML = liveMessagesPage();
    start(SIMPLIFY.id).apply(state({ [SIMPLIFY.enabled]: true, [SIMPLIFY.callButtons]: true }));
    await flush();
    expect(document.querySelector('svg[aria-label="Audio Call"]')!.closest(`[${TRIM_ATTR}]`)).not.toBeNull();
    expect(document.querySelector('svg[aria-label="Video Call"]')!.closest(`[${TRIM_ATTR}]`)).not.toBeNull();
    host!.stopAll();
    start(CONFIRM_ACTIONS.id).apply(state({ [CONFIRM_ACTIONS.enabled]: true }));
    let calls = 0;
    const call = document.querySelector('svg[aria-label="Audio Call"]')!.closest('[role="button"]') as HTMLElement;
    call.addEventListener('click', () => calls++);
    call.click();
    expect(calls).toBe(0);
    expect(document.querySelector(`[data-instahost="${CONFIRM_HOST}"]`)!.shadowRoot!.textContent).toContain('Start a call?');
  });
});
