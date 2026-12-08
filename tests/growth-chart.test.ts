import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { storage } from 'wxt/utils/storage';
import { emptyDirectory, type Directory } from '../src/core/accounts/directory';
import { forgetAccount } from '../src/core/settings/store';
import { createHistorySection } from '../src/entrypoints/options/history';
import {
  addSnapshot,
  clearSnapshots,
  COUNT_LIMIT,
  countsKey,
  loadCounts,
  mergeCounts,
  snapshotsKey,
  type Pair,
} from '../src/features/follower-analysis/snapshots';
import { deltaText, growthChart, growthTable, niceTicks, tickText } from '../src/ui/growth-chart';

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 10, 1, 12);
const pairs = (n: number, prefix = 'u'): Pair[] => Array.from({ length: n }, (_, i) => [`${prefix}${i}`, `${prefix}${i}`]);
const flush = async () => {
  for (let i = 0; i < 8; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};
const directory = (...names: string[]): Directory => ({
  ...emptyDirectory(),
  accounts: Object.fromEntries(names.map((n) => [n, { username: n, profileId: 'default', firstSeen: 1, lastSeen: 2 }])),
  lastAccount: names[0] ?? null,
});

beforeEach(() => {
  fakeBrowser.reset();
  document.body.innerHTML = '';
});

describe('scan counts', () => {
  it('keeps every scan’s counts beyond the three full snapshots, oldest first', async () => {
    for (let i = 0; i < 5; i++) await addSnapshot('alice', { at: T0 + i * DAY, followers: pairs(10 + i), following: pairs(4) });
    const counts = await loadCounts('alice');
    expect(counts.map((c) => c.followers)).toEqual([10, 11, 12, 13, 14]);
    expect(counts.every((c) => c.following === 4)).toBe(true);
    expect(((await storage.getItem<unknown[]>(snapshotsKey('alice'))) ?? []).length).toBe(3);
  });

  it('includes snapshots saved before counts were kept', async () => {
    await storage.setItem(snapshotsKey('alice'), [
      { at: T0 + DAY, followers: pairs(7), following: pairs(2) },
      { at: T0, followers: pairs(5), following: pairs(2) },
    ]);
    expect((await loadCounts('alice')).map((c) => c.followers)).toEqual([5, 7]);
    await addSnapshot('alice', { at: T0 + 2 * DAY, followers: pairs(9), following: pairs(2) });
    expect((await storage.getItem<unknown[]>(countsKey('alice')))!.length).toBe(3);
  });

  it('is bounded, de-duplicated by time, and ignores malformed entries', () => {
    const many = Array.from({ length: COUNT_LIMIT + 20 }, (_, i) => ({ at: i, followers: i, following: 0 }));
    const merged = mergeCounts(many, [{ at: 5, followers: 99, following: 0 }]);
    expect(merged.length).toBe(COUNT_LIMIT);
    expect(merged[0]!.at).toBe(20);
    expect(mergeCounts([{ at: 1, followers: 1, following: 1 }], [{ at: 1, followers: 2, following: 1 }])).toEqual([{ at: 1, followers: 2, following: 1 }]);
  });

  it('drops malformed stored counts', async () => {
    await storage.setItem(countsKey('alice'), [{ at: T0, followers: 3, following: 1 }, { at: 'x' }, null, { at: T0 + DAY, followers: -1, following: 0 }]);
    expect(await loadCounts('alice')).toEqual([{ at: T0, followers: 3, following: 1 }]);
  });

  it('is cleared with the scans and when the account is forgotten, per account only', async () => {
    await addSnapshot('alice', { at: T0, followers: pairs(3), following: pairs(1) });
    await addSnapshot('bob', { at: T0, followers: pairs(8), following: pairs(1) });
    await clearSnapshots('alice');
    expect(await loadCounts('alice')).toEqual([]);
    expect((await loadCounts('bob')).length).toBe(1);
    await forgetAccount('bob');
    expect(await storage.getItem(countsKey('bob'))).toBeNull();
  });
});

describe('growth chart', () => {
  it('picks clean ticks that cover the data', () => {
    expect(niceTicks(1203, 1284)).toEqual([1200, 1250, 1300]);
    const flat = niceTicks(50, 50);
    expect(flat[0]).toBeLessThan(50);
    expect(flat.at(-1)).toBeGreaterThan(50);
    expect(niceTicks(0, 3)[0]).toBe(0);
    for (const [lo, hi] of [[1, 2], [17, 9_400], [12_000, 12_530], [0, 1_000_000]] as const) {
      const ticks = niceTicks(lo, hi);
      expect(ticks[0]).toBeLessThanOrEqual(lo);
      expect(ticks.at(-1)).toBeGreaterThanOrEqual(hi);
      expect(ticks.length).toBeGreaterThanOrEqual(2);
      expect(ticks.length).toBeLessThanOrEqual(6);
    }
  });

  it('formats ticks in full under 10,000 and compact above', () => {
    expect(tickText(1200, 1300)).toBe('1,200');
    expect(tickText(12_000, 13_000)).toBe('12K');
  });

  it('states the change since the previous scan with its date', () => {
    expect(deltaText([{ at: T0, value: 5 }])).toBe('First scan');
    expect(deltaText([{ at: T0, value: 5 }, { at: T0 + DAY, value: 17 }])).toBe('+12 since Nov 1');
    expect(deltaText([{ at: T0, value: 5 }, { at: T0 + DAY, value: 2 }])).toBe('−3 since Nov 1');
    expect(deltaText([{ at: T0, value: 5 }, { at: T0 + DAY, value: 5 }])).toBe('±0 since Nov 1');
  });

  it('shows only the value until there are two scans', () => {
    const { element } = growthChart('Followers', [{ at: T0, value: 1284 }]);
    expect(element.querySelector('.ih-growth-value')!.textContent).toBe('1,284');
    expect(element.querySelector('svg')).toBeNull();
    expect(element.textContent).toContain('after your second scan');
  });

  it('draws one line with a summary, and reads each scan with the arrow keys', () => {
    const points = [0, 1, 3].map((d, i) => ({ at: T0 + d * DAY, value: [100, 110, 104][i]! }));
    const { element } = growthChart('Followers', points);
    document.body.append(element);
    expect(element.querySelectorAll('.ih-growth-line').length).toBe(1);
    const plot = element.querySelector<HTMLElement>('.ih-growth-plot')!;
    expect(plot.tabIndex).toBe(0);
    expect(plot.getAttribute('aria-label')).toMatch(/^Followers over 3 scans, from 100 on November 1, 2026 to 104 on November 4, 2026/);
    const tip = element.querySelector<HTMLElement>('.ih-growth-tip')!;
    const live = element.querySelector<HTMLElement>('[aria-live]')!;
    expect(tip.hidden).toBe(true);

    plot.focus();
    expect(tip.hidden).toBe(false);
    expect(tip.textContent).toBe('November 4, 2026 · 104');
    plot.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    expect(tip.textContent).toBe('November 2, 2026 · 110');
    expect(live.textContent).toBe(tip.textContent);
    plot.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    expect(tip.textContent).toBe('November 1, 2026 · 100');
    plot.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    expect(tip.textContent).toBe('November 1, 2026 · 100');
    // Points are placed by time, not index: the middle scan sits a third of the way along.
    expect(element.querySelector<HTMLElement>('.ih-growth-crosshair')!.style.left).toBe('0%');
    plot.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(element.querySelector<HTMLElement>('.ih-growth-crosshair')!.style.left).toBe('33.333%');
    plot.blur();
    expect(tip.hidden).toBe(true);
  });

  it('lists the same numbers in a table, newest first', () => {
    const table = growthTable(['Followers', 'Following'], [
      { at: T0, values: [100, 40] },
      { at: T0 + DAY, values: [1100, 41] },
    ]);
    const rows = Array.from(table.querySelectorAll('tbody tr'), (r) => Array.from(r.children, (c) => c.textContent));
    expect(rows).toEqual([
      ['November 2, 2026', '1,100', '41'],
      ['November 1, 2026', '100', '40'],
    ]);
    expect(table.querySelector('summary')!.textContent).toBe('Show as table');
  });
});

describe('growth in Your history', () => {
  it('shows a Followers and a Following chart and the table for the chosen account', async () => {
    await addSnapshot('alice', { at: T0, followers: pairs(10), following: pairs(4) });
    await addSnapshot('alice', { at: T0 + DAY, followers: pairs(12), following: pairs(5) });
    const section = createHistorySection();
    document.body.append(section.element);
    section.update(directory('alice', 'bob'));
    await flush();
    const charts = Array.from(section.element.querySelectorAll('.ih-growth'), (c) => [
      c.querySelector('.ih-growth-label')!.textContent,
      c.querySelector('.ih-growth-value')!.textContent,
      c.querySelector('.ih-growth-delta')!.textContent,
    ]);
    expect(charts).toEqual([
      ['Followers', '12', '+2 since Nov 1'],
      ['Following', '5', '+1 since Nov 1'],
    ]);
    expect(section.element.querySelectorAll('.ih-growth-table tbody tr').length).toBe(2);

    const select = section.element.querySelector('select')!;
    select.value = 'bob';
    select.dispatchEvent(new Event('change'));
    await flush();
    expect(section.element.querySelector('.ih-growth-row')!.hasAttribute('hidden')).toBe(true);
    expect(section.element.querySelectorAll('.ih-growth').length).toBe(0);
  });

  it('updates live after a new scan and empties after Clear', async () => {
    await addSnapshot('alice', { at: T0, followers: pairs(10), following: pairs(4) });
    const section = createHistorySection();
    document.body.append(section.element);
    section.update(directory('alice'));
    await flush();
    expect(section.element.querySelector('.ih-growth svg')).toBeNull();
    await addSnapshot('alice', { at: T0 + DAY, followers: pairs(9), following: pairs(4) });
    await flush();
    expect(section.element.querySelector('.ih-growth-delta')!.textContent).toBe('−1 since Nov 1');
    expect(section.element.querySelector('.ih-growth svg')).not.toBeNull();
    await clearSnapshots('alice');
    await flush();
    expect(section.element.querySelectorAll('.ih-growth').length).toBe(0);
  });
});
