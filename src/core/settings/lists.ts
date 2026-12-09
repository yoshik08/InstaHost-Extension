/**
 * Word and account lists that belong to a settings profile, like its toggles
 * (Content filters' hidden words and accounts). Stored under
 * `list:<profileId>:<name>`, normalized and bounded; deleting a profile
 * deletes its lists (store.ts deleteProfile).
 */
import { storage } from 'wxt/utils/storage';

export type ListName = 'hiddenWords' | 'hiddenAccounts' | 'dmTemplates' | 'reelExempt' | 'ghostStoryAllow' | 'ghostChatAllow' | 'pinnedRecipients';

/** Lists of usernames: a leading @ is dropped and anything that is not a username is refused. */
export const ACCOUNT_LISTS: ReadonlySet<ListName> = new Set<ListName>(['hiddenAccounts', 'reelExempt', 'ghostStoryAllow', 'ghostChatAllow', 'pinnedRecipients']);

export const LIST_LIMIT = 200;
export const ITEM_MAX = 60;
/** Message templates keep their case and may be longer; fewer are kept. */
export const TEMPLATE_LIMIT = 50;
export const TEMPLATE_MAX = 500;

type LocalKey = `local:${string}`;

export function listKey(profileId: string, name: ListName): LocalKey {
  return `local:list:${profileId}:${name}`;
}

/** Trim, lower-case, drop empties and duplicates, bound length and count. Accounts lose a leading @. */
export function normalizeList(name: ListName, items: readonly unknown[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  if (name === 'dmTemplates') {
    for (const raw of items) {
      if (typeof raw !== 'string') continue;
      const item = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
      if (!item || item.length > TEMPLATE_MAX || seen.has(item)) continue;
      seen.add(item);
      out.push(item);
      if (out.length >= TEMPLATE_LIMIT) break;
    }
    return out;
  }
  for (const raw of items) {
    if (typeof raw !== 'string') continue;
    let item = raw.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
    if (ACCOUNT_LISTS.has(name)) {
      item = item.replace(/^@/, '');
      if (!/^[a-z0-9._]{1,30}$/.test(item)) continue;
    }
    if (!item || item.length > ITEM_MAX || seen.has(item)) continue;
    seen.add(item);
    out.push(item);
    if (out.length >= LIST_LIMIT) break;
  }
  return out;
}

/** Split a textarea's text: one entry per line or comma. */
export function parseListText(name: ListName, text: string): string[] {
  // Templates may contain commas: one per line.
  return normalizeList(name, text.split(name === 'dmTemplates' ? /\n/ : /[\n,]/));
}

export async function loadList(profileId: string, name: ListName): Promise<string[]> {
  const stored = await storage.getItem<unknown[]>(listKey(profileId, name));
  return Array.isArray(stored) ? normalizeList(name, stored) : [];
}

export async function saveList(profileId: string, name: ListName, items: readonly string[]): Promise<string[]> {
  const normalized = normalizeList(name, items);
  if (normalized.length === 0) await storage.removeItem(listKey(profileId, name));
  else await storage.setItem(listKey(profileId, name), normalized);
  return normalized;
}

export function watchList(profileId: string, name: ListName, callback: (items: string[]) => void): () => void {
  return storage.watch<unknown[]>(listKey(profileId, name), (value) => callback(Array.isArray(value) ? normalizeList(name, value) : []));
}

/**
 * Whether text contains a hidden word or phrase as a whole word (letters and
 * digits in any script around it break a match), ignoring case and #.
 * Entries in scripts written without spaces (Chinese, Japanese) match
 * anywhere, since they have no word boundaries to look for.
 * Returns the matching entry, or null.
 */
export function matchWord(text: string, words: readonly string[]): string | null {
  if (words.length === 0) return null;
  const haystack = text.normalize('NFKC').toLowerCase();
  for (const word of words) {
    if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(word)) {
      if (haystack.includes(word)) return word;
      continue;
    }
    let from = 0;
    for (;;) {
      const at = haystack.indexOf(word, from);
      if (at < 0) break;
      const before = haystack[at - 1];
      const after = haystack[at + word.length];
      const isWordChar = (c: string | undefined) => c !== undefined && /[\p{L}\p{N}_]/u.test(c);
      if (!isWordChar(before) && !isWordChar(after)) return word;
      from = at + 1;
    }
  }
  return null;
}
