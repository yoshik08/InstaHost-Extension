import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { searchNotOffered, searchSettings } from '../src/core/search';
import { NOT_OFFERED } from '../src/features/not-offered';

describe('not offered', () => {
  it('answers searches for well-known behaviors InstaHost leaves out', () => {
    expect(searchNotOffered('view once')[0]?.item.id).toBe('dm.view-once-limits');
    expect(searchNotOffered('unsent messages')[0]?.item.id).toBe('dm.keep-deleted');
    expect(searchNotOffered('app icon')[0]?.item.id).toBe('ui.app-icons');
    expect(searchNotOffered('mass unfollow')[0]?.item.id).toBe('analyzer.follow-actions');
    expect(searchNotOffered('zzzzqqq')).toEqual([]);
  });

  it('does not crowd out real settings', () => {
    expect(searchSettings('ghost').length).toBeGreaterThan(0);
    expect(searchNotOffered('ghost')).toEqual([]);
  });

  it('names only rows that FEATURES.md classifies as unavailable, incompatible or not offered', () => {
    const features = readFileSync(resolve(process.cwd(), 'FEATURES.md'), 'utf8');
    for (const item of NOT_OFFERED) {
      const row = features.split('\n').find((line) => line.startsWith(`| ${item.id} |`));
      expect(row, item.id).toBeDefined();
      expect(row!, item.id).toMatch(/Incompatible with security and privacy|Unavailable on Instagram Web|Not offered/);
    }
  });
});
