/**
 * Messages between extension pages and the content script. Only the popup
 * sends them, to the Instagram tab it is opened over.
 */
export const STATUS_REQUEST = 'instahost:status';

export interface StatusRequest {
  type: typeof STATUS_REQUEST;
}

export type GhostSignal = 'storySeen' | 'dmRead' | 'typing';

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
