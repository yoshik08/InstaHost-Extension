import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { browser } from 'wxt/browser';
import { storage } from 'wxt/utils/storage';
import { emptyDirectory, type Directory } from '../src/core/accounts/directory';
import { FeatureHost } from '../src/core/feature-host';
import { dashboardHash, OPEN_DASHBOARD } from '../src/core/messages';
import { resolveValues } from '../src/core/settings/resolve';
import { forgetAccount } from '../src/core/settings/store';
import type { ExtensionState } from '../src/core/settings/types';
import { createHistorySection } from '../src/entrypoints/options/history';
import { requestedUser } from '../src/entrypoints/options/notes';
import { ALL_SETTINGS, FEATURES, PROFILE_TOOLS } from '../src/features/catalog';
import { NOTE_CONTROL } from '../src/features/profile-tools';
import { loadNotes, NOTE_LENGTH, NOTE_LIMIT, notesKey, saveNote } from '../src/features/profile-tools/notes';
import { FEATURE_MODULES } from '../src/features/runtime';
import { profileInfoJson, profilePage } from './fixtures/instagram';

const flush = async () => {
  for (let i = 0; i < 10; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};
const directory = (...names: string[]): Directory => ({
  ...emptyDirectory(),
  accounts: Object.fromEntries(names.map((n) => [n, { username: n, profileId: 'default', firstSeen: 1, lastSeen: 2 }])),
  lastAccount: names[0] ?? null,
});

beforeEach(() => {
  fakeBrowser.reset();
  document.body.innerHTML = '';
  history.replaceState(null, '', '/');
});

describe('profile notes store', () => {
  it('saves, replaces and deletes a note; refuses your own account and invalid names', async () => {
    expect(await saveNote('me', '@Friend', '  met at the conference  ', 5)).toBe('saved');
    expect(await loadNotes('me')).toEqual({ friend: { text: 'met at the conference', updatedAt: 5 } });
    expect(await saveNote('me', 'friend', 'new text', 6)).toBe('saved');
    expect((await loadNotes('me')).friend!.text).toBe('new text');
    expect(await saveNote('me', 'friend', '   ')).toBe('deleted');
    expect(await loadNotes('me')).toEqual({});
    expect(await saveNote('me', 'me', 'x')).toBe('invalid');
    expect(await saveNote('me', 'not valid!', 'x')).toBe('invalid');
  });

  it('is bounded in length and number, and separate per account; forgetting deletes it', async () => {
    await saveNote('me', 'long', 'x'.repeat(NOTE_LENGTH + 50));
    expect((await loadNotes('me')).long!.text).toHaveLength(NOTE_LENGTH);
    const book = Object.fromEntries(Array.from({ length: NOTE_LIMIT }, (_, i) => [`u${i}`, { text: 't', updatedAt: i }]));
    await storage.setItem(notesKey('full'), book);
    expect(await saveNote('full', 'onemore', 'x')).toBe('full');
    expect(await saveNote('full', 'u1', 'replaced')).toBe('saved');
    expect(await loadNotes('other')).toEqual({});
    await forgetAccount('me');
    expect(await storage.getItem(notesKey('me'))).toBeNull();
  });

  it('opens the dashboard at a note only for a valid username', () => {
    expect(dashboardHash({ type: OPEN_DASHBOARD, section: 'notes', user: 'friend.one' })).toBe('#notes:friend.one');
    expect(dashboardHash({ type: OPEN_DASHBOARD, section: 'notes', user: '../x' })).toBe('#notes');
    expect(dashboardHash({ type: OPEN_DASHBOARD, section: 'nope' })).toBeNull();
    expect(requestedUser('#notes:friend')).toBe('friend');
    expect(requestedUser('#notes')).toBeNull();
  });
});

describe('profile notes in the dashboard', () => {
  it('adds, edits and deletes notes for the chosen account', async () => {
    const section = createHistorySection();
    document.body.append(section.element);
    section.update(directory('alice'));
    await flush();
    const card = section.element.querySelector<HTMLElement>('#notes')!;
    const [user, text] = [card.querySelector<HTMLInputElement>('input')!, card.querySelector<HTMLTextAreaElement>('textarea')!];
    user.value = '@friend';
    text.value = 'Likes climbing';
    card.querySelector('form')!.requestSubmit();
    await flush();
    expect(card.querySelector('[role="status"]')!.textContent).toBe('Note about @friend saved.');
    expect(card.querySelector('[data-note="friend"] .ih-notes-body')!.textContent).toBe('Likes climbing');

    card.querySelector<HTMLButtonElement>('[aria-label="Edit the note about @friend"]')!.click();
    const area = card.querySelector<HTMLTextAreaElement>('[data-note="friend"] textarea')!;
    expect(document.activeElement).toBe(area);
    area.value = 'Likes climbing and tea';
    Array.from(card.querySelectorAll('[data-note="friend"] button')).find((b) => b.textContent === 'Save')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flush();
    expect(card.querySelector('[data-note="friend"] .ih-notes-body')!.textContent).toBe('Likes climbing and tea');

    card.querySelector<HTMLButtonElement>('[aria-label="Delete the note about @friend"]')!.click();
    await flush();
    expect(card.querySelector('[data-note="friend"]')).toBeNull();
  });

  it('opened from a profile as #notes:<name>, starts that note', async () => {
    history.replaceState(null, '', '#notes:newperson');
    const section = createHistorySection();
    document.body.append(section.element);
    section.update(directory('alice'));
    await flush();
    const card = section.element.querySelector<HTMLElement>('#notes')!;
    expect(card.querySelector('input')!.value).toBe('@newperson');
    expect(document.activeElement).toBe(card.querySelector('textarea'));
  });
});

describe('profile notes on Instagram', () => {
  let host: FeatureHost;
  const realFetch = globalThis.fetch;
  const state = (values: Record<string, unknown> = {}, account: string | null = 'alice'): ExtensionState => ({
    killSwitch: false,
    profileId: 'default',
    account,
    values: resolveValues(values, ALL_SETTINGS),
  });
  const chip = () => document.querySelector<HTMLElement>(`[data-instahost-control="${NOTE_CONTROL}"]`);

  beforeEach(() => {
    history.pushState(null, '', '/someone/');
    document.body.innerHTML = profilePage('someone');
    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify(profileInfoJson('someone')), { status: 200 })) as never;
    host = new FeatureHost(FEATURE_MODULES.filter((m) => m.id === PROFILE_TOOLS.id), FEATURES, { doc: document, win: window }, { domDelayMs: 0 });
  });
  afterEach(() => {
    host.stopAll();
    globalThis.fetch = realFetch;
  });

  it('shows your note beside the username in a closed shadow root, and follows edits and deletion', async () => {
    await saveNote('alice', 'someone', 'Owes me a book');
    host.apply(state());
    await flush();
    const c = chip()!;
    expect(c).not.toBeNull();
    expect(c.shadowRoot).toBeNull(); // closed: Instagram's scripts cannot read the note
    expect(c.textContent).toBe('');
    expect(c.dataset.username).toBe('someone');
    await saveNote('alice', 'someone', 'Returned the book');
    await flush();
    expect(chip()!.dataset.updated).not.toBe(c.dataset.updated);
    await saveNote('alice', 'someone', '');
    await flush();
    expect(chip()).toBeNull();
  });

  it('offers "Add a private note" in the menu, which opens the dashboard at that profile', async () => {
    const send = vi.spyOn(browser.runtime, 'sendMessage').mockResolvedValue(undefined);
    host.apply(state());
    await flush();
    document.querySelector<HTMLButtonElement>('[data-instahost-control="profile-menu"]')!.click();
    await flush();
    const root = document.querySelector('[data-instahost="profile-menu"]')!.shadowRoot!;
    const item = Array.from(root.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')).find((b) => b.textContent!.startsWith('Add a private note'))!;
    expect(item).toBeDefined();
    item.click();
    expect(send).toHaveBeenCalledWith({ type: OPEN_DASHBOARD, section: 'notes', user: 'someone' });
  });

  it('shows nothing with the option off, without an account, or when the feature stops', async () => {
    await saveNote('alice', 'someone', 'Hidden');
    host.apply(state({ [PROFILE_TOOLS.notes]: false }));
    await flush();
    expect(chip()).toBeNull();
    host.apply(state({}, null));
    await flush();
    expect(chip()).toBeNull();
    host.apply(state());
    await flush();
    expect(chip()).not.toBeNull();
    host.apply(state({ [PROFILE_TOOLS.enabled]: false }));
    expect(chip()).toBeNull();
  });
});
