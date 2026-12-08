/**
 * The Gallery page (FEATURES.md: gallery.local). Your own photos, videos and
 * audio, imported from this computer, kept in this browser for one Instagram
 * account at a time: collections, search by name and tag, a viewer with zoom,
 * ZIP export, and protected collections locked with a passcode.
 *
 * Keys of unlocked collections live only in this page's memory. They are
 * dropped by Lock, when the account changes, when the page closes, and after
 * the page has been hidden for AUTO_LOCK_MS.
 */
import '../../ui/tokens.css';
import '../../ui/base.css';
import './gallery.css';
import { browser } from 'wxt/browser';
import { storage } from 'wxt/utils/storage';
import { normalizeDirectory, type Directory } from '../../core/accounts/directory';
import { handle } from '../../core/accounts/view';
import { GALLERY_CHANGED } from '../../core/downloads/protocol';
import {
  ACCEPTED_TYPES,
  Gallery,
  GalleryError,
  IndexedDbBackend,
  MIN_PASSCODE,
  searchEntries,
  type CollectionRecord,
  type GalleryEntry,
} from '../../core/gallery/store';
import { Scope } from '../../core/scope';
import { createSearchField } from '../../ui/components';
import { h, uniqueId } from '../../ui/dom';
import { createIcon } from '../../ui/icons';
import { ImageViewer } from '../../ui/image-viewer';
import { installLockGate } from '../../ui/lock-gate';
import { openEditor } from './editor';
import { importSummary } from './text';

const AUTO_LOCK_MS = 5 * 60_000;
const PAGE_SIZE = 120;
const ALL = 'all';
const LOOSE = 'none';

const gallery = new Gallery(new IndexedDbBackend());
const scope = new Scope();
const viewer = new ImageViewer(document, scope);
const keys = new Map<string, CryptoKey>();

let directory: Directory | null = null;
let account: string | null = null;
let collections: CollectionRecord[] = [];
let entries: GalleryEntry[] = [];
let view: string = ALL;
let query = '';
let shown = PAGE_SIZE;
let refreshId = 0;
let loading = true;
const selected = new Set<string>();
let urls: string[] = [];

// --- Elements ------------------------------------------------------------
const status = h('p', { class: 'ih-sr-only', attrs: { role: 'status', 'aria-live': 'polite' } });
const visibleStatus = h('p', { class: 'ih-gallery-status', attrs: { 'aria-hidden': 'true' } });
const say = (text: string) => {
  status.textContent = text;
  visibleStatus.textContent = text;
};
const accountSelect = h('select', { class: 'ih-select', attrs: { id: 'gallery-account' } });
const searchInput = h('input', { attrs: { id: 'gallery-search', type: 'search', placeholder: 'Search names and tags', autocomplete: 'off', spellcheck: 'false' } });
const searchField = createSearchField(searchInput, 'Gallery search');
const fileInput = h('input', { attrs: { type: 'file', multiple: '', accept: 'image/*,video/*,audio/*', hidden: '', id: 'gallery-file' } });
const importButton = h('button', { class: 'ih-btn ih-btn-primary', attrs: { type: 'button', disabled: '' } }, createIcon(document, 'upload', 18), h('span', { text: 'Add files' }));
const nav = h('ul', { class: 'ih-gallery-collections' });
const newCollection = h('button', { class: 'ih-btn', text: 'New collection', attrs: { type: 'button', 'aria-expanded': 'false', 'aria-controls': 'new-collection' } });
const newForm = h('form', { class: 'ih-gallery-new', attrs: { id: 'new-collection', hidden: '' } });
const heading = h('h2', { attrs: { id: 'gallery-heading', tabindex: '-1' } });
const headActions = h('div', { class: 'ih-actions' });
const toolbar = h('div', { class: 'ih-gallery-toolbar', attrs: { role: 'group', 'aria-label': 'File actions' } });
const grid = h('ul', { class: 'ih-gallery-grid', attrs: { 'aria-labelledby': 'gallery-heading' } });
const more = h('button', { class: 'ih-btn', text: 'Show more', attrs: { type: 'button', hidden: '' } });
const empty = h('div', { class: 'ih-gallery-empty' });
const lockedNote = h('p', { class: 'ih-muted ih-small', attrs: { hidden: '' } });
const lockPanel = h('form', { class: 'ih-gallery-lock', attrs: { hidden: '' } });
const noAccount = h('div', { class: 'ih-gallery-empty', attrs: { hidden: '' } },
  createIcon(document, 'image', 28),
  h('h2', { text: 'Open Instagram to use your gallery' }),
  h('p', { text: 'Sign in to Instagram in this browser, then come back. Each Instagram account has its own gallery.' }),
  h('a', { class: 'ih-btn ih-btn-primary', text: 'Open Instagram', attrs: { href: 'https://www.instagram.com/', target: '_blank', rel: 'noopener' } }),
);
const drop = h('main', { attrs: { id: 'main', tabindex: '-1' } });
const library = h('div', { class: 'ih-gallery-library', attrs: { hidden: '' } });
const sidebar = h('nav', { class: 'ih-gallery-side', attrs: { 'aria-label': 'Collections', hidden: '' } },
  h('p', { class: 'ih-eyebrow', text: 'Collections' }), nav, newCollection, newForm,
  h('p', { class: 'ih-small ih-muted', text: 'Files stay in this browser. Protected collections encrypt files and their names with a passcode.' }),
);

// --- Helpers ---------------------------------------------------------------
const sizeText = (bytes: number) =>
  bytes < 1024 ? `${bytes} B` : bytes < 1024 ** 2 ? `${(bytes / 1024).toFixed(0)} KB` : bytes < 1024 ** 3 ? `${(bytes / 1024 ** 2).toFixed(1)} MB` : `${(bytes / 1024 ** 3).toFixed(1)} GB`;
const dateText = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const current = () => (view === ALL || view === LOOSE ? null : collections.find((c) => c.id === view) ?? null);
const isLocked = (c: CollectionRecord | null) => !!c?.protection && !keys.has(c.id);
const kindOf = (type: string): 'image' | 'video' | 'audio' => (type.startsWith('video/') ? 'video' : type.startsWith('audio/') ? 'audio' : 'image');
const revoke = () => {
  for (const url of urls) URL.revokeObjectURL(url);
  urls = [];
};
const fail = (error: unknown, otherwise: string) => {
  const code = error instanceof GalleryError ? error.code : null;
  say(code === 'locked' ? 'That collection is locked. Unlock it first.' : code === 'passcode' ? `Use a passcode of at least ${MIN_PASSCODE} characters.` : otherwise);
};

function lockAll(reason?: string): void {
  if (!keys.size) return;
  keys.clear();
  viewer.close();
  entries = entries.map((entry) => entry.record.meta ? entry : { ...entry, meta: null });
  selected.clear();
  if (reason) say(reason);
  render();
  void refresh();
}

// --- Loading --------------------------------------------------------------
async function refresh(): Promise<void> {
  const request = ++refreshId;
  if (!account) return render();
  const [cs, es] = await Promise.all([gallery.collections(account), gallery.entries(account, ALL, new Map(keys))]);
  if (request !== refreshId) return;
  collections = cs;
  entries = es;
  loading = false;
  if (view !== ALL && view !== LOOSE && !collections.some((c) => c.id === view)) view = ALL;
  for (const id of [...selected]) if (!entries.some((e) => e.record.id === id)) selected.delete(id);
  render();
}

function inView(): GalleryEntry[] {
  // Everything shows what can be read: items of locked collections stay out of sight until unlocked.
  const base = entries.filter((e) => (view === ALL ? e.meta !== null : view === LOOSE ? e.record.collectionId === null : e.record.collectionId === view));
  return query.trim() ? searchEntries(base, query) : base;
}

// --- Rendering ------------------------------------------------------------
function render(): void {
  noAccount.hidden = account !== null || loading;
  library.hidden = account === null;
  sidebar.hidden = account === null;
  searchField.hidden = account === null;
  newCollection.disabled = account === null || loading;
  renderNav();
  renderMain();
}

function renderNav(): void {
  const count = (pred: (e: GalleryEntry) => boolean) => entries.filter(pred).length;
  const item = (id: string, label: string, n: number, locked: boolean | null) => {
    const button = h(
      'button',
      { class: 'ih-gallery-nav-item', attrs: { type: 'button', 'aria-current': view === id ? 'true' : undefined, 'data-view': id } },
      createIcon(document, id === ALL ? 'image' : 'folder', 16),
      h('span', { class: 'ih-gallery-nav-label', text: label }),
      locked === null ? null : h('span', { class: 'ih-gallery-lock-mark', text: locked ? 'Locked' : 'Unlocked' }),
      h('span', { class: 'ih-nav-count', text: String(n) }),
    );
    button.addEventListener('click', () => {
      view = id;
      shown = PAGE_SIZE;
      selected.clear();
      render();
      (isLocked(current()) ? lockPanel.querySelector('input') : heading)?.focus();
    });
    return h('li', {}, button);
  };
  nav.replaceChildren(
    item(ALL, 'Everything', count((e) => e.meta !== null), null),
    item(LOOSE, 'Not in a collection', count((e) => e.record.collectionId === null), null),
    ...collections.map((c) => item(c.id, c.name, count((e) => e.record.collectionId === c.id), c.protection ? !keys.has(c.id) : null)),
  );
}

function renderMain(): void {
  revoke();
  const collection = current();
  heading.textContent = view === ALL ? 'Everything' : view === LOOSE ? 'Not in a collection' : collection?.name ?? '';
  renderHeadActions(collection);
  const locked = isLocked(collection);
  importButton.disabled = !account || loading || locked;
  importButton.hidden = locked;
  lockPanel.hidden = !locked;
  if (locked && lockPanel.dataset.collection !== collection!.id) renderLockPanel(collection!);
  else if (!locked && lockPanel.dataset.collection) {
    delete lockPanel.dataset.collection;
    lockPanel.replaceChildren();
  }
  const items = inView();
  const readable = items.filter((e) => e.meta);
  toolbar.hidden = locked || readable.length === 0;
  renderToolbar(readable);
  grid.hidden = locked;
  grid.replaceChildren(...(locked ? [] : items.slice(0, shown).map(card)));
  more.hidden = locked || items.length <= shown;
  more.textContent = `Show more (${items.length - shown} more)`;
  empty.hidden = locked || items.length > 0;
  if (!empty.hidden) renderEmpty();
  const hidden = view === ALL ? entries.filter((e) => !e.meta).length : 0;
  lockedNote.hidden = hidden === 0;
  lockedNote.textContent = `${hidden === 1 ? '1 item is' : `${hidden} items are`} in locked collections and not shown. Unlock a collection to see its items.`;
}

function renderEmpty(): void {
  const searching = query.trim().length > 0;
  const title = loading ? 'Loading gallery…' : searching ? 'No matching files' : 'No files here yet';
  const description = loading ? '' : searching ? `Try a different name or tag, or clear “${query.trim()}”.` : 'Add photos, videos or audio from your computer, or drop files here.';
  const clear = searching && !loading ? h('button', { class: 'ih-btn', text: 'Clear search', attrs: { type: 'button' } }) : null;
  clear?.addEventListener('click', () => searchField.querySelector('button')?.click());
  empty.replaceChildren(createIcon(document, searching ? 'search' : 'image', 28), h('h3', { text: title }));
  if (description) empty.append(h('p', { text: description }));
  if (clear) empty.append(clear);
}

function renderHeadActions(collection: CollectionRecord | null): void {
  const buttons: HTMLElement[] = [];
  if (collection) {
    if (collection.protection && keys.has(collection.id)) {
      const lock = h('button', { class: 'ih-btn', text: 'Lock', attrs: { type: 'button' } });
      lock.addEventListener('click', () => {
        keys.delete(collection.id);
        entries = entries.map((entry) => entry.record.collectionId === collection.id ? { ...entry, meta: null } : entry);
        selected.clear();
        say(`${collection.name} locked.`);
        render();
        lockPanel.querySelector('input')?.focus();
        void refresh().catch((error) => fail(error, "Couldn't load the gallery."));
      });
      buttons.push(lock);
    }
    const rename = h('button', { class: 'ih-btn', text: 'Rename', attrs: { type: 'button' } });
    rename.addEventListener('click', () => inlineText(headActions, 'Collection name', collection.name, 'Rename', async (name) => {
      await gallery.renameCollection(account!, collection.id, name);
      say('Collection renamed.');
      await refresh();
    }));
    const remove = h('button', { class: 'ih-btn ih-btn-quiet-danger', text: 'Delete collection', attrs: { type: 'button' } });
    remove.addEventListener('click', () =>
      confirmIn(headActions, `Delete “${collection.name}” and everything in it?`, 'Yes, delete it', async () => {
        await gallery.deleteCollection(account!, collection.id);
        keys.delete(collection.id);
        view = ALL;
        say('Collection deleted.');
        await refresh();
        heading.focus();
      }),
    );
    buttons.push(rename, remove);
  }
  headActions.replaceChildren(...buttons);
}

function renderLockPanel(collection: CollectionRecord): void {
  lockPanel.dataset.collection = collection.id;
  const owner = account;
  const id = uniqueId('unlock');
  const input = h('input', { class: 'ih-input', attrs: { id, type: 'password', autocomplete: 'current-password', required: '' } });
  const submit = h('button', { class: 'ih-btn ih-btn-primary', text: 'Unlock', attrs: { type: 'submit' } });
  const n = entries.filter((e) => e.record.collectionId === collection.id).length;
  lockPanel.replaceChildren(
    h('p', { text: `${collection.name} is protected. ${n === 1 ? '1 item' : `${n} items`}, encrypted with its passcode.` }),
    h('label', { text: 'Passcode', attrs: { for: id } }),
    h('div', { class: 'ih-actions' }, input, submit),
  );
  lockPanel.onsubmit = (event) => {
    event.preventDefault();
    submit.disabled = true;
    say('Unlocking…');
    void gallery
      .unlock(collection, input.value)
      .then(async (key) => {
        if (!lockPanel.contains(input) || owner !== account || app.hidden) return;
        if (!key) {
          say('That passcode is not right.');
          input.select();
          return;
        }
        keys.set(collection.id, key);
        say(`${collection.name} unlocked. It locks again when you lock it, close this page, or leave it for five minutes.`);
        await refresh();
        heading.focus();
      })
      .catch(() => say("Couldn't unlock it."))
      .finally(() => (submit.disabled = false));
  };
}

function renderToolbar(readable: readonly GalleryEntry[]): void {
  const count = readable.filter((e) => selected.has(e.record.id)).length;
  const all = h('button', { class: 'ih-btn', text: count === readable.length && count > 0 ? 'Clear selection' : 'Select all', attrs: { type: 'button' } });
  all.addEventListener('click', () => {
    if (count === readable.length) selected.clear();
    else for (const e of readable) selected.add(e.record.id);
    for (const check of grid.querySelectorAll<HTMLInputElement>('.ih-gallery-name input')) {
      check.checked = selected.has(check.value);
    }
    renderToolbar(readable);
    toolbar.querySelector('button')?.focus();
  });
  const picked = () => readable.filter((e) => selected.has(e.record.id));
  const previousTarget = toolbar.querySelector('select')?.value ?? '';
  const targets = h(
    'select',
    { class: 'ih-select', attrs: { 'aria-label': 'Move to', disabled: count ? undefined : '' } },
    h('option', { text: 'Move to…', attrs: { value: '' } }),
    h('option', { text: 'Not in a collection', attrs: { value: LOOSE } }),
    ...collections.map((c) => h('option', { text: c.protection && !keys.has(c.id) ? `${c.name} (locked)` : c.name, attrs: { value: c.id, disabled: c.protection && !keys.has(c.id) ? '' : undefined } })),
  );
  if (count) targets.value = previousTarget;
  const move = h('button', { class: 'ih-btn', text: 'Move', attrs: { type: 'button', disabled: targets.value ? undefined : '' } });
  targets.addEventListener('change', () => (move.disabled = !targets.value));
  move.addEventListener('click', () => {
    if (!targets.value) return;
    const to = targets.value === LOOSE ? null : targets.value;
    say('Moving…');
    void gallery
      .move(account!, picked(), to, keys)
      .then(async () => {
        say(`${count === 1 ? '1 item' : `${count} items`} moved.`);
        selected.clear();
        await refresh();
      })
      .catch((error) => fail(error, "Couldn't move them."));
  });
  const exportButton = h('button', { class: 'ih-btn', text: count ? `Export ${count} as ZIP` : 'Export all as ZIP', attrs: { type: 'button' } });
  exportButton.addEventListener('click', () => void exportZip(count ? picked() : [...readable]));
  const remove = h('button', { class: 'ih-btn ih-btn-quiet-danger', text: 'Delete', attrs: { type: 'button', disabled: count ? undefined : '' } });
  remove.addEventListener('click', () =>
    confirmIn(toolbar, `Delete ${count === 1 ? 'this item' : `these ${count} items`} from the gallery?`, 'Yes, delete', async () => {
      await gallery.remove(picked().map((e) => e.record.id));
      say(`${count === 1 ? '1 item' : `${count} items`} deleted.`);
      selected.clear();
      await refresh();
    }),
  );
  toolbar.replaceChildren(
    h('div', { class: 'ih-actions' }, all, h('span', { class: 'ih-muted ih-gallery-count', text: count ? `${count} of ${readable.length} selected` : `${readable.length} ${readable.length === 1 ? 'file' : 'files'}`, attrs: { role: 'status' } })),
    h('div', { class: 'ih-actions ih-gallery-file-actions' },
      count ? h('div', { class: 'ih-actions ih-gallery-move' }, targets, move) : null,
      exportButton,
      count ? remove : null,
    ),
  );
}

function card(entry: GalleryEntry): HTMLElement {
  const meta = entry.meta;
  const name = meta?.name ?? 'Locked item';
  const check = h('input', { attrs: { type: 'checkbox', value: entry.record.id, 'aria-label': `Select ${name}` } });
  check.checked = selected.has(entry.record.id);
  check.disabled = !meta;
  check.addEventListener('change', () => {
    if (check.checked) selected.add(entry.record.id);
    else selected.delete(entry.record.id);
    renderToolbar(inView().filter((e) => e.meta));
  });
  const thumb = h('button', { class: 'ih-gallery-thumb', attrs: { type: 'button', 'aria-label': `Open ${name}`, disabled: meta ? undefined : '' } });
  if (meta) {
    const kind = kindOf(meta.type);
    void gallery
      .file(entry, keys)
      .then((blob) => {
        if (!thumb.isConnected) return;
        const url = URL.createObjectURL(blob);
        urls.push(url);
        thumb.dataset.url = url;
        if (kind === 'image') thumb.append(h('img', { attrs: { src: url, alt: '', loading: 'lazy', decoding: 'async' } }));
        else if (kind === 'video') thumb.append(h('video', { attrs: { src: url, muted: '', preload: 'metadata', 'aria-hidden': 'true' } }), h('span', { class: 'ih-gallery-badge', text: 'Video' }));
        else thumb.append(createIcon(document, 'music', 36), h('span', { class: 'ih-gallery-badge', text: 'Audio' }));
      })
      .catch(() => thumb.append(h('span', { class: 'ih-muted', text: 'Unreadable' })));
    thumb.addEventListener('click', () => {
      if (thumb.dataset.url) viewer.open({ url: thumb.dataset.url, label: name, kind }, thumb);
    });
  }
  const tags = h('button', { class: 'ih-link-btn ih-gallery-tags', text: meta?.tags.length ? meta.tags.map((t) => `#${t}`).join(' ') : 'Add tags', attrs: { type: 'button', disabled: meta ? undefined : '' } });
  const detailsId = uniqueId('item');
  tags.addEventListener('click', () => {
    const holder = tags.parentElement!;
    inlineText(holder, `Tags for ${name}, separated by spaces or commas`, meta?.tags.join(' ') ?? '', 'Save tags', async (value) => {
      await gallery.update(entry, { tags: value.split(/[\s,]+/) }, keys);
      say('Tags saved.');
      await refresh();
    });
  });
  // Photos can be cropped and rotated; the edit is saved as a copy beside the original.
  const editButton =
    meta && kindOf(meta.type) === 'image'
      ? h('button', { class: 'ih-link-btn ih-gallery-tags', text: 'Crop or rotate', attrs: { type: 'button', 'aria-label': `Crop or rotate ${name}` } })
      : null;
  editButton?.addEventListener('click', () => {
    void gallery
      .file(entry, keys)
      .then((blob) =>
        openEditor({
          blob,
          name,
          type: meta!.type,
          opener: editButton,
          save: async (edited, editedName) => {
            const [result] = await gallery.import(account!, entry.record.collectionId, [new File([edited], editedName, { type: edited.type })], keys);
            if (!result?.ok) throw new Error('not saved');
            say(`Saved ${editedName}.`);
            await refresh();
          },
        }),
      )
      .catch((error) => fail(error, "Couldn't open the photo."));
  });
  return h(
    'li',
    { class: 'ih-gallery-card', attrs: { 'aria-describedby': detailsId } },
    thumb,
    h(
      'div',
      { class: 'ih-gallery-meta' },
      h('label', { class: 'ih-gallery-name' }, check, h('span', { text: name })),
      h('span', { class: 'ih-muted ih-small', text: `${sizeText(entry.record.size)} · ${dateText.format(entry.record.addedAt)}`, attrs: { id: detailsId } }),
      tags,
      editButton,
    ),
  );
}

/** A small inline form replacing `holder`'s content until saved or cancelled. */
function inlineText(holder: HTMLElement, label: string, value: string, action: string, save: (value: string) => Promise<void>): void {
  const previous = [...holder.childNodes];
  const id = uniqueId('inline');
  const input = h('input', { class: 'ih-input', attrs: { id, type: 'text', autocomplete: 'off' } });
  input.value = value;
  const ok = h('button', { class: 'ih-btn ih-btn-primary', text: action, attrs: { type: 'submit' } });
  const cancel = h('button', { class: 'ih-btn', text: 'Cancel', attrs: { type: 'button' } });
  const form = h('form', { class: 'ih-gallery-inline' }, h('label', { class: 'ih-sr-only', text: label, attrs: { for: id } }), input, ok, cancel);
  const restore = () => {
    holder.replaceChildren(...previous);
    (previous.find((n) => n instanceof HTMLButtonElement) as HTMLElement | undefined)?.focus();
  };
  cancel.addEventListener('click', restore);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      restore();
    }
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void save(input.value).catch((error) => {
      fail(error, "Couldn't save it.");
      restore();
    });
  });
  holder.replaceChildren(form);
  input.focus();
  input.select();
}

/** Ask before a destructive action, inside `holder`. */
function confirmIn(holder: HTMLElement, question: string, yesLabel: string, run: () => Promise<void>): void {
  const previous = [...holder.childNodes];
  const yes = h('button', { class: 'ih-btn ih-btn-danger', text: yesLabel, attrs: { type: 'button' } });
  const no = h('button', { class: 'ih-btn', text: 'Cancel', attrs: { type: 'button' } });
  const restore = () => holder.replaceChildren(...previous);
  const cancel = () => {
    restore();
    holder.querySelector<HTMLButtonElement>('.ih-btn-quiet-danger')?.focus();
  };
  no.addEventListener('click', cancel);
  const confirmation = h('div', { class: 'ih-actions ih-gallery-confirm' }, h('span', { class: 'ih-gallery-question', text: question }), yes, no);
  confirmation.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || yes.disabled) return;
    event.preventDefault();
    cancel();
  });
  yes.addEventListener('click', () => {
    yes.disabled = true;
    void run()
      .catch((error) => fail(error, "Couldn't do that."))
      .finally(() => {
        if (holder.contains(yes)) restore();
      });
  });
  holder.replaceChildren(confirmation);
  no.focus();
}

async function exportZip(list: readonly GalleryEntry[]): Promise<void> {
  if (!list.length) return say('Nothing to export.');
  say('Preparing the ZIP file…');
  try {
    const { zip } = await gallery.exportZip(list, keys);
    const url = URL.createObjectURL(zip);
    const link = h('a', { attrs: { href: url, download: `instahost-gallery-${new Date().toISOString().slice(0, 10)}.zip` } });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    const protectedNote = list.some((e) => !e.record.meta) ? ' Files from protected collections are not encrypted in the ZIP file.' : '';
    say(`${list.length === 1 ? '1 file' : `${list.length} files`} exported.${protectedNote}`);
  } catch {
    say("Couldn't create the ZIP file. It may be too large; export fewer items at a time.");
  }
}

async function addFiles(files: readonly File[]): Promise<void> {
  if (!account || !files.length) return;
  const collection = current();
  if (isLocked(collection)) return say('Unlock this collection before adding files to it.');
  say(`Adding ${files.length === 1 ? '1 file' : `${files.length} files`}…`);
  try {
    const results = await gallery.import(account, collection?.id ?? null, files, keys);
    await refresh();
    say(importSummary(results));
  } catch (error) {
    fail(error, "Couldn't add the files.");
  }
}

// --- New collection ---------------------------------------------------------
function closeNewForm(): void {
  newForm.hidden = true;
  newForm.replaceChildren();
  newCollection.setAttribute('aria-expanded', 'false');
}

function openNewForm(): void {
  const nameId = uniqueId('col-name');
  const protectId = uniqueId('col-protect');
  const passId = uniqueId('col-pass');
  const repeatId = uniqueId('col-repeat');
  const name = h('input', { class: 'ih-input', attrs: { id: nameId, type: 'text', required: '', maxlength: '60', autocomplete: 'off' } });
  const protect = h('input', { attrs: { id: protectId, type: 'checkbox' } });
  const pass = h('input', { class: 'ih-input', attrs: { id: passId, type: 'password', autocomplete: 'new-password' } });
  const repeat = h('input', { class: 'ih-input', attrs: { id: repeatId, type: 'password', autocomplete: 'new-password' } });
  const passFields = h(
    'div',
    { class: 'ih-gallery-pass', attrs: { hidden: '' } },
    h('label', { text: 'Passcode', attrs: { for: passId } }),
    pass,
    h('label', { text: 'Repeat passcode', attrs: { for: repeatId } }),
    repeat,
    h('p', { class: 'ih-small ih-warn-text', text: `At least ${MIN_PASSCODE} characters. It cannot be recovered: forget it and the files in this collection are lost.` }),
  );
  protect.addEventListener('change', () => (passFields.hidden = !protect.checked));
  const create = h('button', { class: 'ih-btn ih-btn-primary', text: 'Create', attrs: { type: 'submit' } });
  const cancel = h('button', { class: 'ih-btn', text: 'Cancel', attrs: { type: 'button' } });
  const close = () => {
    closeNewForm();
    newCollection.focus();
  };
  cancel.addEventListener('click', close);
  newForm.onsubmit = (event) => {
    event.preventDefault();
    if (!account) return;
    if (protect.checked && pass.value.length < MIN_PASSCODE) return say(`Use a passcode of at least ${MIN_PASSCODE} characters.`);
    if (protect.checked && pass.value !== repeat.value) return say('The two passcodes are different.');
    create.disabled = true;
    say(protect.checked ? 'Creating the protected collection…' : 'Creating the collection…');
    void gallery
      .createCollection(account, name.value, protect.checked ? pass.value : undefined)
      .then(async ({ collection, key }) => {
        if (key) keys.set(collection.id, key);
        view = collection.id;
        close();
        say(`${collection.name} created.`);
        await refresh();
        heading.focus();
      })
      .catch((error) => fail(error, "Couldn't create it. Give it a name."))
      .finally(() => (create.disabled = false));
  };
  newForm.replaceChildren(
    h('label', { text: 'Name', attrs: { for: nameId } }),
    name,
    h('label', { class: 'ih-gallery-check' }, protect, h('span', { text: 'Protect with a passcode' })),
    passFields,
    h('div', { class: 'ih-actions' }, create, cancel),
  );
  newForm.hidden = false;
  newCollection.setAttribute('aria-expanded', 'true');
  name.focus();
}

// --- Wiring -------------------------------------------------------------------
function updateAccounts(): void {
  const names = directory ? Object.keys(directory.accounts).sort() : [];
  const options = names.map((key) => h('option', { text: handle(directory!.accounts[key]!.username), attrs: { value: key } }));
  if (options.length !== accountSelect.length || options.some((option, i) => option.value !== accountSelect.options[i]?.value || option.text !== accountSelect.options[i]?.text)) {
    accountSelect.replaceChildren(...options);
  }
  const wanted = account && names.includes(account) ? account : directory?.lastAccount && names.includes(directory.lastAccount) ? directory.lastAccount : names[0] ?? null;
  accountSelect.value = wanted ?? '';
  accountSelect.closest('div')!.hidden = names.length === 0;
  if (wanted !== account || loading) showAccount(wanted);
}

function showAccount(next: string | null): void {
  viewer.close();
  keys.clear();
  selected.clear();
  collections = [];
  entries = [];
  account = next;
  view = ALL;
  shown = PAGE_SIZE;
  loading = account !== null;
  closeNewForm();
  say('');
  searchInput.value = '';
  searchInput.dispatchEvent(new Event('input'));
  render();
  void refresh().catch((error) => {
    loading = false;
    render();
    fail(error, "Couldn't load the gallery. Reload the page to try again.");
  });
}

accountSelect.addEventListener('change', () => {
  showAccount(accountSelect.value || null);
});
searchInput.addEventListener('input', () => {
  query = searchInput.value;
  shown = PAGE_SIZE;
  const matchingIds = new Set(inView().map((e) => e.record.id));
  for (const id of selected) if (!matchingIds.has(id)) selected.delete(id);
  renderMain();
  say(query.trim() && !isLocked(current()) ? `${matchingIds.size === 1 ? '1 file' : `${matchingIds.size} files`} found.` : '');
});
importButton.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => {
  void addFiles([...(fileInput.files ?? [])]);
  fileInput.value = '';
});
newCollection.addEventListener('click', () => (newForm.hidden ? openNewForm() : null));
more.addEventListener('click', () => {
  const firstNew = shown;
  shown += PAGE_SIZE;
  renderMain();
  grid.children[firstNew]?.querySelector('button')?.focus();
});
drop.addEventListener('dragover', (event) => {
  if (!event.dataTransfer?.types.includes('Files')) return;
  event.preventDefault();
  drop.classList.add('ih-dropping');
});
drop.addEventListener('dragleave', () => drop.classList.remove('ih-dropping'));
drop.addEventListener('drop', (event) => {
  event.preventDefault();
  drop.classList.remove('ih-dropping');
  void addFiles([...(event.dataTransfer?.files ?? [])].filter((f) => ACCEPTED_TYPES.test(f.type) || f.type === ''));
});

// Auto-lock: hidden for five minutes, or closed.
let hiddenTimer: ReturnType<typeof setTimeout> | undefined;
document.addEventListener('visibilitychange', () => {
  clearTimeout(hiddenTimer);
  if (document.visibilityState === 'hidden') hiddenTimer = setTimeout(() => lockAll('Protected collections locked after five minutes away.'), AUTO_LOCK_MS);
});
window.addEventListener('pagehide', () => {
  keys.clear();
  revoke();
});
browser.runtime.onMessage.addListener((message, sender) => {
  if (sender.id === browser.runtime.id && account && message?.type === GALLERY_CHANGED && message.account === account) {
    void refresh().catch((error) => fail(error, "Couldn't refresh the gallery."));
  }
});

const app = document.querySelector<HTMLElement>('#app')!;
// App lock: the whole page, and every unlocked collection is locked with it.
installLockGate({ content: app, what: 'the gallery', onLock: () => lockAll() });
app.append(
  h(
    'header',
    { class: 'ih-topbar ih-gallery-top' },
    h(
      'div',
      { class: 'ih-brand' },
      h('img', { attrs: { src: '/icon/48.png', alt: '', width: '28', height: '28' } }),
      h('h1', {}, h('span', { text: 'InstaHost' }), h('span', { class: 'ih-muted', text: ' gallery' })),
    ),
    searchField,
    h('div', { class: 'ih-gallery-top-actions' },
      h('div', { class: 'ih-gallery-account' }, h('label', { class: 'ih-sr-only', text: 'Instagram account', attrs: { for: 'gallery-account' } }), accountSelect),
      h('a', { class: 'ih-btn', text: 'Settings', attrs: { href: '/options.html' } }),
    ),
  ),
  h(
    'div',
    { class: 'ih-gallery-layout' },
    sidebar, drop,
  ),
  status,
);
drop.append(noAccount, library);
library.append(
  h('div', { class: 'ih-gallery-head' }, heading, importButton, fileInput),
  headActions,
  visibleStatus,
  lockedNote,
  lockPanel,
  toolbar,
  empty,
  grid,
  more,
);
const topbar = app.querySelector<HTMLElement>('.ih-topbar')!;
new ResizeObserver(() => document.documentElement.style.setProperty('--ih-topbar-clearance', `${topbar.offsetHeight + 16}px`)).observe(topbar);

storage.watch<Record<string, unknown>>('local:directory', (raw) => {
  directory = normalizeDirectory(raw);
  updateAccounts();
});
void storage.getItem<Record<string, unknown>>('local:directory').then((raw) => {
  directory = normalizeDirectory(raw);
  updateAccounts();
});
