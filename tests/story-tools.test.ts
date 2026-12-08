import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { browser } from 'wxt/browser';
import { FeatureHost } from '../src/core/feature-host';
import { getLiveScopeCount } from '../src/core/scope';
import { resolveValues } from '../src/core/settings/resolve';
import type { ExtensionState } from '../src/core/settings/types';
import { DOWNLOAD_START, DOWNLOAD_UPDATE, type DownloadStart } from '../src/core/downloads/protocol';
import { ALL_SETTINGS, FEATURES, STORY_TOOLS } from '../src/features/catalog';
import { CONTROL_NAME, largestFromSrcset, storyFromPath, storyLink } from '../src/features/story-tools';
import { FEATURE_MODULES } from '../src/features/runtime';
import { feedPage, mediaInfoJson, storyViewerPage } from './fixtures/instagram';

const BUTTON = `[data-instahost-control="${CONTROL_NAME}"]`;
let host: FeatureHost;
let baselineScopes: number;
let sent: unknown[];
let copied: string[];
let fetchMock: ReturnType<typeof vi.fn>;
const realFetch = globalThis.fetch;
const state = (overrides: Record<string, boolean> = {}, killSwitch = false): ExtensionState => ({
  killSwitch,
  profileId: 'default',
  account: 'alice',
  values: resolveValues(overrides, ALL_SETTINGS),
});
const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};
const menuRoot = () => document.querySelector('[data-instahost="story-menu"]')!.shadowRoot!;
const item = (label: string) => Array.from(menuRoot().querySelectorAll<HTMLButtonElement>('[role="menuitem"]')).find((b) => b.textContent === label);
const status = () => menuRoot().querySelector('[role="status"]')!.textContent;
const starts = () => sent.filter((m): m is DownloadStart => (m as DownloadStart).type === DOWNLOAD_START);

beforeEach(() => {
  fakeBrowser.reset();
  history.pushState(null, '', '/stories/someone/3141592653589793238/');
  document.body.innerHTML = storyViewerPage();
  sent = [];
  copied = [];
  vi.spyOn(browser.runtime, 'sendMessage').mockImplementation(async (message: unknown) => void sent.push(message));
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn(async (t: string) => void copied.push(t)) } });
  fetchMock = vi.fn(async () => new Response(JSON.stringify(mediaInfoJson('X', 'someone', { video: true })), { status: 200 }));
  globalThis.fetch = fetchMock as never;
  baselineScopes = getLiveScopeCount();
  host = new FeatureHost(FEATURE_MODULES.filter((m) => m.id === STORY_TOOLS.id), FEATURES, { doc: document, win: window }, { domDelayMs: 0 });
});

afterEach(() => {
  host.stopAll();
  globalThis.fetch = realFetch;
  vi.restoreAllMocks();
  history.pushState(null, '', '/');
});

describe('story paths', () => {
  it('reads stories, highlights and bare story pages', () => {
    expect(storyFromPath('/stories/Someone/123/')).toEqual({ kind: 'story', username: 'someone', pk: '123' });
    expect(storyFromPath('/stories/highlights/987/')).toEqual({ kind: 'highlight', id: '987' });
    expect(storyFromPath('/stories/someone/')).toEqual({ kind: 'user', username: 'someone' });
    expect(storyFromPath('/someone/')).toBeNull();
    expect(storyFromPath('/stories/highlights/x/')).toBeNull();
    expect(storyLink({ kind: 'story', username: 'someone', pk: '123' })).toBe('https://www.instagram.com/stories/someone/123/');
    expect(storyLink({ kind: 'user', username: 'someone' })).toBeNull();
  });

  it('picks the largest srcset candidate', () => {
    expect(largestFromSrcset('https://a/s.jpg 320w, https://a/l.jpg 1080w, https://a/m.jpg 640w')).toBe('https://a/l.jpg');
  });
});

describe('Story tools', () => {
  it('shows one named button only on story pages', () => {
    host.apply(state());
    const button = document.querySelector(BUTTON)!;
    expect(button.getAttribute('aria-label')).toBe('Story tools');
    history.pushState(null, '', '/');
    host.nav.check();
    expect(document.querySelector(BUTTON)).toBeNull();
    history.pushState(null, '', '/stories/someone/1/');
    host.nav.check();
    expect(document.querySelectorAll(BUTTON)).toHaveLength(1);
  });

  it('copies the clean story link', async () => {
    host.apply(state());
    document.querySelector<HTMLButtonElement>(BUTTON)!.click();
    item('Copy story link')!.click();
    await flush();
    expect(copied).toEqual(['https://www.instagram.com/stories/someone/3141592653589793238/']);
    expect(status()).toBe('Story link copied');
  });

  it('downloads the story by the id in its address and reports the result', async () => {
    host.apply(state());
    document.querySelector<HTMLButtonElement>(BUTTON)!.click();
    item('Download story')!.click();
    await flush();
    expect(fetchMock.mock.calls[0]![0]).toBe('/api/v1/media/3141592653589793238/info/');
    expect(starts()[0]!.files).toEqual([
      { url: 'https://scontent.cdninstagram.com/o1/v/clip.mp4?efg=1', filename: 'InstaHost/someone_story_3141592653589793238.mp4' },
    ]);
    await fakeBrowser.runtime.onMessage.trigger({ type: DOWNLOAD_UPDATE, jobId: starts()[0]!.jobId, state: 'complete', total: 1, done: 1, failed: 0 }, {}, () => undefined);
    expect(status()).toBe('Story saved');
  });

  it('saves the photo shown in a highlight, from the page', async () => {
    history.pushState(null, '', '/stories/highlights/987/');
    document.body.innerHTML = `<div id="ig-root"><section role="dialog"><img alt="" srcset="https://scontent.cdninstagram.com/v/h-s.jpg 320w, https://scontent.cdninstagram.com/v/h-l.jpg 1080w"></section></div>`;
    host.apply(state());
    document.querySelector<HTMLButtonElement>(BUTTON)!.click();
    expect(item('Copy story link')!.getAttribute('aria-disabled')).toBeNull();
    item('Download story')!.click();
    await flush();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(starts()[0]!.files[0]!.url).toBe('https://scontent.cdninstagram.com/v/h-l.jpg');
    expect(starts()[0]!.files[0]!.filename).toMatch(/^InstaHost\/highlight_987_story_\d+\.jpg$/);
  });

  it('explains when a highlight video cannot be saved (streamed as blob:)', async () => {
    history.pushState(null, '', '/stories/highlights/987/');
    document.body.innerHTML = `<div id="ig-root"><section role="dialog"><video src="blob:https://www.instagram.com/abc"></video></section></div>`;
    host.apply(state());
    document.querySelector<HTMLButtonElement>(BUTTON)!.click();
    item('Download story')!.click();
    await flush();
    expect(starts()).toHaveLength(0);
    expect(status()).toBe("This story can't be downloaded here");
  });

  it('keeps pointer and key events away from the story viewer', () => {
    host.apply(state());
    const viewer = vi.fn();
    document.body.addEventListener('pointerdown', viewer);
    document.body.addEventListener('keydown', viewer);
    const button = document.querySelector<HTMLButtonElement>(BUTTON)!;
    button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    button.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(viewer).not.toHaveBeenCalled();
  });

  it('lists the accounts mentioned in the story and opens one', async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify(mediaInfoJson('X', 'someone', { mentions: ['Friend.One', 'friend.one', 'pal'] })), { status: 200 }));
    host.apply(state());
    document.querySelector<HTMLButtonElement>(BUTTON)!.click();
    await flush();
    expect(item('Open @friend.onementioned')).toBeDefined();
    expect(item('Open @palmentioned')).toBeDefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // Download reuses the same cached answer.
    item('Download story')!.click();
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('can hold a video story just before its end, once per story item', () => {
    host.apply(state({ [STORY_TOOLS.holdAtEnd]: true }));
    const video = document.querySelector('video')!;
    let time = 0;
    Object.defineProperty(video, 'duration', { configurable: true, get: () => 10 });
    Object.defineProperty(video, 'currentTime', { configurable: true, get: () => time });
    const pause = vi.spyOn(video, 'pause');
    time = 5;
    video.dispatchEvent(new Event('timeupdate'));
    expect(pause).not.toHaveBeenCalled();
    time = 9.8;
    video.dispatchEvent(new Event('timeupdate'));
    video.dispatchEvent(new Event('timeupdate'));
    expect(pause).toHaveBeenCalledTimes(1);
    time = 0.1; // the element now plays the next item
    video.dispatchEvent(new Event('timeupdate'));
    time = 9.9;
    video.dispatchEvent(new Event('timeupdate'));
    expect(pause).toHaveBeenCalledTimes(2);
  });

  it('offers only the chosen actions and cleans up', () => {
    host.apply(state({ [STORY_TOOLS.download]: false }));
    document.querySelector<HTMLButtonElement>(BUTTON)!.click();
    expect(item('Download story')).toBeUndefined();
    host.apply(state({}, true));
    expect(document.querySelectorAll(`${BUTTON}, [data-instahost="story-menu"]`)).toHaveLength(0);
    expect(getLiveScopeCount()).toBe(baselineScopes);
    host.stopAll();
    history.pushState(null, '', '/');
    document.body.innerHTML = feedPage();
  });
});
