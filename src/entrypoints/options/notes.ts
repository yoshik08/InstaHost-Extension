/**
 * Dashboard: "Profile notes" inside "Your history" (profile.notes). Private
 * notes about profiles, for one Instagram account at a time, written here and
 * never on instagram.com. Opened from a profile's menu as #notes:<username>,
 * which focuses that profile's note (or a new one).
 */
import { storage } from 'wxt/utils/storage';
import { handle } from '../../core/accounts/view';
import { loadNotes, NOTE_LENGTH, NOTE_LIMIT, notesKey, saveNote, type NoteBook } from '../../features/profile-tools/notes';
import { h, uniqueId } from '../../ui/dom';
import { relativeTime } from './history';

export interface NotesCard {
  element: HTMLElement;
  show(account: string | null): void;
}

const RESULT_TEXT = {
  saved: (name: string) => `Note about ${handle(name)} saved.`,
  deleted: (name: string) => `Note about ${handle(name)} deleted.`,
  full: () => `You have ${NOTE_LIMIT} notes, the most InstaHost keeps. Delete one first.`,
  invalid: () => 'Enter an Instagram username, such as @someone. Notes about your own account are not kept.',
};

/** "#notes:someone" → "someone"; null otherwise. */
export function requestedUser(hash: string): string | null {
  const m = /^#notes:([a-z0-9._]{1,30})$/.exec(hash);
  return m ? m[1]! : null;
}

export function createNotesCard(): NotesCard {
  const titleId = uniqueId('notes-title');
  const userId = uniqueId('notes-user');
  const textId = uniqueId('notes-text');
  const user = h('input', { class: 'ih-input', attrs: { id: userId, type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: '@username' } });
  const text = h('textarea', { class: 'ih-input ih-notes-text', attrs: { id: textId, rows: '3', maxlength: String(NOTE_LENGTH) } });
  const save = h('button', { class: 'ih-btn', text: 'Save note', attrs: { type: 'submit' } });
  const form = h(
    'form',
    { class: 'ih-notes-form' },
    h('label', { text: 'Profile', attrs: { for: userId } }),
    user,
    h('label', { text: 'Note', attrs: { for: textId } }),
    text,
    h('p', { class: 'ih-small ih-muted', text: 'Only you see it: on that profile, and here. It is never typed into Instagram’s page.' }),
    h('div', { class: 'ih-actions' }, save),
  );
  const status = h('p', { class: 'ih-small ih-watch-status', attrs: { role: 'status' } });
  const items = h('ul', { class: 'ih-list', attrs: { 'aria-labelledby': titleId } });
  const none = h('p', { class: 'ih-muted', text: 'No notes yet. Write one above, or use “Add a private note” in a profile’s menu on Instagram.' });
  const element = h(
    'div',
    { class: 'ih-card ih-history-list', attrs: { id: 'notes' } },
    h('div', { class: 'ih-history-head' }, h('h3', { text: 'Profile notes', attrs: { id: titleId, tabindex: '-1' } })),
    form,
    status,
    none,
    items,
  );

  let account: string | null = null;
  let unwatch: (() => void) | null = null;
  let book: NoteBook = {};
  let pending = requestedUser(location.hash);

  const run = (name: string, value: string) => {
    if (!account) return Promise.resolve();
    return saveNote(account, name, value).then((result) => {
      status.textContent = RESULT_TEXT[result](name.replace(/^@/, '').toLowerCase());
      return result;
    });
  };

  const render = () => {
    const names = Object.keys(book).sort((a, b) => book[b]!.updatedAt - book[a]!.updatedAt);
    none.hidden = names.length > 0;
    items.replaceChildren(
      ...names.map((name) => {
        const note = book[name]!;
        const body = h('p', { class: 'ih-notes-body', text: note.text });
        const editButton = h('button', { class: 'ih-btn', text: 'Edit', attrs: { type: 'button', 'aria-label': `Edit the note about ${handle(name)}` } });
        const remove = h('button', { class: 'ih-btn ih-btn-quiet-danger', text: 'Delete', attrs: { type: 'button', 'aria-label': `Delete the note about ${handle(name)}` } });
        remove.addEventListener('click', () => void run(name, '').catch(() => (status.textContent = "Couldn't delete it.")));
        editButton.addEventListener('click', () => {
          const area = h('textarea', { class: 'ih-input ih-notes-text', attrs: { rows: '3', maxlength: String(NOTE_LENGTH), 'aria-label': `Note about ${handle(name)}` } });
          area.value = note.text;
          const ok = h('button', { class: 'ih-btn ih-btn-primary', text: 'Save', attrs: { type: 'button' } });
          const cancel = h('button', { class: 'ih-btn', text: 'Cancel', attrs: { type: 'button' } });
          const editor = h('div', { class: 'ih-notes-edit' }, area, h('div', { class: 'ih-actions' }, ok, cancel));
          body.replaceWith(editor);
          area.focus();
          cancel.addEventListener('click', () => {
            editor.replaceWith(body);
            editButton.focus();
          });
          ok.addEventListener('click', () => void run(name, area.value).catch(() => (status.textContent = "Couldn't save it.")));
        });
        return h(
          'li',
          { class: 'ih-list-item', attrs: { 'data-note': name } },
          h(
            'div',
            { class: 'ih-list-text' },
            h('a', { class: 'ih-list-title', text: handle(name), attrs: { href: `https://www.instagram.com/${name}/`, target: '_blank', rel: 'noopener noreferrer' } }),
            body,
            h('span', { class: 'ih-list-detail', text: `Updated ${relativeTime(note.updatedAt)}` }),
          ),
          h('div', { class: 'ih-actions' }, editButton, remove),
        );
      }),
    );
    // Opened from a profile's menu: go to that note, or start one.
    if (pending) {
      const name = pending;
      pending = null;
      const existing = items.querySelector<HTMLElement>(`[data-note="${CSS.escape(name)}"]`);
      if (existing) existing.querySelector<HTMLButtonElement>('button')?.click();
      else {
        user.value = `@${name}`;
        text.focus();
      }
    }
  };

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const name = user.value;
    void run(name, text.value)
      .then((result) => {
        if (result === 'saved') {
          user.value = '';
          text.value = '';
        }
      })
      .catch(() => (status.textContent = "Couldn't save it."));
  });

  const load = () => {
    unwatch?.();
    unwatch = null;
    if (!account) return;
    const current = account;
    const refresh = () =>
      void loadNotes(current).then((next) => {
        if (account !== current) return;
        book = next;
        render();
      });
    refresh();
    unwatch = storage.watch<unknown>(notesKey(current), refresh);
  };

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
