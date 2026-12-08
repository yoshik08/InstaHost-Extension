/**
 * Clean feed on synthetic pages. Covers PRD check 6 at fixture level: content
 * a filter hides returns when the filter is turned off.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FeatureHost } from '../src/core/feature-host';
import { getLiveScopeCount } from '../src/core/scope';
import { resolveValues } from '../src/core/settings/resolve';
import type { ExtensionState } from '../src/core/settings/types';
import { ALL_SETTINGS, CLEAN_FEED, FEATURES } from '../src/features/catalog';
import { HIDDEN_ATTR } from '../src/features/clean-feed';
import { FEATURE_MODULES } from '../src/features/runtime';
import { feedPage, feedPost, promotions, sponsoredPost, storiesTray, suggestedAccounts, suggestedPost } from './fixtures/instagram';

let host: FeatureHost;
let baselineScopes: number;
const state = (overrides: Record<string, boolean> = {}, killSwitch = false): ExtensionState => ({
  killSwitch,
  profileId: 'default',
  account: 'fixture.user',
  // Threads links are off by default; these tests cover every option.
  values: resolveValues({ [CLEAN_FEED.threads]: true, ...overrides }, ALL_SETTINGS),
});
const q = (selector: string) => document.querySelector(selector)!;
const hidden = (selector: string) => q(selector).getAttribute(HIDDEN_ATTR);
const settle = async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  host.dom.flushNow();
};

beforeEach(() => {
  document.body.innerHTML = feedPage(
    feedPost('AAA111'),
    sponsoredPost('AD1'),
    suggestedPost('SUG1'),
    suggestedAccounts(),
    promotions(),
  );
  baselineScopes = getLiveScopeCount();
  host = new FeatureHost(
    FEATURE_MODULES.filter((m) => m.id === CLEAN_FEED.id),
    FEATURES,
    { doc: document, win: window },
    { domDelayMs: 0 },
  );
});

afterEach(() => host.stopAll());

describe('Clean feed', () => {
  it('is on by default and removes what Instagram inserts, leaving normal posts and Threads links alone', () => {
    host.apply({ ...state(), values: resolveValues({}, ALL_SETTINGS) });
    expect(hidden('[data-test="threads-promo"]')).toBeNull();
    host.apply(state());
    expect(hidden('[data-test="post-AD1"]')).toBe('sponsored');
    expect(hidden('[data-test="post-SUG1"]')).toBe('suggested-post');
    expect(hidden('[data-test="suggestions"]')).toBe('suggested-accounts');
    expect(hidden('[aria-label="Ask Meta AI"]')).toBe('meta-ai');
    expect(hidden('[data-test="threads-promo"]')).toBe('threads');
    expect(hidden('[data-test="post-AAA111"]')).toBeNull();
    expect(document.head.querySelector(`style[data-instahost="${CLEAN_FEED.id}"]`)?.textContent).toContain(HIDDEN_ATTR);
  });

  it('never hides the navigation bar’s Threads entry’s neighbours or posts with similar words in the caption', () => {
    document.body.innerHTML = feedPage(
      feedPost('CAP1').replace('View all 12 comments', 'Sponsored by nobody, Suggested for you is a joke'),
    );
    host.apply(state());
    expect(hidden('[data-test="post-CAP1"]')).toBeNull();
  });

  it('handles posts and suggestions that load later', async () => {
    host.apply(state());
    q('.feed').insertAdjacentHTML('beforeend', sponsoredPost('AD2') + feedPost('BBB222'));
    await settle();
    expect(hidden('[data-test="post-AD2"]')).toBe('sponsored');
    expect(hidden('[data-test="post-BBB222"]')).toBeNull();
  });

  it('shows a post again when Instagram reuses its element for a normal post', async () => {
    host.apply(state());
    const ad = q('[data-test="post-AD1"]');
    ad.innerHTML = feedPost('REUSED').replace(/^\s*<article[^>]*>|<\/article>\s*$/g, '');
    await settle();
    expect(ad.getAttribute(HIDDEN_ATTR)).toBeNull();
  });

  it('follows each option on its own', () => {
    host.apply(state({ [CLEAN_FEED.sponsored]: false, [CLEAN_FEED.metaAi]: false }));
    expect(hidden('[data-test="post-AD1"]')).toBeNull();
    expect(hidden('[aria-label="Ask Meta AI"]')).toBeNull();
    expect(hidden('[data-test="post-SUG1"]')).toBe('suggested-post');
  });

  it('PRD check 6 (fixture): turning it off brings every hidden item back, and so does the kill switch', () => {
    host.apply(state());
    host.apply(state({ [CLEAN_FEED.enabled]: false }));
    expect(document.querySelectorAll(`[${HIDDEN_ATTR}]`)).toHaveLength(0);
    expect(document.head.querySelector(`style[data-instahost="${CLEAN_FEED.id}"]`)).toBeNull();
    expect(getLiveScopeCount()).toBe(baselineScopes);
    host.apply(state());
    // Five inserted items, plus the Threads entry in the navigation bar ("Hide the Threads button").
    expect(document.querySelectorAll(`[${HIDDEN_ATTR}]`).length).toBe(6);
    expect(document.querySelector('.sidebar-more a[href*="threads"]')?.getAttribute(HIDDEN_ATTR)).toBe('threads');
    host.apply(state({}, true));
    expect(document.querySelectorAll(`[${HIDDEN_ATTR}]`)).toHaveLength(0);
    expect(host.dom.observing).toBe(false);
  });
});

describe('Clean feed: sensitive-content covers', () => {
  const cover = (id: string, heading = 'Sensitive content') => `<article data-test="post-${id}"><div class="cover"><div><span>${heading}</span><span>This photo may contain graphic content.</span></div>
    <div><div role="button" data-test="see-${id}">See post</div></div></div><img alt="" src="data:,"></article>`;
  let host3: FeatureHost;
  beforeEach(() => {
    host3 = new FeatureHost(FEATURE_MODULES.filter((m) => m.id === CLEAN_FEED.id), FEATURES, { doc: document, win: window }, { domDelayMs: 0 });
  });
  afterEach(() => host3.stopAll());
  const values = (extra: Record<string, boolean>) => ({ killSwitch: false, profileId: 'default', account: 'alice', values: resolveValues(extra, ALL_SETTINGS) });

  it('is off by default, then presses See post only inside a Sensitive content cover', () => {
    document.body.innerHTML = feedPage(cover('S1'), cover('S2', 'Something else'));
    const clicks: string[] = [];
    document.querySelectorAll('[data-test^="see-"]').forEach((b) => b.addEventListener('click', () => clicks.push(b.getAttribute('data-test')!)));
    host3.apply(values({}));
    expect(clicks).toEqual([]);
    host3.apply(values({ [CLEAN_FEED.sensitive]: true }));
    expect(clicks).toEqual(['see-S1']);
    host3.dom.flushNow();
    host3.apply(values({ [CLEAN_FEED.sensitive]: true, [CLEAN_FEED.threads]: true }));
    expect(clicks).toEqual(['see-S1', 'see-S1']); // a restart may press it once more; never another post's button
  });
});

describe('Clean feed: lives', () => {
  it('hides a live broadcast in the stories tray only when chosen', () => {
    document.body.innerHTML = feedPage(storiesTray().replace('<button type="button" aria-label="Story by two, not seen"><img alt="" src="data:,"></button>', '<button type="button" aria-label="Story by two, not seen"><img alt="" src="data:,"><span>LIVE</span></button>'));
    const host4 = new FeatureHost(FEATURE_MODULES.filter((m) => m.id === CLEAN_FEED.id), FEATURES, { doc: document, win: window }, { domDelayMs: 0 });
    const item = (who: string) => document.querySelector(`[aria-label^="Story by ${who}"]`)!.closest('li')!;
    host4.apply({ killSwitch: false, profileId: 'default', account: 'alice', values: resolveValues({}, ALL_SETTINGS) });
    expect(item('two').hasAttribute(HIDDEN_ATTR)).toBe(false);
    host4.apply({ killSwitch: false, profileId: 'default', account: 'alice', values: resolveValues({ [CLEAN_FEED.lives]: true }, ALL_SETTINGS) });
    expect(item('two').getAttribute(HIDDEN_ATTR)).toBe('live');
    expect(item('one').hasAttribute(HIDDEN_ATTR)).toBe(false);
    host4.stopAll();
    expect(item('two').hasAttribute(HIDDEN_ATTR)).toBe(false);
  });
});
