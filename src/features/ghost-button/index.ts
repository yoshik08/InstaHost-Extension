/**
 * Ghost button on Instagram (FEATURES.md: privacy.ghost-button).
 *
 * A fixed-size split button above Instagram's More control: the main
 * part turns ghost mode on or off, the chevron opens a panel with ghost
 * mode's three options and, beside each, what it held back on this tab.
 * OLED dark is not here: it is always on, Full OLED (user direction).
 *
 * - Lives in a shadow root on <html>, outside Instagram's React tree, so
 *   Instagram's CSS cannot restyle it and re-renders cannot remove it.
 * - Placement comes from placeDock(); it is re-measured on resize, on
 *   navigation, when the navigation bar changes size, and after DOM changes
 *   until the navigation bar has been found. Never on a timer.
 * - Renders in place from ctx.onState(), so pressing it never rebuilds it.
 * - Events stop at the host: Instagram's own listeners never see them.
 */
import type { FeatureContext, FeatureModule } from '../../core/feature';
import { isSettingActive } from '../../core/settings/resolve';
import { setSetting } from '../../core/settings/store';
import type { ExtensionState } from '../../core/settings/types';
import type { GhostCategory } from '../../instagram/signals';
import { createIcon } from '../../ui/icons';
import { GHOST_BUTTON, GHOST_MODE, SETTINGS_BY_ID } from '../catalog';
import { ghostStatus } from '../ghost-mode';
import { BLOCKED_EVENT } from '../ghost-mode/protocol';
import { dockCovered, measureDock } from './measure';
import { findNavigation } from '../../instagram/account';
import { DOCK_HEIGHT, DOCK_WIDTH, placeDock, type DockPlacement } from './placement';

/** Instagram's side panels slide in over about 300 ms. */
const COVER_SETTLE_MS = 400;
import { GHOST_BUTTON_STYLES } from './styles';

export const HOST_NAME = 'ghost-button';
/** Quiet time after the navigation bar's last size change before the button is placed again. */
export const NAV_RESIZE_SETTLE_MS = 150;

/** `status`: the phrase in the status line; `private`: not a signal to others, so never listed as "still shows". */
const SIGNALS: ReadonlyArray<{ category: GhostCategory; setting: string; label: string; one: string; many: string; status?: string; private?: boolean }> = [
  { category: 'storySeen', setting: GHOST_MODE.storySeen, label: 'Story views', one: 'story view', many: 'story views' },
  { category: 'dmRead', setting: GHOST_MODE.dmRead, label: 'Read receipts', one: 'read receipt', many: 'read receipts' },
  { category: 'typing', setting: GHOST_MODE.typing, label: 'Typing', one: 'typing signal', many: 'typing signals' },
  { category: 'recentSearch', setting: GHOST_MODE.recentSearch, label: 'Recent searches', one: 'recent search', many: 'recent searches', status: 'saving recent searches', private: true },
];

export const TEXT = {
  button: 'Ghost mode',
  options: 'Ghost mode options',
  unverified: 'Not yet verified on Instagram. Check with a second account before relying on it.',
  reload: 'Reload this tab to use ghost mode here.',
  off: 'Off. Instagram sends your story views, read receipts and typing as usual.',
  saveFailed: "Couldn't save that change.",
} as const;

/** "Holding back story views and read receipts. Typing still shows." */
export function statusLine(ghostOn: boolean, held: Readonly<Record<GhostCategory, boolean>>): string {
  if (!ghostOn) return TEXT.off;
  const hidden = SIGNALS.filter((s) => held[s.category]).map((s) => s.status ?? s.label.toLowerCase());
  const shown = SIGNALS.filter((s) => !held[s.category] && !s.private).map((s) => s.label.toLowerCase());
  const list = (items: string[]) =>
    items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
  if (hidden.length === 0) return 'On, but every signal is allowed. Turn one on below.';
  const first = `Holding back ${list(hidden)}.`;
  if (shown.length === 0) return first;
  const rest = list(shown);
  return `${first} ${rest.charAt(0).toUpperCase()}${rest.slice(1)} still ${shown.length === 1 ? 'shows' : 'show'}.`;
}

interface Refs {
  host: HTMLElement;
  ghost: HTMLButtonElement;
  count: HTMLElement;
  more: HTMLButtonElement;
  panel: HTMLElement;
  master: HTMLButtonElement;
  proof: HTMLElement;
  total: HTMLElement;
  status: HTMLElement;
  rows: Map<GhostCategory, { row: HTMLElement; toggle: HTMLButtonElement; held: HTMLElement }>;
  notice: HTMLElement;
  description: HTMLElement;
}

function el<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  className?: string,
  attrs: Record<string, string> = {},
): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  return node;
}

function switchButton(doc: Document, labelId: string, setting: string): HTMLButtonElement {
  const toggle = el(doc, 'button', 'switch', {
    type: 'button',
    role: 'switch',
    'aria-checked': 'false',
    'aria-labelledby': labelId,
    'data-setting': setting,
  });
  toggle.append(el(doc, 'span', 'thumb', { 'aria-hidden': 'true' }));
  return toggle;
}

function build(doc: Document): Refs {
  const host = el(doc, 'div', '', { 'data-instahost': HOST_NAME });
  const root = host.attachShadow({ mode: 'open' });
  const style = el(doc, 'style');
  style.textContent = GHOST_BUTTON_STYLES;

  const description = el(doc, 'p', 'sr-only', { id: 'ghost-desc' });
  const dock = el(doc, 'div', 'dock');
  const ghost = el(doc, 'button', 'ghost', {
    type: 'button',
    'aria-pressed': 'false',
    'aria-label': TEXT.button,
    'aria-describedby': 'ghost-desc',
    title: TEXT.button,
  });
  const count = el(doc, 'span', 'count', { 'aria-hidden': 'true' });
  ghost.append(createIcon(doc, 'ghost', 20), count);
  const more = el(doc, 'button', 'more', {
    type: 'button',
    'aria-expanded': 'false',
    'aria-controls': 'ghost-panel',
    'aria-label': TEXT.options,
    title: TEXT.options,
  });
  more.append(createIcon(doc, 'chevronUp', 18));
  dock.append(ghost, el(doc, 'span', 'divider', { 'aria-hidden': 'true' }), more);

  const panel = el(doc, 'section', 'panel', { id: 'ghost-panel', 'aria-labelledby': 'ghost-title', hidden: '' });
  const head = el(doc, 'div', 'head');
  const title = el(doc, 'h2', '', { id: 'ghost-title' });
  title.textContent = TEXT.button;
  const master = switchButton(doc, 'ghost-title', GHOST_MODE.enabled);
  head.append(title, master);
  const proof = el(doc, 'p', 'proof', { hidden: '' });
  const total = el(doc, 'span', 'total');
  const totalLabel = el(doc, 'span', 'total-label');
  totalLabel.textContent = 'held back on this tab';
  proof.append(total, totalLabel);
  const status = el(doc, 'p', 'status', { role: 'status' });

  const list = el(doc, 'ul', 'signals', { 'aria-label': 'Signals' });
  const rows = new Map<GhostCategory, { row: HTMLElement; toggle: HTMLButtonElement; held: HTMLElement }>();
  for (const signal of SIGNALS) {
    const row = el(doc, 'li', 'signal', { 'data-signal': signal.category });
    const labelId = `label-${signal.category}`;
    const name = el(doc, 'span', 'name', { id: labelId });
    name.textContent = signal.label;
    const held = el(doc, 'span', 'held', { 'aria-hidden': 'true' });
    const toggle = switchButton(doc, labelId, signal.setting);
    row.append(name, held, toggle);
    list.append(row);
    rows.set(signal.category, { row, toggle, held });
  }

  const notice = el(doc, 'p', 'notice');
  notice.textContent = TEXT.unverified;
  panel.append(head, proof, status, list, notice);
  root.append(style, description, dock, panel);
  return { host, ghost, count, more, panel, master, proof, total, status, rows, notice, description };
}

function startGhostButton(ctx: FeatureContext): void {
  const { doc, win, scope } = ctx;
  const refs = build(doc);
  doc.documentElement.append(refs.host);
  scope.own(refs.host);

  let state: ExtensionState = ctx.state();
  const active = (id: string) => isSettingActive(id, state.values, SETTINGS_BY_ID);
  const save = (id: string, value: boolean) => {
    setSetting(state.profileId, id, value).catch(() => {
      refs.status.textContent = TEXT.saveFailed;
      render();
    });
  };

  const render = () => {
    const ghostOn = active(GHOST_MODE.enabled);
    const status = ghostStatus(doc);
    const heldTotal = SIGNALS.reduce((sum, s) => sum + (status.config?.[s.category] ? status.held[s.category] : 0), 0);
    refs.host.toggleAttribute('data-on', ghostOn);
    refs.host.toggleAttribute('data-no-shim', !status.shim);
    refs.ghost.setAttribute('aria-pressed', String(ghostOn));
    refs.count.textContent = ghostOn && heldTotal > 0 ? (heldTotal > 99 ? '99+' : String(heldTotal)) : '';
    refs.master.setAttribute('aria-checked', String(ghostOn));
    refs.proof.hidden = !ghostOn || !status.shim;
    refs.total.textContent = String(heldTotal);

    const options: Record<GhostCategory, boolean> = { storySeen: false, dmRead: false, typing: false, recentSearch: false };
    for (const signal of SIGNALS) {
      const on = state.values[signal.setting] === true;
      options[signal.category] = on;
      const row = refs.rows.get(signal.category)!;
      row.toggle.setAttribute('aria-checked', String(on));
      row.toggle.toggleAttribute('disabled', !ghostOn);
      const held = status.config?.[signal.category] ? status.held[signal.category] : 0;
      row.held.textContent = ghostOn && on ? String(held) : '';
      row.row.toggleAttribute('data-held', ghostOn && on);
    }

    const line = status.shim ? statusLine(ghostOn, options) : TEXT.reload;
    if (refs.status.textContent !== line) refs.status.textContent = line;
    const parts = SIGNALS.filter((s) => status.config?.[s.category]).map((s) => {
      const n = status.held[s.category];
      return `${n} ${n === 1 ? s.one : s.many}`;
    });
    refs.description.textContent = !status.shim
      ? TEXT.reload
      : ghostOn
        ? `On. Held back on this tab: ${parts.length > 0 ? parts.join(', ') : 'nothing yet'}.`
        : 'Off.';
  };

  /* Placement */
  let placement: DockPlacement | null = null;
  let pin: { viewport: string; path: string; placement: DockPlacement } | null = null;
  let columnRight = 0;
  let anchor: Element | null = null;
  let sidebar: Element | null = null;
  let observed: Element[] = [];
  /** Hidden while Instagram draws a panel over its spot in the sidebar, as Instagram's own icons are. */
  const checkCovered = () => {
    if (scope.disposed || !placement || !refs.panel.hidden) {
      refs.host.removeAttribute('data-covered');
      return;
    }
    const x = placement.left + DOCK_WIDTH / 2;
    const y = win.innerHeight - placement.bottom - DOCK_HEIGHT / 2;
    // Live (2026-12-10): opening Search or Notifications removes the icon rail and draws the panel
    // where it was, so a sidebar dock with no navigation left has nothing to sit in.
    const railGone = placement.layout === 'sidebar' && !findNavigation(doc);
    refs.host.toggleAttribute('data-covered', railGone || dockCovered(doc, refs.host, sidebar, x, y));
  };
  // Instagram opens and closes those panels on a click or a key; look once after its slide settles.
  let coverTimer: ReturnType<typeof setTimeout> | undefined;
  const scheduleCoverCheck = () => {
    scope.clearTimeout(coverTimer);
    coverTimer = scope.timeout(checkCovered, COVER_SETTLE_MS);
  };
  scope.listen(doc, 'click', scheduleCoverCheck, { capture: true, passive: true });
  scope.listen(doc, 'keyup', scheduleCoverCheck, { capture: true, passive: true });
  const place = () => {
    if (scope.disposed) return;
    const measured = measureDock(doc, win);
    const viewport = `${measured.viewport.width}x${measured.viewport.height}`;
    const path = win.location.pathname;
    const pinned = pin?.viewport === viewport && pin.path === path ? pin.placement : undefined;
    const next = placeDock(measured, pinned);
    // Instagram can replace the native row while opening or closing the rail.
    // Keep the previous slot on this page until the replacement is measurable.
    if (measured.more) pin = { viewport, path, placement: next };
    else if (next !== pinned) pin = null;
    const { host } = refs;
    if (next.left !== placement?.left) host.style.setProperty('--dock-left', `${next.left}px`);
    if (next.bottom !== placement?.bottom) host.style.setProperty('--dock-bottom', `${next.bottom}px`);
    if (next.layout !== placement?.layout) host.setAttribute('data-layout', next.layout);
    placement = next;
    columnRight = measured.column?.right ?? 0;
    anchor = measured.anchor;
    sidebar = measured.columnElement;
    checkCovered();
    for (const element of observed) if (!measured.observed.includes(element)) resizeObserver?.unobserve(element);
    for (const element of measured.observed) if (!observed.includes(element)) resizeObserver?.observe(element);
    observed = measured.observed;
  };
  const placePanel = () => {
    if (!placement) return;
    const { host } = refs;
    const edge = Math.max(placement.left + DOCK_WIDTH, columnRight);
    const width = Math.min(340, win.innerWidth - 24);
    const beside = placement.layout === 'sidebar' && edge + 12 + width <= win.innerWidth - 12;
    const left = beside ? edge + 12 : Math.max(12, Math.min(placement.left, win.innerWidth - width - 12));
    const bottom = beside ? placement.bottom : Math.min(placement.bottom + DOCK_HEIGHT + 8, win.innerHeight / 2);
    host.style.setProperty('--panel-left', `${Math.round(left)}px`);
    host.style.setProperty('--panel-bottom', `${Math.round(bottom)}px`);
  };
  let frame = 0;
  const schedulePlace = () => {
    if (frame) return;
    frame = win.requestAnimationFrame(() => {
      frame = 0;
      place();
    });
  };
  scope.add(() => {
    if (frame) win.cancelAnimationFrame(frame);
  });
  // Width transitions in the rail must never feed back into the size or hover area of the dock.
  // Recheck once after layout settles. Opening the panel fixes its position until viewport resize.
  let settleTimer: ReturnType<typeof setTimeout> | undefined;
  const onNavResize = () => {
    scope.clearTimeout(settleTimer);
    settleTimer = scope.timeout(schedulePlace, NAV_RESIZE_SETTLE_MS);
  };
  const NavObserver = (win as Window & typeof globalThis).ResizeObserver;
  const resizeObserver = NavObserver ? new NavObserver(onNavResize) : null;
  scope.add(() => resizeObserver?.disconnect());
  scope.listen(win, 'resize', () => {
    place();
    if (!refs.panel.hidden) placePanel();
  }, { passive: true });
  scope.add(ctx.nav.subscribe(schedulePlace));
  // Until the navigation bar is found, look again after Instagram renders more of the page.
  scope.add(
    ctx.dom.subscribe((roots) => {
      if (!anchor || observed.some((element) => !element.isConnected || roots.some((root) => element.contains(root)))) schedulePlace();
    }),
  );

  /* Panel */
  const setOpen = (open: boolean, focus: 'panel' | 'more' | null = null) => {
    if (open) {
      place();
      placePanel();
    }
    refs.panel.hidden = !open;
    refs.more.setAttribute('aria-expanded', String(open));
    refs.host.toggleAttribute('data-open', open);
    if (open && focus === 'panel') refs.master.focus();
    if (!open && focus === 'more') refs.more.focus();
  };

  /* Events: handled inside the shadow root, stopped at the host. */
  const root = refs.host.shadowRoot!;
  // Opening the panel moves focus into it only from the keyboard; a mouse user keeps their place.
  let pointerOnMore = false;
  scope.listen(root, 'pointerdown', (event) => {
    pointerOnMore = (event.target as Element).closest('.more') !== null;
  });
  scope.listen(root, 'click', (event) => {
    const target = event.target as Element;
    const button = target.closest('button');
    if (!button || button.hasAttribute('disabled')) return;
    if (button === refs.ghost) {
      save(GHOST_MODE.enabled, !active(GHOST_MODE.enabled));
      // Optimistic: storage confirms through onState.
      refs.ghost.setAttribute('aria-pressed', String(refs.ghost.getAttribute('aria-pressed') !== 'true'));
    } else if (button === refs.more) {
      setOpen(refs.panel.hidden, refs.panel.hidden && !pointerOnMore ? 'panel' : null);
      pointerOnMore = false;
    } else if (button.getAttribute('role') === 'switch') {
      const next = button.getAttribute('aria-checked') !== 'true';
      button.setAttribute('aria-checked', String(next));
      save(button.getAttribute('data-setting')!, next);
    }
  });
  scope.listen(root, 'keydown', (event) => {
    if ((event as KeyboardEvent).key === 'Escape' && !refs.panel.hidden) {
      event.preventDefault();
      setOpen(false, 'more');
    }
  });
  for (const type of ['click', 'keydown', 'keyup', 'keypress', 'pointerdown', 'mousedown', 'mouseup', 'focusin']) {
    scope.listen(refs.host, type, (event) => event.stopPropagation());
  }
  // A click anywhere else on Instagram closes the panel.
  scope.listen(
    doc,
    'pointerdown',
    (event) => {
      if (!refs.panel.hidden && !event.composedPath().includes(refs.host)) setOpen(false);
    },
    { capture: true },
  );

  /* Live state and counts */
  ctx.onState((next) => {
    state = next;
    render();
  });
  scope.listen(doc, BLOCKED_EVENT, () => {
    // The ghost mode feature counts first; read after every listener has run.
    queueMicrotask(() => {
      if (!scope.disposed) render();
    });
  });

  render();
  place();
}

export const ghostButtonModule: FeatureModule = {
  id: GHOST_BUTTON.id,
  start: startGhostButton,
};
