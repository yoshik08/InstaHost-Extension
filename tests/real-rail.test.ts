import { beforeEach, describe, expect, it } from 'vitest';
import { countSiblingOf } from '../src/instagram/media';

beforeEach(() => {
  document.body.innerHTML = '';
});

// Shape copied from a saved Instagram reels page: each action is an icon div[role=button]
// followed by a sibling div[role=button] that holds the count (or nothing, at zero).
const rail = (repostCount: string, shareCount: string) =>
  '<div id="rail">' +
  `<div><span><div role="button"><svg aria-label="Like"></svg></div></span><div role="button"><div><span><span>14</span></span></div></div></div>` +
  `<div><div role="button"><svg aria-label="Comment"></svg></div></div>` +
  `<div><div id="repost" role="button"><svg aria-label="Repost"></svg></div><div id="repost-count" role="button"><div><span>${repostCount}</span></div></div></div>` +
  `<div><div id="share" role="button"><svg aria-label="Share"></svg></div><div id="share-count" role="button"><div><span>${shareCount}</span></div></div></div>` +
  `<div><div role="button"><svg aria-label="Save"></svg></div></div></div>`;

describe('Counts in the real Reels rail markup', () => {
  it('finds the repost count that sits in its own role=button sibling', () => {
    document.body.innerHTML = rail('663', '14.5K');
    expect(countSiblingOf(document.getElementById('repost')!)?.id).toBe('repost-count');
  });

  it('finds the share count and not the repost count', () => {
    document.body.innerHTML = rail('663', '14.5K');
    expect(countSiblingOf(document.getElementById('share')!)?.id).toBe('share-count');
  });

  it('finds nothing when the count is empty (zero reposts)', () => {
    document.body.innerHTML = rail('', '14.5K');
    expect(countSiblingOf(document.getElementById('repost')!)?.id).toBe(undefined);
  });
});
