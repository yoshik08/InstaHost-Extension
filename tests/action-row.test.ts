import { beforeEach, describe, expect, it } from 'vitest';
import { countSiblingOf, findActionRow } from '../src/instagram/media';

const icon = (label: string) => `<span role="button"><svg aria-label="${label}"></svg></span>`;

beforeEach(() => {
  document.body.innerHTML = '';
});

describe('Share count placement', () => {
  it('goes after the count Instagram prints beside Share, so the count stays with Share', () => {
    document.body.innerHTML = `<article><div data-test="row">${icon('Like')}${icon('Comment')}${icon('Share')}<span data-test="count">33</span>${icon('Save')}</div></article>`;
    const placement = findActionRow(document.querySelector('article')!)!;
    expect((placement.after as HTMLElement).dataset.test).toBe('count');
  });

  it('goes right after Share when it has no separate count', () => {
    document.body.innerHTML = `<article><div>${icon('Like')}${icon('Comment')}${icon('Share')}${icon('Save')}</div></article>`;
    const placement = findActionRow(document.querySelector('article')!)!;
    expect(placement.after?.querySelector('svg')?.getAttribute('aria-label')).toBe('Share');
  });

  it('does not take a neighbouring control or text for a count', () => {
    document.body.innerHTML = `<div><span id="a">${icon('Repost')}</span>${icon('Share')}</div><div><span id="b">${icon('Repost')}</span><span>Share this</span></div>`;
    expect(countSiblingOf(document.querySelector('#a')!)).toBeNull();
    expect(countSiblingOf(document.querySelector('#b')!)).toBeNull();
  });
});
