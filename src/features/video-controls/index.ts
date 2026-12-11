/**
 * Video controls (FEATURES.md: reels.video-controls). Three independent
 * options for every video, reel and story:
 *
 * - Seek bar (reels.persistent-scrubber, the seek part of stories.playback):
 *   a native range input pinned to the bottom edge of the player. Its pointer
 *   and key events stop at the document, before Instagram's handlers, so
 *   dragging it never pauses, likes or skips a story.
 * - Picture in picture (stories.pip, reels.hold-controls-pip): a button in the
 *   shared video control strip. Shown only where the page may request it.
 * - Start every video muted (media.always-mute, reels.no-auto-unmute): each
 *   newly loaded source is muted once when it starts. Unmuting the current
 *   video with Instagram's own button is left alone.
 *
 * Stopping removes every control. Videos keep their current time and mute
 * state; a video open in picture in picture stays there until closed.
 */
import type { FeatureContext, FeatureModule } from '../../core/feature';
import {
  addStripControl,
  ensureStrip,
  isolateControlEvents,
  isStoryPreview,
  NEAR_ATTR,
  ON_VIDEO_ATTR,
  PREVIEW_ATTR,
  releaseStripControl,
  STRIP_SELECTOR,
  STRIP_STYLES,
  trackStripHover,
  videoAnchor,
  watchStoryPreviews,
} from '../../instagram/video-strip';
import { createIcon } from '../../ui/icons';
import { isReelsRoute, resolveMediaRef } from '../../instagram/media';
import { MediaApi, pageFetch, type MusicInfo } from '../../instagram/media-api';
import { writeClipboardText } from '../../ui/clipboard';
import { VIDEO_CONTROLS } from '../catalog';

export const SEEK_NAME = 'video-seek';
export const PIP_NAME = 'video-pip';
export const DATE_NAME = 'reel-date';
const DATE_SELECTOR = `[data-instahost-control="${DATE_NAME}"]`;
export const MUSIC_NAME = 'reel-music';
const MUSIC_SELECTOR = `[data-instahost-control="${MUSIC_NAME}"]`;

/** "Song – Artist" for a credited sound; just the title when no artist is named. */
export function musicText(music: MusicInfo): string {
  return music.artist ? `${music.title} – ${music.artist}` : music.title;
}

const reelDateFormat = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', year: 'numeric' });
/** "3 days ago · Dec 5, 2026" style text for a reel's posting time (epoch seconds). */
export function reelDateText(takenAt: number, now = Date.now()): string {
  const days = Math.floor((now - takenAt * 1000) / 86_400_000);
  const ago = days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : days < 30 ? `${days} days ago` : null;
  const date = reelDateFormat.format(new Date(takenAt * 1000));
  return ago ? `${ago} · ${date}` : date;
}
const SEEK_SELECTOR = `[data-instahost-control="${SEEK_NAME}"]`;
const PIP_SELECTOR = `[data-instahost-control="${PIP_NAME}"]`;
/** Seconds skipped by the arrow keys on the seek bar. */
export const SEEK_STEP = 5;

/** "0:07", "1:05", "1:02:03". */
export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** Whether this page may open picture in picture itself (not in Firefox). */
export function pipSupported(doc: Document): boolean {
  const d = doc as Document & { pictureInPictureEnabled?: boolean };
  return d.pictureInPictureEnabled === true && 'requestPictureInPicture' in HTMLVideoElement.prototype;
}

const STYLES = `${STRIP_STYLES}
${SEEK_SELECTOR} {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 3;
  height: 12px;
  display: flex;
  align-items: flex-end;
}
${SEEK_SELECTOR}[data-empty] { display: none; }
${SEEK_SELECTOR} input {
  -webkit-appearance: none;
  appearance: none;
  display: block;
  width: 100%;
  height: 12px;
  margin: 0;
  padding: 0;
  background: transparent;
  cursor: pointer;
  --ih-seek-fill: 0%;
}
${SEEK_SELECTOR} input::-webkit-slider-runnable-track {
  height: 3px;
  margin-top: 9px;
  background: linear-gradient(to right, rgba(255,255,255,0.95) var(--ih-seek-fill), rgba(255,255,255,0.35) var(--ih-seek-fill));
  transition: height 140ms cubic-bezier(0.16, 1, 0.3, 1), margin-top 140ms cubic-bezier(0.16, 1, 0.3, 1);
}
${SEEK_SELECTOR} input::-moz-range-track { height: 3px; background: rgba(255,255,255,0.35); }
${SEEK_SELECTOR} input::-moz-range-progress { height: 3px; background: rgba(255,255,255,0.95); }
${SEEK_SELECTOR} input::-webkit-slider-thumb {
  -webkit-appearance: none;
  width: 12px; height: 12px; margin-top: -4.5px;
  border-radius: 50%; background: #fff; border: 0;
  opacity: 0;
}
${SEEK_SELECTOR} input::-moz-range-thumb { width: 12px; height: 12px; border-radius: 50%; background: #fff; border: 0; opacity: 0; }
${SEEK_SELECTOR}:hover input::-webkit-slider-runnable-track,
${SEEK_SELECTOR} input:focus-visible::-webkit-slider-runnable-track { height: 5px; margin-top: 7px; }
${SEEK_SELECTOR}:hover input::-moz-range-track, ${SEEK_SELECTOR}:hover input::-moz-range-progress,
${SEEK_SELECTOR} input:focus-visible::-moz-range-track, ${SEEK_SELECTOR} input:focus-visible::-moz-range-progress { height: 5px; }
${SEEK_SELECTOR}:hover input::-webkit-slider-thumb, ${SEEK_SELECTOR} input:focus-visible::-webkit-slider-thumb { opacity: 1; }
${SEEK_SELECTOR}:hover input::-moz-range-thumb, ${SEEK_SELECTOR} input:focus-visible::-moz-range-thumb { opacity: 1; }
${SEEK_SELECTOR} input:focus-visible { outline: 2px solid #4cb5f9; outline-offset: -2px; }
${SEEK_SELECTOR} output {
  position: absolute;
  left: 8px;
  bottom: 14px;
  padding: 2px 6px;
  border-radius: 4px;
  background: rgba(0, 0, 0, 0.75);
  color: #fff;
  font: 600 11px/16px system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  font-variant-numeric: tabular-nums;
  opacity: 0;
  pointer-events: none;
  transition: opacity 140ms cubic-bezier(0.16, 1, 0.3, 1);
}
${SEEK_SELECTOR}:hover output, ${SEEK_SELECTOR}:focus-within output { opacity: 1; }
${DATE_SELECTOR} {
  position: absolute;
  top: 12px;
  left: 12px;
  z-index: 2;
  padding: 0 10px;
  height: 24px;
  border-radius: 12px;
  background: rgba(0, 0, 0, 0.6);
  color: #fff;
  font: 600 12px/24px system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  pointer-events: none;
}
${MUSIC_SELECTOR} {
  position: absolute;
  top: 12px;
  left: 12px;
  z-index: 2;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: min(70%, 320px);
  height: 24px;
  padding: 0 10px;
  border: 0;
  border-radius: 12px;
  background: rgba(0, 0, 0, 0.6);
  color: #fff;
  font: 600 12px/24px system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  cursor: pointer;
}
${MUSIC_SELECTOR}[data-below-date] { top: 44px; }
${MUSIC_SELECTOR} span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
${MUSIC_SELECTOR}:hover { background: rgba(0, 0, 0, 0.8); }
${MUSIC_SELECTOR}:focus-visible { outline: 2px solid #4cb5f9; outline-offset: 2px; }
${PIP_SELECTOR} {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 0;
  border-radius: 14px;
  background: rgba(38, 38, 38, 0.8);
  color: #fff;
  cursor: pointer;
  opacity: 0;
  transition: opacity 140ms cubic-bezier(0.16, 1, 0.3, 1);
}
:hover > ${STRIP_SELECTOR} > ${PIP_SELECTOR}, [${NEAR_ATTR}] > ${PIP_SELECTOR}, ${PIP_SELECTOR}:focus-visible, ${PIP_SELECTOR}[aria-pressed="true"] { opacity: 0.9; }
${PIP_SELECTOR}:hover { opacity: 1; }
${PIP_SELECTOR}:focus-visible { opacity: 1; outline: 2px solid #4cb5f9; outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) {
  ${SEEK_SELECTOR} input::-webkit-slider-runnable-track, ${SEEK_SELECTOR} output, ${PIP_SELECTOR} { transition: none; }
}
`;

function startVideoControls(ctx: FeatureContext): void {
  const { doc, win, scope, values, dom, nav } = ctx;
  const seekOn = values[VIDEO_CONTROLS.seekBar] === true;
  const pipOn = values[VIDEO_CONTROLS.pip] === true && pipSupported(doc);
  const muteOn = values[VIDEO_CONTROLS.alwaysMute] === true;
  const dateOn = values[VIDEO_CONTROLS.reelDate] === true;
  const musicOn = values[VIDEO_CONTROLS.reelMusic] === true;

  /** Seek inputs by video, so media events find theirs without a query. Weak: recycled players drop out. */
  const seekFor = new WeakMap<HTMLVideoElement, HTMLInputElement>();
  /** The source each video was last muted for. */
  const mutedSource = new WeakMap<HTMLVideoElement, string>();
  let dragging: HTMLInputElement | null = null;

  const videoOf = (input: Element): HTMLVideoElement | null =>
    input.closest(SEEK_SELECTOR)?.parentElement?.querySelector('video') ?? null;

  const render = (video: HTMLVideoElement, input: HTMLInputElement) => {
    const wrap = input.parentElement!;
    const duration = video.duration;
    const usable = Number.isFinite(duration) && duration > 0;
    wrap.toggleAttribute('data-empty', !usable);
    if (!usable) return;
    const time = Math.min(video.currentTime, duration);
    input.max = String(duration);
    if (dragging !== input) input.value = String(time);
    const shown = dragging === input ? Number(input.value) : time;
    const text = `${formatTime(shown)} of ${formatTime(duration)}`;
    input.setAttribute('aria-valuetext', text);
    input.style.setProperty('--ih-seek-fill', `${(shown / duration) * 100}%`);
    const output = wrap.querySelector('output');
    if (output) output.textContent = `${formatTime(shown)} / ${formatTime(duration)}`;
  };

  const ensureSeek = (video: HTMLVideoElement) => {
    const anchor = videoAnchor(video, win);
    if (!anchor) return;
    let input = anchor.querySelector<HTMLInputElement>(`${SEEK_SELECTOR} input`);
    // Made before the video had a layout box, in a lower wrapper: move it up.
    if (input && input.parentElement!.parentElement !== anchor) anchor.append(input.parentElement!);
    if (!input) {
      const wrap = doc.createElement('div');
      wrap.setAttribute('data-instahost', '');
      wrap.setAttribute('data-instahost-control', SEEK_NAME);
      wrap.setAttribute(ON_VIDEO_ATTR, '');
      wrap.toggleAttribute(PREVIEW_ATTR, isStoryPreview(video, doc, win));
      input = doc.createElement('input');
      input.type = 'range';
      input.min = '0';
      input.step = 'any';
      input.setAttribute('aria-label', 'Seek video');
      const output = doc.createElement('output');
      output.setAttribute('aria-hidden', 'true');
      wrap.append(input, output);
      // Instagram pauses a story while the pointer is held and skips on clicks;
      // none of that may happen on the seek bar. The events are stopped here, at
      // the wrapper, so they still reach the range input first: stopping them
      // earlier (on the document, while capturing) kept the browser from ever
      // starting a drag. Listeners live and die with the wrapper.
      const held = input;
      for (const type of ['pointerdown', 'mousedown', 'touchstart']) {
        wrap.addEventListener(type, (event) => {
          event.stopPropagation();
          dragging = held;
        });
      }
      for (const type of ['pointerup', 'mouseup', 'touchend', 'click', 'dblclick', 'pointercancel']) {
        wrap.addEventListener(type, (event) => event.stopPropagation());
      }
      anchor.append(wrap);
    }
    seekFor.set(video, input);
    render(video, input);
  };

  const pipLabel = (control: HTMLElement, active: boolean) => {
    control.setAttribute('aria-pressed', String(active));
    control.setAttribute('aria-label', active ? 'Close picture in picture' : 'Picture in picture');
    control.title = active ? 'Close picture in picture' : 'Picture in picture';
  };

  const ensurePip = (video: HTMLVideoElement, place = false) => {
    const strip = ensureStrip(video, doc, win, place);
    if (!strip || strip.querySelector(`:scope > ${PIP_SELECTOR}`)) return;
    const control = doc.createElement('button');
    control.type = 'button';
    control.setAttribute('data-instahost', '');
    control.setAttribute('data-instahost-control', PIP_NAME);
    control.append(createIcon(doc, 'pip', 18));
    pipLabel(control, doc.pictureInPictureElement === video);
    addStripControl(strip, control, PIP_NAME);
  };

  const muteIfNew = (video: HTMLVideoElement) => {
    const source = video.currentSrc || video.src || '';
    if (mutedSource.get(video) === source) return;
    mutedSource.set(video, source);
    video.muted = true;
  };

  const process = (roots: readonly Element[]) => {
    for (const root of roots) {
      const videos = root instanceof HTMLVideoElement ? [root] : Array.from(root.querySelectorAll('video'));
      for (const video of videos) {
        if (seekOn) ensureSeek(video);
        if (pipOn) ensurePip(video);
      }
    }
  };

  // Media events do not bubble, but capture listeners on the document see them.
  const capture = { capture: true } as const;
  if (seekOn || pipOn) {
    // A video found before it had a layout box got the fallback anchor; once it
    // plays its box is known, and the controls move above Instagram's tap layer.
    scope.listen(
      doc,
      'play',
      (event) => {
        const video = event.target;
        if (!(video instanceof HTMLVideoElement)) return;
        if (seekOn) ensureSeek(video);
        if (pipOn) ensurePip(video, true);
      },
      capture,
    );
    // In the story viewer, only the open story keeps its controls, not the neighbours' preview cards.
    watchStoryPreviews(doc, win, scope, nav);
  }
  if (seekOn) {
    for (const type of ['timeupdate', 'durationchange', 'loadedmetadata', 'emptied', 'seeked']) {
      scope.listen(
        doc,
        type,
        (event) => {
          const video = event.target;
          if (!(video instanceof HTMLVideoElement)) return;
          const input = seekFor.get(video);
          if (input?.isConnected) render(video, input);
        },
        capture,
      );
    }
    scope.listen(
      doc,
      'input',
      (event) => {
        const input = event.target;
        if (!(input instanceof HTMLInputElement) || !input.closest(SEEK_SELECTOR)) return;
        const video = videoOf(input);
        if (!video) return;
        video.currentTime = Number(input.value);
        render(video, input);
      },
      capture,
    );
    // Releasing the pointer anywhere ends a drag. Nothing is stopped here: the
    // bar's own wrapper stops these events (see ensureSeek).
    for (const type of ['pointerup', 'mouseup', 'touchend', 'pointercancel']) {
      scope.listen(doc, type, () => void (dragging = null), capture);
    }
    scope.listen(
      doc,
      'keydown',
      (event) => {
        const input = event.target;
        if (!(input instanceof HTMLInputElement) || !input.closest(SEEK_SELECTOR)) return;
        event.stopPropagation();
        const video = videoOf(input);
        if (!video || !Number.isFinite(video.duration)) return;
        const moves: Record<string, number> = {
          ArrowLeft: video.currentTime - SEEK_STEP,
          ArrowDown: video.currentTime - SEEK_STEP,
          ArrowRight: video.currentTime + SEEK_STEP,
          ArrowUp: video.currentTime + SEEK_STEP,
          Home: 0,
          End: video.duration,
        };
        const target = moves[event.key];
        if (target === undefined) return;
        event.preventDefault();
        video.currentTime = Math.max(0, Math.min(video.duration, target));
        render(video, input);
      },
      capture,
    );
  }

  if (pipOn) {
    isolateControlEvents(
      (type, handler) => scope.listen(doc, type, handler, capture),
      PIP_SELECTOR,
      (control) => {
        const video = control.closest(STRIP_SELECTOR)?.parentElement?.querySelector('video');
        if (!video) return;
        if (doc.pictureInPictureElement === video) {
          void doc.exitPictureInPicture().catch(() => ctx.warn('picture in picture: exit failed'));
          return;
        }
        // Instagram may disable it on its players; the user asked for it explicitly.
        video.disablePictureInPicture = false;
        void video.requestPictureInPicture().catch(() => ctx.warn('picture in picture: request refused'));
      },
    );
    const sync = () => {
      for (const control of Array.from(doc.querySelectorAll<HTMLElement>(PIP_SELECTOR))) {
        const video = control.closest(STRIP_SELECTOR)?.parentElement?.querySelector('video');
        pipLabel(control, !!video && doc.pictureInPictureElement === video);
      }
    };
    scope.listen(doc, 'enterpictureinpicture', sync, capture);
    scope.listen(doc, 'leavepictureinpicture', sync, capture);
  }

  if (muteOn) {
    const onStart = (event: Event) => {
      if (event.target instanceof HTMLVideoElement) muteIfNew(event.target);
    };
    scope.listen(doc, 'loadedmetadata', onStart, capture);
    scope.listen(doc, 'play', onStart, capture);
    for (const video of Array.from(doc.querySelectorAll('video'))) muteIfNew(video);
  }

  if (dateOn || musicOn) {
    const api = new MediaApi({ fetch: pageFetch() });
    scope.listen(
      doc,
      'play',
      (event) => {
        const video = event.target;
        if (!(video instanceof HTMLVideoElement) || !isReelsRoute(win.location.pathname)) return;
        const anchor = videoAnchor(video, win);
        if (!anchor) return;
        // The reel item is the nearest ancestor that names a reel (its own link, or the page's when centered).
        let ref = null;
        for (let el = video.parentElement, depth = 0; el && depth < 8 && !el.matches('main, body'); el = el.parentElement, depth++) {
          ref = resolveMediaRef({ element: el, surface: 'reels' }, win);
          if (ref) break;
        }
        if (!ref) return;
        // Already asked for this reel, whether or not it had anything to show.
        if (anchor.dataset.instahostInfoFor === ref.shortcode) return;
        anchor.querySelector(DATE_SELECTOR)?.remove();
        anchor.querySelector(MUSIC_SELECTOR)?.remove();
        anchor.dataset.instahostInfoFor = ref.shortcode;
        // MediaApi caches answers, so replaying a reel asks nothing new.
        void api.mediaInfo(ref.shortcode).then(
          (info) => {
            if (scope.disposed || !anchor.isConnected || anchor.dataset.instahostInfoFor !== ref.shortcode) return;
            if (dateOn && info.stats.takenAt !== null && !anchor.querySelector(`:scope > ${DATE_SELECTOR}`)) {
              const pill = doc.createElement('span');
              pill.setAttribute('data-instahost', '');
              pill.setAttribute('data-instahost-control', DATE_NAME);
              pill.dataset.code = ref.shortcode;
              pill.textContent = reelDateText(info.stats.takenAt);
              anchor.append(pill);
            }
            if (musicOn && info.music && !anchor.querySelector(`:scope > ${MUSIC_SELECTOR}`)) {
              const label = musicText(info.music);
              const button = doc.createElement('button');
              button.type = 'button';
              button.setAttribute('data-instahost', '');
              button.setAttribute('data-instahost-control', MUSIC_NAME);
              button.dataset.code = ref.shortcode;
              // Sits under the date when the date is shown too.
              if (dateOn) button.dataset.belowDate = '';
              button.dataset.label = label;
              button.setAttribute('aria-label', `${info.music.kind === 'original' ? 'Original audio' : 'Song'}: ${label}. Copy the name`);
              button.title = 'Copy the name';
              button.append(createIcon(doc, 'music', 14));
              const text = doc.createElement('span');
              text.textContent = label;
              button.append(text);
              anchor.append(button);
            }
          },
          () => undefined,
        );
      },
      { capture: true },
    );
  }

  if (musicOn) {
    isolateControlEvents(
      (type, handler) => scope.listen(doc, type, handler, { capture: true }),
      MUSIC_SELECTOR,
      (control) => {
        const label = control.dataset.label ?? '';
        const text = control.querySelector('span');
        if (!label || !text) return;
        void writeClipboardText(label, doc).then((copied) => {
          if (scope.disposed || !control.isConnected) return;
          text.textContent = copied ? 'Copied' : 'Could not copy';
          scope.timeout(() => {
            if (control.isConnected) text.textContent = label;
          }, 1500);
        });
      },
    );
  }

  scope.add(() => {
    for (const pill of Array.from(doc.querySelectorAll(DATE_SELECTOR))) pill.remove();
    for (const song of Array.from(doc.querySelectorAll(MUSIC_SELECTOR))) song.remove();
    for (const anchor of Array.from(doc.querySelectorAll<HTMLElement>('[data-instahost-info-for]'))) delete anchor.dataset.instahostInfoFor;
    for (const wrap of Array.from(doc.querySelectorAll(SEEK_SELECTOR))) wrap.remove();
    for (const control of Array.from(doc.querySelectorAll(PIP_SELECTOR))) releaseStripControl(control);
    dragging = null;
  });

  if (seekOn || pipOn) {
    scope.add(dom.subscribe(process));
    if (doc.body) process([doc.body]);
    if (pipOn) trackStripHover(doc, win, (type, handler) => scope.listen(doc, type, handler, { capture: true }));
  }

  // Keyboard shortcuts: one listener on the document, acting on the video being watched.
  if (values[VIDEO_CONTROLS.keys] === true) {
    scope.listen(
      doc,
      'keydown',
      (event) => {
        const key = event as KeyboardEvent;
        const action = shortcutFor(key);
        if (!action || isTypingTarget(key.target)) return;
        const video = currentVideo(doc, win);
        if (!video) return;
        key.preventDefault();
        key.stopPropagation();
        runShortcut(video, action);
      },
      { capture: true },
    );
  }
}

export type ShortcutAction = 'toggle-play' | 'toggle-mute' | 'back' | 'forward';

/** K, M, J and L without modifiers; anything else is left to Instagram and the browser. */
export function shortcutFor(event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'repeat'>): ShortcutAction | null {
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  switch (event.key.toLowerCase()) {
    case 'k':
      return event.repeat ? null : 'toggle-play';
    case 'm':
      return event.repeat ? null : 'toggle-mute';
    case 'j':
      return 'back';
    case 'l':
      return 'forward';
    default:
      return null;
  }
}

/** Text fields, message boxes and InstaHost's own inputs keep every key. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!target || typeof (target as Element).closest !== 'function') return false;
  const element = target as Element;
  if (element.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="textbox"]')) return true;
  return (element as HTMLElement).isContentEditable === true;
}

/**
 * The video being watched: a playing one in view, else the one with the
 * largest visible area. Videos with no size (hidden players) are skipped.
 */
export function currentVideo(doc: Document, win: Window): HTMLVideoElement | null {
  let best: HTMLVideoElement | null = null;
  let bestScore = 0;
  for (const video of Array.from(doc.querySelectorAll<HTMLVideoElement>('video'))) {
    if (video.closest('[data-instahost]')) continue;
    const rect = video.getBoundingClientRect();
    const width = Math.max(0, Math.min(rect.right, win.innerWidth) - Math.max(rect.left, 0));
    const height = Math.max(0, Math.min(rect.bottom, win.innerHeight) - Math.max(rect.top, 0));
    const area = width * height;
    if (area <= 0) continue;
    const score = area * (video.paused ? 1 : 4);
    if (score > bestScore) {
      best = video;
      bestScore = score;
    }
  }
  return best;
}

export function runShortcut(video: HTMLVideoElement, action: ShortcutAction): void {
  switch (action) {
    case 'toggle-play':
      if (video.paused) void video.play()?.catch(() => undefined);
      else video.pause();
      break;
    case 'toggle-mute':
      video.muted = !video.muted;
      break;
    case 'back':
    case 'forward': {
      const duration = Number.isFinite(video.duration) ? video.duration : Infinity;
      const next = video.currentTime + (action === 'back' ? -5 : 5);
      video.currentTime = Math.max(0, Math.min(duration, next));
      break;
    }
  }
}

export const videoControlsModule: FeatureModule = {
  id: VIDEO_CONTROLS.id,
  styles: STYLES,
  start: startVideoControls,
};
