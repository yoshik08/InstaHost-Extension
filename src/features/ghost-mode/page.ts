/**
 * Ghost mode's controls in the page (FEATURES.md: privacy.ghost-mode,
 * additions 2026-12-09):
 *
 * - Exceptions (privacy.block-lists): on a story of an account in
 *   "Accounts that see my story views", or in a one-to-one chat with an
 *   account in "Chats that get read receipts", that signal is let through.
 *   The config follows the page as it changes.
 * - Mark as read (dm.manual-seen): a button in each chat that asks the shim to
 *   send the read receipt it held back for that chat.
 * - Mark read on reply (dm.auto-seen-triggers): the same, after you send a message.
 * - Show chats I opened as read (dm.mark-seen-local): inbox rows of chats you
 *   opened in this browser lose their unread styling.
 * - Show stories I watched as seen (stories.keep-seen-local): tray items of
 *   accounts whose stories you watched in the last day are dimmed.
 *
 * Every change is one attribute of its own and is removed when ghost mode stops.
 */
import { storage } from 'wxt/utils/storage';
import type { FeatureContext } from '../../core/feature';
import { loadList, watchList } from '../../core/settings/lists';
import { accountDataKey } from '../../core/settings/store';
import { inboxRows, storyOwner, threadHeader, threadId, threadPeer, threadTitle, trayOwner } from '../../instagram/direct';
import { CHAT_TOOLS as CHAT_TOOLS_SELECT, GHOST_PAGE } from '../../instagram/selectors';
import type { GhostCategory } from '../../instagram/signals';
import { createIcon } from '../../ui/icons';
import { CHAT_BAR_STYLES, chatBar, pillStyles, tidyChatBars } from '../../ui/inpage';
import { GHOST_MODE } from '../catalog';
import { encodeRelease, RELEASE_EVENT, RELEASED_EVENT, type GhostConfig } from './protocol';

export { storyOwner, threadId, threadPeer, trayOwner };

export const LOCAL_READ_ATTR = 'data-instahost-read-locally';
export const WATCHED_ATTR = 'data-instahost-watched';
export const READ_BUTTON = 'ghost-mark-read';
/** Stories count as watched for a day, as long as a story stays up. */
export const WATCHED_MS = 24 * 60 * 60_000;
export const WATCHED_LIMIT = 500;
export const OPENED_LIMIT = 500;
/** After a reply is sent, wait this long for Instagram's own read request before sending the held one. */
export const REPLY_DELAY_MS = 1500;

/**
 * The config for the page now: the account's settings, with a signal let
 * through where an exception applies.
 */
export function effectiveConfig(
  base: GhostConfig,
  page: { path: string; peer: string | null },
  allow: { stories: ReadonlySet<string>; chats: ReadonlySet<string> },
): GhostConfig {
  const owner = storyOwner(page.path);
  const inChat = threadId(page.path) !== null;
  return {
    ...base,
    storySeen: base.storySeen && !(owner !== null && allow.stories.has(owner)),
    dmRead: base.dmRead && !(inChat && page.peer !== null && allow.chats.has(page.peer)),
  };
}

/** Ask the page-world shim to send one held-back signal. Synchronous: it answers during dispatch. */
export function releaseHeld(doc: Document, category: GhostCategory, match: string): boolean {
  let sent = false;
  const onAnswer = (event: Event) => {
    const detail = (event as CustomEvent).detail ?? (event as Event & { wrappedJSObject?: CustomEvent }).wrappedJSObject?.detail;
    try {
      const value = JSON.parse(String(detail)) as { category?: unknown; sent?: unknown };
      if (value.category === category) sent = value.sent === true;
    } catch {
      // A malformed answer counts as not sent.
    }
  };
  doc.addEventListener(RELEASED_EVENT, onAnswer);
  try {
    doc.dispatchEvent(new CustomEvent(RELEASE_EVENT, { detail: encodeRelease({ category, match }) }));
  } finally {
    doc.removeEventListener(RELEASED_EVENT, onAnswer);
  }
  return sent;
}

type Stamps = Record<string, number>;

/** A short fingerprint of a row's text, to notice when it changes. Never stored. */
export function textHash(text: string): number {
  let hash = 5381;
  for (let i = 0; i < text.length; i++) hash = ((hash << 5) + hash + text.charCodeAt(i)) | 0;
  return hash;
}

function cleanStamps(value: unknown, now: number, maxAge: number, limit: number): Stamps {
  if (!value || typeof value !== 'object') return {};
  const entries = Object.entries(value as Record<string, unknown>)
    .filter((entry): entry is [string, number] => typeof entry[1] === 'number' && now - entry[1] < maxAge && entry[1] <= now + 60_000)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit);
  return Object.fromEntries(entries);
}

export const PAGE_STYLES = `
[${LOCAL_READ_ATTR}], [${LOCAL_READ_ATTR}] * { font-weight: 400 !important; }
[${WATCHED_ATTR}] { opacity: 0.45 !important; filter: grayscale(1) !important; }
${pillStyles(`[data-instahost-control="${READ_BUTTON}"]`)}
${CHAT_BAR_STYLES}
`;

const TEXT = {
  markRead: 'Mark as read',
  sent: 'Read receipt sent',
  nothing: 'Nothing held back in this chat yet',
} as const;

/**
 * Start the page controls. `post` sends a config to the shim; it is called
 * again whenever the page or a list changes what applies.
 */
export function startGhostPage(ctx: FeatureContext, base: GhostConfig, post: (config: GhostConfig) => void): void {
  const { doc, scope, values, dom, nav, account } = ctx;
  const profileId = ctx.state().profileId;
  const exceptionsOn = values[GHOST_MODE.exceptions] === true;
  const buttonOn = base.dmRead && values[GHOST_MODE.chatButton] === true;
  const replyOn = base.dmRead && values[GHOST_MODE.readOnReply] === true;
  const localReadOn = base.dmRead && values[GHOST_MODE.localRead] === true;
  const dimOn = base.storySeen && values[GHOST_MODE.dimWatched] === true;

  /* Exceptions: the config follows the page. */
  const allow = { stories: new Set<string>(), chats: new Set<string>() };
  let sent = JSON.stringify(base);
  const apply = () => {
    if (scope.disposed) return;
    const path = nav.url.pathname;
    const config = exceptionsOn ? effectiveConfig(base, { path, peer: threadId(path) ? threadPeer(doc, account) : null }, allow) : base;
    const text = JSON.stringify(config);
    if (text === sent) return;
    sent = text;
    post(config);
  };
  if (exceptionsOn) {
    const set = (target: Set<string>, items: readonly string[]) => {
      target.clear();
      for (const item of items) target.add(item);
      apply();
    };
    void loadList(profileId, 'ghostStoryAllow').then((items) => set(allow.stories, items));
    void loadList(profileId, 'ghostChatAllow').then((items) => set(allow.chats, items));
    scope.add(watchList(profileId, 'ghostStoryAllow', (items) => set(allow.stories, items)));
    scope.add(watchList(profileId, 'ghostChatAllow', (items) => set(allow.chats, items)));
    scope.add(nav.subscribe(apply));
    // The chat's header arrives after the address changes.
    scope.add(dom.subscribe(() => {
      if (threadId(nav.url.pathname)) apply();
    }));
  }

  /* Per-account memory of chats opened and stories watched. */
  const openedKey = account ? accountDataKey(account, 'ghostOpenedChats') : null;
  const watchedKey = account ? accountDataKey(account, 'ghostWatchedStories') : null;
  let opened: Stamps = {};
  let watched: Stamps = {};

  /**
   * Rows without a link (live markup, 2026-12-09) are matched by title, and
   * only while the row still shows what it showed when the chat was opened: a
   * new message changes the row and brings its unread look back. Kept in
   * memory, never stored.
   */
  const openedTitles = new Map<string, number>();
  const rememberOpenTitle = () => {
    if (!localReadOn || !threadId(nav.url.pathname)) return;
    const title = threadTitle(doc);
    if (!title || openedTitles.has(title)) return;
    const row = inboxRows(doc).find((r) => r.id === null && r.title === title);
    if (row) openedTitles.set(title, textHash(row.row.textContent ?? ''));
    watchRows();
  };
  /**
   * Instagram may update a row's preview text in place, which the shared DOM
   * watcher does not report. While a row is marked, one observer on the inbox
   * column re-checks the marked rows when their text changes.
   */
  let rowObserver: MutationObserver | null = null;
  const watchRows = () => {
    if (openedTitles.size === 0) {
      rowObserver?.disconnect();
      rowObserver = null;
      return;
    }
    const column = doc.querySelector(CHAT_TOOLS_SELECT.inboxColumn);
    if (!column || rowObserver || !doc.defaultView) return;
    rowObserver = new doc.defaultView.MutationObserver(() => markInbox(column));
    rowObserver.observe(column, { characterData: true, childList: true, subtree: true });
  };
  scope.add(() => {
    rowObserver?.disconnect();
    rowObserver = null;
  });
  const markInbox = (root: ParentNode) => {
    if (!localReadOn) return;
    for (const { row, id, title } of inboxRows(doc, root)) {
      if (id) {
        if (opened[id] !== undefined) row.setAttribute(LOCAL_READ_ATTR, '');
        continue;
      }
      if (!title || !openedTitles.has(title)) continue;
      if (openedTitles.get(title) === textHash(row.textContent ?? '')) row.setAttribute(LOCAL_READ_ATTR, '');
      else {
        row.removeAttribute(LOCAL_READ_ATTR);
        openedTitles.delete(title);
        if (openedTitles.size === 0) watchRows();
      }
    }
  };
  const markTray = (root: ParentNode) => {
    if (!dimOn) return;
    const now = Date.now();
    const items = root instanceof Element && root.matches(GHOST_PAGE.trayItem) ? [root] : Array.from(root.querySelectorAll(GHOST_PAGE.trayItem));
    for (const item of items) {
      if (item.closest('[data-instahost]')) continue;
      const owner = trayOwner(item);
      const at = owner ? watched[owner] : undefined;
      item.toggleAttribute(WATCHED_ATTR, at !== undefined && now - at < WATCHED_MS);
    }
  };

  if ((localReadOn && openedKey) || (dimOn && watchedKey)) {
    scope.add(() => {
      for (const el of Array.from(doc.querySelectorAll(`[${LOCAL_READ_ATTR}], [${WATCHED_ATTR}]`))) {
        el.removeAttribute(LOCAL_READ_ATTR);
        el.removeAttribute(WATCHED_ATTR);
      }
    });
    const remember = () => {
      const path = nav.url.pathname;
      const now = Date.now();
      const id = threadId(path);
      if (localReadOn && openedKey && id && opened[id] === undefined) {
        opened = cleanStamps({ ...opened, [id]: now }, now, Number.POSITIVE_INFINITY, OPENED_LIMIT);
        void storage.setItem(openedKey, opened).catch(() => ctx.warn('ghost: opened chats not saved'));
      }
      const owner = storyOwner(path);
      if (dimOn && watchedKey && owner && base.storySeen && !allow.stories.has(owner)) {
        watched = cleanStamps({ ...watched, [owner]: now }, now, WATCHED_MS, WATCHED_LIMIT);
        void storage.setItem(watchedKey, watched).catch(() => ctx.warn('ghost: watched stories not saved'));
      }
    };
    void Promise.all([
      openedKey ? storage.getItem<unknown>(openedKey) : null,
      watchedKey ? storage.getItem<unknown>(watchedKey) : null,
    ]).then(([o, w]) => {
      if (scope.disposed) return;
      const now = Date.now();
      opened = { ...cleanStamps(o, now, Number.POSITIVE_INFINITY, OPENED_LIMIT), ...opened };
      watched = { ...cleanStamps(w, now, WATCHED_MS, WATCHED_LIMIT), ...watched };
      remember();
      rememberOpenTitle();
      if (doc.body) {
        markInbox(doc.body);
        markTray(doc.body);
      }
    });
    scope.add(nav.subscribe(() => {
      remember();
      rememberOpenTitle();
      if (doc.body) {
        markInbox(doc.body);
        markTray(doc.body);
      }
    }));
    scope.add(dom.subscribe((roots) => {
      rememberOpenTitle();
      for (const root of roots) {
        markInbox(root);
        markTray(root);
      }
    }));
  }

  /* Mark as read: a button in each chat, and optionally after each reply. */
  const markRead = (): boolean => {
    const id = threadId(nav.url.pathname);
    return id ? releaseHeld(doc, 'dmRead', id) : false;
  };

  if (buttonOn) {
    scope.add(() => tidyChatBars(doc));
    const button = scope.own(doc.createElement('button'));
    button.type = 'button';
    button.setAttribute('data-instahost', '');
    button.setAttribute('data-instahost-control', READ_BUTTON);
    button.append(createIcon(doc, 'check'), doc.createTextNode(TEXT.markRead));
    button.title = 'Send the read receipt InstaHost held back for this chat (Ghost mode)';
    const status = scope.own(doc.createElement('span'));
    status.setAttribute('data-instahost', '');
    status.setAttribute('role', 'status');
    status.className = 'ih-sr-only';
    const label = button.lastChild as Text;
    scope.listen(button, 'click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const done = markRead();
      const message = done ? TEXT.sent : TEXT.nothing;
      label.data = message;
      status.textContent = message;
      scope.timeout(() => {
        label.data = TEXT.markRead;
      }, 2500);
    });
    const place = () => {
      // Beside the chat's own call and info buttons; at the top of the page only when that header is not found.
      const main = threadHeader(doc)?.buttons ?? doc.querySelector('main');
      if (!threadId(nav.url.pathname) || !main) {
        button.remove();
        status.remove();
        tidyChatBars(doc);
        return;
      }
      const bar = chatBar(doc, main);
      // Mark as read leads the bar; Chat tools' Hide this chat follows it.
      if (button.parentElement !== bar) {
        bar.prepend(button, status);
        tidyChatBars(doc); // a bar left behind at the fallback place
      }
    };
    scope.add(nav.subscribe(place));
    scope.add(dom.subscribe(() => {
      // In a chat, follow the header as it renders or re-renders; elsewhere, only clean up.
      if (threadId(nav.url.pathname) || button.isConnected) place();
    }));
    place();
  }

  if (replyOn) {
    const later = () => scope.timeout(() => void markRead(), REPLY_DELAY_MS);
    scope.listen(
      doc,
      'keydown',
      (event) => {
        const key = event as KeyboardEvent;
        if (key.key !== 'Enter' || key.shiftKey || key.isComposing || !threadId(nav.url.pathname)) return;
        const target = key.target as Element | null;
        if (target?.closest?.('[role="textbox"], textarea') && !target.closest('[data-instahost]')) later();
      },
      { capture: true },
    );
    scope.listen(
      doc,
      'click',
      (event) => {
        if (!threadId(nav.url.pathname)) return;
        const control = (event.target as Element | null)?.closest?.('button, [role="button"]');
        if (!control || control.closest('[data-instahost]')) return;
        const text = control.textContent?.trim() ?? '';
        if (GHOST_PAGE.sendTexts.includes(text) || control.querySelector(GHOST_PAGE.sendIcon)) later();
      },
      { capture: true },
    );
  }
}
