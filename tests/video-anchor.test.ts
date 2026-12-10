import { beforeEach, describe, expect, it } from 'vitest';
import { ensureStrip, STRIP_SELECTOR, videoAnchor } from '../src/instagram/video-strip';

const box = (el: Element, left: number, top: number, width: number, height: number) => {
  (el as HTMLElement).getBoundingClientRect = () =>
    ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
};
const q = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

/**
 * Instagram's Reels player as seen live on 2026-12-10: the video sits in
 * several `position: relative; z-index: 0` wrappers, and the tap-to-pause layer
 * (with the mute toggle) is a sibling branch of the outermost same-size wrapper.
 */
const reelPlayer = () => {
  document.body.innerHTML = `
    <div id="item" style="position: relative">
      <div id="outer" style="position: relative">
        <div id="mid" style="position: relative; z-index: 0">
          <div id="inner" style="position: relative; z-index: 0"><div id="static" style="position: static"><video></video></div></div>
        </div>
        <div id="layer" style="position: absolute" role="presentation">
          <div role="button"><button><svg aria-label="Audio is muted"></svg></button></div>
        </div>
      </div>
      <div id="caption">caption</div>
    </div>`;
  for (const id of ['outer', 'mid', 'inner', 'static', 'layer']) box(q(`#${id}`), 100, 10, 500, 900);
  box(q('video'), 100, 10, 500, 900);
  box(q('#item'), 100, 10, 560, 960);
};

beforeEach(() => {
  document.body.innerHTML = '';
});

describe('videoAnchor', () => {
  it('climbs to the highest same-size positioned wrapper, which also holds Instagram’s tap layer', () => {
    reelPlayer();
    const anchor = videoAnchor(q<HTMLVideoElement>('video'), window);
    expect(anchor?.id).toBe('outer');
    expect(anchor?.contains(q('#layer'))).toBe(true);
  });

  it('puts the strip after the tap layer, so it stacks above it', () => {
    reelPlayer();
    const strip = ensureStrip(q<HTMLVideoElement>('video'), document, window)!;
    expect(strip.parentElement?.id).toBe('outer');
    expect(q('#layer').compareDocumentPosition(strip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('falls back to the nearest wrapper without a layout box, then moves the strip up once there is one', () => {
    reelPlayer();
    const video = q<HTMLVideoElement>('video');
    box(video, 0, 0, 0, 0);
    const early = ensureStrip(video, document, window)!;
    expect(early.parentElement?.id).toBe('inner');
    box(video, 100, 10, 500, 900);
    const later = ensureStrip(video, document, window)!;
    expect(later).toBe(early);
    expect(later.parentElement?.id).toBe('outer');
    expect(document.querySelectorAll(STRIP_SELECTOR)).toHaveLength(1);
  });

  it('stops below a carousel frame that holds another slide’s video', () => {
    document.body.innerHTML = `
      <div id="frame" style="position: relative">
        <div id="slide1" style="position: relative"><video id="a"></video></div>
        <div id="slide2" style="position: relative"><video id="b"></video></div>
      </div>`;
    for (const id of ['frame', 'slide1', 'a']) box(q(`#${id}`), 0, 0, 400, 400);
    box(q('#slide2'), 400, 0, 400, 400);
    box(q('#b'), 400, 0, 400, 400);
    expect(videoAnchor(q<HTMLVideoElement>('#a'), window)?.id).toBe('slide1');
  });

  it('stops at a wrapper larger than the video', () => {
    reelPlayer();
    box(q('#outer'), 100, 10, 560, 960);
    expect(videoAnchor(q<HTMLVideoElement>('video'), window)?.id).toBe('mid');
  });
});
