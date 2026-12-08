import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { browser } from 'wxt/browser';
import { FeatureHost } from '../src/core/feature-host';
import { getLiveScopeCount } from '../src/core/scope';
import { resolveValues } from '../src/core/settings/resolve';
import type { ExtensionState } from '../src/core/settings/types';
import { DOWNLOAD_START, DOWNLOAD_UPDATE, type DownloadStart } from '../src/core/downloads/protocol';
import { ALL_SETTINGS, DOWNLOADS, FEATURES, PROFILE_TOOLS } from '../src/features/catalog';
import { allInfoText, FULL_COUNT_ATTR, MENU_CONTROL, profileFromPath } from '../src/features/profile-tools';
import { loadVisits, withVisit, REPEAT_WINDOW_MS, VISITS_LIMIT } from '../src/features/profile-tools/visits';
import { parseProfileInfo } from '../src/instagram/media-api';
import { FEATURE_MODULES } from '../src/features/runtime';
import { feedPage, profileInfoJson, profilePage } from './fixtures/instagram';

const BUTTON = `[data-instahost-control="${MENU_CONTROL}"]`;
let host: FeatureHost;
let baselineScopes: number;
let sent: unknown[];
let fetchMock: ReturnType<typeof vi.fn>;
let copied: string[];
const realFetch = globalThis.fetch;

const state = (overrides: Record<string, boolean> = {}, account: string | null = 'alice', killSwitch = false): ExtensionState => ({
  killSwitch,
  profileId: 'default',
  account,
  values: resolveValues({ [DOWNLOADS.naming]: 0, ...overrides } as never, ALL_SETTINGS),
});
const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
  host.dom.flushNow();
};
const menuRoot = () => document.querySelector('[data-instahost="profile-menu"]')!.shadowRoot!;
const menuItems = () => Array.from(menuRoot().querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
const item = (label: string) => menuItems().find((b) => b.textContent!.startsWith(label))!;

beforeEach(() => {
  fakeBrowser.reset();
  history.pushState(null, '', '/someone/');
  document.body.innerHTML = profilePage('someone');
  sent = [];
  copied = [];
  vi.spyOn(browser.runtime, 'sendMessage').mockImplementation(async (message: unknown) => {
    sent.push(message);
    return undefined;
  });
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: vi.fn(async (text: string) => void copied.push(text)) },
  });
  fetchMock = vi.fn(async () => new Response(JSON.stringify(profileInfoJson('someone')), { status: 200 }));
  globalThis.fetch = fetchMock as never;
  baselineScopes = getLiveScopeCount();
  host = new FeatureHost(FEATURE_MODULES.filter((m) => m.id === PROFILE_TOOLS.id), FEATURES, { doc: document, win: window }, { domDelayMs: 0 });
});

afterEach(() => {
  host.stopAll();
  globalThis.fetch = realFetch;
  vi.restoreAllMocks();
  history.pushState(null, '', '/');
});

describe('profile paths', () => {
  it('recognizes profile pages and their tabs, never Instagram pages or posts', () => {
    expect(profileFromPath('/Someone/')).toBe('someone');
    expect(profileFromPath('/someone/reels/')).toBe('someone');
    expect(profileFromPath('/someone/tagged/')).toBe('someone');
    expect(profileFromPath('/explore/')).toBeNull();
    expect(profileFromPath('/someone/p/ABC/')).toBeNull();
    expect(profileFromPath('/someone/followers/')).toBeNull();
    expect(profileFromPath('/')).toBeNull();
  });

  it('builds the copy-all text from the profile answer', () => {
    const info = parseProfileInfo(profileInfoJson('someone'))!;
    expect(allInfoText(info)).toBe(
      'Some One (@someone)\nhttps://www.instagram.com/someone/\nLine one\nLine two\n1,042 posts · 12,534 followers · 321 following',
    );
  });
});

describe('Exact counts', () => {
  it('shows the exact number from the title, without touching Instagram’s text', () => {
    host.apply(state());
    const followers = document.querySelector('[data-test="followers-count"]')!;
    expect(followers.hasAttribute(FULL_COUNT_ATTR)).toBe(true);
    expect(followers.textContent).toBe('12.5K');
    const css = document.head.querySelector(`style[data-instahost="${PROFILE_TOOLS.id}"]`)!.textContent!;
    expect(css).toContain(`[${FULL_COUNT_ATTR}]::before { content: attr(title)`);
    // Already exact: left alone.
    expect(document.querySelector('[data-test="posts-count"]')!.hasAttribute(FULL_COUNT_ATTR)).toBe(false);
    expect(document.querySelector('[data-test="following-count"]')!.hasAttribute(FULL_COUNT_ATTR)).toBe(false);
  });

  it('does nothing outside profile pages and undoes itself when turned off', () => {
    host.apply(state({ [PROFILE_TOOLS.fullCounts]: false }));
    expect(document.querySelectorAll(`[${FULL_COUNT_ATTR}]`)).toHaveLength(0);
    host.apply(state());
    expect(document.querySelectorAll(`[${FULL_COUNT_ATTR}]`)).toHaveLength(1);
    host.apply(state({ [PROFILE_TOOLS.enabled]: false }));
    expect(document.querySelectorAll(`[${FULL_COUNT_ATTR}]`)).toHaveLength(0);
    host.stopAll();
    history.pushState(null, '', '/');
    document.body.innerHTML = feedPage();
    host.apply(state());
    expect(document.querySelectorAll(`${BUTTON}, [${FULL_COUNT_ATTR}]`)).toHaveLength(0);
  });
});

describe('Profile menu', () => {
  it('puts one named menu button right after the username, outside the link around it', () => {
    host.apply(state());
    const button = document.querySelector<HTMLButtonElement>(BUTTON)!;
    expect(button.getAttribute('aria-label')).toBe('Profile tools');
    expect(button.getAttribute('aria-haspopup')).toBe('menu');
    expect(button.previousElementSibling?.querySelector('[data-test="username"]')).not.toBeNull();
    expect(button.closest('a')).toBeNull();
    host.apply(state());
    expect(document.querySelectorAll(BUTTON)).toHaveLength(1);
  });

  it('opens a keyboard menu, loads the profile once, and copies each value', async () => {
    host.apply(state());
    const button = document.querySelector<HTMLButtonElement>(BUTTON)!;
    button.click();
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(menuRoot().activeElement).toBe(menuItems()[0]);
    expect(item('Copy name').getAttribute('aria-disabled')).toBe('true');
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(item('Copy name').getAttribute('aria-disabled')).toBeNull();
    expect(item('Copy name').textContent).toContain('Some One');

    item('Copy username').click();
    item('Copy profile link').click();
    item('Copy name').click();
    item('Copy bio').click();
    await flush();
    expect(copied).toEqual(['someone', 'https://www.instagram.com/someone/', 'Some One', 'Line one\nLine two']);
    expect(menuRoot().querySelector('[role="status"]')!.textContent).toBe('Bio copied');

    // Arrow keys move, Escape closes and returns focus.
    menuItems()[0]!.focus();
    menuItems()[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(menuRoot().activeElement).toBe(menuItems()[1]);
    menuItems()[1]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(button);

    // Opening again uses the cached answer.
    button.click();
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('shows the full-size profile picture in a viewer, and returns focus to the menu button on close', async () => {
    host.apply(state());
    const button = document.querySelector<HTMLButtonElement>(BUTTON)!;
    button.click();
    await flush();
    item('View profile picture').click();
    const viewer = document.documentElement.querySelector<HTMLElement>('[data-instahost="image-viewer"]')!;
    expect(viewer.hidden).toBe(false);
    const root = viewer.shadowRoot!;
    expect(root.querySelector('img')!.getAttribute('src')).toBe('https://scontent.cdninstagram.com/v/hd.jpg');
    expect(root.querySelector('[role="dialog"]')!.getAttribute('aria-modal')).toBe('true');
    expect(root.querySelector('h2')!.textContent).toBe("@someone's profile picture");
    root.querySelector<HTMLElement>('[role="dialog"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(viewer.hidden).toBe(true);
    expect(document.activeElement).toBe(button);
    host.apply(state({ [PROFILE_TOOLS.enabled]: false }));
    expect(document.documentElement.querySelector('[data-instahost="image-viewer"]')).toBeNull();
  });

  it('downloads the full-size profile picture through the download manager', async () => {
    host.apply(state());
    document.querySelector<HTMLButtonElement>(BUTTON)!.click();
    await flush();
    item('Download profile picture').click();
    const start = sent.find((m) => (m as DownloadStart).type === DOWNLOAD_START) as DownloadStart;
    expect(start.files).toEqual([{ url: 'https://scontent.cdninstagram.com/v/hd.jpg', filename: 'InstaHost/someone_profile_picture.jpg' }]);
    await fakeBrowser.runtime.onMessage.trigger(
      { type: DOWNLOAD_UPDATE, jobId: start.jobId, state: 'complete', total: 1, done: 1, failed: 0 },
      {},
      () => undefined,
    );
    expect(menuRoot().querySelector('[role="status"]')!.textContent).toBe('Profile picture saved');
  });

  it('keeps name, bio and picture unavailable when Instagram does not answer', async () => {
    fetchMock.mockImplementation(async () => new Response('', { status: 429 }));
    host.apply(state());
    document.querySelector<HTMLButtonElement>(BUTTON)!.click();
    await flush();
    expect(item('Copy name').getAttribute('aria-disabled')).toBe('true');
    expect(item('Copy name').textContent).toContain('Not available');
    item('Copy username').click();
    await flush();
    expect(copied).toEqual(['someone']);
  });

  it('removes the button and closes the menu when turned off or paused', () => {
    host.apply(state());
    document.querySelector<HTMLButtonElement>(BUTTON)!.click();
    host.apply(state({}, 'alice', true));
    expect(document.querySelectorAll(`${BUTTON}, [data-instahost="profile-menu"]`)).toHaveLength(0);
    expect(getLiveScopeCount()).toBe(baselineScopes);
  });
});

describe('Bulk downloads', () => {
  const feedPage = (codes: string[], next: string | null) => ({
    items: codes.map((code) => ({ code, user: { username: 'someone' }, image_versions2: { candidates: [{ url: `https://scontent.cdninstagram.com/v/${code}.jpg`, width: 1, height: 1 }] } })),
    next_max_id: next,
    more_available: next !== null,
  });

  it('downloads highlight covers shown on the profile', async () => {
    document.querySelector('header')!.insertAdjacentHTML(
      'afterend',
      '<ul><li><a href="/stories/highlights/1/"><img src="https://scontent.cdninstagram.com/v/c1.jpg"></a></li><li><a href="/stories/highlights/2/"><img srcset="https://scontent.cdninstagram.com/v/c2s.jpg 150w, https://scontent.cdninstagram.com/v/c2.jpg 320w"></a></li></ul>',
    );
    host.apply(state());
    document.querySelector<HTMLButtonElement>(BUTTON)!.click();
    expect(item('Download highlight covers').textContent).toContain('2');
    item('Download highlight covers').click();
    const start = sent.find((m) => (m as DownloadStart).type === DOWNLOAD_START) as DownloadStart;
    expect(start.files).toEqual([
      { url: 'https://scontent.cdninstagram.com/v/c1.jpg', filename: 'InstaHost/someone_highlight_cover_1.jpg' },
      { url: 'https://scontent.cdninstagram.com/v/c2.jpg', filename: 'InstaHost/someone_highlight_cover_2.jpg' },
    ]);
  });

  it('reads the last posts page by page and queues one download job per post', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      fetchMock.mockImplementation(async (url: string) => {
        if (url.includes('web_profile_info')) {
          const body = profileInfoJson('someone') as { data: { user: Record<string, unknown> } };
          body.data.user.id = '777';
          return new Response(JSON.stringify(body), { status: 200 });
        }
        const page = url.includes('max_id=A') ? feedPage(['P13', 'P14'], null) : feedPage(Array.from({ length: 12 }, (_, i) => `P${i + 1}`), 'A');
        return new Response(JSON.stringify(page), { status: 200 });
      });
      host.apply(state());
      document.querySelector<HTMLButtonElement>(BUTTON)!.click();
      for (let i = 0; i < 10; i++) await vi.advanceTimersByTimeAsync(0);
      item('Download the last 50 posts').click();
      await vi.advanceTimersByTimeAsync(10_000);
      for (let i = 0; i < 10; i++) await vi.advanceTimersByTimeAsync(0);
      const jobs = sent.filter((m) => (m as DownloadStart).type === DOWNLOAD_START) as DownloadStart[];
      expect(jobs).toHaveLength(14);
      expect(jobs[0]!.files).toEqual([{ url: 'https://scontent.cdninstagram.com/v/P1.jpg', filename: 'InstaHost/someone_P1.jpg' }]);
      const feedCalls = fetchMock.mock.calls.map((c) => c[0] as string).filter((u) => u.includes('/feed/user/777/'));
      expect(feedCalls).toEqual(['/api/v1/feed/user/777/?count=12', '/api/v1/feed/user/777/?count=12&max_id=A']);
      for (const job of jobs) {
        await fakeBrowser.runtime.onMessage.trigger({ type: DOWNLOAD_UPDATE, jobId: job.jobId, state: 'complete', total: 1, done: 1, failed: 0 }, {}, () => undefined);
      }
      expect(menuRoot().querySelector('[role="status"]')!.textContent).toBe('14 posts saved');
    } finally {
      vi.useRealTimers();
    }
  });

  it('reads tagged posts from the tags feed, named after each post’s own owner', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      fetchMock.mockImplementation(async (url: string) => {
        if (url.includes('web_profile_info')) {
          const body = profileInfoJson('someone') as { data: { user: Record<string, unknown> } };
          body.data.user.id = '777';
          return new Response(JSON.stringify(body), { status: 200 });
        }
        return new Response(JSON.stringify({ items: [{ code: 'T1', user: { username: 'tagger' }, image_versions2: { candidates: [{ url: 'https://scontent.cdninstagram.com/v/T1.jpg', width: 1, height: 1 }] } }], more_available: false }), { status: 200 });
      });
      host.apply(state());
      document.querySelector<HTMLButtonElement>(BUTTON)!.click();
      for (let i = 0; i < 10; i++) await vi.advanceTimersByTimeAsync(0);
      item('Download the last 50 tagged posts').click();
      for (let i = 0; i < 10; i++) await vi.advanceTimersByTimeAsync(0);
      expect(fetchMock.mock.calls.map((c) => c[0] as string).some((u) => u.startsWith('/api/v1/usertags/777/feed/'))).toBe(true);
      const job = sent.find((m) => (m as DownloadStart).type === DOWNLOAD_START) as DownloadStart;
      expect(job.files[0]!.filename).toBe('InstaHost/tagger_T1.jpg');
    } finally {
      vi.useRealTimers();
    }
  });

  it('can be left out of the menu', () => {
    host.apply(state({ [PROFILE_TOOLS.bulk]: false }));
    document.querySelector<HTMLButtonElement>(BUTTON)!.click();
    expect(menuItems().some((b) => b.textContent!.startsWith('Download the last'))).toBe(false);
  });
});

describe('Numbers on the post grid', () => {
  const feedJson = (items: Array<Record<string, unknown>>, next: string | null) => ({ items, next_max_id: next, more_available: next !== null });

  it('is off by default', async () => {
    host.apply(state());
    await flush();
    expect(document.querySelector('[data-instahost-control="grid-stat"]')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('labels grid posts with likes or plays, comments and date, and respects hidden counts', async () => {
    document.querySelector('.grid')!.innerHTML =
      '<a href="/p/G1/"><img alt=""></a><a href="/someone/reel/R1/"><img alt=""></a><a href="/p/G2/"><img alt=""></a>';
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes('web_profile_info')) {
        const body = profileInfoJson('someone') as { data: { user: Record<string, unknown> } };
        body.data.user.id = '777';
        return new Response(JSON.stringify(body), { status: 200 });
      }
      return new Response(
        JSON.stringify(
          feedJson(
            [
              { code: 'G1', like_count: 1234, comment_count: 5, taken_at: 1700000000, image_versions2: { candidates: [{ url: 'https://scontent.cdninstagram.com/a.jpg', width: 1, height: 1 }] } },
              { code: 'R1', like_count: 10, play_count: 98765, comment_count: 2, taken_at: 1700000000, image_versions2: { candidates: [{ url: 'https://scontent.cdninstagram.com/b.jpg', width: 1, height: 1 }] } },
              { code: 'G2', like_count: 999, like_and_view_counts_disabled: true, comment_count: 1, taken_at: 1700000000, image_versions2: { candidates: [{ url: 'https://scontent.cdninstagram.com/c.jpg', width: 1, height: 1 }] } },
            ],
            null,
          ),
        ),
        { status: 200 },
      );
    });
    host.apply(state({ [PROFILE_TOOLS.gridStats]: true }));
    await flush();
    await flush();
    const stat = (href: string) => document.querySelector(`.grid a[href="${href}"] [data-instahost-control="grid-stat"]`);
    expect(stat('/p/G1/')!.textContent).toContain('♥ 1.2K');
    // The date is shown in local time, so the day depends on the time zone.
    expect(stat('/p/G1/')!.querySelector('.ih-sr-only')!.textContent).toMatch(/^, 1,234 likes, 5 comments, posted Nov 1[45], 2023$/);
    expect(stat('/someone/reel/R1/')!.textContent).toContain('▶ 98.8K');
    expect(stat('/p/G2/')!.textContent).not.toContain('999');
    expect(stat('/p/G2/')!.textContent).toContain('💬 1');
    // One page covered the grid: no further requests.
    const feedCalls = fetchMock.mock.calls.filter((c) => (c[0] as string).includes('/feed/user/'));
    expect(feedCalls).toHaveLength(1);
    host.apply(state({ [PROFILE_TOOLS.gridStats]: false }));
    expect(document.querySelector('[data-instahost-control="grid-stat"]')).toBeNull();
    expect(document.querySelector('[data-instahost-grid]')).toBeNull();
  });
});

describe('Follows you', () => {
  it('is off by default and asks nothing', async () => {
    host.apply(state());
    await flush();
    expect(document.querySelector('[data-instahost-control="follows-you"]')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('labels a profile that follows you, once per profile, never your own', async () => {
    fetchMock.mockImplementation(async () => {
      const body = profileInfoJson('someone') as { data: { user: Record<string, unknown> } };
      body.data.user.follows_viewer = true;
      return new Response(JSON.stringify(body), { status: 200 });
    });
    host.apply(state({ [PROFILE_TOOLS.followsYou]: true }));
    await flush();
    const badge = document.querySelector('[data-instahost-control="follows-you"]')!;
    expect(badge.textContent).toBe('Follows you');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    host.dom.flushNow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // The menu reuses the same answer.
    document.querySelector<HTMLButtonElement>(BUTTON)!.click();
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    host.stopAll();
    expect(document.querySelector('[data-instahost-control="follows-you"]')).toBeNull();
    history.pushState(null, '', '/alice/');
    document.body.innerHTML = profilePage('alice');
    fetchMock.mockClear();
    host.apply(state({ [PROFILE_TOOLS.followsYou]: true }));
    await flush();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('Visit history', () => {
  it('is off by default', async () => {
    host.apply(state());
    await flush();
    expect(await loadVisits('alice')).toEqual([]);
  });

  it('counts profile visits for the signed-in account only, never its own profile', async () => {
    host.apply(state({ [PROFILE_TOOLS.visitHistory]: true }));
    await flush();
    expect((await loadVisits('alice')).map((v) => [v.username, v.count])).toEqual([['someone', 1]]);
    expect(await loadVisits('bob')).toEqual([]);

    history.pushState(null, '', '/alice/');
    host.nav.check();
    await flush();
    expect((await loadVisits('alice')).map((v) => v.username)).toEqual(['someone']);
  });

  it('stores nothing without a confirmed account', async () => {
    host.apply(state({ [PROFILE_TOOLS.visitHistory]: true }, null));
    await flush();
    const all = await fakeBrowser.storage.local.get(null);
    expect(Object.keys(all).some((k) => k.endsWith(':profileVisits'))).toBe(false);
  });

  it('counts each visit once, keeps the newest first and stays bounded', () => {
    let visits = withVisit([], 'a', 0);
    visits = withVisit(visits, 'a', 10); // a restart moments later
    expect(visits[0]!.count).toBe(1);
    visits = withVisit(visits, 'b', 20);
    visits = withVisit(visits, 'a', REPEAT_WINDOW_MS + 20);
    expect(visits.map((v) => [v.username, v.count])).toEqual([['a', 2], ['b', 1]]);
    for (let i = 0; i < VISITS_LIMIT + 3; i++) visits = withVisit(visits, `u${i}`, i);
    expect(visits).toHaveLength(VISITS_LIMIT);
  });
});
