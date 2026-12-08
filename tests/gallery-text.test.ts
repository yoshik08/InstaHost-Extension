import { describe, expect, it } from 'vitest';
import { importSummary } from '../src/entrypoints/gallery/text';

describe('gallery import summary', () => {
  it('counts what was added and says why the rest was not, by reason', () => {
    expect(importSummary([{ name: 'a.jpg', ok: true, id: '1' }])).toBe('1 file added.');
    expect(
      importSummary([
        { name: 'a.jpg', ok: true, id: '1' },
        { name: 'b.jpg', ok: true, id: '2' },
        { name: 'doc.pdf', ok: false, reason: 'type' },
        { name: 'huge.mov', ok: false, reason: 'size' },
      ]),
    ).toBe('2 files added. Not added, not a photo, video or audio file: doc.pdf. Not added, larger than 500 MB: huge.mov.');
    const many = Array.from({ length: 7 }, (_, i) => ({ name: `f${i}.txt`, ok: false as const, reason: 'type' as const }));
    expect(importSummary(many)).toBe('0 files added. Not added, not a photo, video or audio file: f0.txt, f1.txt, f2.txt, f3.txt, f4.txt and 2 more.');
  });
});
