/**
 * Video speed (FEATURES.md: reels.playback-speed). A small speed button on
 * every video, reel and story, drawn like Instagram's own on-video controls
 * (a dark translucent pill), beside the mute control. Clicking it
 * steps through the speeds; the choice applies to every video on the page and
 * to each new video as it starts. With "Remember my speed" it is kept for the
 * confirmed account, under accountDataKey(account, 'videoSpeed').
 *
 * Stopping removes the buttons and puts every video it changed back to 1x.
 */
import type { FeatureContext, FeatureModule } from '../../core/feature';
import { accountDataKey } from '../../core/settings/store';
import { storage } from 'wxt/utils/storage';
import {
  addStripControl,
  ensureStrip,
  isolateControlEvents,
  NEAR_ATTR,
  releaseStripControl,
  STRIP_SELECTOR,
  STRIP_STYLES,
  trackStripHover,
  watchStoryPreviews,
} from '../../instagram/video-strip';
import { VIDEO_SPEED } from '../catalog';

export const SPEEDS = [1, 1.25, 1.5, 2, 0.5] as const;
export const CONTROL_NAME = 'video-speed';
const CONTROL_SELECTOR = `[data-instahost-control="${CONTROL_NAME}"]`;

export function nextSpeed(current: number): number {
  const index = SPEEDS.indexOf(current as (typeof SPEEDS)[number]);
  return SPEEDS[(index + 1) % SPEEDS.length] ?? 1;
}

export function speedLabel(speed: number): string {
  return `${speed}×`;
}

const STYLES = `${STRIP_STYLES}
/* In the video control strip beside Instagram's audio control (bottom right),
   sized to its 28px circle. At 1x it shows only while the video is hovered or
   the button has focus. */
${CONTROL_SELECTOR} {
  min-width: 28px;
  height: 28px;
  padding: 0 8px;
  border: 0;
  border-radius: 14px;
  background: rgba(38, 38, 38, 0.8);
  color: #fff;
  font: 600 12px/28px system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  opacity: 0;
  transition: opacity 140ms cubic-bezier(0.16, 1, 0.3, 1);
}
:hover > ${STRIP_SELECTOR} > ${CONTROL_SELECTOR}, [${NEAR_ATTR}] > ${CONTROL_SELECTOR}, ${CONTROL_SELECTOR}:focus-visible, ${CONTROL_SELECTOR}[data-changed] { opacity: 0.9; }
${CONTROL_SELECTOR}:hover { opacity: 1; }
${CONTROL_SELECTOR}:focus-visible { opacity: 1; outline: 2px solid #4cb5f9; outline-offset: 2px; }
${CONTROL_SELECTOR}[data-changed] { background: rgba(0, 0, 0, 0.85); }
@media (prefers-reduced-motion: reduce) { ${CONTROL_SELECTOR} { transition: none; } }
`;

function startVideoSpeed(ctx: FeatureContext): void {
  const { doc, win, scope, values, dom, nav, account } = ctx;
  const remember = values[VIDEO_SPEED.remember] === true && account !== null;
  const key = account ? accountDataKey(account, 'videoSpeed') : null;
  let speed = 1;
  const changed = new Set<HTMLVideoElement>();

  const apply = (video: HTMLVideoElement) => {
    if (video.playbackRate === speed) return;
    video.playbackRate = speed;
    if (speed !== 1) changed.add(video);
  };
  const label = (control: HTMLElement) => {
    control.textContent = speedLabel(speed);
    control.setAttribute('aria-label', `Playback speed ${speedLabel(speed)}. Change speed`);
    control.toggleAttribute('data-changed', speed !== 1);
  };
  const applyAll = () => {
    for (const video of Array.from(doc.querySelectorAll('video'))) apply(video);
    for (const control of Array.from(doc.querySelectorAll<HTMLElement>(CONTROL_SELECTOR))) label(control);
  };

  const ensureControl = (video: HTMLVideoElement, place = false) => {
    apply(video);
    const strip = ensureStrip(video, doc, win, place);
    if (!strip || strip.querySelector(`:scope > ${CONTROL_SELECTOR}`)) return;
    const control = doc.createElement('button');
    control.type = 'button';
    control.setAttribute('data-instahost', '');
    control.setAttribute('data-instahost-control', CONTROL_NAME);
    label(control);
    addStripControl(strip, control, CONTROL_NAME);
  };

  const process = (roots: readonly Element[]) => {
    for (const root of roots) {
      if (root instanceof HTMLVideoElement) ensureControl(root);
      for (const video of Array.from(root.querySelectorAll('video'))) ensureControl(video);
    }
  };

  // Media events do not bubble, but capture listeners on the document see them.
  const onMedia = (event: Event) => {
    if (event.target instanceof HTMLVideoElement) apply(event.target);
  };
  // On play the video's box is known: the button moves above Instagram's tap layer if it was placed early.
  scope.listen(
    doc,
    'play',
    (event) => {
      if (event.target instanceof HTMLVideoElement) ensureControl(event.target, true);
    },
    { capture: true },
  );
  scope.listen(doc, 'loadedmetadata', onMedia, { capture: true });
  // Show the strip while the video is hovered, overlays included.
  trackStripHover(doc, win, (type, handler) => scope.listen(doc, type, handler, { capture: true }));
  // In the story viewer, only the open story keeps its buttons, not the neighbours' preview cards.
  watchStoryPreviews(doc, win, scope, nav);

  // The button's clicks never reach Instagram's own play/pause handlers.
  isolateControlEvents(
    (type, handler) => scope.listen(doc, type, handler, { capture: true }),
    CONTROL_SELECTOR,
    () => {
      speed = nextSpeed(speed);
      applyAll();
      if (remember && key) void storage.setItem(key, speed);
    },
  );

  scope.add(() => {
    for (const control of Array.from(doc.querySelectorAll(CONTROL_SELECTOR))) releaseStripControl(control);
    for (const video of changed) {
      if (video.isConnected) video.playbackRate = 1;
    }
    changed.clear();
  });

  scope.add(
    dom.subscribe((roots) => {
      // Videos Instagram removed (Reels recycles them while scrolling) need no reset: let them go.
      for (const video of changed) if (!video.isConnected) changed.delete(video);
      process(roots);
    }),
  );
  if (doc.body) process([doc.body]);

  if (remember && key) {
    void storage.getItem<number>(key).then((stored) => {
      if (scope.disposed || typeof stored !== 'number' || !SPEEDS.includes(stored as (typeof SPEEDS)[number])) return;
      speed = stored;
      applyAll();
    });
  }
}

export const videoSpeedModule: FeatureModule = {
  id: VIDEO_SPEED.id,
  styles: STYLES,
  start: startVideoSpeed,
};
