/**
 * Private profile notes (FEATURES.md: profile.notes), per Instagram account
 * under accountDataKey(account, 'profileNotes'): a short note about any
 * profile, written in the dashboard (never typed into instagram.com, whose
 * scripts can read keys there) and shown on that profile inside a closed
 * shadow root. Nothing leaves the browser; forgetting the account deletes them.
 */
import { storage } from 'wxt/utils/storage';
import { accountDataKey } from '../../core/settings/store';

export const NOTE_LIMIT = 1000;
export const NOTE_LENGTH = 1000;
const USERNAME = /^[a-z0-9._]{1,30}$/;

export interface ProfileNote {
  text: string;
  updatedAt: number;
}

export type NoteBook = Record<string, ProfileNote>;

export function notesKey(account: string) {
  return accountDataKey(account, 'profileNotes');
}

export async function loadNotes(account: string): Promise<NoteBook> {
  const raw = await storage.getItem<Record<string, unknown>>(notesKey(account));
  const book: NoteBook = {};
  if (raw && typeof raw === 'object') {
    for (const [username, value] of Object.entries(raw)) {
      const note = value as Partial<ProfileNote> | null;
      if (USERNAME.test(username) && typeof note?.text === 'string' && note.text.trim() && typeof note.updatedAt === 'number') {
        book[username] = { text: note.text.slice(0, NOTE_LENGTH), updatedAt: note.updatedAt };
      }
    }
  }
  return book;
}

export type SaveResult = 'saved' | 'deleted' | 'full' | 'invalid';

/** Save (or, with empty text, delete) the note about a profile. */
export async function saveNote(account: string, username: string, text: string, now = Date.now()): Promise<SaveResult> {
  const name = username.trim().replace(/^@/, '').toLowerCase();
  if (!USERNAME.test(name) || name === account) return 'invalid';
  const book = await loadNotes(account);
  const clean = text.trim().slice(0, NOTE_LENGTH);
  if (!clean) {
    delete book[name];
    await storage.setItem(notesKey(account), book);
    return 'deleted';
  }
  if (!book[name] && Object.keys(book).length >= NOTE_LIMIT) return 'full';
  book[name] = { text: clean, updatedAt: now };
  await storage.setItem(notesKey(account), book);
  return 'saved';
}

export async function deleteNote(account: string, username: string): Promise<void> {
  const book = await loadNotes(account);
  delete book[username];
  await storage.setItem(notesKey(account), book);
}
