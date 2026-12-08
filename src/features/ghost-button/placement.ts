/** Position the fixed-size Ghost button without taking space in Instagram's layout. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface DockPlacement {
  left: number;
  bottom: number;
  layout: 'sidebar' | 'bottom-bar' | 'corner';
}

export interface DockMeasurements {
  viewport: { width: number; height: number };
  nav: Box | null;
  column: Box | null;
  more: { row: Box; icon: Box | null } | null;
  controls: readonly Box[];
}

export const DOCK_WIDTH = 48;
export const DOCK_HEIGHT = 51;
const GAP = 8;
const EDGE = 12;
// The standard sidebar's More icon sits in the bottom 60px. Reserve extra room
// for its hit area, which can get taller or shorter when Instagram draws its label.
const MORE_FOOTER_ICON_INSET = 60;
const MORE_FOOTER_HEIGHT = 80;

export function placeDock({ viewport, nav, column, more, controls }: DockMeasurements, pinned?: DockPlacement): DockPlacement {
  if (!more && nav && nav.right - nav.left > nav.bottom - nav.top && nav.top > viewport.height * 0.6) {
    return { left: EDGE, bottom: Math.round(Math.max(EDGE, viewport.height - nav.top + GAP)), layout: 'bottom-bar' };
  }

  const icon = more?.icon;
  const iconX = icon ? (icon.left + icon.right) / 2 : null;
  if (pinned) {
    if (!more) return pinned;
    const bottom = viewport.height - pinned.bottom;
    const left = pinned.left;
    const aligned = iconX === null || (iconX >= left && iconX <= left + DOCK_WIDTH);
    const occupied = (row: Box) => row.left < left + DOCK_WIDTH && row.right > left && row.top < bottom && row.bottom > bottom - DOCK_HEIGHT;
    if (aligned && more.row.top >= bottom && !controls.some(occupied)) return pinned;
  }

  if (more || (nav && nav.bottom - nav.top > nav.right - nav.left && nav.left < 40)) {
    const anchor = more?.row ?? nav!;
    const left = Math.max(0, Math.round(iconX === null ? anchor.left : iconX - DOCK_WIDTH / 2));
    let edge = more?.row.top ?? viewport.height - EDGE;
    if (icon && viewport.height - (icon.top + icon.bottom) / 2 <= MORE_FOOTER_ICON_INSET) {
      edge = Math.min(edge, viewport.height - MORE_FOOTER_HEIGHT);
    }
    // If Threads or another native row occupies the ideal spot, use the next gap above it.
    const rows = controls
      .filter((row) => row.left < left + DOCK_WIDTH && row.right > left)
      .sort((a, b) => b.top - a.top);
    for (const row of rows) {
      if (row.top < edge && row.bottom > edge - GAP - DOCK_HEIGHT) edge = row.top;
    }
    if (edge < DOCK_HEIGHT + GAP + EDGE && column && column.right + GAP + DOCK_WIDTH <= viewport.width) {
      return { left: Math.round(column.right + GAP), bottom: EDGE, layout: 'sidebar' };
    }
    return { left, bottom: Math.round(Math.max(GAP, viewport.height - edge + GAP)), layout: 'sidebar' };
  }

  return { left: 16, bottom: 16, layout: 'corner' };
}
