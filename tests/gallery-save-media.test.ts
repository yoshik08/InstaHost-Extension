import { describe, expect, it, vi } from 'vitest';
import { isGallerySave, SAVE_TO_GALLERY, type GallerySaveRequest } from '../src/core/downloads/protocol';
import { saveMedia } from '../src/core/gallery/save-media';
import { Gallery, MAX_FILE_BYTES, MemoryBackend } from '../src/core/gallery/store';

const photo = { url: 'https://scontent.cdninstagram.com/photo.jpg', filename: 'photo.jpg' };
const reel = { url: 'https://scontent.fbcdn.net/reel.mp4', filename: 'reel.mp4' };
const job: GallerySaveRequest = { type: SAVE_TO_GALLERY, account: 'alice', files: [photo, reel] };
const allowed = async () => true;
const bytes = [1, 2, 3];

describe('saving Instagram media to Gallery', () => {
  it('stores both files under one account with their media types and contents', async () => {
    const gallery = new Gallery(new MemoryBackend());
    const fetchMedia = vi.fn<typeof fetch>().mockImplementation(async (url) => new Response(new Uint8Array(bytes), {
      headers: { 'Content-Type': url === reel.url ? 'video/mp4' : 'image/jpeg' },
    }));
    expect(await saveMedia(gallery, job, allowed, fetchMedia)).toEqual({ saved: 2, error: undefined });
    const entries = await gallery.entries('alice', null, new Map());
    expect(entries.map((entry) => entry.meta?.name).sort()).toEqual(['photo.jpg', 'reel.mp4']);
    for (const entry of entries) expect([...new Uint8Array(await (await gallery.file(entry, new Map())).arrayBuffer())]).toEqual(bytes);
    expect(await gallery.count('bob')).toBe(0);
    expect(fetchMedia).toHaveBeenCalledWith(photo.url, expect.objectContaining({ credentials: 'omit' }));
  });

  it('reports a partial save when a file exceeds the Gallery limit', async () => {
    const gallery = new Gallery(new MemoryBackend());
    const fetchMedia = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('large', { headers: { 'Content-Type': 'image/jpeg', 'Content-Length': String(MAX_FILE_BYTES + 1) } }))
      .mockResolvedValueOnce(new Response('video', { headers: { 'Content-Type': 'video/mp4' } }));
    expect(await saveMedia(gallery, job, allowed, fetchMedia)).toEqual({ saved: 1, error: 'size' });
    expect(await gallery.count('alice')).toBe(1);
  });

  it('discards media if Gallery becomes locked during the request', async () => {
    const gallery = new Gallery(new MemoryBackend());
    const canSave = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const fetchMedia = vi.fn<typeof fetch>().mockResolvedValue(new Response('image', { headers: { 'Content-Type': 'image/jpeg' } }));
    expect(await saveMedia(gallery, job, canSave, fetchMedia)).toEqual({ saved: 0, error: 'unavailable' });
    expect(await gallery.count('alice')).toBe(0);
  });

  it('accepts only allowed media URLs and flat filenames', () => {
    expect(isGallerySave(job)).toBe(true);
    expect(isGallerySave({ ...job, files: [{ ...photo, url: 'https://example.com/photo.jpg' }] })).toBe(false);
    expect(isGallerySave({ ...job, files: [{ ...photo, filename: 'folder/photo.jpg' }] })).toBe(false);
  });
});

/** PLANS.md P2 item 2: the Save to Gallery fixes of 2026-12-08, and audio (found in P2, 2026-12-09). */
describe('saving to Gallery: redirects, content types and ranges', () => {
  const one = (file: { url: string; filename: string }): GallerySaveRequest => ({ type: SAVE_TO_GALLERY, account: 'alice', files: [file] });
  const answer = (init: ResponseInit & { url?: string } = {}, body: BodyInit = new Uint8Array(bytes)) => {
    const response = new Response(body, init);
    if (init.url) Object.defineProperty(response, 'url', { value: init.url });
    return response;
  };

  it('follows a redirect to another Instagram media host, and refuses one that leaves them', async () => {
    const gallery = new Gallery(new MemoryBackend());
    const fetchMedia = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(answer({ headers: { 'Content-Type': 'image/jpeg' }, url: 'https://instagram.fxyz1-1.fna.fbcdn.net/photo.jpg' }))
      .mockResolvedValueOnce(answer({ headers: { 'Content-Type': 'image/jpeg' }, url: 'https://evil.example/photo.jpg' }));
    expect(await saveMedia(gallery, one(photo), allowed, fetchMedia)).toEqual({ saved: 1, error: undefined });
    expect(await saveMedia(gallery, one(photo), allowed, fetchMedia)).toEqual({ saved: 0, error: 'unavailable' });
    expect(await gallery.count('alice')).toBe(1);
  });

  it('resolves a generic content type by the file’s extension, and refuses one it cannot resolve', async () => {
    const gallery = new Gallery(new MemoryBackend());
    const fetchMedia = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(answer({ headers: { 'Content-Type': 'application/octet-stream' } }))
      .mockResolvedValueOnce(answer({ headers: {} }))
      .mockResolvedValueOnce(answer({ headers: { 'Content-Type': 'application/octet-stream' } }));
    expect(await saveMedia(gallery, one(photo), allowed, fetchMedia)).toEqual({ saved: 1, error: undefined });
    expect(await saveMedia(gallery, one(reel), allowed, fetchMedia)).toEqual({ saved: 1, error: undefined });
    expect(await saveMedia(gallery, one({ url: photo.url, filename: 'photo.bin' }), allowed, fetchMedia)).toEqual({ saved: 0, error: 'type' });
    const types = (await gallery.entries('alice', null, new Map())).map((entry) => entry.meta?.type).sort();
    expect(types).toEqual(['image/jpeg', 'video/mp4']);
  });

  it('accepts a 206 answer that carries the whole file, and refuses a partial one', async () => {
    const gallery = new Gallery(new MemoryBackend());
    const fetchMedia = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(answer({ status: 206, headers: { 'Content-Type': 'video/mp4', 'Content-Range': 'bytes 0-2/3' } }))
      .mockResolvedValueOnce(answer({ status: 206, headers: { 'Content-Type': 'video/mp4', 'Content-Range': 'bytes 0-2/900' } }));
    expect(await saveMedia(gallery, one(reel), allowed, fetchMedia)).toEqual({ saved: 1, error: undefined });
    expect(await saveMedia(gallery, one(reel), allowed, fetchMedia)).toEqual({ saved: 0, error: 'network' });
  });

  it('saves a reel’s sound (audio/mp4, or a generic type on an .m4a name)', async () => {
    const gallery = new Gallery(new MemoryBackend());
    const sound = { url: 'https://scontent.cdninstagram.com/a.mp4', filename: 'someone_R1_audio.m4a' };
    const fetchMedia = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(answer({ headers: { 'Content-Type': 'audio/mp4' } }))
      .mockResolvedValueOnce(answer({ headers: { 'Content-Type': 'application/octet-stream' } }));
    expect(await saveMedia(gallery, one(sound), allowed, fetchMedia)).toEqual({ saved: 1, error: undefined });
    expect(await saveMedia(gallery, one(sound), allowed, fetchMedia)).toEqual({ saved: 1, error: undefined });
    expect((await gallery.entries('alice', null, new Map())).every((entry) => entry.meta?.type === 'audio/mp4')).toBe(true);
  });

  it('marks expired links and refuses pictures that are really SVG', async () => {
    const gallery = new Gallery(new MemoryBackend());
    const fetchMedia = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(answer({ status: 403, headers: { 'Content-Type': 'image/jpeg' } }))
      .mockResolvedValueOnce(answer({ headers: { 'Content-Type': 'image/svg+xml' } }));
    expect(await saveMedia(gallery, one(photo), allowed, fetchMedia)).toEqual({ saved: 0, error: 'expired' });
    expect(await saveMedia(gallery, one(photo), allowed, fetchMedia)).toEqual({ saved: 0, error: 'type' });
  });
});
