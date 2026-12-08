import { beforeEach, describe, expect, it } from 'vitest';
import { countByPosition } from '../src/instagram/media';

/** Give an element a rectangle, as a laid-out page would. */
function place(el: Element, left: number, top: number, width: number, height: number): void {
  el.getBoundingClientRect = () => ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
}
const q = (sel: string) => document.querySelector(sel)!;

beforeEach(() => {
  document.body.innerHTML = '';
});

describe('Finding a count by where it is on screen', () => {
  // A column: Repost icon, its count far from it in the markup, then the Share icon and its count.
  function column(): DOMElementPair {
    document.body.innerHTML =
      '<div id="rail"><div><svg aria-label="Comment" id="comment"></svg></div>' +
      '<div id="repost" role="button"><svg aria-label="Repost"></svg></div>' +
      '<div><svg aria-label="Share" id="share"></svg></div>' +
      '<aside><p><span id="repost-count">291</span></p><p><span id="share-count">10.9K</span></p></aside></div>';
    place(q('#comment'), 0, 0, 24, 24);
    place(q('#repost'), 0, 60, 24, 24);
    place(q('#repost svg'), 0, 60, 24, 24);
    place(q('#repost-count'), 2, 90, 20, 12);
    place(q('#share'), 0, 120, 24, 24);
    place(q('#share-count'), 0, 150, 30, 12);
    return { rail: q('#rail'), repost: q('#repost') };
  }
  type DOMElementPair = { rail: Element; repost: Element };

  it('finds the number under a control even when the markup puts it somewhere else', () => {
    const { rail, repost } = column();
    const found = countByPosition(rail, repost, repost.getBoundingClientRect());
    expect(found?.textContent).toBe('291');
  });

  it('never takes the number of the next action', () => {
    const { rail } = column();
    const share = q('#share').parentElement!;
    place(share, 0, 120, 24, 24);
    // Without Repost's own number on screen, the Share icon sits in between and blocks Share's number.
    place(q('#repost-count'), 500, 500, 20, 12);
    const repost = q('#repost');
    expect(countByPosition(rail, repost, repost.getBoundingClientRect())).toBeNull();
  });

  it('finds a number to the right of a control in a row', () => {
    document.body.innerHTML = '<div id="row"><div id="repost" role="button"><svg aria-label="Repost"></svg></div><span id="n">38</span><div><svg aria-label="Share" id="share"></svg></div></div>';
    place(q('#repost'), 100, 10, 24, 24);
    place(q('#n'), 130, 16, 16, 12);
    place(q('#share'), 160, 10, 24, 24);
    const repost = q('#repost');
    expect(countByPosition(q('#row'), repost, repost.getBoundingClientRect())?.textContent).toBe('38');
  });

  it('finds nothing where nothing has a size', () => {
    document.body.innerHTML = '<div id="row"><div id="repost"><svg aria-label="Repost"></svg></div><span>38</span></div>';
    const repost = q('#repost');
    expect(countByPosition(q('#row'), repost, repost.getBoundingClientRect())).toBeNull();
  });
});
