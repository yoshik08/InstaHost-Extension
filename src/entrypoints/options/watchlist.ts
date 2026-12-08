/**
 * Dashboard: the Watchlist card inside "Your history", for one Instagram
 * account at a time. Add a profile by username or link, see when each was
 * last checked and what changed, mark changes seen, and remove profiles.
 * Checks themselves run in the Instagram tab (src/features/watchlist), where
 * the signed-in session is.
 */
import { storage } from 'wxt/utils/storage';
import { handle } from '../../core/accounts/view';
import {
  addWatch,
  describeChange,
  loadWatchlist,
  markSeen,
  normalizeUsername,
  removeWatch,
  unseenCount,
  WATCH_LIMIT,
  watchKey,
  type WatchEntry,
} from '../../features/watchlist/store';
import { h, uniqueId } from '../../ui/dom';
import { relativeTime } from './history';

export interface WatchlistCard {
  element: HTMLElement;
  /** Show the list of this account; null hides the card's content. */
  show(account: string | null): void;
}

const ADD_MESSAGES = {
  added: (name: string) => `${handle(name)} added. It is checked the next time Instagram is open with Watchlist on.`,
  already: (name: string) => `${handle(name)} is already on the list.`,
  full: () => `The list is full (${WATCH_LIMIT} profiles). Remove one first.`,
  invalid: () => 'Enter an Instagram username, such as @someone, or a link to a profile. Your own account cannot be watched.',
};

export function createWatchlistCard(): WatchlistCard {
  const inputId = uniqueId('watch-add');
  const hintId = uniqueId('watch-hint');
  const titleId = uniqueId('watch-title');
  const input = h('input', {
    class: 'ih-input',
    attrs: { id: inputId, type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: '@username', 'aria-describedby': hintId },
  });
  const add = h('button', { class: 'ih-btn', text: 'Add', attrs: { type: 'submit' } });
  const form = h(
    'form',
    { class: 'ih-watch-add' },
    h('label', { text: 'Watch an account', attrs: { for: inputId } }),
    h('div', { class: 'ih-actions' }, input, add),
    h('p', {
      class: 'ih-muted ih-small',
      text: 'Name, bio, links, pronouns, privacy and picture are compared. Turn on Watchlist under Profiles for checks to run.',
      attrs: { id: hintId },
    }),
  );
  const status = h('p', { class: 'ih-small ih-watch-status', attrs: { role: 'status' } });
  const seenAll = h('button', { class: 'ih-btn', text: 'Mark all as seen', attrs: { type: 'button', hidden: '' } });
  const items = h('ul', { class: 'ih-list', attrs: { 'aria-labelledby': titleId } });
  const none = h('p', { class: 'ih-muted', text: 'No profiles watched yet. Add one above, or use the eye button beside a username on Instagram.' });
  const element = h(
    'div',
    { class: 'ih-card ih-history-list', attrs: { id: 'watchlist' } },
    h('div', { class: 'ih-history-head' }, h('h3', { text: 'Watchlist', attrs: { id: titleId, tabindex: '-1' } }), seenAll),
    form,
    status,
    none,
    items,
  );

  let account: string | null = null;
  let unwatch: (() => void) | null = null;

  const render = (list: readonly WatchEntry[]) => {
    none.hidden = list.length > 0;
    seenAll.hidden = unseenCount(list) === 0;
    items.replaceChildren(
      ...[...list]
        .sort((a, b) => Number(b.changes.some((c) => !c.seen)) - Number(a.changes.some((c) => !c.seen)) || a.username.localeCompare(b.username))
        .map((entry) => {
          const remove = h('button', {
            class: 'ih-btn ih-btn-quiet-danger',
            text: 'Remove',
            attrs: { type: 'button', 'aria-label': `Stop watching ${handle(entry.username)}` },
          });
          remove.addEventListener('click', () => {
            if (!account) return;
            removeWatch(account, entry.username)
              .then(() => (status.textContent = `${handle(entry.username)} removed.`))
              .catch(() => (status.textContent = "Couldn't remove it."));
          });
          const checked = entry.missing
            ? `Not found ${entry.checkedAt ? relativeTime(entry.checkedAt) : ''}`.trim()
            : entry.checkedAt
              ? `Checked ${relativeTime(entry.checkedAt)}`
              : 'Not checked yet';
          const unseen = entry.changes.filter((c) => !c.seen).length;
          const changes = entry.changes.length
            ? h(
                'ul',
                { class: 'ih-watch-changes', attrs: { 'aria-label': `Changes for ${handle(entry.username)}` } },
                ...entry.changes.slice(0, 5).map((change) =>
                  h(
                    'li',
                    { class: change.seen ? '' : 'ih-watch-new' },
                    change.seen ? null : h('span', { class: 'ih-watch-badge', text: 'New' }),
                    h('span', { text: describeChange(change) }),
                    h('span', { class: 'ih-muted', text: ` · ${relativeTime(change.at)}` }),
                  ),
                ),
              )
            : null;
          return h(
            'li',
            { class: 'ih-list-item' },
            h(
              'div',
              { class: 'ih-list-text' },
              h('a', {
                class: 'ih-list-title',
                text: handle(entry.username),
                attrs: { href: `https://www.instagram.com/${entry.username}/`, target: '_blank', rel: 'noopener noreferrer' },
              }),
              h('span', { class: 'ih-list-detail', text: unseen ? `${checked} · ${unseen === 1 ? '1 new change' : `${unseen} new changes`}` : checked }),
              changes,
            ),
            h('div', { class: 'ih-actions' }, remove),
          );
        }),
    );
  };

  const load = () => {
    unwatch?.();
    unwatch = null;
    if (!account) {
      items.replaceChildren();
      return;
    }
    const current = account;
    const refresh = () => void loadWatchlist(current).then((list) => account === current && render(list));
    refresh();
    unwatch = storage.watch<unknown>(watchKey(current), refresh);
  };

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!account) return;
    const typed = input.value;
    addWatch(account, typed)
      .then((result) => {
        const name = normalizeUsername(typed) ?? typed.trim();
        status.textContent = ADD_MESSAGES[result](name);
        if (result === 'added') input.value = '';
      })
      .catch(() => (status.textContent = "Couldn't save the list."));
  });
  seenAll.addEventListener('click', () => {
    if (!account) return;
    markSeen(account)
      .then(() => {
        status.textContent = 'All changes marked as seen.';
        seenAll.hidden = true;
        // The button is gone: keep focus in the card.
        input.focus();
      })
      .catch(() => (status.textContent = "Couldn't mark them as seen."));
  });

  return {
    element,
    show(next) {
      if (next === account) return;
      account = next;
      status.textContent = '';
      load();
    },
  };
}
