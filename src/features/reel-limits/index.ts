/**
 * Reel limits (FEATURES.md: reels.limits). Counts time on Reels pages while
 * the tab is visible, and distinct reels opened, per confirmed account and
 * local day (usage.ts). When the day's allowance is used up, the Reels page
 * is covered by a note and its videos are paused; "5 more minutes" grants
 * five minutes and five reels, unless strict mode is on.
 *
 * No polling: time is added up on route and visibility changes. While a Reels
 * page is visible, one timeout at a time (at most FLUSH_MS) saves the time so
 * far, updates the counter and fires when the limit is due.
 */
import type { FeatureContext, FeatureModule } from '../../core/feature';
import { isReelsRoute } from '../../instagram/media';
import { SIMPLIFY as NAV } from '../../instagram/selectors';
import { parseMediaPath } from '../../instagram/urls';
import { coverStyles, PageCover } from '../../ui/page-cover';
import { loadList, watchList } from '../../core/settings/lists';
import { authorOf } from '../content-filters';
import { REEL_LIMITS } from '../catalog';
import { addUsage, dayKey, emptyDay, limitState, loadUsage, type DayUsage, type LimitRule } from './usage';

export const COVER_NAME = 'reel-limit-note';
export const TIMER_NAME = 'reel-limit-timer';
const COVER_HIDE_ATTR = 'data-instahost-limit-cover';
export const FLUSH_MS = 15_000;
export const EXTRA_MINUTES = 5;
const TIMER_SELECTOR = `[data-instahost-control="${TIMER_NAME}"]`;

export function remainingText(state: ReturnType<typeof limitState>): string {
  if (state.reached) return '';
  const parts: string[] = [];
  if (state.remainingMs !== null) {
    const minutes = Math.max(0, Math.ceil(state.remainingMs / 60_000));
    parts.push(minutes === 1 ? '1 minute' : `${minutes} minutes`);
  }
  if (state.remainingReels !== null) parts.push(state.remainingReels === 1 ? '1 reel' : `${state.remainingReels} reels`);
  return parts.length ? `${parts.join(' · ')} left today` : '';
}

const STYLES = `${coverStyles(COVER_NAME, COVER_HIDE_ATTR)}
${TIMER_SELECTOR} {
  position: fixed;
  top: 12px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 2147483000;
  padding: 0 12px;
  height: 28px;
  border-radius: 14px;
  background: rgba(0, 0, 0, 0.8);
  box-shadow: inset 0 0 0 1px #2a2a2e;
  color: #f4f4f6;
  font: 600 12px/28px system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  font-variant-numeric: tabular-nums;
  pointer-events: none;
}
${TIMER_SELECTOR}:empty { display: none; }
`;

function startReelLimits(ctx: FeatureContext): void {
  const { doc, win, scope, values, nav, dom, account } = ctx;
  if (!account) return; // Usage is per account; without one there is nothing to count against.
  const rule: LimitRule = {
    weekdayMinutes: Number(values[REEL_LIMITS.weekdayMinutes] ?? 30),
    weekendMinutes: Number(values[REEL_LIMITS.weekendMinutes] ?? -1),
    reels: Number(values[REEL_LIMITS.reels] ?? 0),
  };
  const strict = values[REEL_LIMITS.strict] === true;
  const showTimer = values[REEL_LIMITS.timer] === true;

  let usage: DayUsage = emptyDay();
  let usageDay = dayKey(Date.now());
  let loaded = false;
  let watchStart: number | null = null;
  let tick: ReturnType<typeof setTimeout> | undefined;
  /** Time watched in this tab and not yet saved. */
  let pendingMs = 0;
  let writes: Promise<unknown> = Promise.resolve();

  const save = (delta: { ms?: number; reel?: string; extraMinutes?: number }) => {
    const day = dayKey(Date.now());
    writes = writes
      .then(() => addUsage(account, day, delta))
      .then((stored) => {
        if (scope.disposed) return;
        if (day !== usageDay) usageDay = day;
        // Keep unsaved time from this tab on top of what storage holds.
        usage = { ...stored, ms: stored.ms + pendingMs };
        evaluate();
      })
      .catch(() => ctx.warn('reel limits: usage not saved'));
  };

  const timer = showTimer ? scope.own(doc.createElement('div')) : null;
  if (timer) {
    timer.setAttribute('data-instahost', '');
    timer.setAttribute('data-instahost-control', TIMER_NAME);
  }

  const cover = new PageCover(doc, scope, {
    name: COVER_NAME,
    hideAttr: COVER_HIDE_ATTR,
    title: 'Reels limit reached',
    body: strict
      ? 'You have used today’s Reels allowance. It starts again tomorrow.'
      : 'You have used today’s Reels allowance. It starts again tomorrow, or you can allow 5 more minutes.',
    actions: [
      {
        label: 'Go to Home',
        primary: true,
        run: () => {
          const home = doc.querySelector<HTMLAnchorElement>(NAV.homeLink);
          if (home) home.click();
          else win.location.assign('/');
        },
      },
      ...(strict ? [] : [{ label: '5 more minutes', run: () => save({ extraMinutes: EXTRA_MINUTES }) }]),
    ],
  });

  // Exempt accounts: their reels neither run the clock nor count.
  let exempt: string[] = [];
  const profileId = ctx.state().profileId;
  void loadList(profileId, 'reelExempt').then((list) => {
    exempt = list;
    if (!scope.disposed) update();
  });
  scope.add(watchList(profileId, 'reelExempt', (list) => {
    exempt = list;
    update();
  }));
  /** The author of the reel the address names, read from its link on the page. */
  const currentAuthor = (): string | null => {
    const ref = parseMediaPath(nav.url.pathname);
    if (!ref) return null;
    const link = doc.querySelector(`a[href*="/reel/${ref.shortcode}"], a[href*="/reels/${ref.shortcode}"]`);
    let unit: Element | null = link;
    for (let depth = 0; unit && depth < 10 && !unit.querySelector('video'); depth++) unit = unit.parentElement;
    return unit ? authorOf(unit) : null;
  };
  const isExempt = () => exempt.length > 0 && (() => {
    const author = currentAuthor();
    return author !== null && exempt.includes(author);
  })();

  const onReels = () => isReelsRoute(nav.url.pathname) && !isExempt();
  const visible = () => doc.visibilityState !== 'hidden';
  const elapsed = () => (watchStart === null ? 0 : Date.now() - watchStart);
  const current = (): DayUsage => ({ ...usage, ms: usage.ms + elapsed() });

  const pauseVideos = () => {
    for (const video of Array.from(doc.querySelectorAll('video'))) video.pause();
  };

  const evaluate = () => {
    if (!loaded) return;
    const state = limitState(rule, current(), Date.now());
    const main = doc.querySelector('main');
    if (state.reached && onReels()) {
      if (main) cover.show(main);
      pauseVideos();
    } else if (cover.shown) {
      cover.hide(doc);
    }
    if (timer) {
      const text = onReels() && !state.reached ? remainingText(state) : '';
      timer.textContent = text;
      if (text && !timer.isConnected) doc.body.append(timer);
      if (!text) timer.remove();
    }
    schedule(state);
  };

  const schedule = (state: ReturnType<typeof limitState>) => {
    scope.clearTimeout(tick);
    tick = undefined;
    if (watchStart === null || state.reached) return;
    const due = state.remainingMs === null ? FLUSH_MS : Math.min(FLUSH_MS, Math.max(250, state.remainingMs));
    tick = scope.timeout(() => {
      flush();
      evaluate();
    }, due);
  };

  /** Move watched time from the running clock into storage. */
  const flush = () => {
    if (watchStart === null) return;
    const now = Date.now();
    const ms = now - watchStart;
    watchStart = now;
    if (ms <= 0) return;
    usage = { ...usage, ms: usage.ms + ms };
    pendingMs += ms;
    const saving = pendingMs;
    pendingMs = 0;
    save({ ms: saving });
  };

  const update = () => {
    const watching = loaded && onReels() && visible();
    if (watching && watchStart === null) watchStart = Date.now();
    if (!watching && watchStart !== null) {
      flush();
      watchStart = null;
    }
    evaluate();
  };

  const countReel = () => {
    const ref = parseMediaPath(nav.url.pathname);
    if (ref && onReels()) save({ reel: ref.shortcode });
  };

  scope.listen(doc, 'visibilitychange', update);
  scope.listen(win, 'pagehide', () => {
    flush();
    watchStart = null;
  });
  // Videos a covered page tries to start stay paused.
  scope.listen(
    doc,
    'play',
    (event) => {
      if (cover.shown && event.target instanceof HTMLVideoElement) event.target.pause();
    },
    { capture: true },
  );
  scope.add(
    nav.subscribe(() => {
      countReel();
      update();
    }),
  );
  scope.add(() => {
    flush();
    watchStart = null;
  });
  // The reel's author may render after the address changes: re-check exemptions then.
  scope.add(dom.subscribe(() => {
    if (exempt.length > 0) update();
  }));
  // Instagram renders new reels into the covered page: keep them covered.
  scope.add(
    dom.subscribe(() => {
      if (!cover.shown) return;
      const main = doc.querySelector('main');
      if (main) cover.show(main);
    }),
  );

  void loadUsage(account).then((log) => {
    if (scope.disposed) return;
    usage = log[usageDay] ?? emptyDay();
    loaded = true;
    countReel();
    update();
  });
}

export const reelLimitsModule: FeatureModule = {
  id: REEL_LIMITS.id,
  styles: STYLES,
  start: startReelLimits,
};
