/**
 * The video strip in the story viewer (owner's screenshots, 2026-12-11):
 * the speed and picture-in-picture buttons sat in the middle of the open
 * story, and showed on the dimmed preview cards of the neighbouring stories.
 * Synthetic model of the viewer: an open story card with Instagram's mute
 * toggle in its header (top right), and a smaller preview card beside it that
 * holds a video of its own. Layout is mocked; nothing here was captured from
 * live Instagram.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { FeatureHost } from '../src/core/feature-host';
import { getLiveScopeCount } from '../src/core/scope';
import { resolveValues } from '../src/core/settings/resolve';
import type { ExtensionState } from '../src/core/settings/types';
import { ALL_SETTINGS, FEATURES, VIDEO_CONTROLS, VIDEO_SPEED } from '../src/features/catalog';
import { FEATURE_MODULES } from '../src/features/runtime';
import {
  ensureStrip,
  NEAR_ATTR,
  placeStrip,
  PREVIEW_ATTR,
  STRIP_SELECTOR,
  syncStoryPreviews,
  trackStripHover,
} from '../src/instagram/video-strip';

type Box = [left: number, top: number, width: number, height: number];
const box = (el: Element, [left, top, width, height]: Box) => {
  (el as HTMLElement).getBoundingClientRect = () =>
    ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
};
/** Layout size, which CSS transforms do not change (unlike getBoundingClientRect). */
const layout = (el: Element, width: number, height: number) => {
  Object.defineProperty(el, 'offsetWidth', { configurable: true, get: () => width });
  Object.defineProperty(el, 'offsetHeight', { configurable: true, get: () => height });
};
const q = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const prop = (el: HTMLElement, name: string) => el.style.getPropertyValue(name);

const OPEN: Box = [300, 20, 420, 740];
const PREVIEW: Box = [60, 220, 190, 340];

/** Lay out the open card at `open` (rendered) and the preview card at `preview`. */
function lay(open: Box, preview: Box): void {
  for (const id of ['card', 'wrap', 'open']) box(q(`#${id}`), open);
  for (const id of ['prev-card', 'prev-wrap', 'prev']) box(q(`#${id}`), preview);
  // The mute toggle: 28px, 60px in from the card's right edge and 16px down, scaled with the card.
  const scale = open[2] / 420;
  box(q('#mute'), [open[0] + (420 - 60) * scale, open[1] + 16 * scale, 28 * scale, 28 * scale]);
  box(q('#viewer'), [0, 0, 1024, 768]);
}

function storyViewer(): void {
  document.body.innerHTML = `
    <div id="viewer">
      <div id="prev-card" style="position: relative">
        <div id="prev-wrap" style="position: relative"><video id="prev"></video></div>
        <div id="prev-label"><img alt="" src="data:,"><span>vaishoncrack</span><span>4 h</span></div>
      </div>
      <div id="card" style="position: relative">
        <div id="wrap" style="position: relative"><video id="open"></video></div>
        <header id="header" style="position: absolute">
          <div role="button" aria-label="Toggle audio" id="mute"><svg aria-label="Audio is playing"></svg></div>
        </header>
      </div>
    </div>`;
  layout(q('#card'), 420, 740);
  lay(OPEN, PREVIEW);
}

beforeEach(() => {
  history.pushState(null, '', '/stories/someone/3141592653589793238/');
  storyViewer();
});

afterEach(() => {
  history.pushState(null, '', '/');
  document.body.innerHTML = '';
});

describe('strip placement in the story viewer', () => {
  it('sits left of the header’s mute toggle, centred on it and pinned to the top', () => {
    const strip = ensureStrip(q<HTMLVideoElement>('#open'), document, window)!;
    expect(strip.parentElement?.id).toBe('card');
    expect(prop(strip, '--ih-strip-right')).toBe('68px'); // 60px inset + 8px gap
    expect(prop(strip, '--ih-strip-top')).toBe('30px'); // 16px down + half of 28px
    expect(prop(strip, '--ih-strip-bottom')).toBe('auto');
    expect(prop(strip, '--ih-strip-shift')).toBe('translateY(-50%)');
  });

  it('measures a card that is scaled down while it slides in as if it were full size', () => {
    // Half size, as drawn mid-slide. Measured offsets used to be kept in drawn
    // pixels and pinned to the bottom: about 330px up, the middle of the open story.
    lay([405, 205, 210, 370], PREVIEW);
    const strip = ensureStrip(q<HTMLVideoElement>('#open'), document, window)!;
    expect(prop(strip, '--ih-strip-right')).toBe('68px');
    expect(prop(strip, '--ih-strip-top')).toBe('30px');
  });

  it('is placed again when measured once more, after the card changed size', () => {
    lay([405, 205, 210, 370], PREVIEW);
    layout(q('#card'), 210, 370); // laid out small, not scaled
    const strip = ensureStrip(q<HTMLVideoElement>('#open'), document, window)!;
    expect(prop(strip, '--ih-strip-right')).toBe('38px'); // 30px inset at half size + 8px
    layout(q('#card'), 420, 740);
    lay(OPEN, PREVIEW);
    expect(ensureStrip(q<HTMLVideoElement>('#open'), document, window, true)).toBe(strip);
    expect(prop(strip, '--ih-strip-right')).toBe('68px');
  });

  it('keeps reel and feed strips on the bottom edge, level with a bottom-right toggle', () => {
    history.pushState(null, '', '/reels/');
    document.body.innerHTML = `
      <div id="outer" style="position: relative">
        <div id="inner" style="position: relative"><video></video></div>
        <div id="layer" style="position: absolute"><div role="button" aria-label="Toggle audio" id="mute"></div></div>
      </div>`;
    for (const id of ['outer', 'inner']) box(q(`#${id}`), [100, 10, 500, 900]);
    box(q('video'), [100, 10, 500, 900]);
    box(q('#mute'), [100 + 500 - 16 - 28, 10 + 900 - 12 - 28, 28, 28]);
    const strip = ensureStrip(q<HTMLVideoElement>('video'), document, window)!;
    expect(prop(strip, '--ih-strip-right')).toBe('52px');
    expect(prop(strip, '--ih-strip-bottom')).toBe('26px'); // centre of the toggle: 12px + 14px
    expect(prop(strip, '--ih-strip-top')).toBe('auto');
    expect(prop(strip, '--ih-strip-shift')).toBe('translateY(50%)');
  });

  it('changes nothing when the toggle cannot be measured', () => {
    const strip = ensureStrip(q<HTMLVideoElement>('#open'), document, window)!;
    box(q('#mute'), [0, 0, 0, 0]);
    placeStrip(strip);
    expect(prop(strip, '--ih-strip-top')).toBe('30px');
  });
});

describe('story previews', () => {
  it('hides the strip on a neighbour’s preview card and keeps it on the open story', () => {
    const preview = ensureStrip(q<HTMLVideoElement>('#prev'), document, window)!;
    const open = ensureStrip(q<HTMLVideoElement>('#open'), document, window)!;
    expect(preview.hasAttribute(PREVIEW_ATTR)).toBe(true);
    expect(open.hasAttribute(PREVIEW_ATTR)).toBe(false);
  });

  it('counts a card scaled down with a transform as a preview', () => {
    layout(q('#prev-card'), 420, 740); // laid out full size, drawn at PREVIEW
    expect(ensureStrip(q<HTMLVideoElement>('#prev'), document, window)!.hasAttribute(PREVIEW_ATTR)).toBe(true);
  });

  it('marks nothing outside the story viewer', () => {
    history.pushState(null, '', '/');
    expect(ensureStrip(q<HTMLVideoElement>('#prev'), document, window)!.hasAttribute(PREVIEW_ATTR)).toBe(false);
  });

  it('ignores a backdrop that covers the window', () => {
    q('#viewer').insertAdjacentHTML('afterbegin', '<img id="backdrop" alt="" src="data:,">');
    box(q('#backdrop'), [0, 0, window.innerWidth, window.innerHeight]);
    expect(ensureStrip(q<HTMLVideoElement>('#open'), document, window)!.hasAttribute(PREVIEW_ATTR)).toBe(false);
  });

  it('follows the open story when the viewer moves on, and clears on leaving the viewer', () => {
    const preview = ensureStrip(q<HTMLVideoElement>('#prev'), document, window)!;
    const open = ensureStrip(q<HTMLVideoElement>('#open'), document, window)!;
    // The preview slides to the centre and grows; the open story becomes a preview.
    lay(PREVIEW, OPEN);
    syncStoryPreviews(document, window);
    expect(preview.hasAttribute(PREVIEW_ATTR)).toBe(false);
    expect(open.hasAttribute(PREVIEW_ATTR)).toBe(true);
    history.pushState(null, '', '/');
    syncStoryPreviews(document, window);
    expect(document.querySelectorAll(`[${PREVIEW_ATTR}]`)).toHaveLength(0);
  });
});

describe('hover in the story viewer', () => {
  const listeners: Array<[string, (e: Event) => void]> = [];
  const track = () =>
    trackStripHover(document, window, (type, handler) => {
      listeners.push([type, handler]);
      document.addEventListener(type, handler, true);
    });
  const over = (target: Element, clientX: number, clientY: number) =>
    target.dispatchEvent(new MouseEvent('pointerover', { bubbles: true, clientX, clientY }));
  afterEach(() => {
    for (const [type, handler] of listeners.splice(0)) document.removeEventListener(type, handler, true);
  });

  it('marks the open story’s strip, never a preview’s, whatever comes first in the page', () => {
    const preview = ensureStrip(q<HTMLVideoElement>('#prev'), document, window)!;
    const open = ensureStrip(q<HTMLVideoElement>('#open'), document, window)!;
    track();
    // An overlay spanning the viewer: the strip is the one under the pointer.
    over(q('#viewer'), 500, 400);
    expect(open.hasAttribute(NEAR_ATTR)).toBe(true);
    expect(preview.hasAttribute(NEAR_ATTR)).toBe(false);
    over(q('#prev-label'), 150, 400);
    expect(preview.hasAttribute(NEAR_ATTR)).toBe(false);
    expect(open.hasAttribute(NEAR_ATTR)).toBe(false);
    // Between the cards: no strip.
    over(q('#viewer'), 280, 400);
    expect(document.querySelectorAll(`[${NEAR_ATTR}]`)).toHaveLength(0);
  });

  it('checks again a card that was marked as a preview while it was still small', () => {
    lay([405, 205, 210, 370], [0, 0, 420, 740]);
    const open = ensureStrip(q<HTMLVideoElement>('#open'), document, window)!;
    expect(open.hasAttribute(PREVIEW_ATTR)).toBe(true);
    lay(OPEN, PREVIEW);
    track();
    over(q('#header'), 500, 50);
    expect(open.hasAttribute(PREVIEW_ATTR)).toBe(false);
    expect(open.hasAttribute(NEAR_ATTR)).toBe(true);
  });
});

describe('Video speed and Video controls in the story viewer', () => {
  let host: FeatureHost;
  const state = (overrides: Record<string, boolean> = {}): ExtensionState => ({
    killSwitch: false,
    profileId: 'default',
    account: 'alice',
    values: resolveValues(overrides, ALL_SETTINGS),
  });
  afterEach(() => host.stopAll());

  it('hide the seek bar and strip on the preview, and leave no timers or listeners when turned off', () => {
    const baseline = getLiveScopeCount();
    host = new FeatureHost(
      FEATURE_MODULES.filter((m) => m.id === VIDEO_CONTROLS.id || m.id === VIDEO_SPEED.id),
      FEATURES,
      { doc: document, win: window },
      { domDelayMs: 0 },
    );
    host.apply(state({ [VIDEO_CONTROLS.seekBar]: true }));
    const onPreview = q('#prev-card').querySelectorAll(`:scope > [data-instahost]`);
    const onOpen = q('#card').querySelectorAll(`:scope > [data-instahost]`);
    expect(onPreview.length).toBeGreaterThanOrEqual(2); // strip and seek bar
    for (const control of Array.from(onPreview)) expect(control.hasAttribute(PREVIEW_ATTR)).toBe(true);
    for (const control of Array.from(onOpen)) expect(control.hasAttribute(PREVIEW_ATTR)).toBe(false);

    // A story starts: the settle check is pending, and is dropped with the features.
    q('#open').dispatchEvent(new Event('play'));
    expect(q('#card').querySelector(STRIP_SELECTOR)?.hasAttribute(PREVIEW_ATTR)).toBe(false);
    host.apply(state({ [VIDEO_CONTROLS.enabled]: false, [VIDEO_SPEED.enabled]: false }));
    expect(document.querySelectorAll('[data-instahost]')).toHaveLength(0);
    expect(getLiveScopeCount()).toBe(baseline);
  });
});

beforeEach(() => fakeBrowser.reset());
