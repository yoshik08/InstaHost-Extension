import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { browser } from 'wxt/browser';
import { FeatureHost } from '../src/core/feature-host';
import { getLiveScopeCount } from '../src/core/scope';
import { resolveValues } from '../src/core/settings/resolve';
import type { ExtensionState } from '../src/core/settings/types';
import { ALL_SETTINGS, FEATURES, VIDEO_SPEED } from '../src/features/catalog';
import { CONTROL_NAME, nextSpeed, speedLabel } from '../src/features/video-speed';
import { FEATURE_MODULES } from '../src/features/runtime';
import { feedPage, videoBlock } from './fixtures/instagram';

const CONTROL = `[data-instahost-control="${CONTROL_NAME}"]`;
let host: FeatureHost;
let baselineScopes: number;
const state = (overrides: Record<string, boolean> = {}, killSwitch = false, account: string | null = 'alice'): ExtensionState => ({
  killSwitch,
  profileId: 'default',
  account,
  values: resolveValues(overrides, ALL_SETTINGS),
});
const controls = () => Array.from(document.querySelectorAll<HTMLButtonElement>(CONTROL));
const video = (id: string) => document.querySelector<HTMLVideoElement>(`[data-test="video-el-${id}"]`)!;
const settle = async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  host.dom.flushNow();
};

beforeEach(() => {
  fakeBrowser.reset();
  document.body.innerHTML = feedPage(videoBlock('V1'), videoBlock('V2'));
  baselineScopes = getLiveScopeCount();
  host = new FeatureHost(
    FEATURE_MODULES.filter((m) => m.id === VIDEO_SPEED.id),
    FEATURES,
    { doc: document, win: window },
    { domDelayMs: 0 },
  );
});

afterEach(() => host.stopAll());

describe('speed steps', () => {
  it('cycles 1×, 1.25×, 1.5×, 2×, 0.5× and back', () => {
    const seen = [1];
    for (let i = 0; i < 5; i++) seen.push(nextSpeed(seen[seen.length - 1]!));
    expect(seen).toEqual([1, 1.25, 1.5, 2, 0.5, 1]);
    expect(speedLabel(1.25)).toBe('1.25×');
  });
});

describe('Video speed', () => {
  it('puts one named speed button on each video, inside its own wrapper', () => {
    host.apply(state());
    expect(controls()).toHaveLength(2);
    expect(controls()[0]!.parentElement?.parentElement?.getAttribute('data-test')).toBe('video-V1');
    expect(controls()[0]!.getAttribute('aria-label')).toBe('Playback speed 1×. Change speed');
    host.apply(state()); // unchanged settings: no duplicates
    expect(controls()).toHaveLength(2);
  });

  it('sits beside Instagram’s audio control, clear of the tags button, and stays hidden at 1× until hovered', () => {
    const rect = (left: number, top: number, width: number, height: number) =>
      ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
    const wrap = document.querySelector<HTMLElement>('[data-test="video-V1"]')!;
    wrap.getBoundingClientRect = () => rect(100, 100, 470, 520);
    document.querySelector<HTMLElement>('[data-test="audio-V1"]')!.getBoundingClientRect = () => rect(530, 580, 28, 28);
    host.apply(state());
    const control = controls()[0]!;
    expect(control.parentElement!.style.getPropertyValue('--ih-strip-right')).toBe(`${570 - 530 + 8}px`);
    // Centred on the 28px toggle (12px up, so its centre is 26px up), shifted down half its own height: level with it.
    expect(control.parentElement!.style.getPropertyValue('--ih-strip-bottom')).toBe('26px');
    expect(control.parentElement!.style.getPropertyValue('--ih-strip-shift')).toBe('translateY(50%)');
    const css = document.head.querySelector(`style[data-instahost="${VIDEO_SPEED.id}"]`)!.textContent!;
    expect(css).toContain('opacity: 0;');
    expect(css).toContain(`:hover > [data-instahost-strip] > ${CONTROL}`);
    expect(control.hasAttribute('data-changed')).toBe(false);
    control.click();
    expect(control.hasAttribute('data-changed')).toBe(true);
  });

  it('lines up with the mute toggle, never with an audio credit link that comes first', () => {
    const rect = (left: number, top: number, width: number, height: number) =>
      ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
    const wrap = document.querySelector<HTMLElement>('[data-test="video-V1"]')!;
    wrap.insertAdjacentHTML('afterbegin', '<a href="/reels/audio/1/" aria-label="Original audio" class="credit">Original audio</a>');
    wrap.getBoundingClientRect = () => rect(100, 100, 470, 520);
    wrap.querySelector<HTMLElement>('.credit')!.getBoundingClientRect = () => rect(120, 560, 140, 20);
    document.querySelector<HTMLElement>('[data-test="audio-V1"]')!.getBoundingClientRect = () => rect(530, 580, 28, 28);
    host.apply(state());
    expect(controls()[0]!.parentElement!.style.getPropertyValue('--ih-strip-right')).toBe(`${570 - 530 + 8}px`);
  });

  it('a click changes every video’s speed and never reaches Instagram’s play/pause handler', () => {
    const instagram = vi.fn();
    document.querySelector('[data-test="video-V1"]')!.addEventListener('click', instagram);
    host.apply(state());
    controls()[0]!.click();
    expect(video('V1').playbackRate).toBe(1.25);
    expect(video('V2').playbackRate).toBe(1.25);
    expect(controls().every((c) => c.textContent === '1.25×')).toBe(true);
    expect(instagram).not.toHaveBeenCalled();
  });

  it('gives new videos the chosen speed when they load or start', async () => {
    host.apply(state());
    controls()[0]!.click();
    controls()[0]!.click();
    document.querySelector('.feed')!.insertAdjacentHTML('beforeend', videoBlock('V3'));
    await settle();
    expect(video('V3').playbackRate).toBe(1.5);
    video('V3').playbackRate = 1; // Instagram swapped the source
    video('V3').dispatchEvent(new Event('play'));
    expect(video('V3').playbackRate).toBe(1.5);
  });

  it('remembers the speed for the confirmed account, and only for it', async () => {
    host.apply(state());
    controls()[0]!.click();
    await vi.waitFor(async () =>
      expect((await browser.storage.local.get('acct:alice:videoSpeed'))['acct:alice:videoSpeed']).toBe(1.25),
    );
    host.stopAll();
    document.body.innerHTML = feedPage(videoBlock('V9'));
    host.apply(state());
    await vi.waitFor(() => expect(video('V9').playbackRate).toBe(1.25));
    host.stopAll();
    host.apply(state({}, false, 'bob'));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(video('V9').playbackRate).toBe(1);
  });

  it('stores nothing without a confirmed account or with "Remember my speed" off', async () => {
    host.apply(state({}, false, null));
    controls()[0]!.click();
    host.stopAll();
    host.apply(state({ [VIDEO_SPEED.remember]: false }));
    controls()[0]!.click();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(await browser.storage.local.get(null)).toEqual({});
  });

  it('turning it off removes the buttons and puts videos back to 1×', () => {
    host.apply(state());
    controls()[0]!.click();
    host.apply(state({ [VIDEO_SPEED.enabled]: false }));
    expect(controls()).toHaveLength(0);
    expect(video('V1').playbackRate).toBe(1);
    expect(getLiveScopeCount()).toBe(baselineScopes);
  });
});

/** Live Instagram (2026-12-09) lays an overlay over videos outside the player wrapper: the strip must still show. */
describe('strip visibility under Instagram overlays', () => {
  it('marks the strip when the pointer is over an overlay that sits beside the player wrapper', async () => {
    const { NEAR_ATTR, trackStripHover } = await import('../src/instagram/video-strip');
    document.body.innerHTML = `<article><div class="media"><div class="player" style="position:relative"><video></video><div data-instahost-strip data-instahost></div></div><div class="overlay" data-test="overlay"></div></div></article><div data-test="outside"></div>`;
    const listeners: Array<[string, (e: Event) => void]> = [];
    trackStripHover(document, window, (type, handler) => {
      listeners.push([type, handler]);
      document.addEventListener(type, handler, true);
    });
    const strip = document.querySelector('[data-instahost-strip]')!;
    document.querySelector('[data-test="overlay"]')!.dispatchEvent(new Event('pointerover', { bubbles: true }));
    expect(strip.hasAttribute(NEAR_ATTR)).toBe(true);
    document.querySelector('[data-test="outside"]')!.dispatchEvent(new Event('pointerover', { bubbles: true }));
    expect(strip.hasAttribute(NEAR_ATTR)).toBe(false);
    for (const [type, handler] of listeners) document.removeEventListener(type, handler, true);
  });
});
