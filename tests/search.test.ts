import { describe, expect, it } from 'vitest';
import { editDistance, fuzzySearch, searchSettings } from '../src/core/search';

const ids = (query: string) => searchSettings(query).map((hit) => hit.item.setting.id);

describe('searchSettings', () => {
  it('finds a setting by its label', () => {
    expect(ids('clean link')[0]).toBe('copyCleanLink.enabled');
  });

  it('tolerates typos', () => {
    expect(ids('clen lnik')).toContain('copyCleanLink.enabled');
    expect(ids('trackng')).toContain('copyCleanLink.enabled');
    expect(ids('reals')).toContain('copyCleanLink.inReels');
  });

  it('finds OLED dark by its name, synonyms and typos', () => {
    expect(ids('oled')[0]).toBe('oledTheme.enabled');
    expect(ids('amoled')).toContain('oledTheme.enabled');
    expect(ids('black menus')[0]).toBe('oledTheme.fullBlack');
    expect(ids('olde')).toContain('oledTheme.enabled');
    expect(ids('dark mode')).toContain('oledTheme.enabled');
  });

  it('finds ghost mode by its name, synonyms and typos', () => {
    expect(ids('ghost')[0]).toBe('ghostMode.enabled');
    expect(ids('ghots')).toContain('ghostMode.enabled');
    expect(ids('anonymous story')[0]).toBe('ghostMode.storySeen');
    expect(ids('read receipts')[0]).toBe('ghostMode.dmRead');
    expect(ids('typing')[0]).toBe('ghostMode.typing');
  });

  it('matches prefixes while typing', () => {
    expect(ids('cop')).toContain('copyCleanLink.enabled');
  });

  it('ranks the most specific option first', () => {
    expect(ids('reels button')[0]).toBe('copyCleanLink.inReels');
    expect(ids('feed posts')[0]).toBe('copyCleanLink.inPosts');
  });

  it('returns nothing for empty or unrelated queries', () => {
    expect(ids('')).toEqual([]);
    expect(ids('   ')).toEqual([]);
    expect(ids('zzzzqqq')).toEqual([]);
  });

  it('requires every word to match', () => {
    expect(ids('clean zzzzqqq')).toEqual([]);
  });

  it('does not allow typos in very short words', () => {
    expect(fuzzySearch('cat', ['car'], (s) => [{ text: s, weight: 1 }])).toEqual([]);
  });
});

describe('editDistance', () => {
  it('counts a transposition as one edit', () => {
    expect(editDistance('lnik', 'link')).toBe(1);
  });

  it('stops early past the bound', () => {
    expect(editDistance('abcdef', 'uvwxyz', 1)).toBe(2);
  });
});
