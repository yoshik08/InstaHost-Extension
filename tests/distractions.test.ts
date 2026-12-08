/**
 * Fewer distractions on synthetic pages: each option on its own, later and
 * recycled content, navigation, and full restoration when turned off, by the
 * kill switch, or alongside Clean feed.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FeatureHost } from '../src/core/feature-host';
import { getLiveScopeCount } from '../src/core/scope';
import { resolveValues } from '../src/core/settings/resolve';
import type { ExtensionState } from '../src/core/settings/types';
import { ALL_SETTINGS, CLEAN_FEED, DISTRACTIONS, FEATURES } from '../src/features/catalog';
import { HIDDEN_ATTR } from '../src/features/clean-feed';
import { EXPLORE_NOTE, QUIET_ATTR, isCountText } from '../src/features/distractions';
import { FEATURE_MODULES } from '../src/features/runtime';
import {
  explorePage,
  feedPage,
  feedPost,
  postWithCounts,
  profileHighlights,
  reelItem,
  reelsPage,
  sponsoredPost,
  storiesTray,
  videoPost,
} from './fixtures/instagram';

let host: FeatureHost;
let baselineScopes: number;
const everything = {
  [DISTRACTIONS.enabled]: true,
  [DISTRACTIONS.storiesTray]: true,
  [DISTRACTIONS.exploreGrid]: true,
};
const state = (overrides: Record<string, boolean> = {}, killSwitch = false): ExtensionState => ({
  killSwitch,
  profileId: 'default',
  account: 'fixture.user',
  values: resolveValues({ ...everything, ...overrides }, ALL_SETTINGS),
});
const q = (selector: string) => document.querySelector(selector)!;
const quiet = (selector: string) => q(selector).getAttribute(QUIET_ATTR);
const note = () => document.querySelector(`[data-instahost-control="${EXPLORE_NOTE}"]`);
const settle = async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  host.dom.flushNow();
};
const makeHost = (ids: readonly string[] = [DISTRACTIONS.id]) =>
  new FeatureHost(
    FEATURE_MODULES.filter((m) => ids.includes(m.id)),
    FEATURES,
    { doc: document, win: window },
    { domDelayMs: 0 },
  );

beforeEach(() => {
  history.pushState(null, '', '/');
  document.body.innerHTML = feedPage(storiesTray(), postWithCounts('CNT1'), postWithCounts('CNT2', true), feedPost('PLAIN'));
  baselineScopes = getLiveScopeCount();
  host = makeHost();
});

afterEach(() => {
  host.stopAll();
  history.pushState(null, '', '/');
});

describe('count recognition', () => {
  it('accepts Instagram count texts and rejects other short texts', () => {
    for (const text of ['1,204', '88', '12.5K', '3M', '1,234 likes', '1 like', '1,024 views', '2 comments']) {
      expect(isCountText(text), text).toBe(true);
    }
    for (const text of ['6d', 'Follow', 'Liked by friend', '', 'K', 'Original audio', '12 hours ago']) {
      expect(isCountText(text), text).toBe(false);
    }
  });
});

describe('Fewer distractions', () => {
  it('is off by default; turned on, it hides counts and leaves the stories tray and Explore unless chosen', () => {
    host.apply({ ...state(), values: resolveValues({}, ALL_SETTINGS) });
    expect(document.querySelectorAll(`[${QUIET_ATTR}]`)).toHaveLength(0);
    host.apply({ ...state(), values: resolveValues({ [DISTRACTIONS.enabled]: true }, ALL_SETTINGS) });
    expect(quiet('[data-test="like-count-CNT1"]')).toBe('count');
    expect(quiet('[data-stories], [data-test="stories"]')).toBeNull();
  });

  it('hides like counts, the likes line and "Liked by", but not a number in a caption or the post itself', () => {
    host.apply(state());
    expect(quiet('[data-test="like-count-CNT1"]')).toBe('count');
    expect(quiet('[data-test="likes-CNT1"]')).toBe('count');
    expect(quiet('[data-test="likes-CNT2"]')).toBe('count');
    expect(quiet('[data-test="caption-year-CNT1"]')).toBeNull();
    expect(quiet('[data-test="post-CNT1"]')).toBeNull();
    expect(quiet('[data-test="post-PLAIN"]')).toBeNull();
    expect(document.head.querySelector(`style[data-instahost="${DISTRACTIONS.id}"]`)?.textContent).toContain(QUIET_ATTR);
  });

  it('hides the counts in the reels action column and in posts that load later', async () => {
    document.body.innerHTML = reelsPage(reelItem('R1'));
    host.apply(state());
    const column = q('[data-test="column-R1"]');
    const counts = Array.from(column.querySelectorAll('span')).filter((s) => s.textContent === '1,204' || s.textContent === '88');
    expect(counts).toHaveLength(2);
    expect(counts.every((s) => s.getAttribute(QUIET_ATTR) === 'count')).toBe(true);
    expect(column.querySelector('[role="button"]')?.hasAttribute(QUIET_ATTR)).toBe(false);
    q('.scroller').insertAdjacentHTML('beforeend', reelItem('R2'));
    await settle();
    expect(q('[data-test="column-R2"] span').getAttribute(QUIET_ATTR)).toBe('count');
  });

  it('hides the stories tray on Home only, leaving profile highlights alone', async () => {
    host.apply(state());
    expect(quiet('[data-test="stories"]')).toBe('stories-tray');
    expect(quiet('.feed')).toBeNull();
    history.pushState(null, '', '/someone/');
    document.body.innerHTML = feedPage(profileHighlights());
    await settle();
    expect(quiet('[data-test="highlights"]')).toBeNull();
  });

  it('finds a stories tray that appears after Home has loaded', async () => {
    document.body.innerHTML = feedPage(feedPost('ONE'));
    host.apply(state());
    q('.feed').insertAdjacentHTML('afterbegin', storiesTray());
    await settle();
    expect(quiet('[data-test="stories"]')).toBe('stories-tray');
  });

  it('replaces the Explore grid with a note whose button shows it until the next visit', () => {
    history.pushState(null, '', '/explore/');
    document.body.innerHTML = explorePage();
    host.apply(state());
    expect(quiet('[data-test="explore-grid"]')).toBe('explore');
    const shown = note();
    expect(shown?.parentElement?.matches('main')).toBe(true);
    expect(shown?.getAttribute('aria-labelledby')).toBeTruthy();
    const button = shown!.querySelector('button')!;
    expect(button.textContent).toBe('Show Explore this time');
    button.click();
    expect(note()).toBeNull();
    expect(quiet('[data-test="explore-grid"]')).toBeNull();
    expect(document.activeElement?.getAttribute('href')).toBe('/p/EXP1/');

    history.pushState(null, '', '/');
    host.nav.check();
    history.pushState(null, '', '/explore/');
    host.nav.check();
    expect(quiet('[data-test="explore-grid"]')).toBe('explore');
    expect(note()).not.toBeNull();
  });

  it('leaves Explore search and hashtag pages alone', () => {
    for (const path of ['/explore/search/', '/explore/tags/cats/']) {
      history.pushState(null, '', path);
      document.body.innerHTML = explorePage();
      host.apply(state());
      expect(quiet('[data-test="explore-grid"]'), path).toBeNull();
      expect(note(), path).toBeNull();
      host.stopAll();
    }
  });

  it('pauses a feed video that starts by itself, but lets it play after a click in its post', () => {
    document.body.innerHTML = feedPage(videoPost('VID1'));
    host.apply(state());
    const video = q('[data-test="video-VID1"]') as HTMLVideoElement;
    const pause = vi.spyOn(video, 'pause');
    video.dispatchEvent(new Event('play'));
    expect(pause).toHaveBeenCalledTimes(1);

    q('[data-test="post-VID1"] .media').dispatchEvent(new Event('pointerdown', { bubbles: true }));
    video.dispatchEvent(new Event('play'));
    expect(pause).toHaveBeenCalledTimes(1);
    // Instagram restarts it after scrolling back: still the user's choice.
    video.dispatchEvent(new Event('play'));
    expect(pause).toHaveBeenCalledTimes(1);
    // Recycled for another post: asks again.
    video.dispatchEvent(new Event('loadstart'));
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 10_000);
    video.dispatchEvent(new Event('play'));
    expect(pause).toHaveBeenCalledTimes(2);
  });

  it('does not touch reels, a click elsewhere on the page, or videos when its option is off', () => {
    document.body.innerHTML = feedPage(videoPost('VID2'), videoPost('VID3')) + reelsPage(reelItem('R3'));
    host.apply(state());
    const reel = q('[data-test="reel-R3"] video') as HTMLVideoElement;
    const reelPause = vi.spyOn(reel, 'pause');
    reel.dispatchEvent(new Event('play'));
    expect(reelPause).not.toHaveBeenCalled();

    const video = q('[data-test="video-VID2"]') as HTMLVideoElement;
    const pause = vi.spyOn(video, 'pause');
    q('[data-test="post-VID3"] .media').dispatchEvent(new Event('pointerdown', { bubbles: true }));
    video.dispatchEvent(new Event('play'));
    expect(pause).toHaveBeenCalledTimes(1);

    host.apply(state({ [DISTRACTIONS.autoplay]: false }));
    video.dispatchEvent(new Event('play'));
    expect(pause).toHaveBeenCalledTimes(1);
  });

  it('follows each option on its own', () => {
    host.apply(state({ [DISTRACTIONS.counts]: false }));
    expect(quiet('[data-test="like-count-CNT1"]')).toBeNull();
    expect(quiet('[data-test="stories"]')).toBe('stories-tray');
    host.apply(state({ [DISTRACTIONS.storiesTray]: false }));
    expect(quiet('[data-test="like-count-CNT1"]')).toBe('count');
    expect(quiet('[data-test="stories"]')).toBeNull();
  });

  it('PRD check 6 (fixture): turning it off brings everything back, releases its work, and so does the kill switch', () => {
    history.pushState(null, '', '/explore/');
    document.body.innerHTML = explorePage();
    host.apply(state());
    expect(note()).not.toBeNull();
    host.apply(state({ [DISTRACTIONS.enabled]: false }));
    expect(document.querySelectorAll(`[${QUIET_ATTR}]`)).toHaveLength(0);
    expect(note()).toBeNull();
    expect(document.head.querySelector(`style[data-instahost="${DISTRACTIONS.id}"]`)).toBeNull();
    expect(getLiveScopeCount()).toBe(baselineScopes);
    expect(host.dom.observing).toBe(false);
    expect(host.nav.active).toBe(false);

    host.apply(state());
    expect(note()).not.toBeNull();
    host.apply(state({}, true));
    expect(document.querySelectorAll(`[${QUIET_ATTR}]`)).toHaveLength(0);
    expect(note()).toBeNull();
    expect(host.dom.observing).toBe(false);
  });

  it('keeps its own hiding when Clean feed stops, and Clean feed keeps its own when this stops', () => {
    host.stopAll();
    document.body.innerHTML = feedPage(postWithCounts('BOTH'), sponsoredPost('AD9'));
    host = makeHost([DISTRACTIONS.id, CLEAN_FEED.id]);
    host.apply(state());
    expect(quiet('[data-test="like-count-BOTH"]')).toBe('count');
    expect(q('[data-test="post-AD9"]').getAttribute(HIDDEN_ATTR)).toBe('sponsored');
    host.apply(state({ [CLEAN_FEED.enabled]: false }));
    expect(quiet('[data-test="like-count-BOTH"]')).toBe('count');
    host.apply(state({ [DISTRACTIONS.enabled]: false }));
    expect(q('[data-test="post-AD9"]').getAttribute(HIDDEN_ATTR)).toBe('sponsored');
    expect(document.querySelectorAll(`[${QUIET_ATTR}]`)).toHaveLength(0);
  });
});

describe('Fewer distractions: Home feed and highlights', () => {
  let host2: FeatureHost;
  const on = (extra: Record<string, boolean>) => ({
    killSwitch: false,
    profileId: 'default',
    account: 'alice',
    values: resolveValues({ [DISTRACTIONS.enabled]: true, ...extra }, ALL_SETTINGS),
  });
  beforeEach(() => {
    host2 = new FeatureHost(FEATURE_MODULES.filter((m) => m.id === DISTRACTIONS.id), FEATURES, { doc: document, win: window }, { domDelayMs: 0 });
  });
  afterEach(() => {
    host2.stopAll();
    history.pushState(null, '', '/');
  });

  it('covers Home with a note when chosen, and shows the feed once on request', () => {
    history.pushState(null, '', '/');
    document.body.innerHTML = feedPage(feedPost('H1'));
    host2.apply(on({ [DISTRACTIONS.homeFeed]: true }));
    const note = document.querySelector(`[data-instahost-control="${EXPLORE_NOTE}"]`)!;
    expect(note.querySelector('h2')!.textContent).toBe('Your feed is hidden');
    expect(document.querySelector('[data-test="post-H1"]')!.closest(`[${QUIET_ATTR}]`)).not.toBeNull();
    note.querySelector('button')!.click();
    expect(document.querySelector(`[data-instahost-control="${EXPLORE_NOTE}"]`)).toBeNull();
    expect(document.querySelector(`[${QUIET_ATTR}]`)).toBeNull();
  });

  it('leaves Home alone by default', () => {
    history.pushState(null, '', '/');
    document.body.innerHTML = feedPage(feedPost('H1'));
    host2.apply(on({}));
    expect(document.querySelector(`[data-instahost-control="${EXPLORE_NOTE}"]`)).toBeNull();
  });

  it('hides the highlights row on profiles but never the post grid', () => {
    history.pushState(null, '', '/someone/');
    document.body.innerHTML = `<main><div class="profile">${profileHighlights()}<div class="grid" data-test="grid"><a href="/p/G1/">x</a></div></div></main>`;
    host2.apply(on({ [DISTRACTIONS.highlights]: true }));
    expect(document.querySelector('[data-test="highlights"] ul')!.getAttribute(QUIET_ATTR)).toBe('highlights');
    expect(document.querySelector('[data-test="grid"]')!.closest(`[${QUIET_ATTR}]`)).toBeNull();
    host2.apply(on({}));
    expect(document.querySelector(`[${QUIET_ATTR}]`)).toBeNull();
  });
});
