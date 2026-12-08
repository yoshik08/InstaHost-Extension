import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { FeatureHost } from '../src/core/feature-host';
import { getLiveScopeCount } from '../src/core/scope';
import { resolveValues } from '../src/core/settings/resolve';
import { listKey, loadList, matchWord, normalizeList, parseListText, saveList } from '../src/core/settings/lists';
import { createProfile, deleteProfile } from '../src/core/settings/store';
import type { ExtensionState } from '../src/core/settings/types';
import { ALL_SETTINGS, CONTENT_FILTERS, FEATURES } from '../src/features/catalog';
import { authorOf, FOLD_ATTR, likeCountOf, NOTE_NAME, parseCount, STORY_NOTE, storyOwnerFromPath, trayOwner } from '../src/features/content-filters';
import { FEATURE_MODULES } from '../src/features/runtime';
import { feedPage, feedPost, reelItem, reelsPage, storiesTray, storyViewerPage } from './fixtures/instagram';

const NOTE = `[data-instahost-control="${NOTE_NAME}"]`;
let host: FeatureHost;
let baselineScopes: number;
const state = (overrides: Record<string, boolean> = {}, profileId = 'default', killSwitch = false): ExtensionState => ({
  killSwitch,
  profileId,
  account: 'alice',
  values: resolveValues(overrides, ALL_SETTINGS),
});
const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
  host.dom.flushNow();
};
const post = (id: string) => document.querySelector(`[data-test="post-${id}"]`)!;
const folded = (id: string) => post(id).querySelector(`:scope > ${NOTE}`) !== null;
const captioned = (id: string, author: string, caption: string) =>
  feedPost(id).replace('<a href="/someone/">someone</a>', `<a href="/${author}/">${author}</a>`).replace('</section></div>', `</section></div><div class="caption"><span>${caption}</span></div>`);

beforeEach(() => {
  fakeBrowser.reset();
  history.pushState(null, '', '/');
  document.body.innerHTML = feedPage(
    captioned('A', 'friend', 'Who won? Huge spoiler inside'),
    captioned('B', 'spammer', 'Buy now'),
    captioned('C', 'friend', 'Spoilers ahead is not a whole-word match'),
  );
  baselineScopes = getLiveScopeCount();
  host = new FeatureHost(FEATURE_MODULES.filter((m) => m.id === CONTENT_FILTERS.id), FEATURES, { doc: document, win: window }, { domDelayMs: 0 });
});

afterEach(() => {
  host.stopAll();
  history.pushState(null, '', '/');
});

describe('lists', () => {
  it('normalizes entries: case, spaces, @, duplicates, invalid usernames, bounds', () => {
    expect(normalizeList('hiddenWords', ['  Spoiler ', 'spoiler', 'Final   Score', '', 3])).toEqual(['spoiler', 'final score']);
    expect(normalizeList('hiddenAccounts', ['@Someone', 'someone', 'bad name', 'ok.name_1'])).toEqual(['someone', 'ok.name_1']);
    expect(parseListText('hiddenWords', 'a\nb, c\n\n')).toEqual(['a', 'b', 'c']);
    expect(normalizeList('hiddenWords', Array.from({ length: 300 }, (_, i) => `w${i}`))).toHaveLength(200);
  });

  it('matches whole words and phrases in any script, ignoring case and #', () => {
    expect(matchWord('Huge SPOILER inside', ['spoiler'])).toBe('spoiler');
    expect(matchWord('#spoiler alert', ['spoiler'])).toBe('spoiler');
    expect(matchWord('spoilers ahead', ['spoiler'])).toBeNull();
    expect(matchWord('the final score was', ['final score'])).toBe('final score');
    // Scripts without spaces match anywhere.
    expect(matchWord('ネタバレ注意', ['ネタバレ'])).toBe('ネタバレ');
    expect(matchWord('Привет мир', ['мир'])).toBe('мир');
    expect(matchWord('Мирный', ['мир'])).toBeNull();
  });

  it('are deleted with their settings profile', async () => {
    const id = await createProfile('Work');
    await saveList(id, 'hiddenWords', ['x']);
    await deleteProfile(id);
    expect(await fakeBrowser.storage.local.get(listKey(id, 'hiddenWords').replace('local:', ''))).toEqual({});
  });

  it('reads the author from the first profile link', () => {
    expect(authorOf(post('B'))).toBe('spammer');
  });
});

describe('Hidden words and accounts', () => {
  it('does nothing with empty lists', async () => {
    host.apply(state());
    await flush();
    expect(document.querySelectorAll(NOTE)).toHaveLength(0);
  });

  it('folds posts with a hidden word or from a hidden account, with a named note', async () => {
    await saveList('default', 'hiddenWords', ['spoiler']);
    await saveList('default', 'hiddenAccounts', ['spammer']);
    host.apply(state());
    await flush();
    expect(folded('A')).toBe(true);
    expect(folded('B')).toBe(true);
    expect(folded('C')).toBe(false);
    expect(post('A').querySelector(NOTE)!.getAttribute('aria-label')).toBe('Post hidden by your filters (“spoiler”)');
    expect(post('B').querySelector(NOTE)!.textContent).toContain('@spammer');
    expect(post('A').querySelector('.media')!.closest(`[${FOLD_ATTR}]`)).not.toBeNull();
  });

  it('shows a post on request, and its click never reaches Instagram', async () => {
    await saveList('default', 'hiddenWords', ['spoiler']);
    host.apply(state());
    await flush();
    const instagram = vi.fn();
    post('A').addEventListener('click', instagram);
    post('A').querySelector<HTMLButtonElement>(`${NOTE} button`)!.click();
    expect(folded('A')).toBe(false);
    expect(post('A').querySelector(`[${FOLD_ATTR}]`)).toBeNull();
    expect(instagram).not.toHaveBeenCalled();
    host.dom.flushNow();
    expect(folded('A')).toBe(false);
  });

  it('follows list edits live and each list option on its own', async () => {
    host.apply(state({ [CONTENT_FILTERS.accounts]: false }));
    await flush();
    await saveList('default', 'hiddenAccounts', ['spammer']);
    await saveList('default', 'hiddenWords', ['spoiler']);
    await flush();
    expect(folded('A')).toBe(true);
    expect(folded('B')).toBe(false);
    await saveList('default', 'hiddenWords', []);
    await flush();
    expect(folded('A')).toBe(false);
  });

  it('uses the lists of the active settings profile and switches with it', async () => {
    await saveList('p-work', 'hiddenWords', ['buy']);
    host.apply(state());
    await flush();
    expect(folded('B')).toBe(false);
    host.apply(state({}, 'p-work'));
    await flush();
    expect(folded('B')).toBe(true);
    expect(await loadList('default', 'hiddenWords')).toEqual([]);
  });

  it('covers matching reels in the Reels viewer, as an option', async () => {
    history.pushState(null, '', '/reels/R1/');
    document.body.innerHTML = reelsPage(reelItem('R1').replace('<div class="player">', '<a href="/spammer/">spammer</a><div class="player">'));
    await saveList('default', 'hiddenAccounts', ['spammer']);
    host.apply(state());
    await flush();
    expect(document.querySelector(NOTE)?.textContent).toContain('Reel from @spammer');
    host.apply(state({ [CONTENT_FILTERS.inReels]: false }));
    await flush();
    expect(document.querySelector(NOTE)).toBeNull();
  });

  it('hides hidden accounts in the stories tray', async () => {
    document.body.innerHTML = feedPage(storiesTray());
    await saveList('default', 'hiddenAccounts', ['two']);
    host.apply(state());
    await flush();
    const item = (label: string) => document.querySelector(`[aria-label^="Story by ${label}"]`)!.closest('li')!;
    expect(item('two').hasAttribute(FOLD_ATTR)).toBe(true);
    expect(item('one').hasAttribute(FOLD_ATTR)).toBe(false);
  });

  it('covers a hidden account’s story with Show and Skip, keeping its video still', async () => {
    history.pushState(null, '', '/stories/spammer/123/');
    document.body.innerHTML = storyViewerPage() + '<div role="button" data-test="next"><svg aria-label="Next"></svg></div>';
    await saveList('default', 'hiddenAccounts', ['spammer']);
    host.apply(state());
    await flush();
    const cover = document.querySelector(`[data-instahost-control="${STORY_NOTE}"]`)!;
    expect(cover.textContent).toContain('Story from @spammer hidden by your filters');
    const video = document.querySelector('video')!;
    const pause = vi.spyOn(video, 'pause');
    video.dispatchEvent(new Event('play'));
    expect(pause).toHaveBeenCalled();
    const next = vi.fn();
    document.querySelector('[data-test="next"]')!.addEventListener('click', next);
    Array.from(cover.querySelectorAll('button')).find((b) => b.textContent === 'Skip')!.click();
    expect(next).toHaveBeenCalledTimes(1);
    expect(document.querySelector(`[data-instahost-control="${STORY_NOTE}"]`)).toBeNull();
    // Show reveals this story until the lists change.
    history.pushState(null, '', '/stories/spammer/124/');
    host.nav.check();
    Array.from(document.querySelector(`[data-instahost-control="${STORY_NOTE}"]`)!.querySelectorAll('button')).find((b) => b.textContent === 'Show story')!.click();
    expect(document.querySelector(`[data-instahost-control="${STORY_NOTE}"]`)).toBeNull();
    host.dom.flushNow();
    expect(document.querySelector(`[data-instahost-control="${STORY_NOTE}"]`)).toBeNull();
    host.apply(state({ [CONTENT_FILTERS.inStories]: false }));
    history.pushState(null, '', '/stories/spammer/125/');
    host.nav.check();
    await flush();
    expect(document.querySelector(`[data-instahost-control="${STORY_NOTE}"]`)).toBeNull();
  });

  it('reads story owners from tray items and paths', () => {
    const a = document.createElement('a');
    a.setAttribute('href', '/stories/Someone/1/');
    expect(trayOwner(a)).toBe('someone');
    const b = document.createElement('div');
    b.setAttribute('aria-label', 'Story by two, not seen');
    expect(trayOwner(b)).toBe('two');
    expect(storyOwnerFromPath('/stories/highlights/1/')).toBeNull();
  });

  it('unfolds everything when turned off or paused', async () => {
    await saveList('default', 'hiddenWords', ['spoiler']);
    host.apply(state());
    await flush();
    host.apply(state({}, 'default', true));
    expect(document.querySelectorAll(`${NOTE}, [${FOLD_ATTR}]`)).toHaveLength(0);
    expect(getLiveScopeCount()).toBe(baselineScopes);
  });
});

describe('like thresholds', () => {
  const values = (max: number, min: number) => ({
    killSwitch: false,
    profileId: 'default',
    account: 'alice',
    values: resolveValues({ [CONTENT_FILTERS.maxLikes]: max, [CONTENT_FILTERS.minLikes]: min }, ALL_SETTINGS),
  });
  const withLikes = (id: string, line: string) => feedPost(id).replace('</section></div>', `</section></div><section><a href="/p/${id}/liked_by/">${line}</a></section>`);

  it('reads counts as Instagram prints them', () => {
    expect([
      parseCount('1,234'),
      parseCount('1.234'),
      parseCount('1 234'),
      parseCount('12.5K'),
      parseCount('12,5 K'),
      parseCount('1.2M'),
      parseCount('3 likes'),
      parseCount('2 Mal gefällt das'),
      parseCount('Liked by friend and others'),
      parseCount(''),
    ]).toEqual([1234, 1234, 1234, 12_500, 12_500, 1_200_000, 3, null, null, null]);
  });

  it('finds the count in the likes line, else beside the like icon, else none', () => {
    document.body.innerHTML = feedPage(withLikes('L1', '1,234 likes'), feedPost('L2'));
    expect(likeCountOf(post('L1'))).toBe(1234);
    expect(likeCountOf(post('L2'))).toBeNull();
    post('L2').querySelector('[data-test="like-L2"]')!.insertAdjacentHTML('afterend', '<span>12.5K</span>');
    expect(likeCountOf(post('L2'))).toBe(12_500);
  });

  it('folds posts over the ceiling or under the floor, never those with hidden likes, and says why', async () => {
    document.body.innerHTML = feedPage(withLikes('BIG', '2.4M likes'), withLikes('SMALL', '7 likes'), withLikes('MID', '5,000 likes'), feedPost('HIDDEN'));
    host.apply(values(1_000_000, 10));
    await flush();
    expect(folded('BIG')).toBe(true);
    expect(post('BIG').querySelector(NOTE)!.textContent).toContain('more than 1,000,000 likes');
    expect(folded('SMALL')).toBe(true);
    expect(post('SMALL').querySelector(NOTE)!.textContent).toContain('fewer than 10 likes');
    expect(folded('MID')).toBe(false);
    expect(folded('HIDDEN')).toBe(false);
    host.apply(values(0, 0));
    await flush();
    expect(document.querySelectorAll(NOTE)).toHaveLength(0);
  });

  it('is off by default', async () => {
    document.body.innerHTML = feedPage(withLikes('BIG', '2.4M likes'));
    host.apply(values(0, 0));
    await flush();
    expect(resolveValues({}, ALL_SETTINGS)[CONTENT_FILTERS.maxLikes]).toBe(0);
    expect(folded('BIG')).toBe(false);
  });
});
