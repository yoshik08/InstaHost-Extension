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
import { VIDEO_CONTROL_GAP, VIDEO_SELECTORS } from './selectors';

export const STRIP_ATTR = 'data-instahost-strip';
export const STRIP_SELECTOR = `[${STRIP_ATTR}]`;

/** Position of each control in the row, counted from the mute toggle outwards. */
export const STRIP_ORDER: Readonly<Record<string, number>> = {
  'video-speed': 1,
  'video-pip': 2,
};

/**
 * The video's nearest positioned ancestor within two levels: the player
 * wrapper, where on-video controls can sit. Null when the video has none.
 */
export function videoAnchor(video: HTMLVideoElement, win: Window): HTMLElement | null {
  let node = video.parentElement;
  for (let depth = 0; node && depth < 2; depth++, node = node.parentElement) {
    if (win.getComputedStyle(node).position !== 'static') return node;
  }
  return null;
}

export const STRIP_STYLES = `
${STRIP_SELECTOR} {
  position: absolute;
  right: var(--ih-strip-right, 48px);
  bottom: var(--ih-strip-bottom, 12px);
  z-index: 2;
  display: flex;
  flex-direction: row-reverse;
  gap: 8px;
  pointer-events: none;
}
${STRIP_SELECTOR} > * { pointer-events: auto; }
`;

/** Line the strip up to the left of Instagram's mute toggle, when the player has one. */
function placeBesideAudio(anchor: HTMLElement, strip: HTMLElement): void {
  const audio = anchor.querySelector(VIDEO_SELECTORS.audioControl);
  const target = audio?.closest('button, [role="button"]') ?? audio;
  if (!target || target.closest('[data-instahost]')) return;
  const box = anchor.getBoundingClientRect();
  const rect = target.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return;
  strip.style.setProperty('--ih-strip-right', `${Math.round(box.right - rect.left + VIDEO_CONTROL_GAP)}px`);
  strip.style.setProperty('--ih-strip-bottom', `${Math.round(box.bottom - rect.bottom)}px`);
}

/** The strip for this video, created when missing. Null when the video has no player wrapper. */
export function ensureStrip(video: HTMLVideoElement, doc: Document, win: Window): HTMLElement | null {
  const anchor = videoAnchor(video, win);
  if (!anchor) return null;
  let strip = anchor.querySelector<HTMLElement>(`:scope > ${STRIP_SELECTOR}`);
  if (!strip) {
    strip = doc.createElement('div');
    strip.setAttribute('data-instahost', '');
    strip.setAttribute(STRIP_ATTR, '');
    anchor.append(strip);
    placeBesideAudio(anchor, strip);
  }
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

/**
 * Instagram lays transparent overlays over its videos, outside the player
 * wrapper that holds the strip, so `:hover` on that wrapper never fires.
 * One delegated pointer listener finds the strip nearest the pointer (a few
 * levels up, never past a post or dialog) and marks it, so the strip's
 * controls show whenever the video is hovered. Returns nothing; register the
 * listener through `listen` so the caller's scope removes it.
 */
export function trackStripHover(doc: Document, listen: (type: string, handler: (event: Event) => void) => void): void {
  let current: Element | null = null;
  const mark = (strip: Element | null) => {
    if (strip === current) return;
    current?.removeAttribute(NEAR_ATTR);
    strip?.setAttribute(NEAR_ATTR, '');
    current = strip;
  };
  listen('pointerover', (event) => {
    let node = event.target instanceof Element ? event.target : null;
    let found: Element | null = null;
    for (let depth = 0; node && depth < 8 && !found; depth++, node = node.parentElement) {
      if (node.matches(PAGE_LEVEL)) break;
      found = node.matches(STRIP_SELECTOR) ? node : node.querySelector(STRIP_SELECTOR);
      if (node.matches(HOVER_BOUNDARY)) break;
    }
    mark(found);
  });
  // Leaving the page clears it; moving between elements is handled by pointerover above.
  listen('pointerout', (event) => {
    if (!(event as PointerEvent).relatedTarget) mark(null);
  });
}
