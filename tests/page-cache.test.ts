/**
 * The page cache (src/instagram/page-cache.ts): Instagram's own GraphQL
 * answers, shaped as seen live on 2026-12-09 (data.xdt_api__v1__feed__
 * timeline__connection.edges[].node...media, one JSON document per line),
 * read in the page's world and answered to InstaHost by DOM event; MediaApi
 * uses it before any request.
 */
import { describe, expect, it, vi } from 'vitest';
import { MediaApi } from '../src/instagram/media-api';
import { compactMedia, installPageCache, MEDIA_LIMIT, PageCache, parseCacheRequest } from '../src/instagram/page-cache';
import { pageLookup } from '../src/instagram/page-cache-client';

const media = (code: string, extra: Record<string, unknown> = {}) => ({
  code,
  pk: '3500000000000000001',
  id: '3500000000000000001_25025320',
  taken_at: 1765200000,
  media_type: 1,
  caption: { text: 'a private caption that must not be kept' },
  user: { username: 'Some.One', pk: '25025320', id: '25025320', full_name: 'Some One', profile_pic_url: 'x' },
  image_versions2: { candidates: [{ url: 'https://scontent.cdninstagram.com/small.jpg', width: 320, height: 320 }, { url: 'https://scontent.cdninstagram.com/big.jpg', width: 1080, height: 1080 }] },
  ...extra,
});
const feedAnswer = (...items: unknown[]) =>
  JSON.stringify({ data: { xdt_api__v1__feed__timeline__connection: { edges: items.map((m) => ({ node: { explore_story: { media: m } } })) } } });

describe('reading Instagram answers', () => {
  it('keeps only the fields InstaHost reads, never captions', () => {
    const compact = compactMedia(media('C1', { clips_metadata: { music_info: { music_asset_info: { title: 'Song', display_artist: 'Band', secret: 1 } } }, video_dash_manifest: '<MPD/>' }));
    expect(compact).toEqual({
      code: 'C1',
      pk: '3500000000000000001',
      id: '3500000000000000001_25025320',
      taken_at: 1765200000,
      media_type: 1,
      user: { username: 'Some.One', pk: '25025320', id: '25025320' },
      image_versions2: { candidates: [{ url: 'https://scontent.cdninstagram.com/small.jpg', width: 320, height: 320 }, { url: 'https://scontent.cdninstagram.com/big.jpg', width: 1080, height: 1080 }] },
      video_dash_manifest: '<MPD/>',
      clips_metadata: { music_info: { music_asset_info: { title: 'Song', display_artist: 'Band' } } },
    });
    expect(JSON.stringify(compact)).not.toContain('private caption');
  });

  it('finds media in a feed answer, carousels with their children, story items by id, and full profiles', () => {
    const cache = new PageCache();
    const carousel = media('CAR', { pk: '3500000000000000002', carousel_media: [media('child1'), media('child2', { video_versions: [{ url: 'https://scontent.cdninstagram.com/v.mp4', width: 720, height: 1280 }] })] });
    const story = { pk: '3600000000000000009', image_versions2: { candidates: [{ url: 'https://scontent.cdninstagram.com/s.jpg', width: 1080, height: 1920 }] }, reel_mentions: [{ user: { username: 'pal' } }] };
    const profile = { username: 'Big.Account', biography: 'bio', full_name: 'Big', follower_count: 1200, following_count: 3, media_count: 40, hd_profile_pic_url_info: { url: 'https://scontent.cdninstagram.com/p.jpg', width: 1080, height: 1080 }, friendship_status: { followed_by: true } };
    cache.collectText(`${feedAnswer(media('ONE'), carousel)}\n${JSON.stringify({ data: { reels_media: [{ items: [story] }], user: profile } })}`);
    expect(cache.answer({ kind: 'media', code: 'ONE' })?.code).toBe('ONE');
    expect((cache.answer({ kind: 'media', code: 'CAR' })?.carousel_media as unknown[]).length).toBe(2);
    expect(cache.answer({ kind: 'media', pk: '3600000000000000009' })?.reel_mentions).toEqual([{ user: { username: 'pal' } }]);
    expect(cache.answer({ kind: 'user', username: 'big.account' })).toMatchObject({ follower_count: 1200, follows_viewer: true, biography: 'bio' });
    // A post's author is not a full profile.
    expect(cache.answer({ kind: 'user', username: 'some.one' })).toBeNull();
  });

  it('stays bounded, keeps the newest, and ignores answers without media', () => {
    const cache = new PageCache();
    for (let i = 0; i < MEDIA_LIMIT + 50; i++) cache.putMedia(compactMedia(media(`M${i}`, { pk: String(3500000000000000000n + BigInt(i)) })));
    expect(cache.media.size).toBeLessThanOrEqual(MEDIA_LIMIT * 2);
    expect(cache.answer({ kind: 'media', code: `M${MEDIA_LIMIT + 49}` })).not.toBeNull();
    expect(cache.answer({ kind: 'media', code: 'M0' })).toBeNull();
    const before = cache.media.size;
    cache.collectText('{"data":{"nothing":true}}');
    cache.collectText('not json at all');
    expect(cache.media.size).toBe(before);
  });

  it('validates requests', () => {
    expect(parseCacheRequest(JSON.stringify({ kind: 'media', code: 'C1' }))).toEqual({ kind: 'media', code: 'C1', pk: undefined });
    expect(parseCacheRequest(JSON.stringify({ kind: 'media', code: 'bad code!' }))).toBeNull();
    expect(parseCacheRequest(JSON.stringify({ kind: 'user', username: 'Upper' }))).toBeNull();
    expect(parseCacheRequest('{')).toBeNull();
  });
});

describe('in a page', () => {
  function makeWorld() {
    const doc = document.implementation.createHTMLDocument('page');
    class FakeXhr extends EventTarget {
      responseType = '';
      status = 200;
      responseText = '';
      open() {}
      send() {}
    }
    const win = { document: doc, location: { href: 'https://www.instagram.com/' }, XMLHttpRequest: FakeXhr, fetch: vi.fn(async () => new Response(feedAnswer(media('FETCHED')))), CustomEvent, Event, Response } as unknown as Window & typeof globalThis;
    const cache = installPageCache(win);
    return { win, doc, cache, FakeXhr };
  }

  it('reads Instagram GraphQL answers made with XMLHttpRequest and answers InstaHost synchronously', () => {
    const { win, doc } = makeWorld();
    const xhr = new win.XMLHttpRequest() as unknown as { open: (m: string, u: string) => void; send: () => void; responseText: string; dispatchEvent: (e: Event) => void };
    xhr.open('POST', '/graphql/query');
    xhr.send();
    xhr.responseText = feedAnswer(media('XHR1'));
    xhr.dispatchEvent(new Event('load'));
    const lookup = pageLookup(doc);
    expect(lookup.media({ code: 'XHR1' })?.code).toBe('XHR1');
    expect(lookup.media({ code: 'nope' })).toBeNull();
  });

  it('never reads answers to other addresses', () => {
    const { win, doc } = makeWorld();
    const xhr = new win.XMLHttpRequest() as unknown as { open: (m: string, u: string) => void; send: () => void; responseText: string; dispatchEvent: (e: Event) => void };
    xhr.open('GET', 'https://example.com/graphql/query');
    xhr.send();
    xhr.responseText = feedAnswer(media('ELSEWHERE'));
    xhr.dispatchEvent(new Event('load'));
    expect(pageLookup(doc).media({ code: 'ELSEWHERE' })).toBeNull();
  });

  it('reads fetch answers without delaying them', async () => {
    const { win, doc } = makeWorld();
    const response = await win.fetch('/api/graphql');
    expect(await response.text()).toContain('FETCHED');
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(pageLookup(doc).media({ code: 'FETCHED' })?.code).toBe('FETCHED');
  });
});

describe('MediaApi with the page cache', () => {
  it('serves media and profiles from the page without a request, and requests only when missing', async () => {
    const cache = new PageCache();
    cache.collectText(feedAnswer(media('PAGE1', { video_dash_manifest: '<MPD><AdaptationSet contentType="audio"><Representation bandwidth="1"><BaseURL>https://scontent.cdninstagram.com/a.mp4</BaseURL></Representation></AdaptationSet></MPD>' })));
    cache.putUser({ username: 'big.account', pk: '42', full_name: 'Big', biography: 'Hi', follower_count: 1200, following_count: 3, media_count: 40, hd_profile_pic_url_info: { url: 'https://scontent.cdninstagram.com/p.jpg', width: 1080, height: 1080 } });
    const fetch = vi.fn(async () => new Response('{}', { status: 404, headers: { 'content-type': 'application/json' } }));
    const api = new MediaApi({ fetch, lookup: { media: (key) => cache.answer({ kind: 'media', ...key }), user: (name) => cache.answer({ kind: 'user', username: name }) } });
    const info = await api.mediaInfo('PAGE1');
    expect(info.files[0]!.url).toBe('https://scontent.cdninstagram.com/big.jpg');
    expect(info.owner).toBe('some.one');
    expect(info.audio?.url).toBe('https://scontent.cdninstagram.com/a.mp4');
    const profile = await api.profileInfo('big.account');
    expect(profile).toMatchObject({ id: '42', fullName: 'Big', biography: 'Hi', followers: 1200, following: 3, posts: 40 });
    expect(profile.picture?.url).toBe('https://scontent.cdninstagram.com/p.jpg');
    expect(fetch).not.toHaveBeenCalled();
    expect(api.fromPage).toBe(2);
    await expect(api.mediaInfo('MISSING')).rejects.toMatchObject({ code: 'not-found' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
