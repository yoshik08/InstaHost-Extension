import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { FeatureHost } from '../src/core/feature-host';
import { getLiveScopeCount } from '../src/core/scope';
import { resolveValues } from '../src/core/settings/resolve';
import type { ExtensionState } from '../src/core/settings/types';
import { ALL_SETTINGS, FEATURES, SIMPLIFY } from '../src/features/catalog';
import { COVER_NAME, TRIM_ATTR } from '../src/features/simplify';
import { FEATURE_MODULES } from '../src/features/runtime';
import { detectAccount } from '../src/instagram/account';
import { feedPage, feedPost, navBar } from './fixtures/instagram';

let host: FeatureHost;
let baselineScopes: number;
const ON = { [SIMPLIFY.enabled]: true };
const state = (overrides: Record<string, boolean> = {}, killSwitch = false): ExtensionState => ({
  killSwitch,
  profileId: 'default',
  account: 'alice',
  values: resolveValues(overrides, ALL_SETTINGS),
});
const hidden = (selector: string) => !!document.querySelector(selector)?.closest(`[${TRIM_ATTR}]`);
const note = () => document.querySelector(`[data-instahost-control="${COVER_NAME}"]`);

const thread = () => `<div id="ig-root">${navBar()}<main role="main"><section class="thread">
  <div class="thread-header"><a href="/friend/">friend</a>
    <div role="button" data-test="audio-call"><svg aria-label="Audio call"></svg></div>
    <div role="button" data-test="video-call"><svg aria-label="Video call"></svg></div>
    <div role="button" data-test="info"><svg aria-label="Conversation information"></svg></div></div>
  </section></main></div>`;

beforeEach(() => {
  fakeBrowser.reset();
  history.pushState(null, '', '/');
  document.body.innerHTML = feedPage(feedPost('P1'));
  baselineScopes = getLiveScopeCount();
  host = new FeatureHost(FEATURE_MODULES.filter((m) => m.id === SIMPLIFY.id), FEATURES, { doc: document, win: window }, { domDelayMs: 0 });
});

afterEach(() => {
  host.stopAll();
  history.pushState(null, '', '/');
});

describe('Simplify Instagram', () => {
  it('is off by default', () => {
    host.apply(state());
    expect(document.querySelectorAll(`[${TRIM_ATTR}]`)).toHaveLength(0);
  });

  it('hides the Reels entry by default once on, and only its own nav item', () => {
    host.apply(state(ON));
    expect(hidden('[data-test="nav"] a[href="/reels/"]')).toBe(true);
    expect(hidden('[data-test="nav"] a[href="/explore/"]')).toBe(false);
    expect(hidden('[data-test="nav"] a[href="/"]')).toBe(false);
    // The nav item, not the whole bar.
    expect(document.querySelector(`[data-test="nav"][${TRIM_ATTR}], .sidebar-links[${TRIM_ATTR}]`)).toBeNull();
    // Account detection still finds the bar.
    expect(detectAccount(document)).toBe('fixture.user');
    // A reel link in a post is not navigation.
    expect(document.querySelector('[data-test="post-P1"]')!.closest(`[${TRIM_ATTR}]`)).toBeNull();
  });

  it('hides Explore and Create on their own options', () => {
    host.apply(state({ ...ON, [SIMPLIFY.reelsTab]: false, [SIMPLIFY.exploreTab]: true, [SIMPLIFY.createTab]: true }));
    expect(hidden('[data-test="nav"] a[href="/reels/"]')).toBe(false);
    expect(hidden('[data-test="nav"] a[href="/explore/"]')).toBe(true);
    expect(hidden('[data-test="nav"] svg[aria-label="New post"]')).toBe(true);
  });

  it('hides call buttons in a conversation, and leaves its other buttons', () => {
    history.pushState(null, '', '/direct/t/123/');
    document.body.innerHTML = thread();
    host.apply(state({ ...ON, [SIMPLIFY.callButtons]: true }));
    expect(document.querySelector('[data-test="audio-call"]')!.hasAttribute(TRIM_ATTR)).toBe(true);
    expect(document.querySelector('[data-test="video-call"]')!.hasAttribute(TRIM_ATTR)).toBe(true);
    expect(document.querySelector('[data-test="info"]')!.hasAttribute(TRIM_ATTR)).toBe(false);
  });

  describe('Messages-only mode', () => {
    it('keeps only Messages, the profile and More in the sidebar', () => {
      host.apply(state({ ...ON, [SIMPLIFY.messagesOnly]: true }));
      for (const selector of ['a[href="/"]', 'a[href="/explore/"]', 'a[href="/reels/"]', 'svg[aria-label="Search"]', 'svg[aria-label="Notifications"]', 'svg[aria-label="New post"]']) {
        expect(hidden(`[data-test="nav"] ${selector}`), selector).toBe(true);
      }
      expect(hidden('[data-test="nav"] a[href="/direct/inbox/"]')).toBe(false);
      expect(hidden('[data-test="nav-profile"]')).toBe(false);
      expect(hidden('[data-test="nav"] svg[aria-label="Settings"]')).toBe(false);
    });

    it('covers Home with a named note; Open messages uses Instagram’s own link', () => {
      host.apply(state({ ...ON, [SIMPLIFY.messagesOnly]: true }));
      expect(note()?.getAttribute('aria-labelledby')).toBeTruthy();
      expect(document.querySelector('[data-test="post-P1"]')!.closest('[data-instahost-trim-cover]')).not.toBeNull();
      const link = document.querySelector<HTMLAnchorElement>('a[href="/direct/inbox/"]')!;
      const clicked = vi.fn((event: Event) => event.preventDefault());
      link.addEventListener('click', clicked);
      Array.from(note()!.querySelectorAll('button')).find((b) => b.textContent === 'Open messages')!.click();
      expect(clicked).toHaveBeenCalledTimes(1);
    });

    it('shows the page once on request, until the next navigation', () => {
      host.apply(state({ ...ON, [SIMPLIFY.messagesOnly]: true }));
      Array.from(note()!.querySelectorAll('button')).find((b) => b.textContent === 'Show this page')!.click();
      expect(note()).toBeNull();
      expect(document.querySelector('[data-instahost-trim-cover]')).toBeNull();
      history.pushState(null, '', '/reels/');
      host.nav.check();
      expect(note()).not.toBeNull();
    });

    it('leaves Messages and profiles uncovered', () => {
      history.pushState(null, '', '/direct/inbox/');
      host.apply(state({ ...ON, [SIMPLIFY.messagesOnly]: true }));
      expect(note()).toBeNull();
    });
  });

  it('hides the Repost button only when chosen', () => {
    document.body.insertAdjacentHTML('beforeend', '<div role="button" data-test="repost"><svg aria-label="Repost"></svg></div>');
    host.apply(state(ON));
    expect(document.querySelector('[data-test="repost"]')!.hasAttribute(TRIM_ATTR)).toBe(false);
    host.apply(state({ ...ON, [SIMPLIFY.repostButton]: true }));
    expect(document.querySelector('[data-test="repost"]')!.hasAttribute(TRIM_ATTR)).toBe(true);
  });

  it('hides the repost count with the button, in a row and in a column, and shows it again', () => {
    document.body.insertAdjacentHTML('beforeend', '<div><span><div role="button" data-test="repost"><svg aria-label="Repost"></svg></div></span><span data-test="count">38</span><span><div role="button"><svg aria-label="Share"></svg></div></span><span data-test="share-count">33</span></div>' + '<div><div><div role="button" data-test="repost2"><svg aria-label="Repost"></svg></div><span data-test="count2">291</span></div><div><div role="button"><svg aria-label="Share"></svg></div><span data-test="share-count2">10.9K</span></div></div>');
    host.apply(state({ ...ON, [SIMPLIFY.repostButton]: true }));
    const hidden = (id: string) => document.querySelector('[data-test="' + id + '"]')!.hasAttribute(TRIM_ATTR);
    expect(hidden('repost')).toBe(true);
    expect(hidden('count')).toBe(true);
    expect(hidden('repost2')).toBe(true);
    expect(hidden('count2')).toBe(true);
    // Share's own count is never touched.
    expect(hidden('share-count')).toBe(false);
    expect(hidden('share-count2')).toBe(false);
    host.apply(state(ON));
    expect(hidden('count')).toBe(false);
    expect(hidden('count2')).toBe(false);
  });

  it('brings everything back when turned off or paused', () => {
    host.apply(state({ ...ON, [SIMPLIFY.messagesOnly]: true, [SIMPLIFY.callButtons]: true }));
    expect(document.querySelectorAll(`[${TRIM_ATTR}]`).length).toBeGreaterThan(0);
    host.apply(state({ ...ON, [SIMPLIFY.messagesOnly]: true }, true));
    expect(document.querySelectorAll(`[${TRIM_ATTR}], [data-instahost-trim-cover]`)).toHaveLength(0);
    expect(note()).toBeNull();
    expect(getLiveScopeCount()).toBe(baselineScopes);
  });
});
