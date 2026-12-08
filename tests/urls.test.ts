import { describe, expect, it } from 'vitest';
import { canonicalUrl, cleanInstagramLink, parseInstagramUrl, openTarget, parseMediaPath } from '../src/instagram/urls';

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

describe('openTarget (popup: open a pasted link or @username)', () => {
  it('opens a typed @username as a profile, but not a bare word or a reserved path', () => {
    expect(openTarget(' @Some.One ')).toEqual({ url: 'https://www.instagram.com/some.one/', label: '@some.one' });
    expect(openTarget('reels')).toBeNull();
    expect(openTarget('@explore')).toBeNull();
    expect(openTarget('@has space')).toBeNull();
  });

  it('cleans post and reel links of tracking parameters', () => {
    expect(openTarget('https://www.instagram.com/reel/ABC123/?igsh=xyz&utm_source=ig_web_copy_link')).toEqual({ url: 'https://www.instagram.com/reel/ABC123/', label: 'reel ABC123' });
    expect(openTarget('instagram.com/p/XYZ/')).toEqual({ url: 'https://www.instagram.com/p/XYZ/', label: 'post XYZ' });
  });

  it('opens profile and story links, from any Instagram host', () => {
    expect(openTarget('https://instagr.am/Someone?igsh=abc')).toEqual({ url: 'https://www.instagram.com/someone/', label: '@someone' });
    expect(openTarget('https://www.instagram.com/stories/someone/3141592653589793238/?utm_source=ig_story_item_share')).toEqual({
      url: 'https://www.instagram.com/stories/someone/3141592653589793238/',
      label: 'story by @someone',
    });
  });

  it('refuses other sites, look-alike hosts, other schemes and non-profile pages', () => {
    expect(openTarget('https://example.com/someone/')).toBeNull();
    expect(openTarget('https://instagram.com.evil.example/someone/')).toBeNull();
    expect(openTarget('javascript:alert(1)')).toBeNull();
    expect(openTarget('https://www.instagram.com/accounts/edit/')).toBeNull();
    expect(openTarget('https://www.instagram.com/explore/')).toBeNull();
    expect(openTarget('')).toBeNull();
  });
});
