import { describe, expect, it, vi } from 'vitest';
import {
  audioFromManifest,
  extensionFor,
  MediaApi,
  MediaApiError,
  parseMediaInfo,
  parseMusic,
  parseProfilePicture,
  pkToShortcode,
  shortcodeToPk,
} from '../src/instagram/media-api';
import { mediaInfoJson, profileInfoJson } from './fixtures/instagram';

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

describe('shortcodes', () => {
  it('converts a shortcode to its media id and back', () => {
    expect(shortcodeToPk('B')).toBe('1');
    expect(shortcodeToPk('BA')).toBe('64');
    const pk = '3141592653589793238';
    expect(shortcodeToPk(pkToShortcode(pk))).toBe(pk);
  });

  it('reads the id from the first 11 characters of a long private-account code', () => {
    const code = pkToShortcode('3141592653589793238');
    expect(code).toHaveLength(11);
    expect(shortcodeToPk(`${code}ABCDEFGHIJKLMNOPQRSTUVWX`)).toBe('3141592653589793238');
  });

  it('refuses anything that is not a shortcode', () => {
    expect(shortcodeToPk('a/b')).toBeNull();
    expect(shortcodeToPk('')).toBeNull();
  });
});

describe('parsing', () => {
  it('picks the largest version of a photo and a video', () => {
    const info = parseMediaInfo(mediaInfoJson('C1', 'Someone'), 'C1')!;
    expect(info.owner).toBe('someone');
    expect(info.files).toEqual([
      { kind: 'image', url: 'https://scontent.cdninstagram.com/v/big.jpg?stp=1', width: 1440, height: 1800, ext: 'jpg' },
    ]);
    const video = parseMediaInfo(mediaInfoJson('C2', 'someone', { video: true }), 'C2')!;
    expect(video.files[0]).toMatchObject({ kind: 'video', ext: 'mp4', width: 1080 });
  });

  it('lists every carousel item in order', () => {
    const info = parseMediaInfo(mediaInfoJson('C3', 'someone', { carousel: 3 }), 'C3')!;
    expect(info.files.map((f) => f.kind)).toEqual(['image', 'video', 'image']);
  });

  it('returns null for an answer without items', () => {
    expect(parseMediaInfo({ items: [] }, 'X')).toBeNull();
    expect(parseMediaInfo(null, 'X')).toBeNull();
  });

  it('reads the full-size profile picture', () => {
    expect(parseProfilePicture(profileInfoJson('someone'))).toMatchObject({ url: 'https://scontent.cdninstagram.com/v/hd.jpg', width: 1080 });
    expect(parseProfilePicture({ data: {} })).toBeNull();
  });

  it('guesses the extension from the URL path', () => {
    expect(extensionFor('https://x.fbcdn.net/a/b.webp?x=1', 'image')).toBe('webp');
    expect(extensionFor('https://x.fbcdn.net/a/b', 'video')).toBe('mp4');
  });

  it('names a converted image by the format the CDN sends, not the stored one', () => {
    // Live Firefox 2026-12-11: a ".heic" path with stp=dst-jpg… downloaded as JPEG bytes named .heic.
    expect(extensionFor('https://scontent.cdninstagram.com/v/t51/123_n.heic?stp=dst-jpg_e35_tt6&_nc_ht=x', 'image')).toBe('jpg');
    expect(extensionFor('https://scontent.cdninstagram.com/v/t51/123_n.jpg?stp=dst-jpg_s150x150_tt6', 'image')).toBe('jpg');
    expect(extensionFor('https://scontent.cdninstagram.com/v/t51/123_n.heic?stp=c0.0.1080.1080a_dst-webp_e15', 'image')).toBe('webp');
    expect(extensionFor('https://scontent.cdninstagram.com/v/t51/123_n.heic?stp=dst-jpeg', 'image')).toBe('jpg');
    expect(extensionFor('https://scontent.cdninstagram.com/v/t51/123_n.heic', 'image')).toBe('heic');
    // Ultra HDR photos are JPEG files too.
    expect(extensionFor('https://scontent.cdninstagram.com/v/t51/123_n.jpg?stp=dst-jpegr_e35_tt6', 'image')).toBe('jpg');
    // An unknown conversion token falls back to the path.
    expect(extensionFor('https://scontent.cdninstagram.com/v/t51/123_n.png?stp=dst-xyz_e35', 'image')).toBe('png');
  });
});

describe('audio tracks', () => {
  const manifest = `<?xml version="1.0"?><MPD><Period>
    <AdaptationSet contentType="video" mimeType="video/mp4"><Representation bandwidth="900000"><BaseURL>https://scontent.cdninstagram.com/v.mp4</BaseURL></Representation></AdaptationSet>
    <AdaptationSet contentType="audio" mimeType="audio/mp4">
      <Representation bandwidth="64000"><BaseURL>https://scontent.cdninstagram.com/a-low.mp4?x=1&amp;y=2</BaseURL></Representation>
      <Representation bandwidth="128000"><BaseURL>https://scontent.cdninstagram.com/a-high.mp4?x=1&amp;y=2</BaseURL></Representation>
    </AdaptationSet></Period></MPD>`;

  it('picks the best audio-only file from a DASH manifest', () => {
    expect(audioFromManifest(manifest)).toEqual({ kind: 'audio', url: 'https://scontent.cdninstagram.com/a-high.mp4?x=1&y=2', width: 0, height: 0, ext: 'm4a' });
    expect(audioFromManifest('<MPD></MPD>')).toBeNull();
    expect(audioFromManifest(undefined)).toBeNull();
  });

  it('attaches it to a single video, never to a carousel', () => {
    const single = mediaInfoJson('C9', 'someone', { video: true }) as { items: Record<string, unknown>[] };
    single.items[0]!.video_dash_manifest = manifest;
    expect(parseMediaInfo(single, 'C9')!.audio?.url).toContain('a-high');
    const carousel = mediaInfoJson('C8', 'someone', { carousel: 2 }) as { items: Record<string, unknown>[] };
    carousel.items[0]!.video_dash_manifest = manifest;
    expect(parseMediaInfo(carousel, 'C8')!.audio).toBeNull();
  });
});

describe('requests', () => {
  it('asks once per item, same-origin with the web app id, and caches the answer', async () => {
    const fetch = vi.fn(async () => ok(mediaInfoJson('C1', 'someone')));
    const api = new MediaApi({ fetch });
    const [a, b] = await Promise.all([api.mediaInfo('C1'), api.mediaInfo('C1')]);
    await api.mediaInfo('C1');
    expect(a).toEqual(b);
    expect(fetch).toHaveBeenCalledTimes(1);
    const [path, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(path).toBe(`/api/v1/media/${shortcodeToPk('C1')}/info/`);
    expect(init.credentials).toBe('include');
    expect((init.headers as Record<string, string>)['X-IG-App-ID']).toBe('936619743392459');
  });

  it('keeps the cache bounded', async () => {
    const fetch = vi.fn(async () => ok(mediaInfoJson('C1', 'someone')));
    const api = new MediaApi({ fetch, cacheSize: 2 });
    await api.mediaInfo('A');
    await api.mediaInfo('B');
    await api.mediaInfo('C');
    await api.mediaInfo('A');
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it('pauses every request after a 429, then tries again once the pause is over', async () => {
    let now = 0;
    const fetch = vi.fn(async () => new Response('', { status: 429 }));
    const api = new MediaApi({ fetch, now: () => now, backoffMs: 1000 });
    await expect(api.mediaInfo('A')).rejects.toMatchObject({ code: 'rate-limited' });
    await expect(api.mediaInfo('B')).rejects.toMatchObject({ code: 'rate-limited' });
    expect(fetch).toHaveBeenCalledTimes(1);
    now = 1001;
    fetch.mockImplementationOnce(async () => ok(mediaInfoJson('B', 'someone')));
    await expect(api.mediaInfo('B')).resolves.toBeTruthy();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('names sign-in, missing and network failures', async () => {
    const api = (status: number) => new MediaApi({ fetch: async () => new Response('', { status }) });
    await expect(api(401).mediaInfo('A')).rejects.toMatchObject({ code: 'not-signed-in' });
    const json404 = new MediaApi({ fetch: async () => new Response('{}', { status: 404, headers: { 'content-type': 'application/json' } }) });
    await expect(json404.mediaInfo('A')).rejects.toMatchObject({ code: 'not-found' });
    // A web page instead of data says the endpoint is gone, not the post.
    const html404 = new MediaApi({ fetch: async () => new Response('<!DOCTYPE html>', { status: 404, headers: { 'content-type': 'text/html' } }) });
    await expect(html404.mediaInfo('A')).rejects.toMatchObject({ code: 'unavailable' });
    const offline = new MediaApi({ fetch: async () => Promise.reject(new TypeError('offline')) });
    await expect(offline.mediaInfo('A')).rejects.toBeInstanceOf(MediaApiError);
    await expect(offline.mediaInfo('A')).rejects.toMatchObject({ code: 'network' });
  });
});

describe('Credited music', () => {
  it('reads a licensed song and its artist', () => {
    const item = { code: 'R', clips_metadata: { audio_type: 'licensed_music', music_info: { music_asset_info: { title: 'Midnight City', display_artist: 'M83' } } } };
    expect(parseMusic(item)).toEqual({ kind: 'music', title: 'Midnight City', artist: 'M83' });
  });

  it('reads the music of a post or story', () => {
    const item = { music_metadata: { music_info: { music_asset_info: { title: 'Song', display_artist: '' } } } };
    expect(parseMusic(item)).toEqual({ kind: 'music', title: 'Song', artist: null });
  });

  it('reads a creator’s original sound with the creator as artist', () => {
    const item = { clips_metadata: { audio_type: 'original_sounds', original_sound_info: { original_audio_title: 'Original audio', ig_artist: { username: 'dana' } } } };
    expect(parseMusic(item)).toEqual({ kind: 'original', title: 'Original audio', artist: 'dana' });
  });

  it('prefers the licensed song when both are present', () => {
    const item = { clips_metadata: { music_info: { music_asset_info: { title: 'A', display_artist: 'B' } }, original_sound_info: { original_audio_title: 'X' } } };
    expect(parseMusic(item)?.kind).toBe('music');
  });

  it('returns nothing when no credit is named or the shape is unexpected', () => {
    expect(parseMusic({ code: 'R' })).toBeNull();
    expect(parseMusic({ clips_metadata: null })).toBeNull();
    expect(parseMusic({ clips_metadata: { music_info: { music_asset_info: { title: 42 } } } })).toBeNull();
    expect(parseMusic({ clips_metadata: { music_info: { music_asset_info: { title: '   ' } } } })).toBeNull();
  });

  it('cleans control characters and bounds the length', () => {
    const title = 'Line\none\u0007 two ' + 'x'.repeat(500);
    const item = { clips_metadata: { music_info: { music_asset_info: { title, display_artist: 'A' } } } };
    const music = parseMusic(item)!;
    expect(music.title.startsWith('Line one two x')).toBe(true);
    expect(music.title.length).toBeLessThanOrEqual(120);
    expect(music.title).not.toMatch(/[\u0000-\u001f]/);
  });

  it('is part of a parsed media-info answer', () => {
    const json = mediaInfoJson('R1', 'dana', { video: true }) as { items: Record<string, unknown>[] };
    json.items[0]!.clips_metadata ={ music_info: { music_asset_info: { title: 'T', display_artist: 'A' } } };
    expect(parseMediaInfo(json, 'R1')?.music).toEqual({ kind: 'music', title: 'T', artist: 'A' });
    expect(parseMediaInfo(mediaInfoJson('R2', 'dana', { video: true }), 'R2')?.music).toBeNull();
  });
});
