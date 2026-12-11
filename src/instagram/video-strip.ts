/**
 * The video control strip: one row of InstaHost buttons per video, beside
 * Instagram's own mute toggle (bottom right). Video speed, picture in picture
 * and any later on-video control add their button here instead of measuring
 * the player themselves, so a change in Instagram's player layout is fixed in
 * one place (VIDEO_SELECTORS, VIDEO_CONTROL_GAP).
 *
 * Each feature owns its own buttons and removes them with
 * releaseStripControl(); the strip goes away with its last button. Controls are
 * ordered by STRIP_ORDER, nearest the mute toggle first, whatever order the
 * features started in.
 */
import type { Scope } from '../core/scope';
import type { NavigationWatcher } from './navigation';
import { STORIES, VIDEO_CONTROL_GAP, VIDEO_SELECTORS } from './selectors';
import { pageKind } from './urls';

export const STRIP_ATTR = 'data-instahost-strip';
export const STRIP_SELECTOR = `[${STRIP_ATTR}]`;
/** Marks every InstaHost control drawn over a video (the strip, the seek bar), so story previews can hide them. */
export const ON_VIDEO_ATTR = 'data-instahost-on-video';
/** Set on a story-viewer control whose video is a neighbouring story's preview: hidden. */
export const PREVIEW_ATTR = 'data-instahost-preview';

/** Position of each control in the row, counted from the mute toggle outwards. */
export const STRIP_ORDER: Readonly<Record<string, number>> = {
  'video-speed': 1,
  'video-pip': 2,
};

/** How far above the video the anchor search looks for a wrapper of the same size. */
const ANCHOR_CLIMB = 20;
/** Pixels of difference still counted as "the same box" as the video. */
const SAME_BOX_SLACK = 2;

const sameBox = (a: DOMRect, b: DOMRect) =>
  Math.abs(a.left - b.left) <= SAME_BOX_SLACK &&
  Math.abs(a.top - b.top) <= SAME_BOX_SLACK &&
  Math.abs(a.width - b.width) <= SAME_BOX_SLACK &&
  Math.abs(a.height - b.height) <= SAME_BOX_SLACK;

/**
 * Where on-video controls sit: the highest positioned ancestor that still has
 * exactly the video's box. On Instagram the wrappers right around a video each
 * set `z-index: 0`, and the tap-to-pause layer (which also holds the mute
 * toggle) is a sibling branch several levels up, so controls placed in the
 * nearest wrapper are drawn under that layer and never get a click (seen live
 * on Reels, 2026-12-10). The highest same-size wrapper contains both the video
 * and that layer, so controls appended there come last and stack above it.
 *
 * The climb stops at a wrapper that holds another video, so each anchor holds
 * one video. When the video has no layout box (not rendered yet, or a test DOM
 * without layout), the nearest positioned ancestor within two levels is used;
 * callers re-check when the video plays and move their controls up. Null when
 * the video has none.
 */
export function videoAnchor(video: HTMLVideoElement, win: Window): HTMLElement | null {
  if (isGridPreview(video)) return null;
  let nearest: HTMLElement | null = null;
  let node = video.parentElement;
  for (let depth = 0; node && depth < 2; depth++, node = node.parentElement) {
    if (win.getComputedStyle(node).position !== 'static') {
      nearest = node;
      break;
    }
  }
  if (!nearest) return null;
  const box = video.getBoundingClientRect();
  if (box.width === 0 || box.height === 0) return nearest;
  let best = nearest;
  node = nearest.parentElement;
  for (let depth = 0; node && depth < ANCHOR_CLIMB; depth++, node = node.parentElement) {
    // A carousel's clipping frame has one slide's box but holds every slide's video.
    if (node === video.ownerDocument.body || !sameBox(node.getBoundingClientRect(), box)) break;
    if (node.querySelectorAll('video').length > 1) break;
    if (win.getComputedStyle(node).position !== 'static') best = node;
  }
  return best;
}

/** A muted hover preview in a grid of posts: it gets no video controls (they would only cover the tile). */
export function isGridPreview(video: HTMLVideoElement): boolean {
  return video.closest(VIDEO_SELECTORS.previewLink) !== null && video.closest(VIDEO_SELECTORS.realPlayer) === null;
}

export const STRIP_STYLES = `
${STRIP_SELECTOR} {
  position: absolute;
  right: var(--ih-strip-right, 48px);
  top: var(--ih-strip-top, auto);
  bottom: var(--ih-strip-bottom, 12px);
  transform: var(--ih-strip-shift, none);
  z-index: 2;
  display: flex;
  flex-direction: row-reverse;
  gap: 8px;
  pointer-events: none;
}
${STRIP_SELECTOR} > * { pointer-events: auto; }
[${ON_VIDEO_ATTR}][${PREVIEW_ATTR}] { display: none !important; }
`;

const px = (value: number) => `${Number(value.toFixed(1))}px`;

/**
 * Line the strip up to the left of Instagram's mute toggle, centred on it,
 * when the player has one. Reels and feed videos have the toggle at the
 * bottom right, stories in the header at the top right; the strip is pinned
 * to whichever edge is nearer, so it stays beside the toggle when the player
 * is resized.
 *
 * getBoundingClientRect() measures rendered pixels, after CSS transforms,
 * while the strip's offsets are in the anchor's own layout pixels. The story
 * viewer scales its cards while they slide between the preview and the
 * centre, so the measured distances are divided by the anchor's current
 * scale (rendered size over layout size). Offsets measured during the slide
 * left the buttons in the middle of the open story (owner's screenshot,
 * 2026-12-11). Safe to call again at any time; nothing changes when the
 * toggle cannot be measured.
 */
export function placeStrip(strip: HTMLElement): void {
  const anchor = strip.parentElement;
  if (!anchor) return;
  const audio = anchor.querySelector(VIDEO_SELECTORS.audioControl);
  const target = audio?.closest('button, [role="button"]') ?? audio;
  if (!target || target.closest('[data-instahost]')) return;
  const box = anchor.getBoundingClientRect();
  const rect = target.getBoundingClientRect();
  if (box.width === 0 || box.height === 0 || (rect.width === 0 && rect.height === 0)) return;
  const scaleX = anchor.offsetWidth > 0 ? box.width / anchor.offsetWidth : 1;
  const scaleY = anchor.offsetHeight > 0 ? box.height / anchor.offsetHeight : 1;
  const centre = rect.top + rect.height / 2;
  strip.style.setProperty('--ih-strip-right', px((box.right - rect.left) / scaleX + VIDEO_CONTROL_GAP));
  if (centre - box.top < box.bottom - centre) {
    strip.style.setProperty('--ih-strip-top', px((centre - box.top) / scaleY));
    strip.style.setProperty('--ih-strip-bottom', 'auto');
    strip.style.setProperty('--ih-strip-shift', 'translateY(-50%)');
  } else {
    strip.style.setProperty('--ih-strip-top', 'auto');
    strip.style.setProperty('--ih-strip-bottom', px((box.bottom - centre) / scaleY));
    strip.style.setProperty('--ih-strip-shift', 'translateY(50%)');
  }
}

/** A story-viewer video below this share of the largest story picture's area is a neighbour's preview. */
const PREVIEW_AREA_RATIO = 0.5;
/** Media covering this share of the window are a page backdrop, not a story. */
const BACKDROP_RATIO = 0.95;
/** Wait after a story starts or the viewer moves on, for the cards to finish sliding, before checking again. */
export const STORY_SETTLE_MS = 450;

function visibleArea(element: Element, win: Window): number {
  const rect = element.getBoundingClientRect();
  const width = Math.min(rect.right, win.innerWidth) - Math.max(rect.left, 0);
  const height = Math.min(rect.bottom, win.innerHeight) - Math.max(rect.top, 0);
  return width > 0 && height > 0 ? width * height : 0;
}

/**
 * On the story viewer, a test telling a neighbouring story's preview from the
 * story being watched; null on any other page. Instagram shows the previous
 * and next people's stories as small dimmed cards beside the open one, and
 * those cards hold videos of their own (owner's screenshot, 2026-12-11). A
 * video counts as a preview when it is drawn at less than half the size of
 * the largest story picture or video on the page. Measured as drawn, so a
 * card scaled down with a transform counts as small.
 */
export function storyPreviewTest(doc: Document, win: Window): ((video: HTMLVideoElement) => boolean) | null {
  if (pageKind(win.location.pathname) !== 'stories') return null;
  const backdrop = win.innerWidth * win.innerHeight * BACKDROP_RATIO;
  let largest = 0;
  for (const media of Array.from(doc.querySelectorAll(STORIES.anyMedia))) {
    if (media.closest('[data-instahost]')) continue;
    const area = visibleArea(media, win);
    if (area < backdrop && area > largest) largest = area;
  }
  return (video) => visibleArea(video, win) < largest * PREVIEW_AREA_RATIO;
}

/** Whether this video is a neighbouring story's preview in the story viewer (see storyPreviewTest). */
export function isStoryPreview(video: HTMLVideoElement, doc: Document, win: Window): boolean {
  return storyPreviewTest(doc, win)?.(video) ?? false;
}

/**
 * Hide on-video controls on story previews and show them on the story being
 * watched; outside the story viewer, show them all. Visible strips are placed
 * again, since the open story's card may have changed size.
 */
export function syncStoryPreviews(doc: Document, win: Window): void {
  const test = storyPreviewTest(doc, win);
  if (!test) {
    for (const control of Array.from(doc.querySelectorAll(`[${ON_VIDEO_ATTR}][${PREVIEW_ATTR}]`))) control.removeAttribute(PREVIEW_ATTR);
    return;
  }
  for (const control of Array.from(doc.querySelectorAll<HTMLElement>(`[${ON_VIDEO_ATTR}]`))) {
    const video = control.parentElement?.querySelector('video');
    if (!video) continue;
    const preview = test(video);
    control.toggleAttribute(PREVIEW_ATTR, preview);
    if (!preview && control.hasAttribute(STRIP_ATTR)) placeStrip(control);
  }
}

/**
 * Keep on-video controls on the story being watched: checked when a video
 * starts, after each move to another story, and once more when the cards
 * have finished sliding (one timer, restarted, never repeating). Listeners
 * and the timer belong to the caller's scope.
 */
export function watchStoryPreviews(doc: Document, win: Window, scope: Scope, nav: NavigationWatcher): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const check = () => {
    syncStoryPreviews(doc, win);
    scope.clearTimeout(timer);
    timer = scope.timeout(() => {
      timer = undefined;
      syncStoryPreviews(doc, win);
    }, STORY_SETTLE_MS);
  };
  scope.listen(
    doc,
    'play',
    (event) => {
      if (event.target instanceof HTMLVideoElement && pageKind(win.location.pathname) === 'stories') check();
    },
    { capture: true },
  );
  scope.add(
    nav.subscribe((url, previous) => {
      if (pageKind(url.pathname) === 'stories' || pageKind(previous.pathname) === 'stories') check();
    }),
  );
}

/**
 * The strip for this video, created when missing. Null when the video has no
 * player wrapper. `place` measures it again even when it exists (on play,
 * when the player's size is known).
 */
export function ensureStrip(video: HTMLVideoElement, doc: Document, win: Window, place = false): HTMLElement | null {
  const anchor = videoAnchor(video, win);
  if (!anchor) return null;
  let strip = anchor.querySelector<HTMLElement>(STRIP_SELECTOR);
  if (strip && strip.parentElement !== anchor) {
    // Made before the video had a layout box, in a lower wrapper: move it up.
    anchor.append(strip);
    place = true;
  }
  if (!strip) {
    strip = doc.createElement('div');
    strip.setAttribute('data-instahost', '');
    strip.setAttribute(STRIP_ATTR, '');
    strip.setAttribute(ON_VIDEO_ATTR, '');
    strip.toggleAttribute(PREVIEW_ATTR, isStoryPreview(video, doc, win));
    anchor.append(strip);
    place = true;
  }
  if (place) placeStrip(strip);
  return strip;
}

/** Add a feature's control to the strip, in its STRIP_ORDER place. */
export function addStripControl(strip: HTMLElement, control: HTMLElement, name: string): void {
  const order = STRIP_ORDER[name] ?? 99;
  control.style.order = String(order);
  strip.append(control);
}

/** Remove a control; the strip goes too once it holds nothing. */
export function releaseStripControl(control: Element): void {
  const strip = control.parentElement;
  control.remove();
  if (strip?.hasAttribute(STRIP_ATTR) && strip.childElementCount === 0) strip.remove();
}

/** The video a strip control belongs to. */
export function videoForControl(control: Element): HTMLVideoElement | null {
  const anchor = control.closest(STRIP_SELECTOR)?.parentElement;
  return anchor?.querySelector('video') ?? null;
}

/**
 * Keep a control's pointer and click events away from Instagram's own
 * play/pause and like handlers. `onClick` gets the clicked control.
 */
export function isolateControlEvents(
  listen: (type: string, handler: (event: Event) => void) => void,
  selector: string,
  onClick: (control: HTMLElement, event: Event) => void,
): void {
  const fromControl = (event: Event) => (event.target as Element | null)?.closest?.<HTMLElement>(selector) ?? null;
  listen('click', (event) => {
    const control = fromControl(event);
    if (!control) return;
    event.preventDefault();
    event.stopPropagation();
    onClick(control, event);
  });
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'dblclick', 'touchstart']) {
    listen(type, (event) => {
      if (fromControl(event)) event.stopPropagation();
    });
  }
}

/** Set on a strip while the pointer is anywhere over its player, overlays included. */
export const NEAR_ATTR = 'data-instahost-near';
/** A post or dialog is searched, then the climb stops; the page level is never searched. */
const HOVER_BOUNDARY = 'article, [role="dialog"]';
const PAGE_LEVEL = 'main, [role="main"], body, html';

const holdsPoint = (element: Element, x: number, y: number) => {
  const rect = element.getBoundingClientRect();
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
};

/**
 * Instagram lays transparent overlays over its videos, outside the player
 * wrapper that holds the strip, so `:hover` on that wrapper never fires.
 * One delegated pointer listener finds the strip of the player under the
 * pointer (a few levels up, never past a post or dialog) and marks it, so the
 * strip's controls show whenever the video is hovered, and places it again
 * as it appears. Where one level holds several players (the story viewer's
 * open story and its neighbours' previews, a carousel), the strip is the one
 * whose player is under the pointer, or none: taking the first in the page
 * showed the controls on a preview card (owner's screenshot, 2026-12-11).
 * Preview strips are never marked. Register the listeners through `listen`
 * so the caller's scope removes them.
 */
export function trackStripHover(
  doc: Document,
  win: Window,
  listen: (type: string, handler: (event: Event) => void) => void,
): void {
  let current: Element | null = null;
  let rechecked: Element | null = null;
  const mark = (strip: Element | null) => {
    if (strip === current) return;
    current?.removeAttribute(NEAR_ATTR);
    strip?.setAttribute(NEAR_ATTR, '');
    current = strip;
    if (strip instanceof HTMLElement) placeStrip(strip);
  };
  listen('pointerover', (event) => {
    const { clientX = 0, clientY = 0 } = event as PointerEvent;
    let node = event.target instanceof Element ? event.target : null;
    let found: Element | null = null;
    for (let depth = 0; node && depth < 8; depth++, node = node.parentElement) {
      if (node.matches(PAGE_LEVEL)) break;
      if (node.matches(STRIP_SELECTOR)) {
        found = node;
        break;
      }
      const strips = Array.from(node.querySelectorAll(STRIP_SELECTOR));
      if (strips.length === 1) {
        found = strips[0]!;
        break;
      }
      if (strips.length > 1) {
        found = strips.find((strip) => strip.parentElement && holdsPoint(strip.parentElement, clientX, clientY)) ?? null;
        break;
      }
      if (node.matches(HOVER_BOUNDARY)) break;
    }
    // A card marked as a preview while it was still sliding in: check again, once per card.
    if (found?.hasAttribute(PREVIEW_ATTR) && found !== rechecked) {
      rechecked = found;
      syncStoryPreviews(doc, win);
    }
    mark(found?.hasAttribute(PREVIEW_ATTR) ? null : found);
  });
  // Leaving the page clears it; moving between elements is handled by pointerover above.
  listen('pointerout', (event) => {
    if (!(event as PointerEvent).relatedTarget) mark(null);
  });
}
