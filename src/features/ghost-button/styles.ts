/**
 * Styles of the ghost button and its panel, inside their shadow root.
 * Direction: one neutral scale on true black, Full OLED (DESIGN.md). Depth
 * comes from hairlines, never grey fills. Violet only marks "on", the active
 * ghost state and focus. Every switch stands beside its proof: the number of
 * signals it held back on this tab. System font, like Instagram's own
 * controls, so the button sits in the sidebar as one of them.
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
  --hairline: #2a2a2e;
  --hairline-strong: #3a3a40;
  --hover: #121214;
  --ink: #f4f4f6;
  --muted: #8d8d96;
  --accent: #8f89ff;
  --accent-line: rgba(143, 137, 255, 0.55);
  --focus: #b3afff;
  --ease: cubic-bezier(0.16, 1, 0.3, 1);
  font: 400 15px/1.35 system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  color: var(--ink);
  -webkit-font-smoothing: antialiased;
}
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
  background: var(--black);
  box-shadow: inset 0 0 0 1px var(--hairline);
  transition: box-shadow 140ms var(--ease);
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
  top: 2px;
  right: 3px;
  border-radius: 3px;
  background: var(--black);
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  font-size: 11px;
  color: var(--ink);
}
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
.divider { margin: 0 10px; background: var(--hairline); }
.more:hover { color: var(--ink); }
.more svg { transition: transform 200ms var(--ease); }
:host([data-open]) .more svg { transform: rotate(180deg); }

/* Ghost on: accent outline and icon. */
:host([data-on]) .dock { box-shadow: inset 0 0 0 1px var(--accent-line); }
:host([data-on]) .ghost svg { color: var(--accent); }
:host([data-on]) .divider { background: var(--accent-line); }
:host([data-no-shim]) .count::before { content: "!"; color: #f2c88f; }

/* The panel: black, hairlines, one list. */
.panel {
  position: fixed;
  left: var(--panel-left, 16px);
  bottom: var(--panel-bottom, 72px);
  width: min(340px, calc(100vw - 24px));
  max-height: calc(100vh - var(--panel-bottom, 72px) - 16px);
  overflow: auto;
  padding: 20px;
  border-radius: 16px;
  background: var(--black);
  box-shadow: inset 0 0 0 1px var(--hairline), 0 16px 48px rgba(0, 0, 0, 0.8);
  animation: rise 180ms var(--ease);
  scrollbar-color: var(--hairline-strong) transparent;
  pointer-events: auto;
}
.panel[hidden] { display: none; }
@keyframes rise { from { opacity: 0; transform: translateY(6px); } }
.head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
h2 { margin: 0; font-size: 22px; font-weight: 600; letter-spacing: -0.02em; }
/* The proof: what ghost mode held back on this tab, at the size of a number that matters. */
.proof { display: flex; align-items: baseline; gap: 10px; margin: 14px 0 2px; }
.proof[hidden] { display: none; }
.total { font-size: 40px; font-weight: 600; line-height: 1; letter-spacing: -0.03em; font-variant-numeric: tabular-nums; }
.total-label { color: var(--muted); font-size: 14px; }
.status { margin: 8px 0 16px; color: var(--muted); font-size: 14px; text-wrap: pretty; }
.signals { list-style: none; margin: 0; padding: 0; border-radius: 12px; box-shadow: inset 0 0 0 1px var(--hairline); }
.signal {
  display: grid;
  grid-template-columns: 1fr auto auto;
  align-items: center;
  gap: 14px;
  min-height: 52px;
  padding: 0 14px;
}
.signal + .signal { border-top: 1px solid var(--hairline); }
.held { font-variant-numeric: tabular-nums; font-weight: 600; font-size: 15px; min-width: 3ch; text-align: right; color: var(--muted); }
.signal[data-held] .held { color: var(--ink); }
.signal[data-held] .held::after { content: " held"; font-weight: 400; font-size: 13px; color: var(--muted); }
.notice { margin: 14px 0 0; font-size: 12px; line-height: 1.45; color: var(--muted); }

/* Switch: violet when on. */
.switch {
  position: relative;
  width: 40px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: 12px;
  background: var(--hairline);
  transition: background 140ms var(--ease);
}
.thumb {
  position: absolute;
  top: 3px;
  left: 3px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: var(--ink);
  transition: transform 180ms var(--ease);
}
.switch[aria-checked="true"] { background: var(--accent); }
.switch[aria-checked="true"] .thumb { transform: translateX(16px); background: var(--black); }
.switch[disabled] { opacity: 0.4; }

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation: none !important; transition: none !important; }
}
`;
