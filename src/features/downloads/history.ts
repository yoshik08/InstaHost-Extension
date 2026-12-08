/**
 * Download history, kept per Instagram account under
 * accountDataKey(account, 'downloads') and never without a confirmed account.
 * Holds which posts were saved and when, not the files or their URLs.
 */
import { storage } from 'wxt/utils/storage';
import { accountDataKey } from '../../core/settings/store';

export interface DownloadRecord {
  shortcode: string;
  owner: string | null;
  files: number;
  /** Epoch ms when the last file was saved. */
  at: number;
}

/** Records kept per account, newest first. */
export const HISTORY_LIMIT = 300;

export function historyKey(account: string) {
  return accountDataKey(account, 'downloads');
}

export async function loadHistory(account: string): Promise<DownloadRecord[]> {
  const stored = await storage.getItem<DownloadRecord[]>(historyKey(account));
  return Array.isArray(stored) ? stored.filter((r) => r && typeof r.shortcode === 'string') : [];
}

/** Add or refresh a record, newest first, dropping the oldest past the limit. */
export function withRecord(history: readonly DownloadRecord[], record: DownloadRecord): DownloadRecord[] {
  return [record, ...history.filter((r) => r.shortcode !== record.shortcode)].slice(0, HISTORY_LIMIT);
}

export async function addRecord(account: string, record: DownloadRecord): Promise<void> {
  const history = await loadHistory(account);
  await storage.setItem(historyKey(account), withRecord(history, record));
}

export async function clearHistory(account: string): Promise<void> {
  await storage.removeItem(historyKey(account));
}
