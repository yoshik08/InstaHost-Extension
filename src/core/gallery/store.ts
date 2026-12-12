/**
 * The local media gallery (FEATURES.md: gallery.local and its rows). Your
 * own files, imported on the Gallery page, kept in this browser's IndexedDB
 * for one Instagram account at a time, organized in collections, searchable
 * by name and tag, and exportable as a ZIP file. Nothing leaves the browser.
 *
 * A protected collection encrypts each file and its name, type and tags with a
 * key derived from its passcode (crypto.ts). While it is locked, only the
 * number of items and their sizes and dates can be read.
 *
 * Storage goes through GalleryBackend: IndexedDB in the browser
 * (IndexedDbBackend), an in-memory copy in unit tests (MemoryBackend).
 */
import { deriveKey, fromBase64, makeCheck, open, openText, PBKDF2_ITERATIONS, randomBytes, seal, sealText, toBase64, verifyCheck } from './crypto';
import { createZip, uniqueNames } from './zip';

export const ACCEPTED_TYPES = /^(image|video|audio)\//;
export const MAX_FILE_BYTES = 500 * 1024 * 1024;
export const MAX_ITEMS_PER_ACCOUNT = 5000;
export const MIN_PASSCODE = 6;

export interface ItemMeta {
  name: string;
  type: string;
  tags: string[];
}

export interface ItemRecord {
  id: string;
  account: string;
  collectionId: string | null;
  addedAt: number;
  size: number;
  /** Readable details; null in a protected collection, where sealedMeta holds them. */
  meta: ItemMeta | null;
  sealedMeta: string | null;
}

export interface Protection {
  salt: string;
  iterations: number;
  check: string;
}

export interface CollectionRecord {
  id: string;
  account: string;
  name: string;
  createdAt: number;
  protection: Protection | null;
}

export interface GalleryBackend {
  items(account: string): Promise<ItemRecord[]>;
  collections(account: string): Promise<CollectionRecord[]>;
  putCollection(record: CollectionRecord): Promise<void>;
  /** Store an item and its file together, or neither. */
  putItem(record: ItemRecord, file?: Blob): Promise<void>;
  file(id: string): Promise<Blob | null>;
  /** Delete items and their files, and optionally a collection, together. */
  remove(itemIds: readonly string[], collectionId?: string): Promise<void>;
}

/** An item as the page shows it: details are null while its collection is locked. */
export interface GalleryEntry {
  record: ItemRecord;
  meta: ItemMeta | null;
}

/** Keys of unlocked collections, by collection id. */
export type Keys = ReadonlyMap<string, CryptoKey>;

export interface ImportFile {
  name: string;
  type: string;
  size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export type ImportResult = { name: string; ok: true; id: string } | { name: string; ok: false; reason: 'type' | 'size' | 'full' | 'locked' };

export class GalleryError extends Error {
  constructor(readonly code: 'locked' | 'not-found' | 'passcode' | 'name') {
    super(code);
  }
}

const newId = () => globalThis.crypto.randomUUID();
const cleanTags = (tags: readonly string[]) => [...new Set(tags.map((t) => t.trim().toLowerCase().replace(/^#/, '')).filter(Boolean))].slice(0, 20);

export class Gallery {
  constructor(private readonly backend: GalleryBackend, private readonly iterations = PBKDF2_ITERATIONS) {}

  async collections(account: string): Promise<CollectionRecord[]> {
    return (await this.backend.collections(account)).sort((a, b) => a.name.localeCompare(b.name));
  }

  async createCollection(account: string, name: string, passcode?: string): Promise<{ collection: CollectionRecord; key: CryptoKey | null }> {
    const clean = name.trim().slice(0, 60);
    if (!clean) throw new GalleryError('name');
    if (passcode !== undefined && passcode.length < MIN_PASSCODE) throw new GalleryError('passcode');
    let protection: Protection | null = null;
    let key: CryptoKey | null = null;
    if (passcode !== undefined) {
      const salt = randomBytes(16);
      key = await deriveKey(passcode, salt, this.iterations);
      protection = { salt: toBase64(salt), iterations: this.iterations, check: await makeCheck(key) };
    }
    const collection: CollectionRecord = { id: newId(), account, name: clean, createdAt: Date.now(), protection };
    await this.backend.putCollection(collection);
    return { collection, key };
  }

  /** An unprotected collection with this name (case ignored), made when missing. */
  async ensureCollection(account: string, name: string): Promise<CollectionRecord> {
    const wanted = name.trim().slice(0, 60).toLowerCase();
    const existing = (await this.backend.collections(account)).find((c) => !c.protection && c.name.toLowerCase() === wanted);
    return existing ?? (await this.createCollection(account, name)).collection;
  }

  /** The collection's key, or null when the passcode is wrong. */
  async unlock(collection: CollectionRecord, passcode: string): Promise<CryptoKey | null> {
    if (!collection.protection) return null;
    const key = await deriveKey(passcode, fromBase64(collection.protection.salt), collection.protection.iterations);
    return (await verifyCheck(key, collection.protection.check)) ? key : null;
  }

  async renameCollection(account: string, id: string, name: string): Promise<void> {
    const collection = (await this.backend.collections(account)).find((c) => c.id === id);
    if (!collection) throw new GalleryError('not-found');
    const clean = name.trim().slice(0, 60);
    if (!clean) throw new GalleryError('name');
    await this.backend.putCollection({ ...collection, name: clean });
  }

  async deleteCollection(account: string, id: string): Promise<void> {
    const items = (await this.backend.items(account)).filter((i) => i.collectionId === id).map((i) => i.id);
    await this.backend.remove(items, id);
  }

  /** Items of one collection (or, with null, those in no collection), newest first, with details where readable. */
  async entries(account: string, collectionId: string | null | 'all', keys: Keys): Promise<GalleryEntry[]> {
    const records = (await this.backend.items(account)).filter((r) => collectionId === 'all' || r.collectionId === collectionId);
    records.sort((a, b) => b.addedAt - a.addedAt);
    return Promise.all(records.map(async (record) => ({ record, meta: await this.#meta(record, keys) })));
  }

  async #meta(record: ItemRecord, keys: Keys): Promise<ItemMeta | null> {
    if (record.meta) return record.meta;
    const key = record.collectionId ? keys.get(record.collectionId) : undefined;
    if (!key || !record.sealedMeta) return null;
    try {
      return JSON.parse(await openText(key, record.sealedMeta)) as ItemMeta;
    } catch {
      return null;
    }
  }

  async count(account: string): Promise<number> {
    return (await this.backend.items(account)).length;
  }

  async import(account: string, collectionId: string | null, files: readonly ImportFile[], keys: Keys): Promise<ImportResult[]> {
    const collection = collectionId ? (await this.backend.collections(account)).find((c) => c.id === collectionId) : null;
    if (collectionId && !collection) throw new GalleryError('not-found');
    const key = collection?.protection ? keys.get(collection.id) : undefined;
    let room = MAX_ITEMS_PER_ACCOUNT - (await this.count(account));
    const results: ImportResult[] = [];
    for (const file of files) {
      const name = file.name || 'file';
      if (!ACCEPTED_TYPES.test(file.type)) results.push({ name, ok: false, reason: 'type' });
      else if (file.size > MAX_FILE_BYTES) results.push({ name, ok: false, reason: 'size' });
      else if (room <= 0) results.push({ name, ok: false, reason: 'full' });
      else if (collection?.protection && !key) results.push({ name, ok: false, reason: 'locked' });
      else {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const meta: ItemMeta = { name, type: file.type, tags: [] };
        const id = newId();
        await this.#store({ id, account, collectionId, addedAt: Date.now(), size: bytes.length, meta: null, sealedMeta: null }, meta, bytes, key);
        room--;
        results.push({ name, ok: true, id });
      }
    }
    return results;
  }

  async #store(base: ItemRecord, meta: ItemMeta, bytes: Uint8Array | null, key: CryptoKey | undefined): Promise<void> {
    const record: ItemRecord = key ? { ...base, meta: null, sealedMeta: await sealText(key, JSON.stringify(meta)) } : { ...base, meta, sealedMeta: null };
    const file = bytes ? new Blob([(key ? await seal(key, bytes) : bytes) as BlobPart], { type: key ? 'application/octet-stream' : meta.type }) : undefined;
    await this.backend.putItem(record, file);
  }

  /** The file, decrypted when its collection is protected (and unlocked). */
  async file(entry: GalleryEntry, keys: Keys): Promise<Blob> {
    const stored = await this.backend.file(entry.record.id);
    if (!stored || !entry.meta) throw new GalleryError(stored ? 'locked' : 'not-found');
    if (entry.record.meta) return stored;
    const key = entry.record.collectionId ? keys.get(entry.record.collectionId) : undefined;
    if (!key) throw new GalleryError('locked');
    const bytes = await open(key, new Uint8Array(await stored.arrayBuffer()));
    return new Blob([bytes as BlobPart], { type: entry.meta.type });
  }

  /** Change an item's name or tags. */
  async update(entry: GalleryEntry, change: { name?: string; tags?: readonly string[] }, keys: Keys): Promise<void> {
    if (!entry.meta) throw new GalleryError('locked');
    const meta: ItemMeta = {
      ...entry.meta,
      name: change.name !== undefined ? change.name.trim().slice(0, 180) || entry.meta.name : entry.meta.name,
      tags: change.tags !== undefined ? cleanTags(change.tags) : entry.meta.tags,
    };
    const key = entry.record.collectionId ? keys.get(entry.record.collectionId) : undefined;
    if (!entry.record.meta && !key) throw new GalleryError('locked');
    await this.#store(entry.record, meta, null, entry.record.meta ? undefined : key);
  }

  /** Move items to another collection (or none), encrypting or decrypting as the protection changes. */
  async move(account: string, entries: readonly GalleryEntry[], to: string | null, keys: Keys): Promise<void> {
    const target = to ? (await this.backend.collections(account)).find((c) => c.id === to) : null;
    if (to && !target) throw new GalleryError('not-found');
    const targetKey = target?.protection ? keys.get(target.id) : undefined;
    if (target?.protection && !targetKey) throw new GalleryError('locked');
    for (const entry of entries) {
      if (entry.record.collectionId === to) continue;
      if (!entry.meta) throw new GalleryError('locked');
      const bytes = new Uint8Array(await (await this.file(entry, keys)).arrayBuffer());
      await this.#store({ ...entry.record, collectionId: to }, entry.meta, bytes, targetKey);
    }
  }

  async remove(ids: readonly string[]): Promise<void> {
    await this.backend.remove(ids);
  }

  /** A ZIP of readable entries (locked ones are skipped), decrypted. */
  async exportZip(entries: readonly GalleryEntry[], keys: Keys): Promise<{ zip: Blob; skipped: number }> {
    const readable = entries.filter((e) => e.meta);
    const names = uniqueNames(readable.map((e) => e.meta!.name));
    const files = await Promise.all(
      readable.map(async (entry, i) => ({ name: names[i]!, data: new Uint8Array(await (await this.file(entry, keys)).arrayBuffer()), date: new Date(entry.record.addedAt) })),
    );
    return { zip: createZip(files), skipped: entries.length - readable.length };
  }

  /** Delete everything kept for an account (Forget account). */
  async forget(account: string): Promise<void> {
    const items = (await this.backend.items(account)).map((i) => i.id);
    await this.backend.remove(items);
    for (const c of await this.backend.collections(account)) await this.backend.remove([], c.id);
  }
}

/** Entries whose name or tags contain every word of the query (case and accents ignored). */
export function searchEntries(entries: readonly GalleryEntry[], query: string): GalleryEntry[] {
  const fold = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
  const words = fold(query).split(/\s+/).filter(Boolean).map((w) => w.replace(/^#/, ''));
  if (!words.length) return [...entries];
  return entries.filter((e) => {
    if (!e.meta) return false;
    const text = fold(`${e.meta.name} ${e.meta.tags.join(' ')}`);
    return words.every((w) => text.includes(w));
  });
}

/** Unit tests: the same contract in memory. */
export class MemoryBackend implements GalleryBackend {
  readonly #items = new Map<string, ItemRecord>();
  readonly #collections = new Map<string, CollectionRecord>();
  readonly #files = new Map<string, Blob>();
  async items(account: string) {
    return [...this.#items.values()].filter((i) => i.account === account).map((i) => structuredClone(i));
  }
  async collections(account: string) {
    return [...this.#collections.values()].filter((c) => c.account === account).map((c) => structuredClone(c));
  }
  async putCollection(record: CollectionRecord) {
    this.#collections.set(record.id, structuredClone(record));
  }
  async putItem(record: ItemRecord, file?: Blob) {
    this.#items.set(record.id, structuredClone(record));
    if (file) this.#files.set(record.id, file);
  }
  async file(id: string) {
    return this.#files.get(id) ?? null;
  }
  async remove(itemIds: readonly string[], collectionId?: string) {
    for (const id of itemIds) {
      this.#items.delete(id);
      this.#files.delete(id);
    }
    if (collectionId) this.#collections.delete(collectionId);
  }
  /** For tests: what is stored for an item, as the browser would keep it. */
  stored(id: string) {
    return { record: this.#items.get(id), file: this.#files.get(id) };
  }
}

/**
 * Internal and never shown. It keeps the pre-rename name because every
 * InstaHost 1.0.0 install already stores its gallery under it: never rename it.
 */
const DB_NAME = 'instahost-gallery';
const DB_VERSION = 1;
/** Briefly used by development builds after the rename; merged into DB_NAME once, then deleted. */
const STRAY_DB_NAME = 'thegram-gallery';
const STORES = ['items', 'collections', 'files'] as const;

function createStores(db: IDBDatabase): void {
  db.createObjectStore('items', { keyPath: 'id' }).createIndex('account', 'account');
  db.createObjectStore('collections', { keyPath: 'id' }).createIndex('account', 'account');
  db.createObjectStore('files');
}

/** Copy anything saved under STRAY_DB_NAME into db, then delete it. Skipped where it cannot be detected. */
async function mergeStrayDatabase(db: IDBDatabase): Promise<void> {
  if (typeof indexedDB.databases !== 'function') return;
  const names = (await indexedDB.databases()).map((info) => info.name);
  if (!names.includes(STRAY_DB_NAME)) return;
  const stray = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(STRAY_DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => createStores(req.result);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  try {
    const read = stray.transaction([...STORES]);
    const copied = await Promise.all(
      STORES.map(async (name) => {
        const store = read.objectStore(name);
        const [keys, values] = await Promise.all([request(store.getAllKeys()), request(store.getAll())]);
        return { name, keys, values, inline: store.keyPath !== null };
      }),
    );
    const write = db.transaction([...STORES], 'readwrite');
    for (const { name, keys, values, inline } of copied) {
      const store = write.objectStore(name);
      // Ids are random, so nothing here overwrites an item kept under DB_NAME.
      values.forEach((value, i) => (inline ? store.put(value) : store.put(value, keys[i])));
    }
    await done(write);
  } finally {
    stray.close();
  }
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(STRAY_DB_NAME);
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('aborted'));
  });
}

/** The browser's IndexedDB, in the extension's own origin (never Instagram's). */
export class IndexedDbBackend implements GalleryBackend {
  #db: Promise<IDBDatabase> | null = null;

  #open(): Promise<IDBDatabase> {
    this.#db ??= new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => createStores(req.result);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }).then(async (db) => {
      // A failed merge leaves the stray database in place for the next try; the gallery still opens.
      await mergeStrayDatabase(db).catch(() => undefined);
      return db;
    });
    return this.#db;
  }

  async items(account: string): Promise<ItemRecord[]> {
    const db = await this.#open();
    return request(db.transaction('items').objectStore('items').index('account').getAll(account)) as Promise<ItemRecord[]>;
  }

  async collections(account: string): Promise<CollectionRecord[]> {
    const db = await this.#open();
    return request(db.transaction('collections').objectStore('collections').index('account').getAll(account)) as Promise<CollectionRecord[]>;
  }

  async putCollection(record: CollectionRecord): Promise<void> {
    const db = await this.#open();
    const tx = db.transaction('collections', 'readwrite');
    tx.objectStore('collections').put(record);
    await done(tx);
  }

  async putItem(record: ItemRecord, file?: Blob): Promise<void> {
    const db = await this.#open();
    const tx = db.transaction(['items', 'files'], 'readwrite');
    tx.objectStore('items').put(record);
    if (file) tx.objectStore('files').put(file, record.id);
    await done(tx);
  }

  async file(id: string): Promise<Blob | null> {
    const db = await this.#open();
    return ((await request(db.transaction('files').objectStore('files').get(id))) as Blob | undefined) ?? null;
  }

  async remove(itemIds: readonly string[], collectionId?: string): Promise<void> {
    const db = await this.#open();
    const tx = db.transaction(['items', 'files', 'collections'], 'readwrite');
    for (const id of itemIds) {
      tx.objectStore('items').delete(id);
      tx.objectStore('files').delete(id);
    }
    if (collectionId) tx.objectStore('collections').delete(collectionId);
    await done(tx);
  }
}
