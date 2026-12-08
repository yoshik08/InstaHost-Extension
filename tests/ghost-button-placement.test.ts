import { describe, expect, it } from 'vitest';
import { placeDock, type Box, type DockMeasurements, type DockPlacement } from '../src/features/ghost-button/placement';

const box = (left: number, top: number, width: number, height: number): Box => ({
  left, top, right: left + width, bottom: top + height,
});
const viewport = { width: 1440, height: 900 };
const place = (changes: Partial<DockMeasurements>, pinned?: DockPlacement) =>
  placeDock({ viewport, nav: null, column: null, more: null, controls: [], ...changes }, pinned);

describe('placing the ghost button', () => {
  it('uses the same footer position when the sidebar and More hit area change size', () => {
    for (const [width, rowHeight, iconY] of [[48, 32, 852], [95, 44, 852], [150, 52, 850], [220, 60, 850], [48, 32, 852]] as const) {
      expect(place({
        nav: box(12, 80, width, 790),
        column: box(0, 0, width + 24, 900),
        more: { row: box(12, iconY - rowHeight / 2, width, rowHeight), icon: box(24, iconY - 12, 24, 24) },
      })).toEqual({ left: 12, bottom: 88, layout: 'sidebar' });
    }
  });

  it('keeps a clear slot while More is temporarily removed or a row above it shrinks', () => {
    const pinned: DockPlacement = { left: 12, bottom: 119, layout: 'sidebar' };
    expect(place({}, pinned)).toEqual(pinned);
    expect(place({ more: { row: box(12, 836, 220, 48), icon: box(24, 848, 24, 24) } }, pinned)).toEqual(pinned);
  });

  it('releases a pinned slot if a native control actually occupies it', () => {
    const pinned: DockPlacement = { left: 12, bottom: 88, layout: 'sidebar' };
    expect(place({ more: { row: box(12, 800, 220, 48), icon: box(24, 812, 24, 24) } }, pinned))
      .toEqual({ left: 12, bottom: 108, layout: 'sidebar' });
  });

  it('keeps Threads and other controls in the same column clear', () => {
    expect(place({
      more: { row: box(12, 836, 220, 48), icon: null },
      controls: [box(12, 784, 220, 48), box(12, 728, 220, 48), box(600, 710, 100, 40)],
    })).toEqual({ left: 12, bottom: 180, layout: 'sidebar' });
  });

  it('uses the edge beside a full sidebar when the column has no gap', () => {
    expect(place({
      column: box(0, 0, 72, 900),
      more: { row: box(12, 836, 48, 48), icon: null },
      controls: Array.from({ length: 16 }, (_, i) => box(12, 4 + 52 * i, 48, 48)),
    })).toEqual({ left: 80, bottom: 12, layout: 'sidebar' });
  });

  it('uses the bottom of the sidebar if More is absent', () => {
    expect(place({ nav: box(12, 80, 220, 420) })).toEqual({ left: 12, bottom: 20, layout: 'sidebar' });
  });

  it('sits above a narrow window’s bottom tab bar', () => {
    expect(place({ viewport: { width: 500, height: 900 }, nav: box(0, 850, 500, 50) })).toEqual({
      left: 12, bottom: 58, layout: 'bottom-bar',
    });
  });

  it('uses the screen corner without a navigation bar', () => {
    expect(place({})).toEqual({ left: 16, bottom: 16, layout: 'corner' });
  });
});
