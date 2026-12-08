import { describe, expect, it, vi } from 'vitest';
import { isGallerySave, SAVE_TO_GALLERY, type GallerySaveRequest } from '../src/core/downloads/protocol';
import { saveMedia } from '../src/core/gallery/save-media';
import { Gallery, MemoryBackend } from '../src/core/gallery/store';
import { ALL_SETTINGS, DOWNLOADS } from '../src/features/catalog';
import { audioFilename, filenamesFor, NAMING } from '../src/features/downloads';

const photo = { url: 'https://scontent.cdninstagram.com/photo.jpg', filename: 'photo.jpg' };
const allowed = async () => true;
const serve = () => vi.fn<typeof fetch>().mockImplementation(async () => new Response(new Uint8Array([1, 2, 3]), { headers: { 'Content-Type': 'image/jpeg' } }));
const request = (collection?: string): GallerySaveRequest => ({ type: SAVE_TO_GALLERY, account: 'alice', files: [{ ...photo }], collection });

describe('A folder for each author', () => {
  it('is the default way downloads are named', () => {
    const naming = ALL_SETTINGS.find((s) => s.id === DOWNLOADS.naming);
    expect(naming?.default).toBe(NAMING.ownerFolder);
  });

  it('puts audio in the author’s folder under that pattern, and nowhere else', () => {
    const info = { shortcode: 'R1', owner: 'dana' } as never;
    expect(audioFilename(info, true, NAMING.ownerFolder)).toBe('InstaHost/dana/R1_audio.m4a');
    expect(audioFilename(info, false, NAMING.ownerFolder)).toBe('dana/R1_audio.m4a');
    expect(audioFilename(info, true, NAMING.ownerCode)).toBe('InstaHost/dana_R1_audio.m4a');
    expect(filenamesFor({ shortcode: 'P1', owner: 'dana', files: [{ ext: 'jpg' }] } as never, true, NAMING.ownerFolder)[0]).toMatch(/^InstaHost\/dana\/\d{4}-\d{2}-\d{2}_P1\.jpg$/);
  });

  it('files Gallery saves in a collection named for the author, made on first use and reused after', async () => {
    const gallery = new Gallery(new MemoryBackend());
    expect(await saveMedia(gallery, request('dana'), allowed, serve())).toMatchObject({ saved: 1 });
    expect(await saveMedia(gallery, request('Dana'), allowed, serve())).toMatchObject({ saved: 1 });
    expect(await saveMedia(gallery, request('sam'), allowed, serve())).toMatchObject({ saved: 1 });
    const collections = await gallery.collections('alice');
    expect(collections.map((c) => c.name)).toEqual(['dana', 'sam']);
    const dana = collections.find((c) => c.name === 'dana')!;
    expect((await gallery.entries('alice', dana.id, new Map())).length).toBe(2);
    expect((await gallery.entries('alice', null, new Map())).length).toBe(0);
    expect(await gallery.collections('bob')).toEqual([]);
  });

  it('saves unfiled when no author is named', async () => {
    const gallery = new Gallery(new MemoryBackend());
    await saveMedia(gallery, request(), allowed, serve());
    expect(await gallery.collections('alice')).toEqual([]);
    expect((await gallery.entries('alice', null, new Map())).length).toBe(1);
  });

  it('never reuses a protected collection of the same name', async () => {
    const gallery = new Gallery(new MemoryBackend());
    await gallery.createCollection('alice', 'dana', 'a-long-passcode');
    await saveMedia(gallery, request('dana'), allowed, serve());
    const named = (await gallery.collections('alice')).filter((c) => c.name === 'dana');
    expect(named).toHaveLength(2);
    expect(named.filter((c) => !c.protection)).toHaveLength(1);
  });

  it('accepts only a plain collection name in the request', () => {
    expect(isGallerySave(request('dana.the_great-1'))).toBe(true);
    expect(isGallerySave(request())).toBe(true);
    for (const bad of ['../x', 'a/b', '', 'x'.repeat(61), 'two words']) expect(isGallerySave(request(bad))).toBe(false);
    expect(isGallerySave({ ...request('dana'), collection: 5 })).toBe(false);
  });
});
