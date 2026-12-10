/**
 * Story tools' "Keep my stories in the Gallery" (stories.own-archive) and
 * Notification history (notif.history), on synthetic pages.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { storage } from 'wxt/utils/storage';
import { SAVE_TO_GALLERY } from '../src/core/downloads/protocol';
import { FeatureHost } from '../src/core/feature-host';
import { getLiveScopeCount } from '../src/core/scope';
import { resolveValues } from '../src/core/settings/resolve';
import type { ExtensionState, SettingValue } from '../src/core/settings/types';
import { ALL_SETTINGS, FEATURES, NOTIFICATION_HISTORY, STORY_TOOLS } from '../src/features/catalog';
import { findPanels, notificationRows } from '../src/features/notification-history';
import {
  addNotifications,
  loadNotifications,
  NOTIFICATION_LIMIT,
  normalizeNotifications,
  searchNotifications,
  stableText,
} from '../src/features/notification-history/store';
import { FEATURE_MODULES } from '../src/features/runtime';
import { ARCHIVE_COLLECTION, archiveKey } from '../src/features/story-tools';
import { FIXTURE_ACCOUNT, feedPage, feedPost, mediaInfoJson, navBar } from './fixtures/instagram';

let host: FeatureHost | null = null;
let baseline = 0;
const state = (values: Record<string, SettingValue>, account: string | null = FIXTURE_ACCOUNT, killSwitch = false): ExtensionState => ({
  killSwitch,
  profileId: 'default',
  account,
  values: resolveValues(values, ALL_SETTINGS),
});
const start = (id: string) => {
  baseline = getLiveScopeCount();
  host = new FeatureHost(FEATURE_MODULES.filter((m) => m.id === id), FEATURES, { doc: document, win: window }, { domDelayMs: 0 });
  return host;
};
const flush = async () => {
  for (let i = 0; i < 8; i++) await new Promise((resolve) => setTimeout(resolve, 0));
  host?.dom.flushNow();
  host?.nav.check();
  for (let i = 0; i < 8; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

let fetchMock: ReturnType<typeof vi.fn>;
let galleryAnswer: (message: unknown) => unknown;
const sent: unknown[] = [];
beforeEach(() => {
  fakeBrowser.reset();
  sent.length = 0;
  history.pushState(null, '', '/');
  fetchMock = vi.fn(async () => new Response(JSON.stringify(mediaInfoJson('S1', FIXTURE_ACCOUNT)), { status: 200 }));
  vi.stubGlobal('fetch', fetchMock);
  galleryAnswer = (message) => ({ saved: (message as { files: unknown[] }).files.length });
  vi.spyOn(browser.runtime, 'sendMessage').mockImplementation(async (message: unknown) => {
    sent.push(message);
    return (message as { type?: string }).type === SAVE_TO_GALLERY ? galleryAnswer(message) : undefined;
  });
});
afterEach(() => {
  host?.stopAll();
  host = null;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('Keep my stories in the Gallery', () => {
  const viewer = () => '<div id="ig-root"><section role="dialog"><img srcset="https://scontent.cdninstagram.com/s.jpg 1080w" src="data:,"></section></div>';

  it('saves your own story once to the my-stories collection, and remembers it', async () => {
    history.pushState(null, '', `/stories/${FIXTURE_ACCOUNT}/1234/`);
    document.body.innerHTML = viewer();
    start(STORY_TOOLS.id).apply(state({ [STORY_TOOLS.archiveOwn]: true }));
    await flush();
    const saves = sent.filter((m) => (m as { type?: string }).type === SAVE_TO_GALLERY);
    expect(saves).toHaveLength(1);
    expect(saves[0]).toMatchObject({ account: FIXTURE_ACCOUNT, collection: ARCHIVE_COLLECTION });
    expect((saves[0] as { files: { filename: string }[] }).files[0]!.filename).toMatch(new RegExp(`^${FIXTURE_ACCOUNT.replace('.', '\\.')}_story_1234\\.`));
    expect(await storage.getItem(archiveKey(FIXTURE_ACCOUNT))).toEqual(['1234']);
    // Seen again, even after a restart: no second request or save.
    host!.stopAll();
    start(STORY_TOOLS.id).apply(state({ [STORY_TOOLS.archiveOwn]: true }));
    await flush();
    expect(sent.filter((m) => (m as { type?: string }).type === SAVE_TO_GALLERY)).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('never saves someone else’s story, nothing when off, and nothing without an account', async () => {
    history.pushState(null, '', '/stories/someone/1234/');
    document.body.innerHTML = viewer();
    start(STORY_TOOLS.id).apply(state({ [STORY_TOOLS.archiveOwn]: true }));
    await flush();
    history.pushState(null, '', `/stories/${FIXTURE_ACCOUNT}/1234/`);
    host!.apply(state({}));
    await flush();
    host!.apply(state({ [STORY_TOOLS.archiveOwn]: true }, null));
    await flush();
    expect(sent.filter((m) => (m as { type?: string }).type === SAVE_TO_GALLERY)).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not remember a story the Gallery could not save, so it is tried again later', async () => {
    galleryAnswer = () => ({ saved: 0, error: 'network' });
    history.pushState(null, '', `/stories/${FIXTURE_ACCOUNT}/99/`);
    document.body.innerHTML = viewer();
    start(STORY_TOOLS.id).apply(state({ [STORY_TOOLS.archiveOwn]: true }));
    await flush();
    expect(await storage.getItem(archiveKey(FIXTURE_ACCOUNT))).toBeNull();
    host!.stopAll();
    expect(getLiveScopeCount()).toBe(baseline);
  });
});

describe('Notification history', () => {
  const panel = (rows: string) => `<div id="ig-root">${navBar()}<main role="main"></main>
    <div class="panel" data-test="panel"><div><span>Notifications</span></div><div class="list">${rows}</div></div></div>`;
  const row = (user: string, text: string, age = '2h') =>
    `<div class="n"><a href="/${user}/"><img alt="" src="data:,"></a><span><a href="/${user}/">${user}</a> ${text} <time>${age}</time></span><a href="/p/X${user}/"><img alt="" src="data:,"></a></div>`;

  it('keeps text without its age, deduplicates, bounds and searches', async () => {
    expect(stableText('alex liked your photo. 2h')).toBe('alex liked your photo.');
    expect(stableText('sam started following you. 3 days')).toBe('sam started following you.');
    expect(normalizeNotifications([{ text: 'a b', username: 'a', at: 1 }, { text: 'a b 5m', username: 'a', at: 2 }, { text: 'x', username: 'bad name', at: 3 }])).toHaveLength(1);
    const many = Array.from({ length: NOTIFICATION_LIMIT + 10 }, (_, i) => ({ text: `n${i} liked`, username: 'a', at: i }));
    expect(await addNotifications('me', many)).toBe(NOTIFICATION_LIMIT);
    expect(await loadNotifications('me')).toHaveLength(NOTIFICATION_LIMIT);
    const records = [
      { text: 'alex commented: “Zoë!”', username: 'alex', at: 2 },
      { text: 'sam liked your photo.', username: 'sam', at: 1 },
    ];
    expect(searchNotifications(records, 'comment zoe').map((r) => r.username)).toEqual(['alex']);
    expect(searchNotifications(records, '')).toHaveLength(2);
  });

  it('finds the panel by its heading, never the sidebar entry, and reads one row per notification', () => {
    document.body.innerHTML = panel(row('alex', 'liked your photo.') + row('sam', 'started following you.'));
    const panels = findPanels(document.body);
    expect(panels).toHaveLength(1);
    expect(panels[0]!.getAttribute('data-test')).toBe('panel');
    expect(notificationRows(panels[0]!).map((r) => [r.username, r.text])).toEqual([
      ['alex', 'alex liked your photo.'],
      ['sam', 'sam started following you.'],
    ]);
    document.body.innerHTML = feedPage(feedPost('P1'));
    expect(findPanels(document.body)).toEqual([]);
  });

  it('is off by default; when on it keeps what the panel shows, rows loaded later too, per account', async () => {
    document.body.innerHTML = feedPage(feedPost('P1'));
    start(NOTIFICATION_HISTORY.id).apply(state({}));
    document.body.insertAdjacentHTML('beforeend', panel(row('alex', 'liked your photo.')));
    await flush();
    await new Promise((resolve) => setTimeout(resolve, 1100));
    expect(await loadNotifications(FIXTURE_ACCOUNT)).toEqual([]);
    document.querySelector('[data-test="panel"]')!.remove();
    host!.apply(state({ [NOTIFICATION_HISTORY.enabled]: true }));
    document.body.insertAdjacentHTML('beforeend', panel(row('alex', 'liked your photo.')));
    await flush();
    document.querySelector('[data-test="panel"] .list')!.insertAdjacentHTML('beforeend', row('sam', 'commented: nice', '1d'));
    await flush();
    await new Promise((resolve) => setTimeout(resolve, 1100));
    expect((await loadNotifications(FIXTURE_ACCOUNT)).map((r) => r.text).sort()).toEqual(['alex liked your photo.', 'sam commented: nice']);
    expect(await loadNotifications('second.user')).toEqual([]);
    // Stopping writes what was read but not yet saved.
    document.querySelector('[data-test="panel"] .list')!.insertAdjacentHTML('beforeend', row('zoe', 'mentioned you'));
    await flush();
    host!.stopAll();
    await flush();
    expect((await loadNotifications(FIXTURE_ACCOUNT)).map((r) => r.username)).toContain('zoe');
    expect(getLiveScopeCount()).toBe(baseline);
  });

  it('stores nothing without a confirmed account', async () => {
    document.body.innerHTML = panel(row('alex', 'liked your photo.'));
    start(NOTIFICATION_HISTORY.id).apply(state({ [NOTIFICATION_HISTORY.enabled]: true }, null));
    await flush();
    await new Promise((resolve) => setTimeout(resolve, 1100));
    expect(await fakeBrowser.storage.local.get(null)).toEqual({});
  });
});

describe('Keep my stories: Downloads off (review fix, 2026-12-09)', () => {
  it('asks Instagram for nothing when Downloads is off, since the Gallery save would be refused', async () => {
    history.pushState(null, '', `/stories/${FIXTURE_ACCOUNT}/4321/`);
    document.body.innerHTML = '<div id="ig-root"><section role="dialog"></section></div>';
    start(STORY_TOOLS.id).apply(state({ [STORY_TOOLS.archiveOwn]: true, 'downloads.enabled': false }));
    await flush();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(sent.filter((m) => (m as { type?: string }).type === SAVE_TO_GALLERY)).toHaveLength(0);
  });
});

describe('Notification rows as Instagram draws them (live, 2026-12-10)', () => {
  // Shape seen live: one <abbr> age per row, no <time>, several profile links per row, a Verified badge as an SVG title.
  const verified = '<svg aria-label="Verified"><title>Verified</title></svg>';
  const live = `<div data-test="panel"><div><span>Notifications</span></div><div>
    <div><div><a href="/chryybb/"><img alt="" src="data:,"></a><a href="/sahil.m/"><img alt="" src="data:,"></a></div>
      <span><a href="/chryybb/">chryybb</a>, <a href="/sahil.m/">sahil.m</a> and 29 others liked your comment: <a href="/doomscrolll.app/">@doomscrolll.app</a> no <abbr>1h</abbr></span>
      <a href="/p/C1/"><img alt="" src="data:,"></a></div>
    <div><div><a href="/aamani_ism/"><img alt="" src="data:,"></a></div>
      <span><a href="/aamani_ism/">aamani_ism</a>${verified} replied to your comment on <a href="/aamani_ism/">aamani_ism</a>’s post: <a href="/sivanii_09/">@sivanii_09</a> thank you <abbr>1d</abbr></span></div>
    <div><div><a href="/khushi/"><img alt="" src="data:,"></a></div><span><a href="/khushi/">khushi</a> requested to follow you. <abbr>1d</abbr></span><div role="button">Confirm</div></div>
  </div></div>`;

  it('reads one record per notification, about its first account, with no age, mentions split out or badge text', () => {
    document.body.innerHTML = live;
    expect(notificationRows(findPanels(document.body)[0]!).map((r) => [r.username, r.text])).toEqual([
      ['chryybb', 'chryybb, sahil.m and 29 others liked your comment: @doomscrolll.app no'],
      ['aamani_ism', 'aamani_ism replied to your comment on aamani_ism ’s post: @sivanii_09 thank you'],
      ['khushi', 'khushi requested to follow you.'],
    ]);
  });
});

describe('Notification text (review fix, 2026-12-09)', () => {
  it('keeps a notification’s own words, without its buttons or age, so it is stored once as the button changes', async () => {
    const panel = (button: string) => `<div data-test="panel"><div><span>Notifications</span></div><div>
      <div><a href="/sam/"><img alt="" src="data:,"></a><span><a href="/sam/">sam</a> started following you. <time>2d</time></span><button>${button}</button></div></div></div>`;
    document.body.innerHTML = panel('Follow');
    const [first] = notificationRows(findPanels(document.body)[0]!);
    expect(first!.text).toBe('sam started following you.');
    document.body.innerHTML = panel('Following');
    const [second] = notificationRows(findPanels(document.body)[0]!);
    expect(second!.text).toBe(first!.text);
    expect(await addNotifications('me', [first!])).toBe(1);
    expect(await addNotifications('me', [second!])).toBe(0);
  });
});
