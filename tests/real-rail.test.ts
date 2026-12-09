import { beforeEach, describe, expect, it } from 'vitest';
import { countSiblingOf, isRailColumn, markRail } from '../src/instagram/media';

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

/** PLANS.md P2 item 2: rail marking (2026-12-08), which gives every slot of the Reels rail the same size. */
describe('markRail', () => {
  const box = (top: number, height: number) => () => ({ top, bottom: top + height, left: 0, right: 48, width: 48, height, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;

  it('marks a control in a flex column and its rail', () => {
    document.body.innerHTML = '<div id="rail" style="display:flex;flex-direction:column"><div></div><div></div></div>';
    const rail = document.getElementById('rail')!;
    const control = document.createElement('button');
    rail.append(control);
    markRail(control, rail, window);
    expect(control.getAttribute('data-rail')).toBe('column');
    expect(rail.hasAttribute('data-ih-rail')).toBe(true);
  });

  it('recognizes a plain block column by where its first two children sit', () => {
    document.body.innerHTML = '<div id="rail"><div id="a"></div><div id="b"></div></div>';
    const rail = document.getElementById('rail')!;
    document.getElementById('a')!.getBoundingClientRect = box(0, 60);
    document.getElementById('b')!.getBoundingClientRect = box(60, 60);
    const control = document.createElement('button');
    markRail(control, rail, window);
    expect(control.getAttribute('data-rail')).toBe('column');
  });

  it('leaves a feed action row alone, and unmarks a control moved into one', () => {
    document.body.innerHTML = '<div id="row" style="display:flex;flex-direction:row"><div id="a"></div><div id="b"></div></div>';
    const row = document.getElementById('row')!;
    document.getElementById('a')!.getBoundingClientRect = box(0, 40);
    document.getElementById('b')!.getBoundingClientRect = box(0, 40);
    const control = document.createElement('button');
    control.setAttribute('data-rail', 'column');
    markRail(control, row, window);
    expect(control.hasAttribute('data-rail')).toBe(false);
    expect(row.hasAttribute('data-ih-rail')).toBe(false);
  });

  it('does not mistake unrendered children (no height) for a column', () => {
    document.body.innerHTML = '<div id="rail"><div id="a"></div><div id="b"></div></div>';
    const control = document.createElement('button');
    markRail(control, document.getElementById('rail')!, window);
    expect(control.hasAttribute('data-rail')).toBe(false);
  });
});

describe('isRailColumn (P3, 2026-12-09)', () => {
  it('ignores InstaHost’s own controls when judging a block column by its first two children', () => {
    document.body.innerHTML = '<div id="rail"><button data-instahost-control="copy-clean-link"></button><div id="a"></div><div id="b"></div></div>';
    const box = (top: number) => () => ({ top, bottom: top + 60, left: 0, right: 48, width: 48, height: 60, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
    document.getElementById('a')!.getBoundingClientRect = box(0);
    document.getElementById('b')!.getBoundingClientRect = box(60);
    expect(isRailColumn(document.getElementById('rail')!, window)).toBe(true);
  });
});
