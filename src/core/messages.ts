/**
 * Messages between extension pages and the content script. Only the popup
 * sends them, to the Instagram tab it is opened over.
 */
export const ACCOUNT_REQUEST = 'instahost:account';

export interface AccountRequest {
  type: typeof ACCOUNT_REQUEST;
}

export interface AccountResponse {
  /** Lower-case username shown by the tab, or null when it cannot tell. */
  account: string | null;
}

export function isAccountRequest(message: unknown): message is AccountRequest {
  return typeof message === 'object' && message !== null && (message as { type?: unknown }).type === ACCOUNT_REQUEST;
}

export function isAccountResponse(message: unknown): message is AccountResponse {
  if (typeof message !== 'object' || message === null) return false;
  const account = (message as { account?: unknown }).account;
  return account === null || typeof account === 'string';
}
