import { findNavigation } from '../../instagram/account';
import { ACCOUNT_SELECTORS, DOCK_SELECTORS, SIDEBAR_HEIGHT_RATIO, SIDEBAR_MAX_CONTROLS, SIDEBAR_MAX_DEPTH } from '../../instagram/selectors';
import type { Box, DockMeasurements } from './placement';

function visibleBox(element: Element | null, win: Window): Box | null {
  if (!element) return null;
  const { left, top, right, bottom, width, height } = element.getBoundingClientRect();
  if (width <= 0 || height <= 0 || right <= 0 || bottom <= 0 || left >= win.innerWidth || top >= win.innerHeight) return null;
  return { left, top, right, bottom };
}

function nativeMore(within: ParentNode, win: Window): Element | null {
  const usable = (control: Element | null): control is Element => {
    if (!control || control.closest(ACCOUNT_SELECTORS.notNavigation)) return false;
    const box = visibleBox(control, win);
    return !!box && box.left < 100 && box.top >= win.innerHeight * 0.45 && win.getComputedStyle(control).visibility !== 'hidden';
  };
  for (const marker of within.querySelectorAll(DOCK_SELECTORS.more)) {
    const control = marker.closest(DOCK_SELECTORS.nativeControl);
    if (usable(control)) return control;
  }
  if (!('tagName' in within)) return null;
  // A visible label also covers a native control with an unlabeled hamburger icon.
  for (const control of Array.from(within.querySelectorAll(DOCK_SELECTORS.nativeControl)).slice(0, SIDEBAR_MAX_CONTROLS)) {
    if (control.textContent?.trim().toLowerCase() === 'more' && usable(control)) return control;
  }
  return null;
}

export function measureDock(doc: Document, win: Window): DockMeasurements & { observed: Element[]; anchor: Element | null; columnElement: Element | null } {
  const viewport = { width: win.innerWidth, height: win.innerHeight };
  const navEl = findNavigation(doc);
  let column: Element | null = null;
  let anchor: Element | null = null;
  for (let node = navEl, depth = 0; node && node !== doc.body && depth < SIDEBAR_MAX_DEPTH; node = node.parentElement, depth++) {
    const box = visibleBox(node, win);
    if (box && box.bottom - box.top >= viewport.height * SIDEBAR_HEIGHT_RATIO && box.right <= 380) column ??= node;
    if (!column) continue;
    anchor = nativeMore(node, win);
    if (anchor) {
      if (!column.contains(anchor)) column = node;
      break;
    }
  }
  // Some layouts keep More in its own container, or omit Explore/Reels from the rail.
  anchor ??= nativeMore(doc, win);
  if (anchor && !column?.contains(anchor)) {
    for (let node = anchor.parentElement, depth = 0; node && node !== doc.body && depth < SIDEBAR_MAX_DEPTH; node = node.parentElement, depth++) {
      const box = visibleBox(node, win);
      if (box && box.bottom - box.top >= viewport.height * SIDEBAR_HEIGHT_RATIO && box.right <= 380) {
        column = node;
        break;
      }
    }
  }

  const nav = visibleBox(navEl, win);
  const row = visibleBox(anchor, win);
  const icon = visibleBox(anchor?.querySelector('svg') ?? null, win);
  const controls: Box[] = [];
  if (column) {
    for (const control of Array.from(column.querySelectorAll(DOCK_SELECTORS.nativeControl)).slice(0, SIDEBAR_MAX_CONTROLS)) {
      if (control === anchor || control.closest(ACCOUNT_SELECTORS.notNavigation)) continue;
      const box = visibleBox(control, win);
      if (box && win.getComputedStyle(control).visibility !== 'hidden') controls.push(box);
    }
  }
  const observed = [...new Set([navEl, column, anchor])].filter((el): el is Element => el !== null);
  return { viewport, nav, column: visibleBox(column, win), more: row ? { row, icon } : null, controls, observed, anchor, columnElement: column ?? navEl };
}

/**
 * True when something other than the sidebar is drawn where the dock sits: Instagram's Search
 * or Notifications panel slides over the rail (live, 2026-12-10). One hit test; the dock itself
 * is ignored.
 */
export function dockCovered(doc: Document, host: Element, sidebar: Element | null, x: number, y: number): boolean {
  if (!sidebar || typeof doc.elementsFromPoint !== 'function') return false;
  const top = doc.elementsFromPoint(x, y).find((el) => el !== host && !host.contains(el));
  if (!top || top === doc.documentElement || top === doc.body) return false;
  return !sidebar.contains(top) && !top.contains(sidebar);
}
