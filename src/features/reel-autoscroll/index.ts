/**
 * Reels auto-scroll (FEATURES.md: reels.auto-scroll). In the Reels viewer,
 * when the playing reel has played the chosen number of times, the next reel
 * is scrolled into view (and sponsored reels are skipped, as an option).
 * Instagram loops reels, so a completed play is seen as the playing video's
 * time jumping back to the start (or an `ended` event). A paused reel never
 * moves on, and nothing happens while the tab is hidden.
 */
import type { FeatureContext, FeatureModule } from '../../core/feature';
import { findUnits, isReelsRoute } from '../../instagram/media';
import { CLEAN_FEED as CLEAN_FEED_LABELS } from '../../instagram/selectors';
import { REEL_AUTOSCROLL } from '../catalog';

/** Whether a reel carries a "Sponsored" label as the whole text of one element. */
export function isSponsored(unit: Element): boolean {
  for (const element of Array.from(unit.querySelectorAll('span, div, a'))) {
    if (element.childElementCount > 0) continue;
    if ((CLEAN_FEED_LABELS.sponsoredLabels as readonly string[]).includes(element.textContent?.trim() ?? '')) return true;
  }
  return false;
}

function startReelAutoScroll(ctx: FeatureContext): void {
  const { doc, win, scope, values } = ctx;
  const plays = Math.max(1, Number(values[REEL_AUTOSCROLL.plays] ?? 1));
  const skipSponsored = values[REEL_AUTOSCROLL.skipSponsored] === true;
  const lastTime = new WeakMap<HTMLVideoElement, number>();
  const completed = new WeakMap<HTMLVideoElement, number>();

  /** The nearest ancestor that really scrolls vertically, or null when the page itself scrolls. */
  const scrollerOf = (element: Element): Element | null => {
    for (let el = element.parentElement; el && el !== doc.body && el !== doc.documentElement; el = el.parentElement) {
      const overflow = win.getComputedStyle(el).overflowY;
      if ((overflow === 'auto' || overflow === 'scroll' || overflow === 'overlay') && el.scrollHeight > el.clientHeight + 1) return el;
    }
    return null;
  };

  /**
   * Bring a reel to the top of its own scroller. Only that scroller moves:
   * scrollIntoView would also scroll the page and every other ancestor, which
   * left the viewer parked above the first reel.
   */
  const scrollTo = (next: Element) => {
    const behavior = win.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true ? 'auto' : 'smooth';
    const scroller = scrollerOf(next);
    if (scroller) {
      scroller.scrollTo({ top: scroller.scrollTop + next.getBoundingClientRect().top - scroller.getBoundingClientRect().top, behavior });
      return;
    }
    const root = doc.scrollingElement;
    if (root && root.scrollHeight > root.clientHeight + 1) {
      win.scrollTo({ top: win.scrollY + next.getBoundingClientRect().top, behavior });
      return;
    }
    next.scrollIntoView({ behavior, block: 'start' });
  };

  const advance = (video: HTMLVideoElement) => {
    // Auto-scroll belongs to the Reels viewer alone. Nowhere else, whatever the setting says.
    if (!isReelsRoute(win.location.pathname)) return;
    const units = findUnits([doc.body], { includeReels: true }).filter((u) => u.surface === 'reels').map((u) => u.element);
    // The reel playing is the innermost unit around the video.
    const around = units.filter((unit) => unit.contains(video));
    const current = around.find((unit) => !around.some((other) => other !== unit && unit.contains(other)));
    if (!current) return;
    // Later reels only. A unit that wraps the current one, or sits inside it, is not a different reel.
    const later = units.filter(
      (unit) =>
        unit !== current &&
        !unit.contains(current) &&
        !current.contains(unit) &&
        (current.compareDocumentPosition(unit) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
    );
    later.sort((x, y) => ((x.compareDocumentPosition(y) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0 ? -1 : 1));
    const next = later.find((unit) => !(skipSponsored && isSponsored(unit)));
    if (next) scrollTo(next);
  };

  const finished = (video: HTMLVideoElement) => {
    const count = (completed.get(video) ?? 0) + 1;
    completed.set(video, count);
    if (count < plays) return;
    completed.set(video, 0);
    advance(video);
  };

  const active = (video: HTMLVideoElement) => isReelsRoute(win.location.pathname) && doc.visibilityState !== 'hidden' && !video.paused;

  /** A loop: the time went back to the start from near the end. */
  const looped = (video: HTMLVideoElement, previous: number) =>
    Number.isFinite(video.duration) && video.duration > 1 && previous > video.duration - 1.5 && video.currentTime < 1;

  // A looping video restarts by seeking to 0 (seeking fires before the next timeupdate);
  // any other seek is the user's and only moves the reference point.
  for (const type of ['timeupdate', 'seeking'] as const) {
    scope.listen(
      doc,
      type,
      (event) => {
        const video = event.target;
        if (!(video instanceof HTMLVideoElement)) return;
        const previous = lastTime.get(video) ?? 0;
        lastTime.set(video, video.currentTime);
        if ((type === 'timeupdate' || video.loop) && looped(video, previous) && active(video)) finished(video);
      },
      { capture: true },
    );
  }
  scope.listen(
    doc,
    'ended',
    (event) => {
      const video = event.target;
      if (video instanceof HTMLVideoElement && isReelsRoute(win.location.pathname) && doc.visibilityState !== 'hidden') finished(video);
    },
    { capture: true },
  );
}

export const reelAutoScrollModule: FeatureModule = {
  id: REEL_AUTOSCROLL.id,
  start: startReelAutoScroll,
};
