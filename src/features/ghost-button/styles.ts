/**
 * Styles of the ghost button and its panel, inside their shadow root.
 * Direction: part of Instagram (DESIGN.md). The button sits in Instagram's
 * sidebar as one of its entries; the panel is drawn like Instagram's own
 * menus in dark mode (#262626, 16px corners, soft shadow); Instagram's blue
 * marks "on"; switches have iOS proportions. Every switch stands beside its
 * proof: the number of signals it held back on this tab. Instagram's font.
 */
import { DOCK_HEIGHT, DOCK_WIDTH } from './placement';

export const GHOST_BUTTON_STYLES = /* css */ `
:host {
  all: initial;
  position: fixed;
  left: var(--dock-left, 16px);
  bottom: var(--dock-bottom, 16px);
  z-index: 2147483000;
  pointer-events: none;
  --black: #000;
  --hairline: #363636;
  --hairline-strong: #4a4a4a;
  --hover: #1f1f1f;
  --ink: #f5f5f5;
  --muted: #a8a8a8;
  --accent: #0095f6;
  --accent-line: rgba(0, 149, 246, 0.6);
  --elevated: #262626;
  --elevated-line: #363636;
  --focus: #4cb5f9;
  --ease: cubic-bezier(0.16, 1, 0.3, 1);
  font: 400 14px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  color: var(--ink);
  -webkit-font-smoothing: antialiased;
}
/* Instagram's Search or Notifications panel is over the sidebar: step aside like its own icons. */
:host([data-covered]) .dock { visibility: hidden; }
*, *::before, *::after { box-sizing: border-box; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
button { font: inherit; color: inherit; margin: 0; cursor: pointer; -webkit-tap-highlight-color: transparent; }
button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
button[disabled] { cursor: not-allowed; }
svg { flex: none; }

/* An icon-sized split control with independent 24px targets. */
.dock {
  display: grid;
  grid-template-rows: 1fr 1px 24px;
  width: ${DOCK_WIDTH}px;
  height: ${DOCK_HEIGHT}px;
  border-radius: 12px;
  background: transparent;
  transition: background 140ms var(--ease);
  pointer-events: auto;
}
.ghost {
  position: relative;
  display: grid;
  place-items: center;
  padding: 0;
  border: 0;
  border-radius: 12px 12px 0 0;
  background: transparent;
  transition: background 140ms var(--ease);
}
.ghost:hover, .more:hover { background: var(--hover); }
.ghost svg { transition: color 140ms var(--ease); }
/* The proof: what ghost mode held back on this tab. */
.count {
  position: absolute;
  top: 1px;
  right: 1px;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 8px;
  background: #0074e0;
  color: #ffffff;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  font-size: 10px;
  line-height: 16px;
  text-align: center;
}
.count:empty { display: none; }
.more {
  display: grid;
  place-items: center;
  padding: 0;
  border: 0;
  border-radius: 0 0 12px 12px;
  background: transparent;
  color: var(--muted);
}
/* The split between toggle and chevron: an inset rule that never touches the capsule's edge. */
.divider { margin: 0 12px; background: rgba(255, 255, 255, 0.08); }
.more:hover { color: var(--ink); }
.more svg { transition: transform 200ms var(--ease); }
:host([data-open]) .more svg { transform: rotate(180deg); }

/* Ghost on: the icon turns Instagram blue, like an active entry in Instagram's sidebar; no box. */
:host([data-on]) .ghost svg { color: var(--accent); }
:host([data-no-shim]) .count::before { content: "!"; color: #f2c88f; }

/* The panel: drawn like Instagram's own "More" menu in dark mode. */
.panel {
  position: fixed;
  left: var(--panel-left, 16px);
  bottom: var(--panel-bottom, 72px);
  width: min(340px, calc(100vw - 24px));
  max-height: calc(100vh - var(--panel-bottom, 72px) - 16px);
  overflow: auto;
  padding: 20px;
  border-radius: 16px;
  background: var(--elevated);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.25), 0 16px 40px rgba(0, 0, 0, 0.45);
  animation: rise 180ms var(--ease);
  scrollbar-color: var(--hairline-strong) transparent;
  pointer-events: auto;
}
.panel[hidden] { display: none; }
@keyframes rise { from { opacity: 0; transform: translateY(6px); } }
.head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
h2 { margin: 0; font-size: 20px; font-weight: 700; letter-spacing: -0.01em; }
/* The proof: what ghost mode held back on this tab, at the size of a number that matters. */
.proof { display: flex; align-items: baseline; gap: 10px; margin: 14px 0 2px; }
.proof[hidden] { display: none; }
.total { font-size: 40px; font-weight: 600; line-height: 1; letter-spacing: -0.03em; font-variant-numeric: tabular-nums; }
.total-label { color: var(--muted); font-size: 14px; }
.status { margin: 8px 0 16px; color: var(--muted); font-size: 14px; text-wrap: pretty; }
.signals { list-style: none; margin: 0; padding: 0; border-radius: 12px; background: rgba(0, 0, 0, 0.28); }
.signal {
  display: grid;
  grid-template-columns: 1fr auto auto;
  align-items: center;
  gap: 14px;
  min-height: 52px;
  padding: 0 14px;
}
.signal + .signal { border-top: 1px solid var(--elevated-line); }
.held { font-variant-numeric: tabular-nums; font-weight: 600; font-size: 15px; min-width: 3ch; text-align: right; color: var(--muted); }
.signal[data-held] .held { color: var(--ink); }
.signal[data-held] .held::after { content: " held"; font-weight: 400; font-size: 13px; color: var(--muted); }
.notice { margin: 14px 0 0; font-size: 12px; line-height: 1.45; color: var(--muted); }

/* Switch: iOS proportions, Instagram's blue when on. */
.switch {
  position: relative;
  width: 44px;
  height: 26px;
  padding: 0;
  border: 0;
  border-radius: 13px;
  background: #4a4a4a;
  transition: background 200ms var(--ease);
}
.thumb {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.35);
  transition: transform 200ms var(--ease);
}
.switch[aria-checked="true"] { background: var(--accent); }
.switch[aria-checked="true"] .thumb { transform: translateX(18px); }
.switch[disabled] { opacity: 0.4; }

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation: none !important; transition: none !important; }
}
`;
