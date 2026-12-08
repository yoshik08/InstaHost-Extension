import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { emptyDirectory, type Directory } from '../src/core/accounts/directory';
import { createHistorySection, relativeTime } from '../src/entrypoints/options/history';
import { addRecord } from '../src/features/downloads/history';
import { addSnapshot } from '../src/features/follower-analysis/snapshots';
import { recordVisit } from '../src/features/profile-tools/visits';
import { addUsage } from '../src/features/reel-limits/usage';

const directory = (...names: string[]): Directory => ({
  ...emptyDirectory(),
  accounts: Object.fromEntries(names.map((n) => [n, { username: n, profileId: 'default', firstSeen: 1, lastSeen: 2 }])),
  lastAccount: names[0] ?? null,
});
const flush = async () => {
  for (let i = 0; i < 8; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};
const titles = (root: HTMLElement) => Array.from(root.querySelectorAll('.ih-list-title'), (e) => e.textContent);

beforeEach(() => {
  fakeBrowser.reset();
  document.body.innerHTML = '';
});

describe('Your history (dashboard)', () => {
  it('says so when no account has been seen', () => {
    const section = createHistorySection();
    section.update(directory());
    expect(section.element.querySelector('select')!.closest('div')!.hidden).toBe(true);
    expect(section.element.textContent).toContain('No Instagram account has been seen');
  });

  it('shows visits, Reels usage, follower analysis and downloads for the chosen account only', async () => {
    await recordVisit('alice', 'friend');
    await addUsage('alice', '2026-12-08', { ms: 25 * 60_000, reel: 'R1' });
    await addSnapshot('alice', { at: Date.now(), followers: [['1', 'fan']], following: [['2', 'idol']] });
    await addRecord('alice', { shortcode: 'C1', owner: 'someone', files: 2, at: Date.now() });
    await recordVisit('bob', 'other');
    const section = createHistorySection();
    document.body.append(section.element);
    section.update(directory('alice', 'bob'));
    await flush();
    const text = section.element.textContent!;
    expect(titles(section.element)).toContain('@friend');
    expect(text).toContain('25 minutes · 1 reel');
    expect(text).toContain('Not following you back: 1');
    expect(text).toContain('@idol');
    expect(titles(section.element)).toContain('@someone · C1');
    expect(titles(section.element)).not.toContain('@other');

    const select = section.element.querySelector('select')!;
    select.value = 'bob';
    select.dispatchEvent(new Event('change'));
    await flush();
    expect(titles(section.element)).toContain('@other');
    expect(titles(section.element)).not.toContain('@friend');
  });

  it('clears a list only after confirming', async () => {
    await recordVisit('alice', 'friend');
    const section = createHistorySection();
    document.body.append(section.element);
    section.update(directory('alice'));
    await flush();
    const clear = Array.from(section.element.querySelectorAll('button')).find((b) => b.textContent === 'Clear visits')!;
    clear.click();
    expect(titles(section.element)).toContain('@friend');
    Array.from(section.element.querySelectorAll('button')).find((b) => b.textContent === 'Yes, clear visits')!.click();
    await flush();
    expect(titles(section.element)).not.toContain('@friend');
  });

  it('formats relative times', () => {
    expect(relativeTime(0, 0)).toBe('just now');
    expect(relativeTime(0, 2 * 3600_000)).toBe('2 hours ago');
  });
});
