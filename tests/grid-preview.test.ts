// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { isGridPreview, videoAnchor } from '../src/instagram/video-strip';

describe('grid hover previews get no video controls (live, 2026-12-10)', () => {
  it('tells an Explore or profile tile from a feed post and a post opened in a dialog', () => {
    document.body.innerHTML = `
      <main><a href="/p/TILE1/"><div style="position:relative"><video id="tile"></video></div></a></main>
      <article><a href="/reel/FEED1/"><div style="position:relative"><video id="feed"></video></div></a></article>
      <div role="dialog"><a href="/p/OPEN1/"><div style="position:relative"><video id="dialog"></video></div></a></div>
      <section><div style="position:relative"><video id="reel"></video></div></section>`;
    const v = (id: string) => document.getElementById(id) as HTMLVideoElement;
    expect(isGridPreview(v('tile'))).toBe(true);
    expect(isGridPreview(v('feed'))).toBe(false);
    expect(isGridPreview(v('dialog'))).toBe(false);
    expect(isGridPreview(v('reel'))).toBe(false);
    expect(videoAnchor(v('tile'), window)).toBeNull();
    expect(videoAnchor(v('feed'), window)).not.toBeNull();
  });
});
