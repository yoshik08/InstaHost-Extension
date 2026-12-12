import { describe, expect, it } from 'vitest';
import { deriveKey, fromBase64, makeCheck, open, randomBytes, seal, sealText, toBase64, verifyCheck } from '../src/core/gallery/crypto';
import { Gallery, GalleryError, MAX_ITEMS_PER_ACCOUNT, MemoryBackend, searchEntries, type ImportFile } from '../src/core/gallery/store';
import { crc32, createZip, uniqueNames } from '../src/core/gallery/zip';

const ITER = 1000; // fast in tests; the page uses PBKDF2_ITERATIONS
const file = (name: string, type: string, text = name): ImportFile => {
  const bytes = new TextEncoder().encode(text);
  return { name, type, size: bytes.length, arrayBuffer: async () => bytes.buffer.slice(0) as ArrayBuffer };
};
const text = async (blob: Blob) => new TextDecoder().decode(await blob.arrayBuffer());
const setup = () => {
  const backend = new MemoryBackend();
  return { backend, gallery: new Gallery(backend, ITER) };
};

describe('gallery crypto', () => {
  it('round-trips with the right key, and refuses a wrong key or changed data', async () => {
    const salt = randomBytes(16);
    const key = await deriveKey('right passcode', salt, ITER);
    const sealed = await seal(key, new TextEncoder().encode('secret'));
    expect(new TextDecoder().decode(await open(key, sealed))).toBe('secret');
    const wrong = await deriveKey('wrong passcode', salt, ITER);
    await expect(open(wrong, sealed)).rejects.toThrow();
    sealed[sealed.length - 1]! ^= 1;
    await expect(open(key, sealed)).rejects.toThrow();
  });

  it('uses a fresh IV each time, and the check tells passcodes apart', async () => {
    const key = await deriveKey('pass', randomBytes(16), ITER);
    const a = await seal(key, new Uint8Array([1, 2, 3]));
    const b = await seal(key, new Uint8Array([1, 2, 3]));
    expect(toBase64(a)).not.toBe(toBase64(b));
    const check = await makeCheck(key);
    expect(await verifyCheck(key, check)).toBe(true);
    expect(await verifyCheck(await deriveKey('other', randomBytes(16), ITER), check)).toBe(false);
    expect(Array.from(fromBase64(toBase64(new Uint8Array([0, 255, 7]))))).toEqual([0, 255, 7]);
  });

  it('opens checks sealed before the rename to TheGram, so old passcodes keep working', async () => {
    const key = await deriveKey('pass', randomBytes(16), ITER);
    expect(await verifyCheck(key, await sealText(key, 'instahost-gallery-check-v1'))).toBe(true);
    expect(await verifyCheck(key, await sealText(key, 'something-else'))).toBe(false);
  });
});

describe('ZIP export', () => {
  it('computes the standard CRC-32', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('writes a valid archive with local headers, a central directory and the end record', async () => {
    const zip = createZip([
      { name: 'a.txt', data: new TextEncoder().encode('hello') },
      { name: 'é.txt', data: new TextEncoder().encode('world') },
    ]);
    const bytes = new Uint8Array(await zip.arrayBuffer());
    const view = new DataView(bytes.buffer);
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    const end = bytes.length - 22;
    expect(view.getUint32(end, true)).toBe(0x06054b50);
    expect(view.getUint16(end + 10, true)).toBe(2);
    const centralOffset = view.getUint32(end + 16, true);
    expect(view.getUint32(centralOffset, true)).toBe(0x02014b50);
    expect(view.getUint32(14, true)).toBe(crc32(new TextEncoder().encode('hello')));
    expect(new TextDecoder().decode(bytes.subarray(30, 35))).toBe('a.txt');
    expect(zip.type).toBe('application/zip');
  });

  it('keeps names unique and safe', () => {
    expect(uniqueNames(['a.jpg', 'A.jpg', 'a.jpg', 'x/y:z.png', ''])).toEqual(['a.jpg', 'A (2).jpg', 'a (3).jpg', 'x_y_z.png', 'file']);
    // Nothing that could point outside the extraction folder, on any system.
    expect(uniqueNames(['..\\..\\evil.exe', '../up.jpg', '..', '.'])).toEqual(['.._.._evil.exe', '.._up.jpg', 'file', 'file (2)']);
  });
});

describe('gallery store', () => {
  it('imports photos, videos and audio; refuses other types', async () => {
    const { gallery } = setup();
    const results = await gallery.import('alice', null, [file('a.jpg', 'image/jpeg'), file('b.mp4', 'video/mp4'), file('c.m4a', 'audio/mp4'), file('d.pdf', 'application/pdf')], new Map());
    expect(results.map((r) => r.ok)).toEqual([true, true, true, false]);
    expect(results[3]).toEqual({ name: 'd.pdf', ok: false, reason: 'type' });
    const entries = await gallery.entries('alice', null, new Map());
    expect(entries.map((e) => e.meta?.name).sort()).toEqual(['a.jpg', 'b.mp4', 'c.m4a']);
    expect(await text(await gallery.file(entries.find((e) => e.meta?.name === 'a.jpg')!, new Map()))).toBe('a.jpg');
  });

  it('keeps each account’s gallery separate, and forgets one account entirely', async () => {
    const { gallery } = setup();
    await gallery.import('alice', null, [file('a.jpg', 'image/jpeg')], new Map());
    await gallery.createCollection('alice', 'Trips');
    await gallery.import('bob', null, [file('b.jpg', 'image/jpeg')], new Map());
    expect((await gallery.entries('bob', 'all', new Map())).map((e) => e.meta?.name)).toEqual(['b.jpg']);
    await gallery.forget('alice');
    expect(await gallery.entries('alice', 'all', new Map())).toEqual([]);
    expect(await gallery.collections('alice')).toEqual([]);
    expect(await gallery.count('bob')).toBe(1);
  });

  it('stops at the per-account limit', async () => {
    const { gallery, backend } = setup();
    for (let i = 0; i < MAX_ITEMS_PER_ACCOUNT; i++) await backend.putItem({ id: `x${i}`, account: 'alice', collectionId: null, addedAt: i, size: 1, meta: { name: 'x', type: 'image/png', tags: [] }, sealedMeta: null });
    const [result] = await gallery.import('alice', null, [file('one.jpg', 'image/jpeg')], new Map());
    expect(result).toEqual({ name: 'one.jpg', ok: false, reason: 'full' });
  });

  it('encrypts files and their details in a protected collection; locked, nothing is readable', async () => {
    const { gallery, backend } = setup();
    await expect(gallery.createCollection('alice', 'Private', 'short')).rejects.toBeInstanceOf(GalleryError);
    const { collection, key } = await gallery.createCollection('alice', 'Private', 'long passcode');
    const keys = new Map([[collection.id, key!]]);
    const [result] = await gallery.import('alice', collection.id, [file('secret-name.jpg', 'image/jpeg', 'SECRET BYTES')], keys);
    const id = (result as { id: string }).id;
    const { record, file: stored } = backend.stored(id);
    expect(record!.meta).toBeNull();
    expect(record!.sealedMeta).not.toContain('secret');
    expect(await text(stored!)).not.toContain('SECRET');

    // Locked: details hidden, the file unreadable, imports refused.
    const locked = await gallery.entries('alice', collection.id, new Map());
    expect(locked[0]!.meta).toBeNull();
    await expect(gallery.file(locked[0]!, new Map())).rejects.toMatchObject({ code: 'locked' });
    const [refused] = await gallery.import('alice', collection.id, [file('x.jpg', 'image/jpeg')], new Map());
    expect(refused).toMatchObject({ ok: false, reason: 'locked' });

    // Unlocked with the passcode: readable again; a wrong passcode gives nothing.
    expect(await gallery.unlock(collection, 'wrong passcode')).toBeNull();
    const again = await gallery.unlock(collection, 'long passcode');
    const unlocked = await gallery.entries('alice', collection.id, new Map([[collection.id, again!]]));
    expect(unlocked[0]!.meta?.name).toBe('secret-name.jpg');
    expect(await text(await gallery.file(unlocked[0]!, new Map([[collection.id, again!]])))).toBe('SECRET BYTES');
  });

  it('moves items in and out of a protected collection, encrypting and decrypting', async () => {
    const { gallery, backend } = setup();
    const { collection, key } = await gallery.createCollection('alice', 'Private', 'long passcode');
    const keys = new Map([[collection.id, key!]]);
    await gallery.import('alice', null, [file('open.jpg', 'image/jpeg', 'PLAIN')], keys);
    const [plain] = await gallery.entries('alice', null, keys);
    await expect(gallery.move('alice', [plain!], collection.id, new Map())).rejects.toMatchObject({ code: 'locked' });
    await gallery.move('alice', [plain!], collection.id, keys);
    expect(backend.stored(plain!.record.id).record!.meta).toBeNull();
    const [inside] = await gallery.entries('alice', collection.id, keys);
    expect(await text(await gallery.file(inside!, keys))).toBe('PLAIN');
    await gallery.move('alice', [inside!], null, keys);
    const [back] = await gallery.entries('alice', null, keys);
    expect(back!.record.meta?.name).toBe('open.jpg');
    expect(await text(await gallery.file(back!, keys))).toBe('PLAIN');
  });

  it('renames and tags items, and finds them by name or tag', async () => {
    const { gallery } = setup();
    await gallery.import('alice', null, [file('Beach day.jpg', 'image/jpeg'), file('cat.png', 'image/png')], new Map());
    const entries = await gallery.entries('alice', null, new Map());
    const cat = entries.find((e) => e.meta?.name === 'cat.png')!;
    await gallery.update(cat, { tags: ['#Pets', 'home', 'pets'] }, new Map());
    const updated = await gallery.entries('alice', null, new Map());
    expect(updated.find((e) => e.record.id === cat.record.id)!.meta!.tags).toEqual(['pets', 'home']);
    expect(searchEntries(updated, '#pets').map((e) => e.meta!.name)).toEqual(['cat.png']);
    expect(searchEntries(updated, 'beach DAY').map((e) => e.meta!.name)).toEqual(['Beach day.jpg']);
    expect(searchEntries(updated, 'beach pets')).toEqual([]);
    expect(searchEntries(updated, '  ')).toHaveLength(2);
  });

  it('exports readable entries as a ZIP and skips locked ones', async () => {
    const { gallery } = setup();
    const { collection, key } = await gallery.createCollection('alice', 'Private', 'long passcode');
    const keys = new Map([[collection.id, key!]]);
    await gallery.import('alice', null, [file('a.jpg', 'image/jpeg')], keys);
    await gallery.import('alice', collection.id, [file('b.jpg', 'image/jpeg', 'B')], keys);
    const all = await gallery.entries('alice', 'all', keys);
    const { zip, skipped } = await gallery.exportZip(all, keys);
    expect(skipped).toBe(0);
    const bytes = new Uint8Array(await zip.arrayBuffer());
    expect(new DataView(bytes.buffer).getUint16(bytes.length - 22 + 10, true)).toBe(2);
    const lockedAll = await gallery.entries('alice', 'all', new Map());
    expect((await gallery.exportZip(lockedAll, new Map())).skipped).toBe(1);
  });

  it('deletes a collection with its items, and single items', async () => {
    const { gallery } = setup();
    const { collection } = await gallery.createCollection('alice', 'Trips');
    await gallery.import('alice', collection.id, [file('a.jpg', 'image/jpeg')], new Map());
    await gallery.import('alice', null, [file('b.jpg', 'image/jpeg')], new Map());
    await gallery.deleteCollection('alice', collection.id);
    expect(await gallery.collections('alice')).toEqual([]);
    const rest = await gallery.entries('alice', 'all', new Map());
    expect(rest.map((e) => e.meta?.name)).toEqual(['b.jpg']);
    await gallery.remove([rest[0]!.record.id]);
    expect(await gallery.count('alice')).toBe(0);
  });
});
