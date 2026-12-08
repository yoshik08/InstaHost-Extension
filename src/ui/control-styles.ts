/**
 * Styles for controls injected into instagram.com. Injected as one <style>
 * per running feature and removed when it stops. Values mirror tokens.css;
 * colors inherit Instagram's icon color through currentColor.
 */
export const INJECTED_CONTROL_STYLES = `
.ih-control {
  all: unset;
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-width: 40px;
  height: 40px;
  padding: 8px;
  border-radius: 10px;
  color: inherit;
  cursor: pointer;
  font: 600 13px/1 system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
  transition: opacity 140ms cubic-bezier(0.16, 1, 0.3, 1);
}
.ih-control[data-rail='column'] { display: flex; height: 60px; margin: 0 auto; }
/* Reels side rail: every slot, native or ours, is the same height so the icons sit evenly. */
[data-ih-rail] > * { box-sizing: border-box; height: 60px; display: flex; flex-direction: column; align-items: center; justify-content: center; }
/* A slot whose only icon is hidden (Repost trimmed) is removed instead of leaving a gap. */
[data-ih-rail] > div:has([data-instahost-trim]):not(:has(svg:not([data-instahost-trim] svg))) { display: none !important; }
.ih-control:hover { opacity: 0.6; }
.ih-control:focus-visible { outline: 2px solid #b3afff; outline-offset: 2px; }
.ih-control svg { display: none; width: 24px; height: 24px; flex: none; }
.ih-control[data-state='idle'] svg[data-icon='link'],
.ih-control[data-state='copied'] svg[data-icon='check'],
.ih-control[data-state='error'] svg[data-icon='error'] { display: block; }
.ih-control-bar { display: flex; justify-content: flex-end; padding: 4px 8px; }
.ih-sr-only {
  position: absolute !important;
  width: 1px; height: 1px; margin: -1px; padding: 0; border: 0;
  overflow: hidden; clip: rect(0 0 0 0); clip-path: inset(50%); white-space: nowrap;
}
@media (prefers-reduced-motion: reduce) { .ih-control { transition: none; } }
`;
