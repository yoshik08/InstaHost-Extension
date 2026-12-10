/**
 * Shared look for the controls InstaHost places inside Instagram's own pages:
 * buttons, one-line notes and the chat bar. Drawn as Instagram draws its own
 * (DESIGN.md, "part of Instagram"): Instagram's font, its secondary-button
 * fill taken from the page's ink so it follows light and dark mode, 8px
 * corners, soft banners for notes, a blue focus ring.
 */

const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
const FOCUS = '#4cb5f9';
/** Instagram's secondary button: a filled grey from the page's own ink (dark #363636, light #efefef). */
const FILL = 'color-mix(in srgb, currentColor 21%, transparent)';
const FILL_HOVER = 'color-mix(in srgb, currentColor 28%, transparent)';
const SOFT = 'color-mix(in srgb, currentColor 7%, transparent)';

/** Buttons drawn like Instagram's own secondary buttons: 32px, 8px corners, filled grey. */
export function pillStyles(selector: string): string {
  return `
${selector} {
  all: unset; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  min-height: 32px; padding: 0 16px; border-radius: 8px; cursor: pointer; white-space: nowrap;
  font: 600 14px/1 ${FONT}; color: inherit; background: ${FILL};
  transition: background-color 160ms cubic-bezier(0.2, 0.8, 0.2, 1);
}
${selector}:hover { background: ${FILL_HOVER}; }
${selector}:active { opacity: 0.7; }
${selector}:focus-visible { outline: 2px solid ${FOCUS}; outline-offset: 2px; }
${selector}[aria-pressed="true"] { background: ${FILL_HOVER}; }
${selector} svg { width: 16px; height: 16px; flex: none; }
@media (prefers-reduced-motion: reduce) { ${selector} { transition: none; } }`;
}

/** One-line notes placed in Instagram's content: a soft rounded banner, like Instagram's own notices. */
export function noteStyles(selector: string): string {
  return `
${selector} {
  box-sizing: border-box; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px;
  margin: 8px 16px; padding: 12px 12px 12px 16px; border-radius: 12px; background: ${SOFT};
  font: 400 14px/1.4 ${FONT}; color: inherit;
}
${selector} p, ${selector} > span { margin: 0; flex: 1 1 220px; min-width: 0; overflow-wrap: anywhere; }
${pillStyles(`${selector} button`)}`;
}

/** The bar at the top of a conversation that holds InstaHost's chat buttons, side by side. */
export const CHAT_BAR = 'chat-bar';
const CHAT_BAR_SELECTOR = `[data-instahost-control="${CHAT_BAR}"]`;

export const CHAT_BAR_STYLES = `
${CHAT_BAR_SELECTOR} {
  box-sizing: border-box; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 0 8px;
  font: 400 14px/1 ${FONT}; color: inherit;
}`;

/** The chat bar inside `main`, made on first use. Both features share it; neither owns it. */
export function chatBar(doc: Document, main: Element): HTMLElement {
  const existing = Array.from(main.children).find((child) => child.matches(CHAT_BAR_SELECTOR)) as HTMLElement | undefined;
  if (existing) return existing;
  const bar = doc.createElement('div');
  bar.setAttribute('data-instahost', '');
  bar.setAttribute('data-instahost-control', CHAT_BAR);
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', 'InstaHost chat tools');
  main.prepend(bar);
  return bar;
}

/** Remove chat bars left empty (after a feature removed its button). */
export function tidyChatBars(doc: Document): void {
  for (const bar of Array.from(doc.querySelectorAll(CHAT_BAR_SELECTOR))) {
    if (!bar.querySelector('button, [role="button"]')) bar.remove();
  }
}
