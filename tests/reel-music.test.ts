import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { FeatureHost } from '../src/core/feature-host';
import { getLiveScopeCount } from '../src/core/scope';
import { resolveValues } from '../src/core/settings/resolve';
import type { ExtensionState } from '../src/core/settings/types';
import { ALL_SETTINGS, FEATURES, VIDEO_CONTROLS } from '../src/features/catalog';
import { MUSIC_NAME, musicText } from '../src/features/video-controls';
import { FEATURE_MODULES } from '../src/features/runtime';
import { shortcodeToPk } from '../src/instagram/media-api';
import { reelItem, reelsPage } from './fixtures/instagram';

const MUSIC = `[data-instahost-control="${MUSIC_NAME}"]`;
const DATE = '[data-instahost-control="reel-date"]';
const realFetch = globalThis.fetch;
let host: FeatureHost;
let baselineScopes: number;

const state = (overrides: Record<string, boolean> = {}, killSwitch = false): ExtensionState => ({
  killSwitch,
  profileId: 'default',
  account: 'alice',
  values: resolveValues(overrides, ALL_SETTINGS),
});
const video = (id: string) => document.querySelector<HTMLVideoElement>(`[data-test="video-el-${id}"]`)!;
const settle = async () => {
  for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

const answer = (code: string, extra: Record<string, unknown>) =>
  new Response(
    JSON.stringify({
      items: [{ code, taken_at: Math.floor(Date.now() / 1000) - 86400, image_versions2: { candidates: [{ url: 'https://scontent.cdninstagram.com/a.jpg', width: 1, height: 1 }] }, ...extra }],
    }),
    { status: 200 },
  );
const song = { clips_metadata: { music_info: { music_asset_info: { title: 'Midnight City', display_artist: 'M83' } } } };

function openReel(code: string): void {
  history.pushState(null, '', `/reels/${code}/`);
  document.body.innerHTML = reelsPage(reelItem(code, { withCaptionOverlay: true, selfHref: `/reel/${code}/` }));
}

beforeEach(() => {
  fakeBrowser.reset();
  document.body.innerHTML = '';
  baselineScopes = getLiveScopeCount();
  host = new FeatureHost(
    FEATURE_MODULES.filter((m) => m.id === VIDEO_CONTROLS.id),
    FEATURES,
    { doc: document, win: window },
    { domDelayMs: 0 },
  );
});

afterEach(() => {
  host.stopAll();
  globalThis.fetch = realFetch;
  history.pushState(null, '', '/');
  vi.restoreAllMocks();
});

describe('Song on a reel', () => {
  it('formats the label with and without an artist', () => {
    expect(musicText({ kind: 'music', title: 'Midnight City', artist: 'M83' })).toBe('Midnight City – M83');
    expect(musicText({ kind: 'original', title: 'Original audio', artist: null })).toBe('Original audio');
  });

  it('is off by default and asks Instagram for nothing', async () => {
    const fetch = vi.fn(async () => answer('R1', song));
    globalThis.fetch = fetch as never;
    openReel('R1');
    host.apply(state());
    video('R1').dispatchEvent(new Event('play'));
    await settle();
    expect(fetch).not.toHaveBeenCalled();
    expect(document.querySelector(MUSIC)).toBeNull();
  });

  it('shows the credited song once the reel plays, asking once, with a named accessible button', async () => {
    const fetch = vi.fn(async () => answer('R1', song));
    globalThis.fetch = fetch as never;
    openReel('R1');
    host.apply(state({ [VIDEO_CONTROLS.reelMusic]: true }));
    video('R1').dispatchEvent(new Event('play'));
    await settle();
    const button = document.querySelector<HTMLButtonElement>(MUSIC)!;
    expect(button.tagName).toBe('BUTTON');
    expect(button.textContent).toBe('Midnight City – M83');
    expect(button.getAttribute('aria-label')).toBe('Song: Midnight City – M83. Copy the name');
    expect(button.hasAttribute('data-below-date')).toBe(false);
    video('R1').dispatchEvent(new Event('play'));
    await settle();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(document.querySelectorAll(MUSIC)).toHaveLength(1);
  });

  it('sits under the date when the date is on too, and one request serves both', async () => {
    const fetch = vi.fn(async () => answer('R1', song));
    globalThis.fetch = fetch as never;
    openReel('R1');
    host.apply(state({ [VIDEO_CONTROLS.reelMusic]: true, [VIDEO_CONTROLS.reelDate]: true }));
    video('R1').dispatchEvent(new Event('play'));
    await settle();
    expect(document.querySelector(DATE)).not.toBeNull();
    expect(document.querySelector(MUSIC)!.hasAttribute('data-below-date')).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('labels an original sound as original audio', async () => {
    globalThis.fetch = vi.fn(async () => answer('R1', { clips_metadata: { original_sound_info: { original_audio_title: 'Original audio', ig_artist: { username: 'dana' } } } })) as never;
    openReel('R1');
    host.apply(state({ [VIDEO_CONTROLS.reelMusic]: true }));
    video('R1').dispatchEvent(new Event('play'));
    await settle();
    const button = document.querySelector(MUSIC)!;
    expect(button.textContent).toBe('Original audio – dana');
    expect(button.getAttribute('aria-label')).toMatch(/^Original audio: /);
  });

  it('shows nothing, and does not ask again, for a reel with no credit', async () => {
    const fetch = vi.fn(async () => answer('R1', {}));
    globalThis.fetch = fetch as never;
    openReel('R1');
    host.apply(state({ [VIDEO_CONTROLS.reelMusic]: true }));
    video('R1').dispatchEvent(new Event('play'));
    await settle();
    video('R1').dispatchEvent(new Event('play'));
    await settle();
    expect(document.querySelector(MUSIC)).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('leaves the reel alone when Instagram refuses the request', async () => {
    globalThis.fetch = vi.fn(async () => new Response('{}', { status: 429 })) as never;
    openReel('R1');
    host.apply(state({ [VIDEO_CONTROLS.reelMusic]: true }));
    video('R1').dispatchEvent(new Event('play'));
    await settle();
    expect(document.querySelector(MUSIC)).toBeNull();
    expect(document.querySelector('video')).not.toBeNull();
  });

  it('copies the name on click without reaching Instagram’s own handlers', async () => {
    globalThis.fetch = vi.fn(async () => answer('R1', song)) as never;
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    openReel('R1');
    const reachedPage = vi.fn();
    document.body.addEventListener('click', reachedPage);
    host.apply(state({ [VIDEO_CONTROLS.reelMusic]: true }));
    video('R1').dispatchEvent(new Event('play'));
    await settle();
    document.querySelector<HTMLElement>(MUSIC)!.click();
    await settle();
    expect(writeText).toHaveBeenCalledWith('Midnight City – M83');
    expect(document.querySelector(MUSIC)!.textContent).toBe('Copied');
    expect(reachedPage).not.toHaveBeenCalled();
  });

  it('removes the label when the option, the feature or the kill switch turns off', async () => {
    globalThis.fetch = vi.fn(async () => answer('R1', song)) as never;
    openReel('R1');
    host.apply(state({ [VIDEO_CONTROLS.reelMusic]: true }));
    video('R1').dispatchEvent(new Event('play'));
    await settle();
    expect(document.querySelector(MUSIC)).not.toBeNull();
    host.apply(state({ [VIDEO_CONTROLS.reelMusic]: false }));
    expect(document.querySelector(MUSIC)).toBeNull();

    host.apply(state({ [VIDEO_CONTROLS.reelMusic]: true }));
    video('R1').dispatchEvent(new Event('play'));
    await settle();
    expect(document.querySelector(MUSIC)).not.toBeNull();
    host.apply(state({ [VIDEO_CONTROLS.reelMusic]: true }, true));
    expect(document.querySelector(MUSIC)).toBeNull();
    host.apply(state({ [VIDEO_CONTROLS.reelMusic]: true }));
    video('R1').dispatchEvent(new Event('play'));
    await settle();
    host.apply(state({ [VIDEO_CONTROLS.enabled]: false, [VIDEO_CONTROLS.reelMusic]: true }));
    expect(document.querySelector(MUSIC)).toBeNull();
    host.stopAll();
    expect(getLiveScopeCount()).toBe(baselineScopes);
  });

  it('replaces the label when the same player is recycled for another reel', async () => {
    const r2 = shortcodeToPk('R2')!;
    globalThis.fetch = vi.fn(async (url: string) =>
      String(url).includes(r2)
        ? answer('R2', { clips_metadata: { music_info: { music_asset_info: { title: 'Other', display_artist: 'Band' } } } })
        : answer('R1', song),
    ) as never;
    openReel('R1');
    host.apply(state({ [VIDEO_CONTROLS.reelMusic]: true }));
    video('R1').dispatchEvent(new Event('play'));
    await settle();
    expect(document.querySelector(MUSIC)!.textContent).toBe('Midnight City – M83');
    // Instagram reuses the nodes: only the links change.
    history.pushState(null, '', '/reels/R2/');
    for (const link of Array.from(document.querySelectorAll('a[href*="R1"]'))) link.setAttribute('href', link.getAttribute('href')!.replace('R1', 'R2'));
    video('R1').dispatchEvent(new Event('play'));
    await settle();
    expect(document.querySelectorAll(MUSIC)).toHaveLength(1);
    expect(document.querySelector(MUSIC)!.textContent).toBe('Other – Band');
    expect(document.querySelector(MUSIC)!.getAttribute('data-code')).toBe('R2');
  });
});
