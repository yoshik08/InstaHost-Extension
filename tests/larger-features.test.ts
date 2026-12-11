/**
 * PLANS.md P1 section 1c features on synthetic pages: Chat tools (hidden
 * chats, pinned people, folded reels, Notes row), Find in lists, the Follow
 * requests log, Simplify's Save/Share hiding and Reels scroll lock, and the
 * browser keyboard shortcuts. Markup is modeled, not captured.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { storage } from 'wxt/utils/storage';
import { COMMANDS, runCommand } from '../src/core/shortcuts';
import { FeatureHost } from '../src/core/feature-host';
import { getLiveScopeCount } from '../src/core/scope';
import { saveList } from '../src/core/settings/lists';
import { resolveValues } from '../src/core/settings/resolve';
import { loadState, recordAccountSeen, setSetting } from '../src/core/settings/store';
import type { ExtensionState, SettingValue } from '../src/core/settings/types';
import { ALL_SETTINGS, CHAT_TOOLS, FEATURES, FOLLOW_REQUESTS, GHOST_MODE, LIST_FILTER, SIMPLIFY } from '../src/features/catalog';
import {
  FOLD_ATTR,
  FOLD_NOTE,
  HIDDEN_CHAT_ATTR,
  HIDE_BUTTON,
  hiddenChatsKey,
  INBOX_NOTE,
  isShareDialog,
  normalizeHidden,
  NOTES_ATTR,
  PIN_ATTR,
  rowUsername,
} from '../src/features/chat-tools';
import { accountForButton, headerFollowState, NOTE_NAME } from '../src/features/follow-requests';
import { loadRequests, normalizeRequests, recordRequest, REQUEST_LIMIT } from '../src/features/follow-requests/log';
import { accountRows, FILTER_NAME, fold, profileOf, ROW_HIDDEN_ATTR } from '../src/features/list-filter';
import { FEATURE_MODULES } from '../src/features/runtime';
import { TRIM_ATTR } from '../src/features/simplify';
import { FIXTURE_ACCOUNT, feedPage, feedPost, navBar, profilePage, reelItem, reelsPage } from './fixtures/instagram';

let host: FeatureHost | null = null;
let baseline = 0;
const state = (values: Record<string, SettingValue>, killSwitch = false, account: string | null = FIXTURE_ACCOUNT): ExtensionState => ({
  killSwitch,
  profileId: 'default',
  account,
  values: resolveValues(values, ALL_SETTINGS),
});
const start = (...ids: string[]) => {
  baseline = getLiveScopeCount();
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
  history.pushState(null, '', '/');
});
afterEach(() => {
  host?.stopAll();
  host = null;
  vi.useRealTimers();
});

const inbox = () => `<div id="ig-root">${navBar()}<main role="main"><div class="notes"><ul>
  <li><div><img alt="" src="data:,"><span>Your note</span></div></li><li><div><img alt="" src="data:,"><span>alex</span></div></li></ul></div>
  <div role="list" class="rows">
    <a href="/direct/t/111/" data-test="row-111"><img alt="" src="data:,"><span>friend</span></a>
    <a href="/direct/t/222/" data-test="row-222"><img alt="" src="data:,"><span>other</span></a></div></main></div>`;
const thread = (id = '111', peer = 'friend') => `<div id="ig-root">${navBar()}<main role="main"><div class="head"><a href="/${peer}/">${peer}</a></div>
  <div class="messages"><div class="msg"><a href="/reel/R1/" data-test="reel-msg"><img alt="" src="data:,"></a></div><div class="msg">hello</div></div><div role="textbox" contenteditable="true" aria-label="Message"></div></main></div>`.replace('111', id);
const shareDialog = () => `<div role="dialog" data-test="share"><div><h1>Share</h1></div><input placeholder="Search">
  <div class="list">
    <div role="button" data-test="share-zoe"><img alt="" src="data:,"><div><span>Zoe</span><span>zoe</span></div></div>
    <div role="button" data-test="share-friend"><img alt="" src="data:,"><div><span>Friend</span><span>friend</span></div></div>
    <div role="button" data-test="share-sam"><img alt="" src="data:,"><div><span>Sam</span><span>sam</span></div></div>
  </div></div>`;

describe('Chat tools', () => {
  it('validates stored hidden chats and recognizes the Share list and its usernames', () => {
    expect(normalizeHidden([{ id: '111', peer: 'Friend' }, { id: '111' }, { id: 'bad id!' }, { id: '2', peer: 'sam', title: ' Sam K ', at: 5 }])).toEqual([
      { id: '111', peer: null, title: null, at: 0 },
      { id: '2', peer: 'sam', title: 'Sam K', at: 5 },
    ]);
    document.body.innerHTML = shareDialog();
    expect(isShareDialog(document.querySelector('[data-test="share"]')!)).toBe(true);
    expect(rowUsername(document.querySelector('[data-test="share-friend"]')!)).toBe('friend');
    document.body.innerHTML = '<div role="dialog"><h1>Followers</h1></div>';
    expect(isShareDialog(document.querySelector('[role="dialog"]')!)).toBe(false);
  });

  it('hides a chat from its own button, takes it out of the inbox, and shows it again for a visit', async () => {
    history.pushState(null, '', '/direct/t/111/');
    document.body.innerHTML = thread();
    start(CHAT_TOOLS.id).apply(state({}));
    await flush();
    const button = document.querySelector<HTMLButtonElement>(`[data-instahost-control="${HIDE_BUTTON}"]`)!;
    expect(button.textContent).toBe('Hide this chat');
    button.click();
    await flush();
    expect(button.textContent).toBe('Show this chat in the inbox');
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(await storage.getItem(hiddenChatsKey(FIXTURE_ACCOUNT))).toEqual([expect.objectContaining({ id: '111', peer: 'friend' })]);
    history.pushState(null, '', '/direct/inbox/');
    document.body.innerHTML = inbox();
    await flush();
    expect(document.querySelector('[data-test="row-111"]')!.hasAttribute(HIDDEN_CHAT_ATTR)).toBe(true);
    expect(document.querySelector('[data-test="row-222"]')!.hasAttribute(HIDDEN_CHAT_ATTR)).toBe(false);
    const note = document.querySelector(`[data-instahost-control="${INBOX_NOTE}"]`)!;
    expect(note.textContent).toContain('1 chat hidden by InstaHost');
    note.querySelector('button')!.click();
    expect(document.querySelector('[data-test="row-111"]')!.hasAttribute(HIDDEN_CHAT_ATTR)).toBe(false);
    expect(note.textContent).toContain('Showing 1 hidden chat');
  });

  it('leaves the hidden chat’s person out of the Share list and puts pinned people first', async () => {
    await storage.setItem(hiddenChatsKey(FIXTURE_ACCOUNT), [{ id: '111', peer: 'friend', at: 1 }]);
    await saveList('default', 'pinnedRecipients', ['sam']);
    document.body.innerHTML = feedPage(feedPost('P1'));
    start(CHAT_TOOLS.id).apply(state({}));
    await flush();
    document.body.insertAdjacentHTML('beforeend', shareDialog());
    await flush();
    expect(document.querySelector('[data-test="share-friend"]')!.hasAttribute(HIDDEN_CHAT_ATTR)).toBe(true);
    expect(document.querySelector('[data-test="share-sam"]')!.getAttribute(PIN_ATTR)).toBe('0');
    expect(document.querySelector('[data-test="share-zoe"]')!.hasAttribute(PIN_ATTR)).toBe(false);
    host!.apply(state({ [CHAT_TOOLS.pinned]: false }));
    await flush();
    expect(document.querySelector(`[${PIN_ATTR}]`)).toBeNull();
  });

  it('keeps hidden chats per Instagram account and does nothing without one', async () => {
    await storage.setItem(hiddenChatsKey(FIXTURE_ACCOUNT), [{ id: '111', peer: 'friend', at: 1 }]);
    history.pushState(null, '', '/direct/inbox/');
    document.body.innerHTML = inbox();
    start(CHAT_TOOLS.id).apply(state({}, false, 'second.user'));
    await flush();
    expect(document.querySelector(`[${HIDDEN_CHAT_ATTR}]`)).toBeNull();
    host!.apply(state({}, false, null));
    await flush();
    expect(document.querySelector(`[data-instahost-control="${HIDE_BUTTON}"]`)).toBeNull();
  });

  it('folds reels shared in a chat with a Show button, only when chosen', async () => {
    history.pushState(null, '', '/direct/t/111/');
    document.body.innerHTML = thread();
    start(CHAT_TOOLS.id).apply(state({}));
    await flush();
    expect(document.querySelector('[data-test="reel-msg"]')!.hasAttribute(FOLD_ATTR)).toBe(false);
    host!.apply(state({ [CHAT_TOOLS.foldReels]: true }));
    await flush();
    expect(document.querySelector('[data-test="reel-msg"]')!.hasAttribute(FOLD_ATTR)).toBe(true);
    const note = document.querySelector(`[data-instahost-control="${FOLD_NOTE}"]`)!;
    note.querySelector('button')!.click();
    expect(document.querySelector('[data-test="reel-msg"]')!.hasAttribute(FOLD_ATTR)).toBe(false);
    expect(document.querySelector(`[data-instahost-control="${FOLD_NOTE}"]`)).toBeNull();
  });

  it('hides the Notes row in Messages only, and everything comes back when turned off or paused', async () => {
    history.pushState(null, '', '/direct/inbox/');
    document.body.innerHTML = inbox();
    await storage.setItem(hiddenChatsKey(FIXTURE_ACCOUNT), [{ id: '111', peer: 'friend', at: 1 }]);
    start(CHAT_TOOLS.id).apply(state({ [CHAT_TOOLS.hideNotes]: true }));
    await flush();
    const notes = document.querySelector(`[${NOTES_ATTR}]`)!;
    expect(notes.contains(document.querySelector('.notes li'))).toBe(true);
    expect(notes.contains(document.querySelector('[data-test="row-111"]'))).toBe(false);
    host!.apply(state({ [CHAT_TOOLS.enabled]: false }));
    expect(document.querySelector(`[${NOTES_ATTR}], [${HIDDEN_CHAT_ATTR}], [data-instahost-control="${INBOX_NOTE}"]`)).toBeNull();
    host!.apply(state({ [CHAT_TOOLS.hideNotes]: true }, true));
    expect(document.querySelector(`[${NOTES_ATTR}]`)).toBeNull();
    host!.stopAll();
    expect(getLiveScopeCount()).toBe(baseline);
  });
});

describe('Find in lists', () => {
  const followers = (count: number) => `<div role="dialog" data-test="dialog"><h1>Followers</h1><div class="scroll"><div class="rows">${Array.from(
    { length: count },
    (_, i) => `<div class="row" data-test="row-${i}"><a href="/user${i}/"><img alt="" src="data:,"></a><div><a href="/user${i}/">user${i}</a><span>Name ${i === 2 ? 'Zoë' : i}</span></div><button>Remove</button></div>`,
  ).join('')}</div></div></div>`;

  it('reads profile links, folds accents and finds the rows of an account list', () => {
    const a = document.createElement('a');
    a.setAttribute('href', '/Some.One/');
    expect(profileOf(a)).toBe('some.one');
    a.setAttribute('href', '/explore/');
    expect(profileOf(a)).toBeNull();
    expect(fold('  Zoë   K ')).toBe('zoe k');
    document.body.innerHTML = followers(4);
    const found = accountRows(document.querySelector('[data-test="dialog"]')!)!;
    expect(found.rows).toHaveLength(4);
    expect(found.container.className).toBe('rows');
    document.body.innerHTML = followers(2);
    expect(accountRows(document.querySelector('[data-test="dialog"]')!)).toBeNull();
  });

  it('adds a named search box that narrows the loaded rows, also rows loaded later', async () => {
    document.body.innerHTML = feedPage(feedPost('P1'));
    start(LIST_FILTER.id).apply(state({}));
    document.body.insertAdjacentHTML('beforeend', followers(5));
    await flush();
    const input = document.querySelector<HTMLInputElement>(`[data-instahost-control="${FILTER_NAME}"] input`)!;
    expect(input.getAttribute('aria-label')).toBe('Find in this list (InstaHost)');
    input.value = 'zoe';
    input.dispatchEvent(new Event('input'));
    expect(document.querySelectorAll(`[${ROW_HIDDEN_ATTR}]`)).toHaveLength(4);
    expect(document.querySelector('[data-test="row-2"]')!.hasAttribute(ROW_HIDDEN_ATTR)).toBe(false);
    expect(document.querySelector(`[data-instahost-control="${FILTER_NAME}"] output`)!.textContent).toBe('Showing 1 of 5 loaded. Scroll the list to load more.');
    document.querySelector('.rows')!.insertAdjacentHTML('beforeend', '<div class="row" data-test="row-9"><a href="/late/">late</a><span>Late</span></div>');
    await flush();
    expect(document.querySelector('[data-test="row-9"]')!.hasAttribute(ROW_HIDDEN_ATTR)).toBe(true);
    // Escape clears the box first and stays in it; keys never reach Instagram.
    let reached = 0;
    document.addEventListener('keydown', () => reached++);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(input.value).toBe('');
    expect(document.querySelectorAll(`[${ROW_HIDDEN_ATTR}]`)).toHaveLength(0);
    expect(reached).toBe(0);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(reached).toBe(1);
  });

  it('removes the box and shows every row when turned off', async () => {
    document.body.innerHTML = followers(4);
    start(LIST_FILTER.id).apply(state({}));
    const input = document.querySelector<HTMLInputElement>(`[data-instahost-control="${FILTER_NAME}"] input`)!;
    input.value = 'nobody';
    input.dispatchEvent(new Event('input'));
    host!.apply(state({ [LIST_FILTER.enabled]: false }));
    expect(document.querySelector(`[data-instahost-control="${FILTER_NAME}"], [${ROW_HIDDEN_ATTR}]`)).toBeNull();
    host!.stopAll();
    expect(getLiveScopeCount()).toBe(baseline);
  });
});

describe('Follow requests log', () => {
  const privateProfile = (button: string) =>
    profilePage('locked.one').replace(/<header data-test="profile-header">/, `<header data-test="profile-header"><div role="button" data-test="follow">${button}</div>`);

  it('normalizes, orders and bounds the log', async () => {
    expect(normalizeRequests([{ username: 'a', at: 1, state: 'pending' }, { username: 'b', at: 2, state: 'nope' }, { username: 'c', at: 3, state: 'ended' }, { username: 'a', at: 9, state: 'ended' }]).map((r) => r.username)).toEqual(['c', 'a']);
    for (let i = 0; i < REQUEST_LIMIT + 3; i++) await recordRequest('me', `u${i}`, i);
    const list = await loadRequests('me');
    expect(list).toHaveLength(REQUEST_LIMIT);
    expect(list[0]!.username).toBe(`u${REQUEST_LIMIT + 2}`);
  });

  it('finds the account of a Follow button on a profile and in a list row', () => {
    document.body.innerHTML = privateProfile('Follow');
    expect(accountForButton(document.querySelector('[data-test="follow"]')!, '/locked.one/')).toBe('locked.one');
    document.body.innerHTML = '<div role="dialog"><div class="row"><a href="/row.user/">row.user</a><div role="button" data-test="b">Follow</div></div><div class="row"><a href="/x/">x</a></div></div>';
    expect(accountForButton(document.querySelector('[data-test="b"]')!, '/explore/')).toBe('row.user');
    document.body.innerHTML = privateProfile('Requested');
    expect(headerFollowState(document)).toBe('requested');
  });

  it('logs a request when Follow turns into Requested, and only then', async () => {
    history.pushState(null, '', '/locked.one/');
    document.body.innerHTML = privateProfile('Follow');
    start(FOLLOW_REQUESTS.id).apply(state({ [FOLLOW_REQUESTS.enabled]: true }));
    await flush();
    vi.useFakeTimers();
    const button = document.querySelector<HTMLElement>('[data-test="follow"]')!;
    button.addEventListener('click', () => (button.textContent = 'Requested'));
    button.click();
    vi.advanceTimersByTime(2000);
    vi.useRealTimers();
    await flush();
    expect((await loadRequests(FIXTURE_ACCOUNT)).map((r) => [r.username, r.state])).toEqual([['locked.one', 'pending']]);
  });

  it('is off by default, and never logs without a confirmed account', async () => {
    history.pushState(null, '', '/locked.one/');
    document.body.innerHTML = privateProfile('Follow');
    start(FOLLOW_REQUESTS.id).apply(state({}));
    vi.useFakeTimers();
    const button = document.querySelector<HTMLElement>('[data-test="follow"]')!;
    button.addEventListener('click', () => (button.textContent = 'Requested'));
    button.click();
    vi.advanceTimersByTime(2000);
    vi.useRealTimers();
    host!.apply(state({ [FOLLOW_REQUESTS.enabled]: true }, false, null));
    button.textContent = 'Follow';
    vi.useFakeTimers();
    button.click();
    vi.advanceTimersByTime(2000);
    vi.useRealTimers();
    await flush();
    expect(await loadRequests(FIXTURE_ACCOUNT)).toEqual([]);
  });

  it('notes a request that is no longer pending, settles accepted ones, and forgets on request', async () => {
    await recordRequest(FIXTURE_ACCOUNT, 'locked.one', Date.UTC(2026, 11, 3));
    await recordRequest(FIXTURE_ACCOUNT, 'friendly.one', Date.UTC(2026, 11, 4));
    history.pushState(null, '', '/locked.one/');
    document.body.innerHTML = privateProfile('Follow');
    start(FOLLOW_REQUESTS.id).apply(state({ [FOLLOW_REQUESTS.enabled]: true }));
    await flush();
    const note = document.querySelector(`[data-instahost-control="${NOTE_NAME}"]`)!;
    expect(note.textContent).toContain('You asked to follow @locked.one on');
    expect(note.textContent).toContain('no longer pending');
    expect((await loadRequests(FIXTURE_ACCOUNT)).find((r) => r.username === 'locked.one')!.state).toBe('ended');
    history.pushState(null, '', '/friendly.one/');
    document.body.innerHTML = profilePage('friendly.one').replace('<header data-test="profile-header">', '<header data-test="profile-header"><div role="button">Following</div>');
    await flush();
    expect(document.querySelector(`[data-instahost-control="${NOTE_NAME}"]`)).toBeNull();
    expect((await loadRequests(FIXTURE_ACCOUNT)).find((r) => r.username === 'friendly.one')!.state).toBe('accepted');
    history.pushState(null, '', '/locked.one/');
    document.body.innerHTML = privateProfile('Follow');
    await flush();
    document.querySelector<HTMLButtonElement>(`[data-instahost-control="${NOTE_NAME}"] button`)!.click();
    await flush();
    expect((await loadRequests(FIXTURE_ACCOUNT)).map((r) => r.username)).toEqual(['friendly.one']);
    host!.apply(state({ [FOLLOW_REQUESTS.enabled]: true, [FOLLOW_REQUESTS.warning]: false }));
    await flush();
    expect(document.querySelector(`[data-instahost-control="${NOTE_NAME}"]`)).toBeNull();
  });
});

describe('Simplify: Save and Share buttons, Reels scroll lock', () => {
  it('hides Save and Share on posts when chosen, never in the sidebar', () => {
    document.body.innerHTML = feedPage(feedPost('P1'));
    start(SIMPLIFY.id).apply(state({ [SIMPLIFY.enabled]: true, [SIMPLIFY.reelsTab]: false }));
    expect(document.querySelector(`[${TRIM_ATTR}]`)).toBeNull();
    host!.apply(state({ [SIMPLIFY.enabled]: true, [SIMPLIFY.reelsTab]: false, [SIMPLIFY.saveButton]: true, [SIMPLIFY.shareButton]: true }));
    expect(document.querySelector('svg[aria-label="Save"]')!.closest(`[${TRIM_ATTR}]`)).not.toBeNull();
    expect(document.querySelector('[data-test="share-P1"]')!.hasAttribute(TRIM_ATTR)).toBe(true);
    expect(document.querySelector('[data-test="like-P1"]')!.closest(`[${TRIM_ATTR}]`)).toBeNull();
    host!.apply(state({ [SIMPLIFY.enabled]: false }));
    expect(document.querySelector(`[${TRIM_ATTR}]`)).toBeNull();
  });

  it('stops the wheel and reel keys on Reels pages only, and never while typing', () => {
    history.pushState(null, '', '/reels/R1/');
    document.body.innerHTML = reelsPage(reelItem('R1'));
    start(SIMPLIFY.id).apply(state({ [SIMPLIFY.enabled]: true, [SIMPLIFY.reelsTab]: false, [SIMPLIFY.lockReels]: true }));
    const wheel = new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true });
    document.querySelector('.reel')!.dispatchEvent(wheel);
    expect(wheel.defaultPrevented).toBe(true);
    const down = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true });
    document.body.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    document.body.insertAdjacentHTML('beforeend', '<textarea id="t"></textarea>');
    const typing = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
    document.getElementById('t')!.dispatchEvent(typing);
    expect(typing.defaultPrevented).toBe(false);
    history.pushState(null, '', '/');
    const home = new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true });
    document.body.dispatchEvent(home);
    expect(home.defaultPrevented).toBe(false);
    history.pushState(null, '', '/reels/R1/');
    host!.apply(state({ [SIMPLIFY.enabled]: true, [SIMPLIFY.lockReels]: false }));
    const free = new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true });
    document.body.dispatchEvent(free);
    expect(free.defaultPrevented).toBe(false);
  });
});

describe('Keyboard shortcuts', () => {
  it('pauses and resumes InstaHost', async () => {
    expect(await runCommand(COMMANDS.pause, { openDashboard: () => undefined })).toBe('paused');
    expect((await loadState()).killSwitch).toBe(true);
    expect(await runCommand(COMMANDS.pause, { openDashboard: () => undefined })).toBe('resumed');
    expect((await loadState()).killSwitch).toBe(false);
  });

  it('switches Ghost mode for the profile of the account seen last', async () => {
    await recordAccountSeen('alice');
    await recordAccountSeen('bob');
    const bobProfile = (await loadState({ account: 'bob' })).profileId;
    expect(await runCommand(COMMANDS.ghost, { openDashboard: () => undefined })).toBe('ghost-on');
    expect((await loadState({ account: 'bob' })).values[GHOST_MODE.enabled]).toBe(true);
    expect((await loadState({ account: 'alice' })).values[GHOST_MODE.enabled]).toBe(false);
    await setSetting(bobProfile, GHOST_MODE.enabled, true);
    expect(await runCommand(COMMANDS.ghost, { openDashboard: () => undefined })).toBe('ghost-off');
  });

  it('opens the dashboard and ignores unknown commands', async () => {
    const openDashboard = vi.fn();
    expect(await runCommand(COMMANDS.dashboard, { openDashboard })).toBe('opened');
    expect(openDashboard).toHaveBeenCalledOnce();
    expect(await runCommand('something-else', { openDashboard })).toBeNull();
  });
});

/** P3 regression tests for bugs P2 found (2026-12-09). */
describe('P3 regressions', () => {
  it('a Message button beside Follow is not "Following": the request is not marked accepted', () => {
    document.body.innerHTML = profilePage('someone').replace('<button type="button">Follow</button><button type="button">Message</button>', '<button type="button">Message</button><button type="button">Follow</button>');
    expect(headerFollowState(document)).toBe('follow');
  });
});

describe('Reels scroll lock and inner panels (review fix, 2026-12-09)', () => {
  it('leaves the wheel to a panel that scrolls on its own and holds no video, such as comments', () => {
    history.pushState(null, '', '/reels/R1/');
    document.body.innerHTML = reelsPage(reelItem('R1')) + '<aside id="comments" style="overflow-y:auto;height:200px"><p>comment</p></aside>';
    const panel = document.getElementById('comments')!;
    Object.defineProperty(panel, 'scrollHeight', { configurable: true, value: 900 });
    Object.defineProperty(panel, 'clientHeight', { configurable: true, value: 200 });
    start(SIMPLIFY.id).apply(state({ [SIMPLIFY.enabled]: true, [SIMPLIFY.reelsTab]: false, [SIMPLIFY.lockReels]: true }));
    const inPanel = new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true });
    panel.querySelector('p')!.dispatchEvent(inPanel);
    expect(inPanel.defaultPrevented).toBe(false);
    const onReel = new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true });
    document.querySelector('.reel')!.dispatchEvent(onReel);
    expect(onReel.defaultPrevented).toBe(true);
  });
});

describe('Share list names (live markup, 2026-12-10)', () => {
  it('leaves a hidden chat out of the Share list by its title when the row shows only a display name', async () => {
    await storage.setItem(hiddenChatsKey(FIXTURE_ACCOUNT), [
      { id: '111', peer: null, title: 'Best Friend', at: 1 },
      { id: '222', peer: 'other', title: null, at: 2 },
    ]);
    document.body.innerHTML = feedPage(feedPost('P1'));
    start(CHAT_TOOLS.id).apply(state({}));
    await flush();
    document.body.insertAdjacentHTML('beforeend', `<div role="dialog" aria-label="Share"><h1>Share</h1>
      <div style="display: flex">
        <div role="button" data-test="named"><img alt="User avatar" src="data:,"><span>Best Friend</span></div>
        <div role="button" data-test="namesake"><img alt="User avatar" src="data:,"><span>Best Friends</span></div>
        <div role="button" data-test="plain"><img alt="User avatar" src="data:,"><span>Someone Else</span></div></div></div>`);
    await flush();
    expect(document.querySelector('[data-test="named"]')!.hasAttribute(HIDDEN_CHAT_ATTR)).toBe(true);
    expect(document.querySelector('[data-test="namesake"]')!.hasAttribute(HIDDEN_CHAT_ATTR)).toBe(false);
    expect(document.querySelector('[data-test="plain"]')!.hasAttribute(HIDDEN_CHAT_ATTR)).toBe(false);
    host!.apply(state({ [CHAT_TOOLS.hiddenChats]: false }));
    await flush();
    expect(document.querySelector(`[${HIDDEN_CHAT_ATTR}]`)).toBeNull();
  });
});

describe('Share list usernames (review fix, 2026-12-09)', () => {
  it('matches a pinned or hidden username even when the name above it is written like a username', async () => {
    await saveList('default', 'pinnedRecipients', ['best.friend']);
    document.body.innerHTML = feedPage(feedPost('P1'));
    start(CHAT_TOOLS.id).apply(state({}));
    await flush();
    document.body.insertAdjacentHTML('beforeend', `<div role="dialog"><h1>Share</h1>
      <div role="button" data-test="row-a"><img alt="" src="data:,"><span>friend</span><span>best.friend</span></div>
      <div role="button" data-test="row-b"><img alt="" src="data:,"><span>Sam</span><span>friend</span></div></div>`);
    await flush();
    expect(document.querySelector('[data-test="row-a"]')!.getAttribute(PIN_ATTR)).toBe('0');
    expect(document.querySelector('[data-test="row-b"]')!.hasAttribute(PIN_ATTR)).toBe(false);
  });
});
