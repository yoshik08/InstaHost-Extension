/**
 * Watchlist (FEATURES.md: watchlist.alerts). Profiles you choose to watch are
 * checked for changes to their name, bio, links, pronouns, privacy and
 * picture, and InstaHost tells you what changed.
 *
 * Requests are few, paced and only while Instagram is open with the feature
 * on (PRD: "conservative request pacing"):
 * - visiting a watched profile checks it, at most once an hour;
 * - the daily round, 30 seconds after Instagram opens in a visible tab, checks
 *   up to ROUND_LIMIT profiles not checked for a day, one at a time, 20–30
 *   seconds apart, and stops at the first "slow down" answer.
 * Tabs claim a profile before reading it (store.ts), so two tabs never read the
 * same one.
 *
 * Controls, each with its own option: a Watch button beside the username on
 * profiles, and a notice in the corner when changes have not been seen yet,
 * which opens the dashboard's Watchlist card.
 */
import { browser } from 'wxt/browser';
import { storage } from 'wxt/utils/storage';
import type { FeatureContext, FeatureModule } from '../../core/feature';
import { OPEN_DASHBOARD } from '../../core/messages';
import { MediaApi, MediaApiError, pageFetch } from '../../instagram/media-api';
import { PROFILE } from '../../instagram/selectors';
import { INJECTED_CONTROL_STYLES } from '../../ui/control-styles';
import { createIcon } from '../../ui/icons';
import { WATCHLIST } from '../catalog';
import { profileFromPath, usernameElement } from '../profile-tools';
import {
  addWatch,
  claimDue,
  describeChange,
  fieldsOf,
  loadWatchlist,
  markSeen,
  recordCheck,
  releaseClaim,
  removeWatch,
  watchKey,
  type WatchEntry,
} from './store';

export const BUTTON_NAME = 'watch-profile';
export const NOTICE_HOST = 'watchlist-notice';
const BUTTON_SELECTOR = `[data-instahost-control="${BUTTON_NAME}"]`;

export const VISIT_MAX_AGE_MS = 60 * 60_000;
export const DAILY_MAX_AGE_MS = 24 * 60 * 60_000;
export const ROUND_DELAY_MS = 30_000;
export const ROUND_LIMIT = 10;
export const ROUND_GAP_MS = 20_000;
export const ROUND_JITTER_MS = 10_000;

const STYLES = `${INJECTED_CONTROL_STYLES}
.ih-control[data-instahost-control="${BUTTON_NAME}"] { min-width: 32px; height: 32px; padding: 4px 8px; margin-left: 4px; vertical-align: middle; }
.ih-control[data-instahost-control="${BUTTON_NAME}"] svg { display: block; width: 20px; height: 20px; }
.ih-control[data-instahost-control="${BUTTON_NAME}"][aria-pressed="true"] svg { color: #8f89ff; }
`;

const NOTICE_STYLES = `
:host { all: initial; position: fixed; right: 24px; bottom: 24px; z-index: 2147483000; }
:host([hidden]) { display: none; }
.notice {
  box-sizing: border-box;
  max-width: min(360px, calc(100vw - 48px));
  padding: 16px;
  border-radius: 14px;
  background: #000;
  box-shadow: inset 0 0 0 1px #3a3a40, 0 8px 24px rgba(0, 0, 0, 0.5);
  color: #f4f4f6;
  font: 400 14px/1.45 system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
}
h2 { margin: 0 0 4px; font-size: 14px; font-weight: 600; }
p { margin: 0 0 12px; color: #8d8d96; font-size: 13px; overflow-wrap: anywhere; }
.actions { display: flex; gap: 8px; flex-wrap: wrap; }
button {
  all: unset;
  box-sizing: border-box;
  min-height: 32px;
  padding: 6px 12px;
  border-radius: 10px;
  box-shadow: inset 0 0 0 1px #3a3a40;
  font: 600 13px/20px inherit;
  font-family: inherit;
  cursor: pointer;
}
button.primary { background: #8f89ff; color: #000; box-shadow: none; }
button:hover { opacity: 0.85; }
button:focus-visible { outline: 2px solid #b3afff; outline-offset: 2px; }
`;

/** The notice text for unseen changes: the first change in words, then how many more. */
export function noticeText(list: readonly WatchEntry[]): string {
  const unseen = list.flatMap((e) => e.changes.filter((c) => !c.seen).map((c) => ({ username: e.username, change: c })));
  if (unseen.length === 0) return '';
  unseen.sort((a, b) => b.change.at - a.change.at);
  const first = `@${unseen[0]!.username}: ${describeChange(unseen[0]!.change)}`;
  const short = first.length > 140 ? `${first.slice(0, 139)}…` : first;
  return unseen.length === 1 ? short : `${short} · and ${unseen.length - 1} more`;
}

function startWatchlist(ctx: FeatureContext): void {
  const { doc, scope, values, nav, dom, account } = ctx;
  if (!account) return; // The list belongs to an account; without one there is nothing to watch.
  const buttonOn = values[WATCHLIST.button] !== false;
  const noticeOn = values[WATCHLIST.notice] !== false;
  const dailyOn = values[WATCHLIST.daily] !== false;
  const api = new MediaApi({ fetch: pageFetch() });

  let list: WatchEntry[] = [];
  const watched = (username: string) => list.some((e) => e.username === username);

  // --- Checks ---------------------------------------------------------------
  /** Read one claimed profile and store the result. False when Instagram asked to slow down. */
  const check = async (username: string): Promise<boolean> => {
    try {
      const info = await api.profileInfo(username);
      if (scope.disposed) return false;
      await recordCheck(account, username, fieldsOf(info));
      return true;
    } catch (error) {
      const code = error instanceof MediaApiError ? error.code : 'network';
      if (code === 'not-found') {
        await recordCheck(account, username, 'missing');
        return true;
      }
      await releaseClaim(account, username).catch(() => undefined);
      if (code !== 'rate-limited') ctx.warn(`watchlist: check failed (${code})`);
      return code !== 'rate-limited';
    }
  };

  /** `known`: the caller knows it is watched (just added), before the list in memory catches up. */
  const checkVisited = async (username: string, known = watched(username)) => {
    if (!known) return;
    const claimed = await claimDue(account, Date.now(), VISIT_MAX_AGE_MS, 1, username);
    if (claimed.length && !scope.disposed) await check(username);
  };

  const sleep = (ms: number) => new Promise<void>((resolve) => scope.timeout(resolve, ms));
  let roundRunning = false;
  const round = async () => {
    if (roundRunning || scope.disposed || doc.visibilityState === 'hidden') return;
    roundRunning = true;
    try {
      const due = await claimDue(account, Date.now(), DAILY_MAX_AGE_MS, ROUND_LIMIT);
      for (let i = 0; i < due.length; i++) {
        if (scope.disposed) break;
        const ok = await check(due[i]!);
        if (!ok) {
          // Instagram asked to slow down, or the feature stopped: give the rest back for later.
          for (const rest of due.slice(i + 1)) await releaseClaim(account, rest).catch(() => undefined);
          break;
        }
        if (i < due.length - 1) await sleep(ROUND_GAP_MS + Math.random() * ROUND_JITTER_MS);
      }
    } finally {
      roundRunning = false;
    }
  };
  if (dailyOn) scope.timeout(() => void round(), ROUND_DELAY_MS);

  // --- Watch button -----------------------------------------------------------
  const removeButtons = () => {
    for (const button of Array.from(doc.querySelectorAll(BUTTON_SELECTOR))) button.remove();
  };
  scope.add(removeButtons);
  const renderButton = () => {
    const profile = profileFromPath(nav.url.pathname);
    const existing = doc.querySelector<HTMLButtonElement>(BUTTON_SELECTOR);
    if (!buttonOn || !profile || profile === account) {
      existing?.remove();
      return;
    }
    const header = doc.querySelector(PROFILE.header);
    if (!header) return;
    let button = existing;
    if (button && button.dataset.username !== profile) {
      button.remove();
      button = null;
    }
    if (!button) {
      button = doc.createElement('button');
      button.type = 'button';
      button.className = 'ih-control';
      button.setAttribute('data-instahost', '');
      button.setAttribute('data-instahost-control', BUTTON_NAME);
      button.dataset.username = profile;
      button.append(createIcon(doc, 'eye', 20));
      const after = header.querySelector('[data-instahost-control="profile-menu"]') ?? usernameElement(header, profile);
      if (after) after.after(button);
      else header.append(button);
    }
    const on = watched(profile);
    button.setAttribute('aria-pressed', String(on));
    button.setAttribute('aria-label', on ? `Stop watching @${profile}` : `Watch @${profile} for changes`);
    button.title = on ? 'Watching for changes (InstaHost). Click to stop.' : 'Watch for changes to name, bio, links and picture (InstaHost)';
  };
  scope.listen(
    doc,
    'click',
    (event) => {
      const button = (event.target as Element | null)?.closest?.<HTMLButtonElement>(BUTTON_SELECTOR);
      if (!button) return;
      event.preventDefault();
      event.stopPropagation();
      const username = button.dataset.username!;
      const change = watched(username) ? removeWatch(account, username) : addWatch(account, username).then((result) => (result === 'added' ? checkVisited(username, true) : undefined));
      void change.catch(() => ctx.warn('watchlist: list not saved'));
    },
    { capture: true },
  );

  // --- Notice -------------------------------------------------------------
  let notice: { host: HTMLElement; text: HTMLElement } | null = null;
  let dismissedText = '';
  const ensureNotice = () => {
    if (notice) return notice;
    const host = doc.createElement('div');
    host.setAttribute('data-instahost', NOTICE_HOST);
    host.hidden = true;
    const root = host.attachShadow({ mode: 'open' });
    const style = doc.createElement('style');
    style.textContent = NOTICE_STYLES;
    const box = doc.createElement('section');
    box.className = 'notice';
    box.setAttribute('aria-labelledby', 'title');
    const title = doc.createElement('h2');
    title.id = 'title';
    title.textContent = 'A watched profile changed';
    const text = doc.createElement('p');
    text.setAttribute('role', 'status');
    const actions = doc.createElement('div');
    actions.className = 'actions';
    const open = doc.createElement('button');
    open.className = 'primary';
    open.textContent = 'Show changes';
    const dismiss = doc.createElement('button');
    dismiss.textContent = 'Mark as seen';
    actions.append(open, dismiss);
    box.append(title, text, actions);
    root.append(style, box);
    scope.listen(open, 'click', () => {
      void browser.runtime.sendMessage({ type: OPEN_DASHBOARD, section: 'watchlist' }).catch(() => ctx.warn('watchlist: dashboard not opened'));
      dismissedText = text.textContent ?? '';
      host.hidden = true;
    });
    scope.listen(dismiss, 'click', () => {
      host.hidden = true;
      void markSeen(account).catch(() => ctx.warn('watchlist: not marked seen'));
    });
    // Keys inside the notice stay with it, not Instagram's shortcuts.
    scope.listen(host, 'keydown', (event) => event.stopPropagation());
    doc.documentElement.append(host);
    scope.add(() => host.remove());
    notice = { host, text };
    return notice;
  };
  const renderNotice = () => {
    if (!noticeOn) return;
    const text = noticeText(list);
    if (!text) {
      if (notice) notice.host.hidden = true;
      return;
    }
    // "Show changes" hides the notice until something else changes.
    if (text === dismissedText) return;
    const n = ensureNotice();
    n.text.textContent = text;
    n.host.hidden = false;
  };

  // --- Wiring -----------------------------------------------------------------
  const refresh = (next: WatchEntry[]) => {
    list = next;
    renderButton();
    renderNotice();
  };
  scope.add(storage.watch<unknown>(watchKey(account), () => void loadWatchlist(account).then((next) => !scope.disposed && refresh(next))));
  scope.add(dom.subscribe(() => renderButton()));
  scope.add(
    nav.subscribe(() => {
      renderButton();
      const profile = profileFromPath(nav.url.pathname);
      if (profile && profile !== account) void checkVisited(profile);
    }),
  );
  void loadWatchlist(account).then((initial) => {
    if (scope.disposed) return;
    refresh(initial);
    const profile = profileFromPath(nav.url.pathname);
    if (profile && profile !== account) void checkVisited(profile);
  });
}

export const watchlistModule: FeatureModule = {
  id: WATCHLIST.id,
  styles: STYLES,
  start: startWatchlist,
};
