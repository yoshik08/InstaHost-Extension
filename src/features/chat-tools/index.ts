/**
 * Chat tools (FEATURES.md: dm.chat-tools). Each option on its own:
 *
 * - Hidden chats (privacy.hidden-chats, share.hide-hidden-chats): a button in
 *   each chat hides it from the inbox and, by the other person's username or
 *   the chat's title, from the Share list. A line at the top of the inbox says
 *   how many are hidden and shows them for the visit. Stored per Instagram
 *   account.
 * - Pinned people (share.pin-recipients): rows of the Share list whose
 *   username is on the profile's pinned list get a CSS order, so they lead.
 *   Live, the Share list shows display names only (2026-12-10), so the name
 *   shown in a pinned person's chat is remembered when that chat is opened,
 *   and Share rows are matched by it too (COMPATIBILITY.md).
 * - Fold reels (dm.hide-reels-in-chats): a reel link in a chat is replaced by
 *   a one-line note with Show.
 * - Hide the Notes row (notes.hide-tray).
 *
 * Every change is one attribute or element of its own, removed when the
 * feature stops. Instagram's nodes are never moved.
 */
import { storage } from 'wxt/utils/storage';
import type { FeatureContext, FeatureModule } from '../../core/feature';
import { loadList, watchList } from '../../core/settings/lists';
import { accountDataKey } from '../../core/settings/store';
import { inboxRows, notesTray, threadHeader, threadId, threadPeer, threadTitle } from '../../instagram/direct';
import { CHAT_TOOLS as SELECT } from '../../instagram/selectors';
import { createIcon } from '../../ui/icons';
import { CHAT_BAR_STYLES, chatBar, noteStyles, pillStyles, tidyChatBars } from '../../ui/inpage';
import { CHAT_TOOLS } from '../catalog';

export const HIDDEN_CHAT_ATTR = 'data-instahost-hidden-chat';
export const PIN_ATTR = 'data-instahost-pin';
export const FOLD_ATTR = 'data-instahost-folded';
export const NOTES_ATTR = 'data-instahost-notes';
export const HIDE_BUTTON = 'hide-chat';
export const INBOX_NOTE = 'hidden-chats-note';
export const FOLD_NOTE = 'folded-reel';
export const HIDDEN_LIMIT = 200;
const USERNAME = /^[a-z0-9._]{1,30}$/;

export interface HiddenChat {
  id: string;
  /** The other person's username, for the Share list; null in a group chat. */
  peer: string | null;
  /** The chat's title as the inbox shows it, for inbox rows that carry no link (live markup, 2026-12-09). */
  title: string | null;
  at: number;
}

export function normalizeHidden(value: unknown): HiddenChat[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: HiddenChat[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue;
    const { id, peer, title, at } = raw as Record<string, unknown>;
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(id) || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      peer: typeof peer === 'string' && USERNAME.test(peer) ? peer : null,
      title: typeof title === 'string' && title.trim() && title.length <= 120 ? title.trim() : null,
      at: typeof at === 'number' ? at : 0,
    });
    if (out.length >= HIDDEN_LIMIT) break;
  }
  return out;
}

export function hiddenChatsKey(account: string) {
  return accountDataKey(account, 'hiddenChats');
}

/**
 * The display names of pinned people, learned when their chat is opened: the
 * Share list shows names, not usernames (live, 2026-12-10). Only pinned
 * usernames are kept, per Instagram account, in this browser.
 */
export function pinnedNamesKey(account: string) {
  return accountDataKey(account, 'pinnedNames');
}

export function normalizePinnedNames(value: unknown, pinned: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const [user, name] of Object.entries(value as Record<string, unknown>)) {
    if (!USERNAME.test(user) || !pinned.includes(user)) continue;
    if (typeof name === 'string' && name.trim() && name.length <= 120) out[user] = name.trim();
  }
  return out;
}

/** The Share dialog: a dialog whose heading reads one of the Share titles. */
export function isShareDialog(dialog: Element): boolean {
  for (const heading of Array.from(dialog.querySelectorAll('h1, h2, h3, [role="heading"], div, span')).slice(0, 40)) {
    if (heading.childElementCount === 0 && SELECT.shareTitles.includes(heading.textContent?.trim() ?? '')) return true;
  }
  return false;
}

/**
 * The texts in a Share-list row that could be its username: leaf elements
 * whose whole text is written like a username (lower case, letters, digits,
 * dots and underscores). A row also shows the person's name, which may be
 * written the same way, so callers match any candidate against their list.
 */
export function rowUsernames(row: Element): string[] {
  const out: string[] = [];
  for (const leaf of Array.from(row.querySelectorAll('span, div'))) {
    if (leaf.childElementCount !== 0) continue;
    const text = leaf.textContent?.trim() ?? '';
    if (USERNAME.test(text) && /[a-z]/.test(text) && !out.includes(text)) out.push(text);
  }
  return out;
}

/**
 * The name a Share-list row shows: its first non-empty leaf text. On Instagram
 * Web (2026-12-10) that is the person's or group's display name, the same text
 * the inbox and the chat header show as the chat's title.
 */
export function rowTitle(row: Element): string | null {
  for (const leaf of Array.from(row.querySelectorAll('span, div'))) {
    if (leaf.childElementCount !== 0) continue;
    const text = leaf.textContent?.trim() ?? '';
    if (text) return text;
  }
  return null;
}

/** The first candidate username, for display and tests. */
export function rowUsername(row: Element): string | null {
  return rowUsernames(row)[0] ?? null;
}

const STYLES = `
[${HIDDEN_CHAT_ATTR}], [${FOLD_ATTR}], [${NOTES_ATTR}] { display: none !important; }
${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19].map((i) => `[${PIN_ATTR}="${i}"] { order: ${i - 40} !important; }`).join('\n')}
${pillStyles(`[data-instahost-control="${HIDE_BUTTON}"]`)}
${noteStyles(`[data-instahost-control="${INBOX_NOTE}"]`)}
${noteStyles(`[data-instahost-control="${FOLD_NOTE}"]`)}
${CHAT_BAR_STYLES}
`;

function startChatTools(ctx: FeatureContext): void {
  const { doc, scope, values, dom, nav, account } = ctx;
  const on = {
    hidden: values[CHAT_TOOLS.hiddenChats] === true && account !== null,
    pinned: values[CHAT_TOOLS.pinned] === true,
    fold: values[CHAT_TOOLS.foldReels] === true,
    notes: values[CHAT_TOOLS.hideNotes] === true,
  };
  const profileId = ctx.state().profileId;
  const inMessages = () => nav.url.pathname.startsWith('/direct/');

  scope.add(() => tidyChatBars(doc));
  scope.add(() => {
    for (const attr of [HIDDEN_CHAT_ATTR, PIN_ATTR, FOLD_ATTR, NOTES_ATTR]) {
      for (const el of Array.from(doc.querySelectorAll(`[${attr}]`))) el.removeAttribute(attr);
    }
  });

  let hidden: HiddenChat[] = [];
  /** Whether any inbox row or Share row carries a mark, so a full pass can clear it once lists empty. */
  let inboxMarked = false;
  let shareMarked = false;
  let reveal = false;
  let pinned: string[] = [];
  /** Pinned username → the name Instagram shows for them, learned from their chat. */
  let pinnedNames: Record<string, string> = {};
  let namesLoaded = false;
  const key = account ? hiddenChatsKey(account) : null;
  const namesKey = account ? pinnedNamesKey(account) : null;

  /* In a pinned person's chat, remember the name the Share list will show for them. */
  /** The chat whose person was already looked at, so later page updates in it read nothing. */
  let learnedThread: string | null = null;
  const learnPinnedName = () => {
    const id = threadId(nav.url.pathname);
    if (!on.pinned || !namesKey || !namesLoaded || !id || learnedThread === id) return;
    const peer = threadPeer(doc, account);
    const title = threadTitle(doc)?.trim();
    // The header may not be drawn yet: try again on the next update.
    if (!peer || !title) return;
    learnedThread = id;
    if (!pinned.includes(peer) || title.length > 120 || pinnedNames[peer] === title) return;
    pinnedNames = normalizePinnedNames({ ...pinnedNames, [peer]: title }, pinned);
    void storage.setItem(namesKey, pinnedNames).catch(() => ctx.warn('chat tools: pinned names not saved'));
  };

  /* Hidden chats: the inbox, the chat's own button and the Share list. */
  const note = scope.own(doc.createElement('div'));
  note.setAttribute('data-instahost', '');
  note.setAttribute('data-instahost-control', INBOX_NOTE);
  note.setAttribute('role', 'status');
  const noteText = doc.createElement('span');
  const noteButton = doc.createElement('button');
  noteButton.type = 'button';
  note.append(noteText, noteButton);
  scope.listen(noteButton, 'click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    reveal = !reveal;
    refresh();
  });

  const button = scope.own(doc.createElement('button'));
  const buttonLabel = doc.createElement('span');
  button.append(createIcon(doc, 'eye', 16), buttonLabel);
  button.type = 'button';
  button.setAttribute('data-instahost', '');
  button.setAttribute('data-instahost-control', HIDE_BUTTON);
  scope.listen(button, 'click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    const id = threadId(nav.url.pathname);
    if (!id || !key) return;
    const isHidden = hidden.some((h) => h.id === id);
    hidden = isHidden ? hidden.filter((h) => h.id !== id) : normalizeHidden([{ id, peer: threadPeer(doc, account), title: threadTitle(doc), at: Date.now() }, ...hidden]);
    void storage.setItem(key, hidden).catch(() => ctx.warn('chat tools: hidden chats not saved'));
    refresh();
    button.focus();
  });

  const markInbox = (root: ParentNode) => {
    // Nothing hidden (the usual case): nothing to mark, and nothing left marked.
    if (hidden.length === 0 && !inboxMarked) return;
    if (root === doc.body) inboxMarked = false;
    const ids = new Set(hidden.map((h) => h.id));
    const titles = new Set(hidden.map((h) => h.title).filter((t): t is string => t !== null));
    for (const { row, id, title } of inboxRows(doc, root)) {
      const hide = !reveal && ((id !== null && ids.has(id)) || (id === null && title !== null && titles.has(title)));
      row.toggleAttribute(HIDDEN_CHAT_ATTR, hide);
      if (hide) inboxMarked = true;
    }
  };

  const placeNote = () => {
    if (!inMessages() || hidden.length === 0) {
      note.remove();
      return;
    }
    const rows = inboxRows(doc).map((r) => r.row);
    const count = hidden.length;
    if (!inMessages() || count === 0 || rows.length === 0) {
      note.remove();
      return;
    }
    let list: Element | null = rows[0]!.parentElement;
    while (list && !rows.every((row) => list!.contains(row))) list = list.parentElement;
    if (!list) return;
    noteText.textContent = reveal
      ? count === 1 ? 'Showing 1 hidden chat' : `Showing ${count} hidden chats`
      : count === 1 ? '1 chat hidden by InstaHost' : `${count} chats hidden by InstaHost`;
    noteButton.textContent = reveal ? 'Hide them' : 'Show';
    if (note.parentElement !== list) list.prepend(note);
  };

  const placeButton = () => {
    const id = threadId(nav.url.pathname);
    const main = doc.querySelector('main');
    // Beside the chat's own call and info buttons; at the top of the page only when that header is not found.
    const place = threadHeader(doc)?.buttons ?? main;
    if (!id || !place || !key) {
      button.remove();
      tidyChatBars(doc);
      return;
    }
    const isHidden = hidden.some((h) => h.id === id);
    const label = isHidden ? 'Show this chat in the inbox' : 'Hide this chat';
    if (buttonLabel.textContent !== label) buttonLabel.textContent = label;
    button.setAttribute('aria-pressed', String(isHidden));
    button.title = isHidden ? 'This chat is hidden from your inbox in this browser (InstaHost)' : 'Hide this chat from your inbox and the Share list in this browser (InstaHost)';
    const bar = chatBar(doc, place);
    if (button.parentElement !== bar) {
      bar.append(button);
      tidyChatBars(doc); // a bar left behind at the fallback place
    }
  };

  /* The Share list: hidden peers out, pinned people first. */
  const markShare = (root: ParentNode) => {
    if (!on.hidden && !on.pinned) return;
    // No hidden person and nobody pinned: the Share list is left exactly as Instagram drew it.
    if (!hidden.some((h) => h.peer !== null || h.title !== null) && pinned.length === 0 && !shareMarked) return;
    if (root === doc.body) shareMarked = false;
    const dialogs = root instanceof Element && root.matches('[role="dialog"]') ? [root] : Array.from(root.querySelectorAll('[role="dialog"]'));
    const owner = root instanceof Element ? root.closest('[role="dialog"]') : null;
    if (owner) dialogs.push(owner);
    const peers = new Set(hidden.map((h) => h.peer).filter((p): p is string => p !== null));
    const titles = new Set(hidden.map((h) => h.title).filter((t): t is string => t !== null));
    for (const dialog of dialogs) {
      if (dialog.closest('[data-instahost]') || !isShareDialog(dialog)) continue;
      for (const row of Array.from(dialog.querySelectorAll(SELECT.shareRow))) {
        if (!row.querySelector('img') || row.parentElement?.closest(SELECT.shareRow)) continue;
        const names = rowUsernames(row);
        // Live (2026-12-10) the Share list shows only the person's or group's name, the same text as the chat's title.
        const title = rowTitle(row);
        if (names.length === 0 && title === null) continue;
        const hide = on.hidden && !reveal && (names.some((name) => peers.has(name)) || (title !== null && titles.has(title)));
        row.toggleAttribute(HIDDEN_CHAT_ATTR, hide);
        const positions = on.pinned ? names.map((name) => pinned.indexOf(name)).filter((i) => i >= 0) : [];
        if (on.pinned && title !== null) {
          pinned.forEach((user, i) => {
            if (pinnedNames[user] === title) positions.push(i);
          });
        }
        const index = positions.length ? Math.min(...positions) : -1;
        if (index >= 0) row.setAttribute(PIN_ATTR, String(index));
        else row.removeAttribute(PIN_ATTR);
        if (hide || index >= 0) shareMarked = true;
      }
    }
  };

  /* Reels shared in chats: a note with Show in their place. */
  const revealed = new WeakSet<Element>();
  const fold = (root: ParentNode) => {
    if (!on.fold || !threadId(nav.url.pathname)) return;
    const links = root instanceof Element && root.matches(SELECT.sharedReel) ? [root] : Array.from(root.querySelectorAll(SELECT.sharedReel));
    for (const link of links) {
      if (link.closest('[data-instahost]') || revealed.has(link) || link.hasAttribute(FOLD_ATTR)) continue;
      if (!link.closest('main')) continue;
      const foldNote = doc.createElement('div');
      foldNote.setAttribute('data-instahost', '');
      foldNote.setAttribute('data-instahost-control', FOLD_NOTE);
      const text = doc.createElement('span');
      text.textContent = 'Reel folded by InstaHost';
      const show = doc.createElement('button');
      show.type = 'button';
      show.textContent = 'Show';
      show.setAttribute('aria-label', 'Show the reel');
      foldNote.append(text, show);
      show.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        revealed.add(link);
        link.removeAttribute(FOLD_ATTR);
        foldNote.remove();
        (link as HTMLElement).focus?.();
      });
      scope.own(foldNote);
      link.setAttribute(FOLD_ATTR, '');
      link.before(foldNote);
    }
  };

  /* The Notes row: the tray holding the "Your note" entry, in Messages only. */
  const hideNotes = (root: Element | null) => {
    if (!on.notes || !inMessages() || !root) return;
    // Current markup: the block right before the inbox's "Messages" heading (seen live, 2026-12-09).
    const tray = notesTray(doc);
    if (tray) {
      if (!tray.hasAttribute(NOTES_ATTR)) tray.setAttribute(NOTES_ATTR, '');
      return;
    }
    // Older markup: the block around a "Your note" entry.
    const walker = doc.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!SELECT.notesLabels.includes(node.textContent?.trim() ?? '')) continue;
      let tray: Element | null = node.parentElement;
      let found: Element | null = null;
      for (let depth = 0; tray && depth < SELECT.notesMaxDepth; depth++, tray = tray.parentElement) {
        if (tray.matches('main, body, [role="main"]') || tray.querySelector(SELECT.inboxRow) || tray.closest('[data-instahost]')) break;
        found = tray;
      }
      if (found) found.setAttribute(NOTES_ATTR, '');
      return;
    }
  };

  const refresh = () => {
    if (on.hidden && doc.body) {
      markInbox(doc.body);
      placeNote();
      placeButton();
    }
    if (doc.body) markShare(doc.body);
  };

  if (on.hidden && key) {
    void storage.getItem<unknown>(key).then((value) => {
      if (scope.disposed) return;
      hidden = normalizeHidden(value);
      refresh();
    });
    scope.add(storage.watch<unknown>(key, (value) => {
      hidden = normalizeHidden(value);
      refresh();
    }));
  }
  if (on.pinned) {
    const names = namesKey ? storage.getItem<unknown>(namesKey).catch(() => null) : Promise.resolve(null);
    void Promise.all([loadList(profileId, 'pinnedRecipients'), names]).then(([items, stored]) => {
      if (scope.disposed) return;
      pinned = items;
      pinnedNames = normalizePinnedNames(stored, pinned);
      namesLoaded = true;
      learnPinnedName();
      refresh();
    });
    scope.add(watchList(profileId, 'pinnedRecipients', (items) => {
      pinned = items;
      pinnedNames = normalizePinnedNames(pinnedNames, pinned);
      learnedThread = null;
      learnPinnedName();
      refresh();
    }));
    if (namesKey) {
      scope.add(storage.watch<unknown>(namesKey, (value) => {
        pinnedNames = normalizePinnedNames(value, pinned);
        refresh();
      }));
    }
  }

  scope.add(nav.subscribe(() => {
    reveal = false;
    learnPinnedName();
    refresh();
    hideNotes(doc.body);
  }));
  scope.add(dom.subscribe((roots) => {
    for (const root of roots) {
      if (on.hidden) markInbox(root);
      markShare(root);
      fold(root);
      hideNotes(root);
    }
    if (on.hidden) {
      placeNote();
      if (threadId(nav.url.pathname) || button.isConnected) placeButton();
    }
    // The chat header renders after navigation; cheap when already learned (one header read).
    if (on.pinned && threadId(nav.url.pathname)) learnPinnedName();
  }));
  refresh();
  if (doc.body) fold(doc.body);
  hideNotes(doc.body);
}

export const chatToolsModule: FeatureModule = {
  id: CHAT_TOOLS.id,
  styles: STYLES,
  start: startChatTools,
};
