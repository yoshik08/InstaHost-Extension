import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { browser } from 'wxt/browser';
import { storage } from 'wxt/utils/storage';
import { FeatureHost } from '../src/core/feature-host';
import { getLiveScopeCount } from '../src/core/scope';
import { dashboardSection, OPEN_DASHBOARD } from '../src/core/messages';
import { resolveValues } from '../src/core/settings/resolve';
import { forgetAccount } from '../src/core/settings/store';
import type { ExtensionState } from '../src/core/settings/types';
import { emptyDirectory, type Directory } from '../src/core/accounts/directory';
import { createHistorySection } from '../src/entrypoints/options/history';
import { parseProfileInfo, pictureIdOf } from '../src/instagram/media-api';
import { ALL_SETTINGS, FEATURES, WATCHLIST } from '../src/features/catalog';
import { FEATURE_MODULES } from '../src/features/runtime';
import { BUTTON_NAME, NOTICE_HOST, noticeText, ROUND_DELAY_MS, ROUND_GAP_MS, ROUND_JITTER_MS, VISIT_MAX_AGE_MS, WATCH_TIMING } from '../src/features/watchlist';
import {
  addWatch,
  CHANGE_LIMIT,
  claimDue,
  CLAIM_MS,
  describeChange,
  diffFields,
  loadWatchlist,
  markSeen,
  normalizeUsername,
  recordCheck,
  removeWatch,
  unseenCount,
  WATCH_LIMIT,
  watchKey,
  type WatchedFields,
} from '../src/features/watchlist/store';
import { profileInfoJson, profilePage } from './fixtures/instagram';

const ME = 'fixture.user';
const fields = (over: Partial<WatchedFields> = {}): WatchedFields => ({
  fullName: 'Some One',
  biography: 'Line one',
  links: [],
  pronouns: [],
  isPrivate: false,
  pictureId: 'a_n.jpg',
  ...over,
});
const flush = async () => {
  for (let i = 0; i < 10; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

beforeEach(() => {
  WATCH_TIMING.visitSettleMs = 0;
  fakeBrowser.reset();
  document.body.innerHTML = '';
});

describe('watchlist store', () => {
  it('normalizes usernames, @handles and profile links', () => {
    expect(normalizeUsername(' @Some.One ')).toBe('some.one');
    expect(normalizeUsername('https://www.instagram.com/some_one/?hl=en')).toBe('some_one');
    expect(normalizeUsername('two words')).toBeNull();
    expect(normalizeUsername('')).toBeNull();
    expect(normalizeUsername('a'.repeat(31))).toBeNull();
  });

  it('adds once, refuses your own account and invalid names, and stops at the limit', async () => {
    expect(await addWatch('me', '@friend')).toBe('added');
    expect(await addWatch('me', 'FRIEND')).toBe('already');
    expect(await addWatch('me', 'me')).toBe('invalid');
    expect(await addWatch('me', 'not valid!')).toBe('invalid');
    for (let i = 0; (await loadWatchlist('me')).length < WATCH_LIMIT; i++) await addWatch('me', `user${i}`);
    expect(await addWatch('me', 'one.more')).toBe('full');
    await removeWatch('me', 'friend');
    expect((await loadWatchlist('me')).some((e) => e.username === 'friend')).toBe(false);
  });

  it('finds changed fields and never treats a missing value as a change', () => {
    const changes = diffFields(fields(), fields({ fullName: 'New Name', biography: '', links: ['https://a.example'], pronouns: ['she'], isPrivate: true, pictureId: 'b_n.jpg' }), 5);
    expect(changes.map((c) => c.field)).toEqual(['fullName', 'biography', 'links', 'pronouns', 'isPrivate', 'pictureId']);
    expect(changes.map(describeChange)).toEqual([
      'Name changed from “Some One” to “New Name”',
      'Bio removed (was: Line one)',
      'Links added: https://a.example',
      'Pronouns added: she',
      'Account is now private',
      'Changed their profile picture',
    ]);
    expect(diffFields(fields(), fields({ pictureId: '', isPrivate: null }), 5)).toEqual([]);
    expect(diffFields(fields(), fields(), 5)).toEqual([]);
  });

  it('records the first check silently, then changes; missing and found again; bounded', async () => {
    await addWatch('me', 'friend');
    expect(await recordCheck('me', 'friend', fields(), 1)).toEqual([]);
    expect((await recordCheck('me', 'friend', fields({ fullName: 'X' }), 2)).map((c) => c.field)).toEqual(['fullName']);
    expect((await recordCheck('me', 'friend', 'missing', 3)).map((c) => c.field)).toEqual(['missing']);
    expect(await recordCheck('me', 'friend', 'missing', 4)).toEqual([]);
    expect((await recordCheck('me', 'friend', fields({ fullName: 'X' }), 5)).map((c) => c.field)).toEqual(['found']);
    for (let i = 0; i < CHANGE_LIMIT + 5; i++) await recordCheck('me', 'friend', fields({ fullName: `N${i}` }), 10 + i);
    const [entry] = await loadWatchlist('me');
    expect(entry!.changes).toHaveLength(CHANGE_LIMIT);
    expect(entry!.changes[0]!.after).toBe(`N${CHANGE_LIMIT + 4}`);
    expect(entry!.checkedAt).toBe(10 + CHANGE_LIMIT + 4);
  });

  it('claims only due, unclaimed profiles, so two tabs never read the same one', async () => {
    await addWatch('me', 'a');
    await addWatch('me', 'b');
    await addWatch('me', 'c');
    await recordCheck('me', 'c', fields(), 1000);
    const writes = vi.spyOn(storage, 'setItem');
    expect(await claimDue('me', 1000, 500, 10, 'c')).toEqual([]);
    expect(writes).not.toHaveBeenCalled();
    expect(await claimDue('me', 1000, 500, 10)).toEqual(['a', 'b']);
    expect(await claimDue('me', 1001, 500, 10)).toEqual([]);
    expect(await claimDue('me', 1000 + CLAIM_MS, 500, 1)).toEqual(['a']);
    expect(await claimDue('me', 1000 + CLAIM_MS, 500, 10, 'c')).toEqual(['c']);
  });

  it('marks changes seen and keeps each account separate; forgetting the account deletes the list', async () => {
    await addWatch('me', 'friend');
    await recordCheck('me', 'friend', fields(), 1);
    await recordCheck('me', 'friend', fields({ biography: 'new' }), 2);
    expect(unseenCount(await loadWatchlist('me'))).toBe(1);
    expect(await loadWatchlist('other')).toEqual([]);
    await markSeen('me');
    expect(unseenCount(await loadWatchlist('me'))).toBe(0);
    await forgetAccount('me');
    expect(await storage.getItem(watchKey('me'))).toBeNull();
  });

  it('reads links, pronouns, privacy and a stable picture id from the profile answer', () => {
    const json = profileInfoJson('someone') as { data: { user: Record<string, unknown> } };
    Object.assign(json.data.user, {
      external_url: 'https://a.example',
      bio_links: [{ url: 'https://a.example' }, { url: 'https://b.example' }, { title: 'x' }],
      pronouns: ['they', 'them', 3],
      is_private: true,
      profile_pic_url_hd: 'https://scontent.cdninstagram.com/v/t51/123_456_n.jpg?stp=x&oh=SIGNED&oe=1',
    });
    const info = parseProfileInfo(json)!;
    expect(info.links).toEqual(['https://a.example', 'https://b.example']);
    expect(info.pronouns).toEqual(['they', 'them']);
    expect(info.isPrivate).toBe(true);
    expect(info.pictureId).toBe('123_456_n.jpg');
    expect(pictureIdOf('https://x.example/a/b.jpg?oh=OTHER')).toBe('b.jpg');
    expect(pictureIdOf(42)).toBe('');
  });

  it('lets a page open only the Watchlist section of the dashboard', () => {
    expect(dashboardSection({ type: OPEN_DASHBOARD, section: 'watchlist' })).toBe('watchlist');
    expect(dashboardSection({ type: OPEN_DASHBOARD, section: 'javascript:alert(1)' })).toBeNull();
    expect(dashboardSection({ type: OPEN_DASHBOARD })).toBeNull();
  });
});

describe('Watchlist on Instagram', () => {
  let host: FeatureHost;
  let fetchMock: ReturnType<typeof vi.fn>;
  const realFetch = globalThis.fetch;
  let baselineScopes: number;
  const state = (values: Record<string, unknown> = {}, account: string | null = ME, killSwitch = false): ExtensionState => ({
    killSwitch,
    profileId: 'default',
    account,
    values: resolveValues({ [WATCHLIST.enabled]: true, ...values }, ALL_SETTINGS),
  });
  const button = () => document.querySelector<HTMLButtonElement>(`[data-instahost-control="${BUTTON_NAME}"]`);
  const notice = () => document.documentElement.querySelector<HTMLElement>(`[data-instahost="${NOTICE_HOST}"]`);
  const profileCalls = () => fetchMock.mock.calls.filter((c) => String(c[0]).includes('web_profile_info'));

  beforeEach(() => {
    window.history.replaceState(null, '', '/someone/');
    document.body.innerHTML = profilePage('someone');
    fetchMock = vi.fn(async () => new Response(JSON.stringify(profileInfoJson('someone')), { status: 200 }));
    globalThis.fetch = fetchMock as never;
    baselineScopes = getLiveScopeCount();
    host = new FeatureHost(FEATURE_MODULES.filter((m) => m.id === WATCHLIST.id), FEATURES, { doc: document, win: window }, { domDelayMs: 0 });
  });
  afterEach(() => {
    host.stopAll();
    globalThis.fetch = realFetch;
    vi.useRealTimers();
  });

  it('is off by default and needs a confirmed account', async () => {
    host.apply({ ...state(), values: resolveValues({}, ALL_SETTINGS) });
    await flush();
    expect(button()).toBeNull();
    host.apply(state({}, null));
    await flush();
    expect(button()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('adds a named eye button beside the username that starts and stops watching', async () => {
    host.apply(state());
    await flush();
    const b = button()!;
    expect(b.getAttribute('aria-label')).toBe('Watch @someone for changes');
    expect(b.getAttribute('aria-pressed')).toBe('false');
    expect(b.previousElementSibling?.matches('a[href="/someone/"]')).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();

    // Real browsers report storage changes later than the write; the first check must not wait for that.
    host.stopAll();
    const realWatch = storage.watch.bind(storage);
    const watchSpy = vi.spyOn(storage, 'watch').mockImplementation(((key: never, cb: (...args: never[]) => void) =>
      realWatch(key, ((...args: never[]) => setTimeout(() => cb(...args), 50)) as never)) as never);
    host.apply(state());
    await flush();
    button()!.click();
    await flush();
    expect((await loadWatchlist(ME)).map((e) => e.username)).toEqual(['someone']);
    expect(button()!.getAttribute('aria-pressed')).toBe('true');
    expect(button()!.getAttribute('aria-label')).toBe('Stop watching @someone');
    // Watching starts with one check, which only records what the profile shows now.
    expect(profileCalls()).toHaveLength(1);
    expect((await loadWatchlist(ME))[0]!.fields?.fullName).toBe('Some One');
    await new Promise((resolve) => setTimeout(resolve, 80));

    button()!.click();
    await flush();
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(await loadWatchlist(ME)).toEqual([]);
    expect(button()!.getAttribute('aria-pressed')).toBe('false');
    watchSpy.mockRestore();
  });

  it('shows no button on your own profile or when its option is off', async () => {
    window.history.replaceState(null, '', `/${ME}/`);
    document.body.innerHTML = profilePage(ME);
    host.apply(state());
    await flush();
    expect(button()).toBeNull();
    host.stopAll();
    window.history.replaceState(null, '', '/someone/');
    document.body.innerHTML = profilePage('someone');
    host.apply(state({ [WATCHLIST.button]: false }));
    await flush();
    expect(button()).toBeNull();
  });

  it('checks a watched profile on a visit at most once an hour and tells you what changed', async () => {
    await addWatch(ME, 'someone');
    await recordCheck(ME, 'someone', fields({ fullName: 'Old Name', biography: 'Line one\nLine two', pictureId: '' }), Date.now() - VISIT_MAX_AGE_MS - 1);
    const send = vi.spyOn(browser.runtime, 'sendMessage').mockResolvedValue(undefined);
    host.apply(state());
    await flush();
    expect(profileCalls()).toHaveLength(1);
    const [entry] = await loadWatchlist(ME);
    expect(entry!.changes.map((c) => c.field)).toEqual(['fullName']);

    const n = notice()!;
    expect(n.hidden).toBe(false);
    const root = n.shadowRoot!;
    expect(root.querySelector('[role="status"]')!.textContent).toBe('@someone: Name changed from “Old Name” to “Some One”');
    root.querySelector<HTMLButtonElement>('button.primary')!.click();
    expect(send).toHaveBeenCalledWith({ type: OPEN_DASHBOARD, section: 'watchlist' });
    expect(n.hidden).toBe(true);

    // A second visit within the hour reads nothing.
    host.stopAll();
    host.apply(state());
    await flush();
    expect(profileCalls()).toHaveLength(1);
  });

  it('"Mark as seen" hides the notice and marks every change seen', async () => {
    await addWatch(ME, 'friend');
    await recordCheck(ME, 'friend', fields(), 1);
    await recordCheck(ME, 'friend', fields({ biography: 'new bio' }), 2);
    host.apply(state());
    await flush();
    const root = notice()!.shadowRoot!;
    Array.from(root.querySelectorAll('button')).find((b) => b.textContent === 'Mark as seen')!.click();
    await flush();
    expect(notice()!.hidden).toBe(true);
    expect(unseenCount(await loadWatchlist(ME))).toBe(0);
  });

  it('keeps quiet when the notice option is off', async () => {
    await addWatch(ME, 'friend');
    await recordCheck(ME, 'friend', fields(), 1);
    await recordCheck(ME, 'friend', fields({ biography: 'new bio' }), 2);
    host.apply(state({ [WATCHLIST.notice]: false }));
    await flush();
    expect(notice()).toBeNull();
  });

  it('runs the daily round paced, and stops at the first "slow down", giving the rest back', async () => {
    window.history.replaceState(null, '', '/');
    document.body.innerHTML = '<main></main>';
    for (const name of ['a1', 'a2', 'a3']) await addWatch(ME, name);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    let calls = 0;
    fetchMock.mockImplementation(async () => {
      calls++;
      return calls === 2 ? new Response('', { status: 429 }) : new Response(JSON.stringify(profileInfoJson('x')), { status: 200 });
    });
    host.apply(state());
    await vi.advanceTimersByTimeAsync(ROUND_DELAY_MS - 1);
    expect(calls).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(ROUND_GAP_MS - 1);
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(ROUND_JITTER_MS + 1);
    expect(calls).toBe(2);
    // The round stops at once: the third profile is given back now, not after another gap.
    await vi.advanceTimersByTimeAsync(10);
    expect((await loadWatchlist(ME)).find((e) => e.username === 'a3')!.claimedAt).toBeNull();
    await vi.advanceTimersByTimeAsync(5 * (ROUND_GAP_MS + ROUND_JITTER_MS));
    expect(calls).toBe(2);
    const list = await loadWatchlist(ME);
    expect(list.find((e) => e.username === 'a1')!.checkedAt).not.toBeNull();
    // Not checked, and not left claimed: the next round may take them.
    expect(list.filter((e) => e.username !== 'a1').every((e) => e.checkedAt === null && e.claimedAt === null)).toBe(true);
  });

  it('makes no daily requests when that option is off', async () => {
    window.history.replaceState(null, '', '/');
    document.body.innerHTML = '<main></main>';
    await addWatch(ME, 'a1');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    host.apply(state({ [WATCHLIST.daily]: false }));
    await vi.advanceTimersByTimeAsync(ROUND_DELAY_MS * 4);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('removes its button and notice and stops pending work when turned off or by the kill switch', async () => {
    await addWatch(ME, 'friend');
    await recordCheck(ME, 'friend', fields(), 1);
    await recordCheck(ME, 'friend', fields({ biography: 'new bio' }), 2);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    host.apply(state());
    await vi.advanceTimersByTimeAsync(10);
    expect(button()).not.toBeNull();
    expect(notice()).not.toBeNull();
    host.apply(state({ [WATCHLIST.enabled]: false }));
    expect(button()).toBeNull();
    expect(notice()).toBeNull();
    expect(getLiveScopeCount()).toBe(baselineScopes);
    expect(host.dom.subscriberCount).toBe(0);
    await vi.advanceTimersByTimeAsync(ROUND_DELAY_MS * 2);
    expect(profileCalls()).toHaveLength(0);

    host.apply(state());
    await vi.advanceTimersByTimeAsync(10);
    host.apply(state({}, ME, true));
    expect(button()).toBeNull();
    expect(notice()).toBeNull();
  });

  it('summarizes several unseen changes in one line', () => {
    const list = [
      { username: 'a', addedAt: 0, checkedAt: 1, claimedAt: null, fields: null, missing: false, changes: [{ at: 5, field: 'pictureId' as const, before: '', after: '', seen: false }] },
      { username: 'b', addedAt: 0, checkedAt: 1, claimedAt: null, fields: null, missing: false, changes: [{ at: 3, field: 'fullName' as const, before: 'x', after: 'y', seen: false }, { at: 2, field: 'fullName' as const, before: 'w', after: 'x', seen: true }] },
    ];
    expect(noticeText(list)).toBe('@a: Changed their profile picture · and 1 more');
    expect(noticeText([])).toBe('');
  });
  /** Live Instagram (2026-12-09) answers profile requests from the web with a web page (404, text/html). */
  it('never marks a watched profile missing for an endpoint that is gone', async () => {
    await addWatch(ME, 'someone');
    await recordCheck(ME, 'someone', fields(), Date.now() - VISIT_MAX_AGE_MS - 1);
    fetchMock.mockImplementation(async () => new Response('<!DOCTYPE html><html></html>', { status: 404, headers: { 'Content-Type': 'text/html' } }));
    host.apply(state());
    await flush();
    expect(profileCalls().length).toBeGreaterThan(0);
    const [entry] = await loadWatchlist(ME);
    expect(entry!.missing).toBe(false);
    expect(entry!.fields?.fullName).toBe(fields().fullName);
    expect(entry!.changes.some((c) => c.field === 'missing')).toBe(false);
  });
});

describe('Watchlist in the dashboard', () => {
  const directory = (...names: string[]): Directory => ({
    ...emptyDirectory(),
    accounts: Object.fromEntries(names.map((n) => [n, { username: n, profileId: 'default', firstSeen: 1, lastSeen: 2 }])),
    lastAccount: names[0] ?? null,
  });
  const card = (root: HTMLElement) => root.querySelector<HTMLElement>('#watchlist')!;

  it('adds by username or link, explains refusals, lists changes as new, marks seen and removes', async () => {
    const section = createHistorySection();
    document.body.append(section.element);
    section.update(directory('alice'));
    await flush();
    const c = card(section.element);
    expect(c.querySelector('h3')!.textContent).toBe('Watchlist');
    const input = c.querySelector<HTMLInputElement>('input')!;
    const form = c.querySelector('form')!;
    const status = c.querySelector('[role="status"]')!;

    input.value = 'https://www.instagram.com/Friend/';
    form.requestSubmit();
    await flush();
    expect(status.textContent).toMatch(/^@friend added\./);
    expect(input.value).toBe('');
    input.value = 'alice';
    form.requestSubmit();
    await flush();
    expect(status.textContent).toMatch(/Your own account cannot be watched/);

    await recordCheck('alice', 'friend', fields(), Date.now() - 60_000);
    await recordCheck('alice', 'friend', fields({ pronouns: ['she'] }), Date.now());
    await flush();
    const item = c.querySelector('.ih-list-item')!;
    expect(item.querySelector('.ih-list-title')!.textContent).toBe('@friend');
    expect(item.querySelector('.ih-list-detail')!.textContent).toMatch(/^Checked .* · 1 new change$/);
    expect(item.querySelector('.ih-watch-new')!.textContent).toMatch(/^NewPronouns added: she/);

    const seenAll = Array.from(c.querySelectorAll('button')).find((b) => b.textContent === 'Mark all as seen')!;
    expect(seenAll.hidden).toBe(false);
    seenAll.click();
    await flush();
    expect(c.querySelector('.ih-watch-new')).toBeNull();
    expect(document.activeElement).toBe(input);

    c.querySelector<HTMLButtonElement>('[aria-label="Stop watching @friend"]')!.click();
    await flush();
    expect(c.querySelector('.ih-list-item')).toBeNull();
    expect(status.textContent).toBe('@friend removed.');
  });

  it('shows each account its own list', async () => {
    await addWatch('alice', 'one');
    await addWatch('bob', 'two');
    const section = createHistorySection();
    document.body.append(section.element);
    section.update(directory('alice', 'bob'));
    await flush();
    const titles = () => Array.from(card(section.element).querySelectorAll('.ih-list-title'), (e) => e.textContent);
    expect(titles()).toEqual(['@one']);
    const select = section.element.querySelector('select')!;
    select.value = 'bob';
    select.dispatchEvent(new Event('change'));
    await flush();
    expect(titles()).toEqual(['@two']);
  });
});
