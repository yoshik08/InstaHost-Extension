/**
 * PLANS.md P1 section 1b, "cheap extensions of what exists", on synthetic
 * pages: suggested reels and AI-labelled posts (Clean feed), "Hide who you
 * know" (Fewer distractions), sidebar order (Simplify), keyboard shortcuts
 * (Video controls), voice-message confirmation (Confirm actions) and Accent
 * color. Each: visible result, disabled state, cleanup on off and kill switch.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FeatureHost } from '../src/core/feature-host';
import { getLiveScopeCount } from '../src/core/scope';
import { resolveValues } from '../src/core/settings/resolve';
import type { ExtensionState, SettingValue } from '../src/core/settings/types';
import { ACCENT, ACCENT_COLORS, ALL_SETTINGS, CLEAN_FEED, CONFIRM_ACTIONS, DISTRACTIONS, FEATURES, SIMPLIFY, VIDEO_CONTROLS } from '../src/features/catalog';
import { ACCENT_ATTR, ACCENT_NAV_ATTR, accentRules } from '../src/features/accent-color';
import { HIDDEN_ATTR } from '../src/features/clean-feed';
import { HOST_NAME as CONFIRM_HOST } from '../src/features/confirm-actions';
import { isSocialContextText, QUIET_ATTR } from '../src/features/distractions';
import { FEATURE_MODULES } from '../src/features/runtime';
import { listChildOf, ORDER_ATTR } from '../src/features/simplify';
import { currentVideo, isTypingTarget, runShortcut, shortcutFor } from '../src/features/video-controls';
import { feedPage, feedPost, FIXTURE_ACCOUNT, navBar, profilePage } from './fixtures/instagram';

let host: FeatureHost | null = null;
let baselineScopes = 0;

const state = (values: Record<string, SettingValue>, killSwitch = false): ExtensionState => ({
  killSwitch,
  profileId: 'default',
  account: FIXTURE_ACCOUNT,
  values: resolveValues(values, ALL_SETTINGS),
});
const start = (id: string) => {
  baselineScopes = getLiveScopeCount();
  host = new FeatureHost(FEATURE_MODULES.filter((m) => m.id === id), FEATURES, { doc: document, win: window }, { domDelayMs: 0 });
  return host;
};
const settle = async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  host?.dom.flushNow();
};

beforeEach(() => {
  history.pushState(null, '', '/');
});
afterEach(() => {
  host?.stopAll();
  host = null;
  document.documentElement.removeAttribute(ACCENT_ATTR);
});

const aiPost = (id: string) =>
  feedPost(id).replace('<a href="/someone/">someone</a>', '<a href="/someone/">someone</a><span>AI info</span>');
const suggestedReelPost = (id: string) =>
  feedPost(id, { href: `/reel/${id}/` }).replace('<a href="/someone/">someone</a>', '<span>Suggested reels</span><a href="/someone/">someone</a>');
const reelsRow = () => `<div data-test="reels-row"><div><span>Suggested reels</span></div>
  <ul><li><a href="/reel/S1/"><img alt="" src="data:,"></a></li><li><a href="/reel/S2/"><img alt="" src="data:,"></a></li></ul></div>`;

describe('Clean feed: suggested reels and AI-labelled posts', () => {
  beforeEach(() => {
    document.body.innerHTML = feedPage(feedPost('N1'), aiPost('AI1'), suggestedReelPost('SR1'), reelsRow());
  });
  const reason = (selector: string) => document.querySelector(selector)!.getAttribute(HIDDEN_ATTR);

  it('hides suggested reels by default, and AI-labelled posts only when chosen', () => {
    start(CLEAN_FEED.id).apply(state({}));
    expect(reason('[data-test="post-SR1"]')).toBe('suggested-reels');
    expect(reason('[data-test="reels-row"]')).toBe('suggested-reels');
    expect(reason('[data-test="post-AI1"]')).toBeNull();
    expect(reason('[data-test="post-N1"]')).toBeNull();
    host!.apply(state({ [CLEAN_FEED.aiPosts]: true }));
    expect(reason('[data-test="post-AI1"]')).toBe('ai');
    expect(reason('[data-test="post-N1"]')).toBeNull();
  });

  it('never hides a post whose caption only mentions the words', () => {
    document.body.innerHTML = feedPage(feedPost('C1').replace('View all 12 comments', 'My AI info talk and Suggested reels list'));
    start(CLEAN_FEED.id).apply(state({ [CLEAN_FEED.aiPosts]: true }));
    expect(reason('[data-test="post-C1"]')).toBeNull();
  });

  it('handles posts loaded later, and each option on its own', async () => {
    start(CLEAN_FEED.id).apply(state({ [CLEAN_FEED.suggestedReels]: false, [CLEAN_FEED.aiPosts]: true }));
    expect(reason('[data-test="post-SR1"]')).toBeNull();
    document.querySelector('.feed')!.insertAdjacentHTML('beforeend', aiPost('AI2'));
    await settle();
    expect(reason('[data-test="post-AI2"]')).toBe('ai');
  });

  it('brings everything back when turned off or paused', () => {
    start(CLEAN_FEED.id).apply(state({ [CLEAN_FEED.aiPosts]: true }));
    host!.apply(state({ [CLEAN_FEED.enabled]: false }));
    expect(document.querySelectorAll(`[${HIDDEN_ATTR}]`)).toHaveLength(0);
    host!.apply(state({ [CLEAN_FEED.aiPosts]: true }));
    host!.apply(state({ [CLEAN_FEED.aiPosts]: true }, true));
    expect(document.querySelectorAll(`[${HIDDEN_ATTR}]`)).toHaveLength(0);
    expect(getLiveScopeCount()).toBe(baselineScopes);
  });
});

describe('Fewer distractions: hide who you know', () => {
  const profileWithContext = () =>
    profilePage('someone').replace(
      '</header>',
      `<div data-test="facepile"><span><img alt="" src="data:,"><img alt="" src="data:,"></span><span data-test="followed-by">Followed by <a href="/alex/">alex</a>, <a href="/sam/">sam</a> and 3 others</span></div></header>`,
    );
  const ON = { [DISTRACTIONS.enabled]: true, [DISTRACTIONS.counts]: false, [DISTRACTIONS.autoplay]: false };

  it('recognizes social-context lines and nothing else', () => {
    expect(isSocialContextText('Followed by alex, sam and 3 others')).toBe(true);
    expect(isSocialContextText('alex liked this')).toBe(true);
    expect(isSocialContextText('sam reposted this')).toBe(true);
    expect(isSocialContextText('Followed by')).toBe(false);
    expect(isSocialContextText('I liked this place a lot, back again soon')).toBe(false);
    expect(isSocialContextText('Followers')).toBe(false);
    expect(isSocialContextText(`Followed by ${'x'.repeat(200)}`)).toBe(false);
  });

  it('is off by default; when chosen it hides the line with its avatars and leaves the profile alone', () => {
    document.body.innerHTML = profileWithContext();
    start(DISTRACTIONS.id).apply(state(ON));
    expect(document.querySelector(`[${QUIET_ATTR}="social"]`)).toBeNull();
    host!.apply(state({ ...ON, [DISTRACTIONS.socialContext]: true }));
    expect(document.querySelector('[data-test="facepile"]')!.getAttribute(QUIET_ATTR)).toBe('social');
    expect(document.querySelector('header')!.hasAttribute(QUIET_ATTR)).toBe(false);
  });

  it('hides “… liked this” on a post without hiding the post, and restores on off', () => {
    document.body.innerHTML = feedPage(
      feedPost('L1').replace('<div class="media">', '<div data-test="ctx"><a href="/alex/">alex</a> liked this</div><div class="media">'),
    );
    start(DISTRACTIONS.id).apply(state({ ...ON, [DISTRACTIONS.socialContext]: true }));
    expect(document.querySelector('[data-test="ctx"]')!.getAttribute(QUIET_ATTR)).toBe('social');
    expect(document.querySelector('[data-test="post-L1"]')!.hasAttribute(QUIET_ATTR)).toBe(false);
    host!.apply(state({ ...ON, [DISTRACTIONS.socialContext]: true }, true));
    expect(document.querySelector(`[${QUIET_ATTR}]`)).toBeNull();
  });
});

describe('Simplify: sidebar order', () => {
  const entry = (href: string) => document.querySelector(`[data-test="nav"] a[href="${href}"]`)!.parentElement!;

  it('finds the element of the entry list that holds each link', () => {
    document.body.innerHTML = navBar();
    const nav = document.querySelector('[data-test="nav"]')!;
    const link = nav.querySelector('a[href="/direct/inbox/"]')!;
    expect(listChildOf(link, nav)).toBe(link.parentElement);
  });

  it('keeps Instagram’s order by default and moves the chosen entries first, in order', () => {
    document.body.innerHTML = feedPage(feedPost('P1'));
    start(SIMPLIFY.id).apply(state({ [SIMPLIFY.enabled]: true, [SIMPLIFY.reelsTab]: false }));
    expect(document.querySelector(`[${ORDER_ATTR}]`)).toBeNull();
    host!.apply(state({ [SIMPLIFY.enabled]: true, [SIMPLIFY.reelsTab]: false, [SIMPLIFY.navOrder]: 3 }));
    expect(entry(`/${FIXTURE_ACCOUNT}/`).getAttribute(ORDER_ATTR)).toBe('0');
    expect(entry('/direct/inbox/').getAttribute(ORDER_ATTR)).toBe('1');
    expect(entry('/').hasAttribute(ORDER_ATTR)).toBe(false);
    const css = document.head.querySelector(`style[data-instahost="${SIMPLIFY.id}"]`)!.textContent!;
    expect(css).toContain(`[${ORDER_ATTR}="0"] { order: -10 !important; }`);
  });

  it('moves the notifications button by its icon, and restores on off and pause', () => {
    document.body.innerHTML = feedPage(feedPost('P1'));
    start(SIMPLIFY.id).apply(state({ [SIMPLIFY.enabled]: true, [SIMPLIFY.navOrder]: 2 }));
    const notifications = document.querySelector('[data-test="nav"] svg[aria-label="Notifications"]')!.closest('[role="button"]')!.parentElement!;
    expect(notifications.getAttribute(ORDER_ATTR)).toBe('1');
    host!.apply(state({ [SIMPLIFY.enabled]: false, [SIMPLIFY.navOrder]: 2 }));
    expect(document.querySelector(`[${ORDER_ATTR}]`)).toBeNull();
    host!.apply(state({ [SIMPLIFY.enabled]: true, [SIMPLIFY.navOrder]: 2 }, true));
    expect(document.querySelector(`[${ORDER_ATTR}]`)).toBeNull();
  });

  it('is unaffected by a missing profile entry', () => {
    document.body.innerHTML = feedPage(feedPost('P1'));
    start(SIMPLIFY.id).apply({ ...state({ [SIMPLIFY.enabled]: true, [SIMPLIFY.navOrder]: 3 }), account: null });
    expect(entry('/direct/inbox/').getAttribute(ORDER_ATTR)).toBe('1');
  });
});

describe('Video controls: keyboard shortcuts', () => {
  const key = (k: string, extra: Partial<KeyboardEventInit> = {}) => ({ key: k, ctrlKey: false, metaKey: false, altKey: false, repeat: false, ...extra });
  const sized = (video: HTMLVideoElement, top: number, height: number) => {
    video.getBoundingClientRect = () => ({ top, bottom: top + height, left: 0, right: 400, width: 400, height, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
  };
  const fakeVideo = (video: HTMLVideoElement, paused = true) => {
    let state = paused;
    Object.defineProperty(video, 'paused', { configurable: true, get: () => state });
    Object.defineProperty(video, 'duration', { configurable: true, value: 30 });
    video.play = () => {
      state = false;
      return Promise.resolve();
    };
    video.pause = () => {
      state = true;
    };
  };

  it('maps K, M, J and L without modifiers', () => {
    expect(shortcutFor(key('k'))).toBe('toggle-play');
    expect(shortcutFor(key('K'))).toBe('toggle-play');
    expect(shortcutFor(key('m'))).toBe('toggle-mute');
    expect(shortcutFor(key('j'))).toBe('back');
    expect(shortcutFor(key('l'))).toBe('forward');
    expect(shortcutFor(key('k', { ctrlKey: true }))).toBeNull();
    expect(shortcutFor(key('k', { repeat: true }))).toBeNull();
    expect(shortcutFor(key(' '))).toBeNull();
  });

  it('never acts while typing', () => {
    document.body.innerHTML = '<input id="i"><div id="c" contenteditable="true"><span id="s">x</span></div><div role="textbox" id="t"></div><p id="p"></p>';
    for (const id of ['i', 's', 't']) expect(isTypingTarget(document.getElementById(id))).toBe(true);
    expect(isTypingTarget(document.getElementById('p'))).toBe(false);
  });

  it('picks the playing video in view over a larger paused one, and skips hidden ones', () => {
    document.body.innerHTML = '<video id="a"></video><video id="b"></video><video id="c"></video>';
    const [a, b, c] = ['a', 'b', 'c'].map((id) => document.getElementById(id) as HTMLVideoElement);
    sized(a!, 0, 300);
    sized(b!, 300, 200);
    sized(c!, -5000, 300);
    fakeVideo(a!, true);
    fakeVideo(b!, false);
    fakeVideo(c!, false);
    expect(currentVideo(document, window)).toBe(b);
  });

  it('pauses, plays, mutes and skips within the video', () => {
    const video = document.createElement('video');
    fakeVideo(video, true);
    runShortcut(video, 'toggle-play');
    expect(video.paused).toBe(false);
    runShortcut(video, 'toggle-play');
    expect(video.paused).toBe(true);
    runShortcut(video, 'toggle-mute');
    expect(video.muted).toBe(true);
    video.currentTime = 2;
    runShortcut(video, 'back');
    expect(video.currentTime).toBe(0);
    video.currentTime = 28;
    runShortcut(video, 'forward');
    expect(video.currentTime).toBe(30);
  });

  it('acts on keys when on, leaves typing alone, and stops when turned off', () => {
    document.body.innerHTML = '<main><video id="v"></video><textarea id="t"></textarea></main>';
    const video = document.getElementById('v') as HTMLVideoElement;
    sized(video, 0, 300);
    fakeVideo(video, true);
    start(VIDEO_CONTROLS.id).apply(state({}));
    const press = (target: Element, k: string) => {
      const event = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
      target.dispatchEvent(event);
      return event;
    };
    expect(press(document.body, 'k').defaultPrevented).toBe(true);
    expect(video.paused).toBe(false);
    expect(press(document.getElementById('t')!, 'k').defaultPrevented).toBe(false);
    expect(video.paused).toBe(false);
    host!.apply(state({ [VIDEO_CONTROLS.keys]: false }));
    press(document.body, 'k');
    expect(video.paused).toBe(false);
    host!.apply(state({}, true));
    press(document.body, 'm');
    expect(video.muted).toBe(false);
  });
});

describe('Confirm actions: voice messages', () => {
  const composer = () => `<div id="ig-root">${navBar()}<main role="main"><section class="thread">
    <div role="button" data-test="mic"><svg aria-label="Voice Clip"></svg></div></section></main></div>`;

  it('asks before recording a voice message in chats only when chosen', () => {
    history.pushState(null, '', '/direct/t/123/');
    document.body.innerHTML = composer();
    let clicks = 0;
    document.querySelector('[data-test="mic"]')!.addEventListener('click', () => clicks++);
    start(CONFIRM_ACTIONS.id).apply(state({ [CONFIRM_ACTIONS.enabled]: true }));
    (document.querySelector('[data-test="mic"]') as HTMLElement).click();
    expect(clicks).toBe(1);
    host!.apply(state({ [CONFIRM_ACTIONS.enabled]: true, [CONFIRM_ACTIONS.voice]: true }));
    (document.querySelector('[data-test="mic"]') as HTMLElement).click();
    expect(clicks).toBe(1);
    const shadow = document.querySelector(`[data-instahost="${CONFIRM_HOST}"]`)!.shadowRoot!;
    expect(shadow.textContent).toContain('Record a voice message?');
    shadow.querySelector<HTMLButtonElement>('.confirm')!.click();
    expect(clicks).toBe(2);
  });

  it('leaves a same-named button outside chats alone', () => {
    history.pushState(null, '', '/');
    document.body.innerHTML = composer();
    let clicks = 0;
    document.querySelector('[data-test="mic"]')!.addEventListener('click', () => clicks++);
    start(CONFIRM_ACTIONS.id).apply(state({ [CONFIRM_ACTIONS.enabled]: true, [CONFIRM_ACTIONS.voice]: true }));
    (document.querySelector('[data-test="mic"]') as HTMLElement).click();
    expect(clicks).toBe(1);
  });
});

describe('Accent color', () => {
  it('writes every color’s rules for Instagram’s button variables and dark scopes', () => {
    const css = accentRules(2, '#ff5fa2', '#ff82b7');
    expect(css).toContain(`html[${ACCENT_ATTR}="2"] .__ig-dark-mode`);
    expect(css).toContain('--ig-primary-button: #ff5fa2 !important;');
    expect(css).toContain('--ig-primary-button-hover: #ff82b7 !important;');
    expect(css).toContain(`[${ACCENT_NAV_ATTR}] svg { color: #ff5fa2 !important; }`);
  });

  it('is off by default, marks the page with the chosen color, and restores on off and pause', () => {
    document.body.innerHTML = feedPage(feedPost('P1'));
    start(ACCENT.id).apply(state({}));
    expect(document.documentElement.hasAttribute(ACCENT_ATTR)).toBe(false);
    host!.apply(state({ [ACCENT.enabled]: true, [ACCENT.color]: 3 }));
    expect(document.documentElement.getAttribute(ACCENT_ATTR)).toBe('3');
    const css = document.head.querySelector(`style[data-instahost="${ACCENT.id}"]`)!.textContent!;
    for (const { value } of ACCENT_COLORS) expect(css).toContain(`html[${ACCENT_ATTR}="${value}"]`);
    expect(document.querySelector(`[${ACCENT_NAV_ATTR}]`)).toBeNull();
    host!.apply(state({ [ACCENT.enabled]: false }));
    expect(document.documentElement.hasAttribute(ACCENT_ATTR)).toBe(false);
    host!.apply(state({ [ACCENT.enabled]: true }, true));
    expect(document.documentElement.hasAttribute(ACCENT_ATTR)).toBe(false);
  });

  it('tints the sidebar icons when chosen, also when the sidebar renders later', async () => {
    document.body.innerHTML = '<div id="ig-root"><main role="main"></main></div>';
    start(ACCENT.id).apply(state({ [ACCENT.enabled]: true, [ACCENT.icons]: true }));
    expect(document.querySelector(`[${ACCENT_NAV_ATTR}]`)).toBeNull();
    document.getElementById('ig-root')!.insertAdjacentHTML('afterbegin', navBar());
    await settle();
    expect(document.querySelector(`[${ACCENT_NAV_ATTR}]`)?.contains(document.querySelector('a[href="/reels/"]'))).toBe(true);
    host!.apply(state({ [ACCENT.enabled]: true, [ACCENT.icons]: false }));
    expect(document.querySelector(`[${ACCENT_NAV_ATTR}]`)).toBeNull();
    host!.stopAll();
    expect(getLiveScopeCount()).toBe(baselineScopes);
  });
});
