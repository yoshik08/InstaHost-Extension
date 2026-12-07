import { describe, expect, it } from 'vitest';
import { canonicalUrl, cleanInstagramLink, parseInstagramUrl, parseMediaPath } from '../src/instagram/urls';

describe('cleanInstagramLink', () => {
  it.each([
    ['https://www.instagram.com/reel/C9xYz_ab-12/?igsh=MWQ1ZGUxMzBkMA==', 'https://www.instagram.com/reel/C9xYz_ab-12/'],
    ['https://www.instagram.com/p/ABC123/?utm_source=ig_web_copy_link&igsh=xyz', 'https://www.instagram.com/p/ABC123/'],
    ['https://www.instagram.com/p/ABC123/?igshid=NTc4MTIwNjQ2YQ%3D%3D', 'https://www.instagram.com/p/ABC123/'],
    ['https://www.instagram.com/p/ABC123/?igsi=abc&utm_medium=share_sheet#comments', 'https://www.instagram.com/p/ABC123/'],
    ['https://www.instagram.com/p/ABC123/?img_index=3', 'https://www.instagram.com/p/ABC123/'],
    ['https://www.instagram.com/natgeo/p/ABC123/?utm_source=ig_web_copy_link', 'https://www.instagram.com/p/ABC123/'],
    ['https://www.instagram.com/natgeo/reel/REEL_99-x/', 'https://www.instagram.com/reel/REEL_99-x/'],
    ['https://www.instagram.com/reels/REEL123/', 'https://www.instagram.com/reel/REEL123/'],
    ['https://www.instagram.com/tv/TV12345/?hl=en', 'https://www.instagram.com/tv/TV12345/'],
    ['https://www.instagram.com/p/ABC123/comments/', 'https://www.instagram.com/p/ABC123/'],
    ['http://instagram.com/p/ABC123', 'https://www.instagram.com/p/ABC123/'],
    ['https://m.instagram.com/p/ABC123/', 'https://www.instagram.com/p/ABC123/'],
    ['https://instagr.am/p/ABC123/', 'https://www.instagram.com/p/ABC123/'],
    ['instagram.com/reel/REEL123/?igsh=abc', 'https://www.instagram.com/reel/REEL123/'],
    ['  https://www.instagram.com/p/ABC123/  ', 'https://www.instagram.com/p/ABC123/'],
  ])('cleans %s', (input, expected) => {
    expect(cleanInstagramLink(input)).toBe(expected);
  });

  it.each([
    'https://example.com/p/ABC123/',
    'evil.com/p/ABC123/',
    'https://www.instagram.com.evil.com/p/ABC123/',
    'https://www.instagram.com/reels/audio/1234567890/',
    'https://www.instagram.com/reels/',
    'https://www.instagram.com/natgeo/',
    'https://www.instagram.com/natgeo/reels/',
    'https://www.instagram.com/explore/tags/cats/',
    'https://www.instagram.com/stories/natgeo/3456789012345678901/',
    'https://www.instagram.com/direct/inbox/',
    'https://www.instagram.com/p/',
    'https://www.instagram.com/p/bad%20code/',
    'javascript:alert(1)',
    'ftp://instagram.com/p/ABC123/',
    '',
    'not a link',
  ])('rejects %s', (input) => {
    expect(cleanInstagramLink(input)).toBeNull();
  });

  it('resolves relative hrefs against the page', () => {
    expect(parseInstagramUrl('/natgeo/p/ABC123/?igsh=1')).toEqual({ kind: 'p', shortcode: 'ABC123' });
  });
});

describe('parseMediaPath', () => {
  it('maps the Reels viewer path to the reel permalink kind', () => {
    expect(parseMediaPath('/reels/XYZ/')).toEqual({ kind: 'reel', shortcode: 'XYZ' });
  });

  it('keeps the shortcode case', () => {
    expect(parseMediaPath('/p/AbCdE/')?.shortcode).toBe('AbCdE');
  });
});

describe('canonicalUrl', () => {
  it('never includes a query or fragment', () => {
    const url = new URL(canonicalUrl({ kind: 'reel', shortcode: 'A1' }));
    expect(url.search).toBe('');
    expect(url.hash).toBe('');
    expect(url.href).toBe('https://www.instagram.com/reel/A1/');
  });
});
