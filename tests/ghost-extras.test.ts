/**
 * Ghost mode additions (2026-12-09, PLANS.md P1 1c): held-back signals kept
 * and sent on request (stories.manual-seen, dm.manual-seen), exceptions per
 * account (privacy.block-lists), read on reply (dm.auto-seen-triggers), chats
 * opened shown as read (dm.mark-seen-local), stories watched shown as seen
 * (stories.keep-seen-local), and Story tools' Mark as seen and move-on.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { FeatureHost } from '../src/core/feature-host';
import { getLiveScopeCount } from '../src/core/scope';
import { normalizeList, saveList } from '../src/core/settings/lists';
import { resolveValues } from '../src/core/settings/resolve';
import { accountDataKey } from '../src/core/settings/store';
import type { ExtensionState, SettingValue } from '../src/core/settings/types';
import { ALL_SETTINGS, FEATURES, GHOST_MODE, STORY_TOOLS } from '../src/features/catalog';
import { resetGhostStatus } from '../src/features/ghost-mode';
import {
  effectiveConfig,
  LOCAL_READ_ATTR,
  READ_BUTTON,
  releaseHeld,
  REPLY_DELAY_MS,
  storyOwner,
  threadId,
  threadPeer,
  trayOwner,
  WATCHED_ATTR,
} from '../src/features/ghost-mode/page';
import { encodeConfig, CONFIG_EVENT, parseRelease, RELEASE_EVENT, RELEASED_EVENT, type GhostConfig } from '../src/features/ghost-mode/protocol';
import { HELD_KEEP, installGhostShim, type GhostShim } from '../src/features/ghost-mode/shim';
import { FEATURE_MODULES } from '../src/features/runtime';
import { ADVANCE_DELAY_MS } from '../src/features/story-tools';
import { navBar } from './fixtures/instagram';

const ALL_ON: GhostConfig = { storySeen: true, dmRead: true, typing: true, recentSearch: false };
const storyBody = (pk: string) => `fb_api_req_friendly_name=PolarisStoriesV3SeenMutation&variables=%7B%22reelMediaId%22%3A%22${pk}%22%7D`;
const readBody = (thread: string) => `fb_api_req_friendly_name=useIGDMarkThreadAsReadMutation&variables=%7B%22thread_id%22%3A%22${thread}%22%7D`;

describe('pure helpers', () => {
  it('reads story owners, thread ids and tray owners', () => {
    expect(storyOwner('/stories/Some.One/3456/')).toBe('some.one');
    expect(storyOwner('/stories/highlights/1/')).toBeNull();
    expect(storyOwner('/someone/')).toBeNull();
    expect(threadId('/direct/t/340282366841710300949128/')).toBe('340282366841710300949128');
    expect(threadId('/direct/inbox/')).toBeNull();
    const a = document.createElement('a');
    a.setAttribute('href', '/stories/alex/');
    expect(trayOwner(a)).toBe('alex');
    const b = document.createElement('div');
    b.setAttribute('aria-label', 'Story by sam, not seen');
    expect(trayOwner(b)).toBe('sam');
  });

  it('finds the other person in a chat from its first profile link', () => {
    document.body.innerHTML = '<main><a href="/direct/inbox/">Back</a><a href="/explore/">x</a><a href="/Friend.One/">Friend</a><a href="/p/X/">post</a></main>';
    expect(threadPeer(document)).toBe('friend.one');
    document.body.innerHTML = '<main><a href="/p/X/">post</a></main>';
    expect(threadPeer(document)).toBeNull();
  });

  it('lets a signal through only where an exception applies', () => {
    const allow = { stories: new Set(['alex']), chats: new Set(['sam']) };
    expect(effectiveConfig(ALL_ON, { path: '/stories/alex/1/', peer: null }, allow).storySeen).toBe(false);
    expect(effectiveConfig(ALL_ON, { path: '/stories/zoe/1/', peer: null }, allow).storySeen).toBe(true);
    expect(effectiveConfig(ALL_ON, { path: '/direct/t/9/', peer: 'sam' }, allow).dmRead).toBe(false);
    expect(effectiveConfig(ALL_ON, { path: '/direct/t/9/', peer: 'zoe' }, allow).dmRead).toBe(true);
    // A chat list or a profile is no exception, even with the name in the list.
    expect(effectiveConfig(ALL_ON, { path: '/sam/', peer: 'sam' }, allow).dmRead).toBe(true);
    expect(effectiveConfig(ALL_ON, { path: '/direct/t/9/', peer: 'sam' }, allow).typing).toBe(true);
  });

  it('validates release requests and keeps account lists to usernames', () => {
    expect(parseRelease(JSON.stringify({ category: 'storySeen', match: '1' }))).toEqual({ category: 'storySeen', match: '1' });
    expect(parseRelease(JSON.stringify({ category: 'nope', match: '1' }))).toBeNull();
    expect(parseRelease(JSON.stringify({ category: 'dmRead', match: 'x'.repeat(201) }))).toBeNull();
    expect(parseRelease('{')).toBeNull();
    expect(normalizeList('ghostStoryAllow', ['@Alex', 'not a name!', 'alex'])).toEqual(['alex']);
  });
});

describe('the shim keeps held-back signals and sends one on request', () => {
  const makeWorld = () => {
    const doc = document.implementation.createHTMLDocument('page');
    const fetch = vi.fn(async () => new Response('network'));
    const xhrSends: Array<{ method: string; url: string; headers: Record<string, string>; body: unknown }> = [];
    class FakeXhr extends EventTarget {
      responseType = '';
      method = '';
      url = '';
      headers: Record<string, string> = {};
      open(method: string, url: string) {
        this.method = method;
        this.url = url;
      }
      setRequestHeader(name: string, value: string) {
        this.headers[name] = value;
      }
      send(body?: unknown) {
        xhrSends.push({ method: this.method, url: this.url, headers: this.headers, body });
      }
    }
    const sendBeacon = vi.fn(() => true);
    const win = {
      document: doc,
      location: { href: 'https://www.instagram.com/' },
      fetch,
      XMLHttpRequest: FakeXhr,
      navigator: { sendBeacon },
      setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms) as unknown as number,
      clearTimeout: (id: number) => clearTimeout(id),
      CustomEvent,
      Event,
      Response,
    } as unknown as Window & typeof globalThis;
    const shim = installGhostShim(win);
    doc.dispatchEvent(new CustomEvent(CONFIG_EVENT, { detail: encodeConfig(ALL_ON) }));
    return { win, doc, fetch, FakeXhr, xhrSends, sendBeacon, shim };
  };

  it('sends the held story view that names the story, once, and only on request', async () => {
    const { win, doc, fetch, shim } = makeWorld();
    await win.fetch('/api/graphql', { method: 'POST', body: storyBody('111') });
    await win.fetch('/api/graphql', { method: 'POST', body: storyBody('222') });
    expect(fetch).not.toHaveBeenCalled();
    expect(shim.kept).toBe(2);
    expect(releaseHeld(doc, 'storySeen', '111')).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(String((fetch.mock.calls[0] as unknown[])[1] && ((fetch.mock.calls[0] as unknown[])[1] as RequestInit).body)).toContain('111');
    expect(releaseHeld(doc, 'storySeen', '111')).toBe(false);
    expect(releaseHeld(doc, 'dmRead', '222')).toBe(false);
    expect(shim.kept).toBe(1);
  });

  it('sends a held XHR again with its method, headers and body', () => {
    const { win, doc, FakeXhr, xhrSends } = makeWorld();
    const xhr = new FakeXhr() as unknown as XMLHttpRequest;
    const Xhr = win.XMLHttpRequest;
    const real = new Xhr();
    real.open('POST', '/api/graphql');
    real.setRequestHeader('x-fb-friendly-name', 'useIGDMarkThreadAsReadMutation');
    real.setRequestHeader('content-type', 'application/x-www-form-urlencoded');
    real.send(readBody('77'));
    expect(xhrSends).toHaveLength(0);
    void xhr;
    expect(releaseHeld(doc, 'dmRead', '77')).toBe(true);
    expect(xhrSends).toHaveLength(1);
    expect(xhrSends[0]).toMatchObject({ method: 'POST', url: '/api/graphql', body: readBody('77') });
    expect(xhrSends[0]!.headers['content-type']).toBe('application/x-www-form-urlencoded');
  });

  it('sends a held beacon again, and keeps only the newest few', async () => {
    const { win, doc, sendBeacon, shim } = makeWorld();
    for (let i = 0; i < HELD_KEEP + 5; i++) win.navigator.sendBeacon('/api/graphql', storyBody(`b${i}`));
    expect(sendBeacon).not.toHaveBeenCalled();
    expect(shim.kept).toBe(HELD_KEEP);
    expect(releaseHeld(doc, 'storySeen', 'b0')).toBe(false);
    expect(releaseHeld(doc, 'storySeen', '')).toBe(true);
    expect(String((sendBeacon.mock.calls[0] as unknown[])[1])).toContain(`b${HELD_KEEP + 4}`);
  });

  it('keeps nothing while ghost mode is off, and ignores malformed requests', async () => {
    const { win, doc, fetch, shim } = makeWorld();
    doc.dispatchEvent(new CustomEvent(CONFIG_EVENT, { detail: encodeConfig({ storySeen: false, dmRead: false, typing: false, recentSearch: false }) }));
    await win.fetch('/api/graphql', { method: 'POST', body: storyBody('1') });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(shim.kept).toBe(0);
    let answers = 0;
    doc.addEventListener(RELEASED_EVENT, () => answers++);
    doc.dispatchEvent(new CustomEvent(RELEASE_EVENT, { detail: 'not json' }));
    expect(answers).toBe(1);
  });
});

describe('ghost mode page controls', () => {
  const sent: string[] = [];
  let page: Window & typeof globalThis;
  let shim: GhostShim;
  let host: FeatureHost;
  let baseline: number;
  const state = (overrides: Record<string, SettingValue> = {}, killSwitch = false): ExtensionState => ({
    killSwitch,
    profileId: 'default',
    account: 'fixture.user',
    values: resolveValues({ [GHOST_MODE.enabled]: true, ...overrides }, ALL_SETTINGS),
  });
  const flush = async () => {
    for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0));
    host.dom.flushNow();
    // Instagram re-renders on each route change, which is how the watcher notices it; here, ask directly.
    host.nav.check();
    for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0));
    host.dom.flushNow();
  };
  const thread = (peer = 'friend') => `<div id="ig-root">${navBar()}<main role="main"><div class="head"><a href="/${peer}/">${peer}</a></div>
    <div class="composer"><div role="textbox" contenteditable="true" aria-label="Message"></div><div role="button" data-test="send">Send</div></div></main></div>`;
  const inbox = () => `<div id="ig-root">${navBar()}<main role="main"><div role="list">
    <a href="/direct/t/111/" data-test="row-111"><span>friend</span><span>New message</span></a>
    <a href="/direct/t/222/" data-test="row-222"><span>other</span></a></div></main></div>`;
  const tray = () => `<div id="ig-root">${navBar()}<main role="main"><ul>
    <li><a href="/stories/alex/" data-test="tray-alex"><img alt="" src="data:,"></a></li>
    <li><a href="/stories/zoe/" data-test="tray-zoe"><img alt="" src="data:,"></a></li></ul></main></div>`;

  beforeAll(() => {
    page = {
      document,
      location: { href: 'https://www.instagram.com/' },
      fetch: async (_url: string, init?: RequestInit) => {
        sent.push(String(init?.body));
        return new Response('network');
      },
      navigator: {},
      setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms) as unknown as number,
      clearTimeout: (id: number) => clearTimeout(id),
      CustomEvent,
      Event,
      Response,
    } as unknown as Window & typeof globalThis;
    shim = installGhostShim(page, { holdMaxMs: 50 });
  });

  beforeEach(() => {
    fakeBrowser.reset();
    sent.length = 0;
    resetGhostStatus();
    history.pushState(null, '', '/');
    baseline = getLiveScopeCount();
    host = new FeatureHost(FEATURE_MODULES.filter((m) => m.id === GHOST_MODE.id || m.id === STORY_TOOLS.id), FEATURES, { doc: document, win: window }, { domDelayMs: 0 });
  });
  afterEach(() => {
    host.stopAll();
    host.idleAll();
    vi.useRealTimers();
  });

  it('lets a story view through for an account on the exceptions list, and holds the rest', async () => {
    await saveList('default', 'ghostStoryAllow', ['alex']);
    history.pushState(null, '', '/stories/alex/1/');
    document.body.innerHTML = '<div id="ig-root"><section role="dialog"></section></div>';
    host.apply(state());
    await flush();
    expect(shim.config?.storySeen).toBe(false);
    await page.fetch('/api/graphql', { method: 'POST', body: storyBody('1') });
    expect(sent).toHaveLength(1);
    history.pushState(null, '', '/stories/zoe/2/');
    await flush();
    expect(shim.config?.storySeen).toBe(true);
    await page.fetch('/api/graphql', { method: 'POST', body: storyBody('2') });
    expect(sent).toHaveLength(1);
    // Exceptions off: the list no longer applies.
    host.apply(state({ [GHOST_MODE.exceptions]: false }));
    history.pushState(null, '', '/stories/alex/3/');
    await flush();
    expect(shim.config?.storySeen).toBe(true);
  });

  it('sends read receipts in a chat with an account on the list, once the chat shows who it is with', async () => {
    await saveList('default', 'ghostChatAllow', ['friend']);
    history.pushState(null, '', '/direct/t/111/');
    document.body.innerHTML = `<div id="ig-root">${navBar()}<main role="main"></main></div>`;
    host.apply(state());
    await flush();
    expect(shim.config?.dmRead).toBe(true);
    document.querySelector('main')!.insertAdjacentHTML('beforeend', '<div class="head"><a href="/friend/">friend</a></div>');
    await flush();
    expect(shim.config?.dmRead).toBe(false);
    // A list edit applies at once.
    await saveList('default', 'ghostChatAllow', []);
    await flush();
    expect(shim.config?.dmRead).toBe(true);
  });

  it('puts a Mark as read button in chats that sends the held receipt for this chat only', async () => {
    history.pushState(null, '', '/direct/t/111/');
    document.body.innerHTML = thread();
    host.apply(state());
    await flush();
    await page.fetch('/api/graphql', { method: 'POST', body: readBody('999') });
    const button = document.querySelector<HTMLButtonElement>(`[data-instahost-control="${READ_BUTTON}"]`)!;
    expect(button.textContent).toBe('Mark as read');
    button.click();
    expect(button.textContent).toBe('Nothing held back in this chat yet');
    expect(sent).toHaveLength(0);
    await page.fetch('/api/graphql', { method: 'POST', body: readBody('111') });
    button.click();
    expect(button.textContent).toBe('Read receipt sent');
    expect(sent).toEqual([readBody('111')]);
    history.pushState(null, '', '/direct/inbox/');
    await flush();
    expect(button.isConnected).toBe(false);
  });

  it('has no button when read receipts are not held or the option is off', async () => {
    history.pushState(null, '', '/direct/t/111/');
    document.body.innerHTML = thread();
    host.apply(state({ [GHOST_MODE.dmRead]: false }));
    await flush();
    expect(document.querySelector(`[data-instahost-control="${READ_BUTTON}"]`)).toBeNull();
    host.apply(state({ [GHOST_MODE.chatButton]: false }));
    await flush();
    expect(document.querySelector(`[data-instahost-control="${READ_BUTTON}"]`)).toBeNull();
  });

  it('marks a chat read when you reply, only when chosen', async () => {
    history.pushState(null, '', '/direct/t/111/');
    document.body.innerHTML = thread();
    host.apply(state({ [GHOST_MODE.readOnReply]: true }));
    await flush();
    await page.fetch('/api/graphql', { method: 'POST', body: readBody('111') });
    vi.useFakeTimers();
    (document.querySelector('[data-test="send"]') as HTMLElement).click();
    vi.advanceTimersByTime(REPLY_DELAY_MS + 10);
    vi.useRealTimers();
    expect(sent).toEqual([readBody('111')]);
    await page.fetch('/api/graphql', { method: 'POST', body: readBody('111') });
    vi.useFakeTimers();
    document.querySelector('[role="textbox"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true }));
    vi.advanceTimersByTime(REPLY_DELAY_MS + 10);
    vi.useRealTimers();
    expect(sent).toHaveLength(1);
    vi.useFakeTimers();
    document.querySelector('[role="textbox"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    vi.advanceTimersByTime(REPLY_DELAY_MS + 10);
    vi.useRealTimers();
    expect(sent).toHaveLength(2);
  });

  it('shows chats you opened as read in the inbox, per account, and restores on off', async () => {
    history.pushState(null, '', '/direct/t/111/');
    document.body.innerHTML = thread();
    host.apply(state());
    await flush();
    expect(await fakeBrowser.storage.local.get(accountDataKey('fixture.user', 'ghostOpenedChats').slice('local:'.length))).not.toEqual({});
    history.pushState(null, '', '/direct/inbox/');
    document.body.innerHTML = inbox();
    await flush();
    expect(document.querySelector('[data-test="row-111"]')!.hasAttribute(LOCAL_READ_ATTR)).toBe(true);
    expect(document.querySelector('[data-test="row-222"]')!.hasAttribute(LOCAL_READ_ATTR)).toBe(false);
    host.apply(state({ [GHOST_MODE.enabled]: false }));
    expect(document.querySelector(`[${LOCAL_READ_ATTR}]`)).toBeNull();
    // Another account starts with nothing opened.
    host.apply({ ...state(), account: 'second.user' });
    await flush();
    expect(document.querySelector(`[${LOCAL_READ_ATTR}]`)).toBeNull();
  });

  it('dims accounts whose stories you watched, but not exceptions, and restores on the kill switch', async () => {
    await saveList('default', 'ghostStoryAllow', ['zoe']);
    history.pushState(null, '', '/');
    document.body.innerHTML = tray();
    host.apply(state());
    await flush();
    history.pushState(null, '', '/stories/alex/1/');
    await flush();
    history.pushState(null, '', '/stories/zoe/2/');
    await flush();
    history.pushState(null, '', '/');
    await flush();
    expect(document.querySelector('[data-test="tray-alex"]')!.hasAttribute(WATCHED_ATTR)).toBe(true);
    expect(document.querySelector('[data-test="tray-zoe"]')!.hasAttribute(WATCHED_ATTR)).toBe(false);
    host.apply(state({}, true));
    expect(document.querySelector(`[${WATCHED_ATTR}]`)).toBeNull();
    host.stopAll();
    expect(getLiveScopeCount()).toBe(baseline);
  });

  it('offers Mark as seen in Story tools while story views are held, and sends this story’s view', async () => {
    history.pushState(null, '', '/stories/alex/555/');
    document.body.innerHTML = '<div id="ig-root"><section role="dialog"><img srcset="https://scontent.cdninstagram.com/a.jpg 1080w" src="data:,"></section></div>';
    host.apply(state());
    await flush();
    await page.fetch('/api/graphql', { method: 'POST', body: storyBody('555') });
    (document.querySelector('[data-instahost-control="story-tools"]') as HTMLElement).click();
    const menu = document.querySelector('[data-instahost="story-menu"]')!.shadowRoot!;
    const item = menu.querySelector<HTMLElement>('[data-id="seen"]')!;
    expect(item.textContent).toContain('Mark as seen');
    item.click();
    expect(sent).toEqual([storyBody('555')]);
    expect(menu.textContent).toContain('Marked as seen');
    host.apply(state({ [GHOST_MODE.storySeen]: false }));
    await flush();
    const toolsButton = document.querySelector('[data-instahost-control="story-tools"]') as HTMLElement;
    if (document.querySelector('[data-instahost="story-menu"]')?.shadowRoot?.querySelector('[role="menu"]:not([hidden])')) toolsButton.click();
    toolsButton.click();
    expect(document.querySelector('[data-instahost="story-menu"]')!.shadowRoot!.querySelector('[data-id="seen"]')).toBeNull();
  });

  it('moves to the next story after a like or a reply, only when chosen', async () => {
    history.pushState(null, '', '/stories/alex/555/');
    document.body.innerHTML = `<div id="ig-root"><section role="dialog">
      <textarea placeholder="Reply to alex..."></textarea>
      <div role="button" data-test="like"><svg aria-label="Like"></svg></div>
      <div role="button" data-test="next"><svg aria-label="Next"></svg></div></section></div>`;
    let nexts = 0;
    document.querySelector('[data-test="next"]')!.addEventListener('click', () => nexts++);
    host.apply(state({ [STORY_TOOLS.advance]: true }));
    vi.useFakeTimers();
    (document.querySelector('[data-test="like"]') as HTMLElement).click();
    vi.advanceTimersByTime(ADVANCE_DELAY_MS + 10);
    expect(nexts).toBe(1);
    const reply = document.querySelector('textarea')!;
    reply.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    vi.advanceTimersByTime(ADVANCE_DELAY_MS + 10);
    expect(nexts).toBe(1); // nothing typed: nothing sent
    reply.value = 'nice!';
    reply.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    vi.advanceTimersByTime(ADVANCE_DELAY_MS + 10);
    expect(nexts).toBe(2);
    vi.useRealTimers();
    host.apply(state());
    vi.useFakeTimers();
    (document.querySelector('[data-test="like"]') as HTMLElement).click();
    vi.advanceTimersByTime(ADVANCE_DELAY_MS + 10);
    expect(nexts).toBe(2);
  });
});

describe('the other person in a chat (review fix, 2026-12-09)', () => {
  it('skips your own account and links in the inbox list, its Notes and the messages', () => {
    document.body.innerHTML = `<main>
      <div class="inbox"><a href="/fixture.user/">fixture.user</a><ul class="notes"><li><a href="/note.author/">note.author</a></li></ul>
        <div role="list"><a href="/direct/t/1/">x</a><div role="listitem"><a href="/listed.friend/">listed</a></div></div></div>
      <div class="thread"><div class="head"><a href="/real.peer/">real.peer</a></div>
        <div role="grid"><div role="row"><a href="/mentioned/">@mentioned</a></div></div></div></main>`;
    expect(threadPeer(document, 'fixture.user')).toBe('real.peer');
    expect(threadPeer(document)).toBe('fixture.user');
  });
});
