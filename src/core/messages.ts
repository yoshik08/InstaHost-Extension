/**
 * Messages between extension pages and the content script. Only the popup
 * sends them, to the Instagram tab it is opened over.
 */
export const STATUS_REQUEST = 'instahost:status';

export interface StatusRequest {
  type: typeof STATUS_REQUEST;
}

export type GhostSignal = 'storySeen' | 'dmRead' | 'typing' | 'recentSearch';

export interface TabGhostStatus {
  /** Ghost mode's page-world script is installed in the tab. */
  shim: boolean;
  /** Ghost settings in force on the tab, or null when ghost mode is not running there. */
  config: Readonly<Record<GhostSignal, boolean>> | null;
  /** Signals held back on the tab since it loaded. */
  held: Readonly<Record<GhostSignal, number>>;
}

export interface TabStatus {
  /** Lower-case username shown by the tab, or null when it cannot tell. */
  account: string | null;
  ghost: TabGhostStatus | null;
}

export function isStatusRequest(message: unknown): message is StatusRequest {
  return typeof message === 'object' && message !== null && (message as { type?: unknown }).type === STATUS_REQUEST;
}

export function isTabStatus(message: unknown): message is TabStatus {
  if (typeof message !== 'object' || message === null) return false;
  const account = (message as { account?: unknown }).account;
  return account === null || typeof account === 'string';
}

/** Sent by the content script's "InstaHost settings" menu entry; the background opens the dashboard. */
export const OPEN_DASHBOARD = 'instahost:open-dashboard';

export function isOpenDashboard(message: unknown): boolean {
  return typeof message === 'object' && message !== null && (message as { type?: unknown }).type === OPEN_DASHBOARD;
}

/** Dashboard sections a page may ask to open; anything else opens the dashboard's top. */
export const DASHBOARD_SECTIONS = ['watchlist', 'notes'] as const;
export type DashboardSection = (typeof DASHBOARD_SECTIONS)[number];

/** The allowed section an OPEN_DASHBOARD message names, or null. */
export function dashboardSection(message: unknown): DashboardSection | null {
  const section = (message as { section?: unknown } | null)?.section;
  return (DASHBOARD_SECTIONS as readonly unknown[]).includes(section) ? (section as DashboardSection) : null;
}

/** The dashboard address fragment for an OPEN_DASHBOARD message: "#notes:someone", "#watchlist", or null. */
export function dashboardHash(message: unknown): string | null {
  const section = dashboardSection(message);
  if (!section) return null;
  const user = (message as { user?: unknown } | null)?.user;
  return typeof user === 'string' && /^[a-z0-9._]{1,30}$/.test(user) ? `#${section}:${user}` : `#${section}`;
}

/** Sent by the dashboard to Instagram tabs: a content-free diagnostic report (adv.logs). */
export const DIAGNOSTICS_REQUEST = 'instahost:diagnostics';

export interface TabDiagnostics {
  /** Feature statuses, with reasons for failed or unsupported ones. */
  features: Array<{ id: string; status: string; detail?: string }>;
  /** The tab's recent diagnostic entries (src/core/diagnostics.ts): no page content, URLs or names. */
  entries: Array<{ at: number; source: string; event: string; detail?: string }>;
  /** Whether the tab has confirmed a signed-in account (not which one). */
  accountKnown: boolean;
  /** The kind of page, not its address: "home", "reels", "profile", … */
  page: string;
  /** How many elements match each selector and label InstaHost relies on (counts only; src/instagram/selector-health.ts). */
  selectors?: Array<{ name: string; count: number }>;
}

export function isDiagnosticsRequest(message: unknown): boolean {
  return typeof message === 'object' && message !== null && (message as { type?: unknown }).type === DIAGNOSTICS_REQUEST;
}

/** True for the error extension APIs throw once the extension was reloaded, updated or removed under a page. */
export function isContextInvalidated(error: unknown): boolean {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  return /extension context invalidated/i.test(message);
}
