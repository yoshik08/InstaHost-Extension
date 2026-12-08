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
