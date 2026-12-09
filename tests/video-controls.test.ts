import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { FeatureHost } from '../src/core/feature-host';
import { getLiveScopeCount } from '../src/core/scope';
import { resolveValues } from '../src/core/settings/resolve';
import type { ExtensionState } from '../src/core/settings/types';
import { ALL_SETTINGS, FEATURES, VIDEO_CONTROLS, VIDEO_SPEED } from '../src/features/catalog';
import { formatTime, PIP_NAME, reelDateText, SEEK_NAME } from '../src/features/video-controls';
import { FEATURE_MODULES } from '../src/features/runtime';
import { feedPage, reelItem, reelsPage, videoBlock } from './fixtures/instagram';

const SEEK = `[data-instahost-control="${SEEK_NAME}"]`;
const PIP = `[data-instahost-control="${PIP_NAME}"]`;
let host: FeatureHost;
let baselineScopes: number;
const state = (overrides: Record<string, boolean> = {}, killSwitch = false): ExtensionState => ({
  killSwitch,
  profileId: 'default',
  account: 'alice',
  values: resolveValues(overrides, ALL_SETTINGS),
});
const video = (id: string) => document.querySelector<HTMLVideoElement>(`[data-test="video-el-${id}"]`)!;
const seekInput = (id: string) => document.querySelector<HTMLInputElement>(`[data-test="video-${id}"] ${SEEK} input`)!;

/** Give a synthetic video a timeline, as a loaded one has. */
function timeline(el: HTMLVideoElement, duration: number, current = 0): void {
  let time = current;
  Object.defineProperty(el, 'duration', { configurable: true, get: () => duration });
  Object.defineProperty(el, 'currentTime', { configurable: true, get: () => time, set: (v: number) => (time = v) });
}

function makeHost(ids: readonly string[] = [VIDEO_CONTROLS.id]): FeatureHost {
  return new FeatureHost(
    FEATURE_MODULES.filter((m) => ids.includes(m.id)),
    FEATURES,
    { doc: document, win: window },
    { domDelayMs: 0 },
  );
}

beforeEach(() => {
  fakeBrowser.reset();
  document.body.innerHTML = feedPage(videoBlock('V1'), videoBlock('V2'));
  baselineScopes = getLiveScopeCount();
  host = makeHost();
});

afterEach(() => {
  host.stopAll();
  delete (document as { pictureInPictureEnabled?: boolean }).pictureInPictureEnabled;
});

describe('time format', () => {
  it('formats seconds, minutes and hours', () => {
    expect(formatTime(7.9)).toBe('0:07');
    expect(formatTime(65)).toBe('1:05');
    expect(formatTime(3723)).toBe('1:02:03');
    expect(formatTime(Number.NaN)).toBe('0:00');
  });
});

describe('Seek bar', () => {
  it('adds one named seek bar per video, hidden until the video has a timeline', () => {
    host.apply(state());
    const bars = document.querySelectorAll(SEEK);
    expect(bars).toHaveLength(2);
    expect(seekInput('V1').getAttribute('aria-label')).toBe('Seek video');
    expect(bars[0]!.hasAttribute('data-empty')).toBe(true);

    timeline(video('V1'), 40, 10);
    video('V1').dispatchEvent(new Event('durationchange'));
    expect(bars[0]!.hasAttribute('data-empty')).toBe(false);
    expect(seekInput('V1').max).toBe('40');
    expect(seekInput('V1').getAttribute('aria-valuetext')).toBe('0:10 of 0:40');

    host.apply(state()); // no duplicates
    expect(document.querySelectorAll(SEEK)).toHaveLength(2);
  });

  it('follows playback and seeks when dragged', () => {
    timeline(video('V1'), 60, 0);
    host.apply(state());
    video('V1').currentTime = 30;
    video('V1').dispatchEvent(new Event('timeupdate'));
    expect(Number(seekInput('V1').value)).toBe(30);

    const input = seekInput('V1');
    input.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    input.value = '45';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(video('V1').currentTime).toBe(45);
    // While held, playback updates do not move the thumb under the pointer.
    video('V1').dispatchEvent(new Event('timeupdate'));
    expect(input.value).toBe('45');
    input.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
  });

  it('skips 5 seconds with the arrow keys and jumps with Home and End, without Instagram seeing the keys', () => {
    timeline(video('V1'), 60, 20);
    host.apply(state());
    const instagramKeys = vi.fn();
    document.body.addEventListener('keydown', instagramKeys);
    const input = seekInput('V1');
    const press = (key: string) => input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    press('ArrowRight');
    expect(video('V1').currentTime).toBe(25);
    press('ArrowLeft');
    press('ArrowLeft');
    expect(video('V1').currentTime).toBe(15);
    press('End');
    expect(video('V1').currentTime).toBe(60);
    press('ArrowRight');
    expect(video('V1').currentTime).toBe(60);
    press('Home');
    expect(video('V1').currentTime).toBe(0);
    expect(instagramKeys).not.toHaveBeenCalled();
  });

  it('keeps pointer events away from Instagram’s play, pause and story handlers', () => {
    host.apply(state());
    const instagram = vi.fn();
    const wrap = document.querySelector<HTMLElement>('[data-test="video-V1"]')!;
    for (const type of ['pointerdown', 'mousedown', 'click', 'pointerup']) wrap.addEventListener(type, instagram);
    const input = seekInput('V1');
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'click']) input.dispatchEvent(new MouseEvent(type, { bubbles: true }));
    expect(instagram).not.toHaveBeenCalled();
    // Elsewhere on the video, Instagram still gets its clicks.
    video('V1').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(instagram).toHaveBeenCalledTimes(1);
  });

  it('can be turned off on its own', () => {
    host.apply(state({ [VIDEO_CONTROLS.seekBar]: false }));
    expect(document.querySelectorAll(SEEK)).toHaveLength(0);
  });
});

describe('Picture in picture', () => {
  it('is not offered where the page cannot open it (older Firefox)', () => {
    host.apply(state());
    expect(document.querySelectorAll(PIP)).toHaveLength(0);
  });

  it('adds a named button in the strip, beside the speed button, that opens and closes picture in picture', async () => {
    (document as { pictureInPictureEnabled?: boolean }).pictureInPictureEnabled = true;
    host.stopAll();
    host = makeHost([VIDEO_CONTROLS.id, VIDEO_SPEED.id]);
    const request = vi.fn(async function (this: HTMLVideoElement) {
      Object.defineProperty(document, 'pictureInPictureElement', { configurable: true, value: this });
      return {} as PictureInPictureWindow;
    });
    (HTMLVideoElement.prototype as { requestPictureInPicture?: unknown }).requestPictureInPicture = request;
    host.apply(state());
    const button = document.querySelector<HTMLButtonElement>(`[data-test="video-V1"] ${PIP}`)!;
    expect(button.getAttribute('aria-label')).toBe('Picture in picture');
    const strip = button.parentElement!;
    expect(strip.hasAttribute('data-instahost-strip')).toBe(true);
    expect(strip.querySelectorAll('[data-instahost-control="video-speed"]')).toHaveLength(1);
    expect(Number(button.style.order)).toBeGreaterThan(Number(strip.querySelector<HTMLElement>('[data-instahost-control="video-speed"]')!.style.order));

    video('V1').disablePictureInPicture = true;
    const instagram = vi.fn();
    strip.parentElement!.addEventListener('click', instagram);
    button.click();
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.contexts[0]).toBe(video('V1'));
    expect(video('V1').disablePictureInPicture).toBe(false);
    expect(instagram).not.toHaveBeenCalled();
    await Promise.resolve();
    document.dispatchEvent(new Event('enterpictureinpicture'));
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(button.getAttribute('aria-label')).toBe('Close picture in picture');

    const exit = vi.fn(async () => undefined);
    (document as { exitPictureInPicture?: unknown }).exitPictureInPicture = exit;
    button.click();
    expect(exit).toHaveBeenCalledTimes(1);
    delete (document as { pictureInPictureElement?: unknown }).pictureInPictureElement;
  });

  it('leaves the speed button in place when only picture in picture is turned off', () => {
    (document as { pictureInPictureEnabled?: boolean }).pictureInPictureEnabled = true;
    host.stopAll();
    host = makeHost([VIDEO_CONTROLS.id, VIDEO_SPEED.id]);
    (HTMLVideoElement.prototype as { requestPictureInPicture?: unknown }).requestPictureInPicture = vi.fn();
    host.apply(state());
    expect(document.querySelectorAll(PIP)).toHaveLength(2);
    host.apply(state({ [VIDEO_CONTROLS.pip]: false }));
    expect(document.querySelectorAll(PIP)).toHaveLength(0);
    expect(document.querySelectorAll('[data-instahost-strip] [data-instahost-control="video-speed"]')).toHaveLength(2);
    host.apply(state({ [VIDEO_SPEED.enabled]: false, [VIDEO_CONTROLS.pip]: false }));
    expect(document.querySelectorAll('[data-instahost-strip]')).toHaveLength(0);
  });
});

describe('Start every video muted', () => {
  it('is off by default', () => {
    host.apply(state());
    expect(video('V1').muted).toBe(false);
  });

  it('mutes each new source once, and leaves a user’s unmute of the current video alone', () => {
    host.apply(state({ [VIDEO_CONTROLS.alwaysMute]: true }));
    const el = video('V1');
    expect(el.muted).toBe(true);
    el.muted = false; // Instagram's own mute button
    el.dispatchEvent(new Event('play'));
    expect(el.muted).toBe(false);
    // A recycled player loading the next reel starts muted again.
    el.src = 'data:,next';
    el.dispatchEvent(new Event('loadedmetadata'));
    expect(el.muted).toBe(true);
  });
});

describe('cleanup', () => {
  it('removes every control and releases its listeners when turned off or paused', () => {
    timeline(video('V1'), 40, 0);
    host.apply(state());
    expect(document.querySelectorAll(SEEK).length).toBeGreaterThan(0);
    host.apply(state({ [VIDEO_CONTROLS.enabled]: false }));
    expect(document.querySelectorAll(`${SEEK}, ${PIP}, [data-instahost-strip]`)).toHaveLength(0);
    expect(getLiveScopeCount()).toBe(baselineScopes);
    host.apply(state());
    expect(document.querySelectorAll(SEEK)).toHaveLength(2);
    host.apply(state({}, true));
    expect(document.querySelectorAll(SEEK)).toHaveLength(0);
    expect(getLiveScopeCount()).toBe(baselineScopes);
  });

  it('gives a seek bar to a video that appears later', async () => {
    host.apply(state());
    document.querySelector('.feed')!.insertAdjacentHTML('beforeend', videoBlock('V3'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    host.dom.flushNow();
    expect(document.querySelectorAll(`[data-test="video-V3"] ${SEEK}`)).toHaveLength(1);
  });
});

describe('Reel dates', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
    history.pushState(null, '', '/');
  });

  it('formats recent and older dates', () => {
    const now = new Date(2026, 11, 8, 12).getTime();
    expect(reelDateText(now / 1000 - 3 * 86400, now)).toMatch(/^3 days ago · Dec 5, 2026$/);
    expect(reelDateText(now / 1000 - 400 * 86400, now)).toMatch(/^[A-Z][a-z]{2} \d{1,2}, 2025$/);
  });

  it('shows when a reel was posted once it plays, asking once per reel, only when chosen', async () => {
    const takenAt = Math.floor(Date.now() / 1000) - 86400;
    const fetch = vi.fn(async () => new Response(JSON.stringify({ items: [{ code: 'R1', taken_at: takenAt, image_versions2: { candidates: [{ url: 'https://scontent.cdninstagram.com/a.jpg', width: 1, height: 1 }] } }] }), { status: 200 }));
    globalThis.fetch = fetch as never;
    history.pushState(null, '', '/reels/R1/');
    document.body.innerHTML = reelsPage(reelItem('R1', { withCaptionOverlay: true, selfHref: '/reel/R1/' }));
    host.apply(state());
    video('R1').dispatchEvent(new Event('play'));
    expect(fetch).not.toHaveBeenCalled();
    host.apply(state({ [VIDEO_CONTROLS.reelDate]: true }));
    video('R1').dispatchEvent(new Event('play'));
    for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
    const pill = document.querySelector('[data-instahost-control="reel-date"]')!;
    expect(pill.textContent).toMatch(/^Yesterday · /);
    video('R1').dispatchEvent(new Event('play'));
    for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(document.querySelectorAll('[data-instahost-control="reel-date"]')).toHaveLength(1);
    host.apply(state({ [VIDEO_CONTROLS.enabled]: false }));
    expect(document.querySelector('[data-instahost-control="reel-date"]')).toBeNull();
  });
});

/** PLANS.md P2 item 2: the seek bar fix of 2026-12-08 (events stopped at the wrapper, not on the document). */
describe('Seek bar with a real pointer event order', () => {
  it('lets the range input see pointerdown first and never cancels it, so the browser can start a drag', () => {
    timeline(video('V1'), 60, 10);
    host.apply(state());
    const input = seekInput('V1');
    const order: string[] = [];
    input.addEventListener('pointerdown', (event) => order.push(`input:${event.type}:${event.defaultPrevented}`));
    const outside = document.querySelector<HTMLElement>('[data-test="video-V1"]')!;
    outside.addEventListener('pointerdown', () => order.push('instagram:pointerdown'));
    const down = new PointerEvent('pointerdown', { bubbles: true, cancelable: true });
    input.dispatchEvent(down);
    expect(order).toEqual(['input:pointerdown:false']);
    expect(down.defaultPrevented).toBe(false);
  });

  it('follows the browser’s order (pointerdown, mousedown, input, pointerup, mouseup, click) and releases the drag on release outside', () => {
    timeline(video('V1'), 60, 10);
    host.apply(state());
    const input = seekInput('V1');
    const instagram = vi.fn();
    const wrap = document.querySelector<HTMLElement>('[data-test="video-V1"]')!;
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) wrap.addEventListener(type, instagram);
    input.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
    input.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    input.value = '40';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(video('V1').currentTime).toBe(40);
    // Held: playback does not move the thumb.
    video('V1').currentTime = 41;
    video('V1').dispatchEvent(new Event('timeupdate'));
    expect(input.value).toBe('40');
    // Released over the page, not the bar: the drag ends and the thumb follows playback again.
    document.body.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    document.body.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    video('V1').dispatchEvent(new Event('timeupdate'));
    expect(Number(input.value)).toBe(41);
    input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(instagram).not.toHaveBeenCalled();
  });
});
