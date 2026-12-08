import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { FeatureHost } from '../src/core/feature-host';
import { getLiveScopeCount } from '../src/core/scope';
import { resolveValues } from '../src/core/settings/resolve';
import type { ExtensionState } from '../src/core/settings/types';
import { ALL_SETTINGS, FEATURES, PHOTO_VIEWER } from '../src/features/catalog';
import { CONTROL_NAME, postMedia, shownItem } from '../src/features/photo-viewer';
import { FEATURE_MODULES } from '../src/features/runtime';
import { carouselPost, feedPage, feedPost, photoSrcset } from './fixtures/instagram';

const BUTTON = `[data-instahost-control="${CONTROL_NAME}"]`;
let host: FeatureHost;
let baselineScopes: number;
let fetchSpy: ReturnType<typeof vi.spyOn>;
const state = (enabled = true, killSwitch = false): ExtensionState => ({
  killSwitch,
  profileId: 'default',
  account: 'alice',
  values: resolveValues({ [PHOTO_VIEWER.enabled]: enabled }, ALL_SETTINGS),
});
const viewer = () => document.documentElement.querySelector<HTMLElement>('[data-instahost="image-viewer"]');

/** happy-dom has no layout: place each slide by its inline `left` so "in view" can be computed. */
function layOut(post: Element): void {
  const box = { left: 0, right: 400, top: 0, bottom: 400, width: 400, height: 400, x: 0, y: 0, toJSON: () => ({}) };
  vi.spyOn(post, 'getBoundingClientRect').mockReturnValue(box as DOMRect);
  for (const li of Array.from(post.querySelectorAll<HTMLElement>('li'))) {
    const left = (Number.parseFloat(li.style.left) / 100) * 400;
    const media = li.querySelector('img, video')!;
    vi.spyOn(media, 'getBoundingClientRect').mockReturnValue({ ...box, left, right: left + 400 } as DOMRect);
  }
}

beforeEach(() => {
  fakeBrowser.reset();
  fetchSpy = vi.spyOn(globalThis, 'fetch');
  document.body.innerHTML = feedPage(feedPost('P1', { photoSrcset: photoSrcset('P1') }), feedPost('NOPHOTO'), carouselPost('C1', ['photo', 'video', 'photo'], 2));
  baselineScopes = getLiveScopeCount();
  host = new FeatureHost(FEATURE_MODULES.filter((m) => m.id === PHOTO_VIEWER.id), FEATURES, { doc: document, win: window }, { domDelayMs: 0 });
});
afterEach(() => {
  host.stopAll();
  vi.restoreAllMocks();
});

describe('Full-size photos', () => {
  it('is off by default', () => {
    host.apply({ ...state(), values: resolveValues({}, ALL_SETTINGS) });
    expect(document.querySelector(BUTTON)).toBeNull();
  });

  it('adds one named button after Share on posts with a photo, none on posts without', () => {
    host.apply(state());
    const button = document.querySelector('[data-test="post-P1"] ' + BUTTON)!;
    expect(button.getAttribute('aria-label')).toBe('View photo full size');
    expect(button.previousElementSibling?.matches('[data-test="share-P1"]')).toBe(true);
    expect(document.querySelector('[data-test="post-NOPHOTO"] ' + BUTTON)).toBeNull();
    host.dom.flushNow();
    expect(document.querySelectorAll('[data-test="post-P1"] ' + BUTTON)).toHaveLength(1);
  });

  it('opens the largest size in the viewer, without any request, and returns focus on close', () => {
    host.apply(state());
    const button = document.querySelector<HTMLButtonElement>('[data-test="post-P1"] ' + BUTTON)!;
    button.focus();
    button.click();
    const root = viewer()!.shadowRoot!;
    expect(viewer()!.hidden).toBe(false);
    expect(root.querySelector('img')!.getAttribute('src')).toMatch(/P1_1080\.jpg/);
    expect(root.querySelector('h2')!.textContent).toBe('Photo by someone');
    expect(fetchSpy).not.toHaveBeenCalled();
    root.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!.click();
    expect(document.activeElement).toBe(button);
  });

  it('opens the carousel slide in view, and explains when that slide is a video', () => {
    host.apply(state());
    const post = document.querySelector('[data-test="post-C1"]')!;
    layOut(post);
    expect(postMedia(post)).toHaveLength(3);
    expect(shownItem(post)?.getAttribute('data-test')).toBe('slide-C1-2');
    const button = post.querySelector<HTMLButtonElement>(BUTTON)!;
    button.click();
    expect(viewer()!.shadowRoot!.querySelector('img')!.getAttribute('src')).toMatch(/C1_2_1080\.jpg/);
    viewer()!.shadowRoot!.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!.click();

    document.body.innerHTML = feedPage(carouselPost('C2', ['photo', 'video'], 1));
    host.dom.flushNow();
    host.stopAll();
    host.apply(state());
    const post2 = document.querySelector('[data-test="post-C2"]')!;
    layOut(post2);
    const button2 = post2.querySelector<HTMLButtonElement>(BUTTON)!;
    button2.click();
    expect(viewer()?.hidden ?? true).toBe(true);
    expect(button2.title).toMatch(/video/);
  });

  it('ignores small images such as avatars, and addresses outside Instagram’s CDN', () => {
    document.body.innerHTML = feedPage(feedPost('X', { photoSrcset: 'https://evil.example/a.jpg 1080w' }));
    document.querySelector('[data-test="post-X"] .header')!.insertAdjacentHTML('beforeend', `<img alt="avatar" srcset="${photoSrcset('av').split(', ')[0]}">`);
    host.apply(state());
    const post = document.querySelector('[data-test="post-X"]')!;
    expect(postMedia(post).map((m) => m.getAttribute('alt'))).toEqual(['Photo by someone']);
    post.querySelector<HTMLButtonElement>(BUTTON)!.click();
    expect(viewer()).toBeNull();
  });

  it('removes its buttons and viewer when turned off or by the kill switch', () => {
    host.apply(state());
    document.querySelector<HTMLButtonElement>('[data-test="post-P1"] ' + BUTTON)!.click();
    host.apply(state(false));
    expect(document.querySelector(BUTTON)).toBeNull();
    expect(viewer()).toBeNull();
    expect(getLiveScopeCount()).toBe(baselineScopes);
    host.apply(state());
    expect(document.querySelector(BUTTON)).not.toBeNull();
    host.apply(state(true, true));
    expect(document.querySelector(BUTTON)).toBeNull();
  });
});
