/**
 * Clears what an earlier copy of InstaHost's content script left in this tab.
 *
 * Firefox injects the content scripts again into open tabs when the add-on is
 * reloaded or updated, and destroys the old copy without running its cleanup
 * (seen live in Firefox 162, 2026-12-11): every stylesheet ended up twice, two
 * Ghost buttons stacked in one place and the video controls stopped appearing.
 * Chrome does not inject into open tabs, so there this finds nothing.
 *
 * Convention used throughout InstaHost: elements it creates carry
 * `data-instahost`; Instagram's own elements it changes carry only
 * `data-instahost-<name>` marker attributes. Created elements are removed,
 * markers are stripped from Instagram's elements, which stay.
 *
 * The App lock is left alone: lock.content.ts runs on its own and has already
 * put up this instance's cover by the time this runs.
 */
import { LOCK_HOST, LOCKED_ATTR } from '../features/app-lock-page';

const OWNED = '[data-instahost], [data-instahost-reload-note]';
const KEEP = `[data-instahost="${LOCK_HOST}"], [data-instahost="app-lock-style"]`;
const MARKER_PREFIX = 'data-instahost-';
const KEEP_ATTRIBUTES = new Set([LOCKED_ATTR]);

export interface LeftoverReport {
  elements: number;
  markers: number;
}

export function clearLeftovers(doc: Document): LeftoverReport {
  const report: LeftoverReport = { elements: 0, markers: 0 };
  const owned = [...doc.querySelectorAll(OWNED)].filter((element) => !element.matches(KEEP));
  // A fresh page has none: no scan at all then.
  if (!owned.length) return report;
  for (const element of owned) {
    // A nested owned element may already have gone with its parent.
    if (!element.isConnected) continue;
    element.remove();
    report.elements += 1;
  }
  // One pass over the page, only after an earlier copy was found.
  for (const element of doc.querySelectorAll('*')) {
    for (const name of element.getAttributeNames()) {
      if (!name.startsWith(MARKER_PREFIX) || KEEP_ATTRIBUTES.has(name)) continue;
      element.removeAttribute(name);
      report.markers += 1;
    }
  }
  return report;
}
