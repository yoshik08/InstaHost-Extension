/**
 * Content-script side of the download manager for one-off jobs (a story, a
 * profile picture): start a job and hear how it ended. The Downloads feature
 * tracks per-file progress itself.
 */
import { browser } from 'wxt/browser';
import type { Scope } from '../scope';
import { DOWNLOAD_CANCEL, DOWNLOAD_START, isDownloadUpdate, type DownloadFileRequest, type DownloadUpdate } from './protocol';

export type JobEnd = Pick<DownloadUpdate, 'state' | 'done' | 'total' | 'error'> | { state: 'unavailable'; done: 0; total: number; error?: undefined };

export class DownloadClient {
  readonly #pending = new Map<string, (end: JobEnd) => void>();

  constructor(scope: Scope) {
    const listener = (message: unknown) => {
      if (!isDownloadUpdate(message) || message.state === 'active') return undefined;
      const done = this.#pending.get(message.jobId);
      if (!done) return undefined;
      this.#pending.delete(message.jobId);
      done({ state: message.state, done: message.done, total: message.total, error: message.error });
      return undefined;
    };
    browser.runtime.onMessage.addListener(listener);
    scope.add(() => {
      browser.runtime.onMessage.removeListener(listener);
      this.#pending.clear();
    });
  }

  /** Start a job; `onEnd` runs once when it completes, fails or is cancelled. Returns its id. */
  start(prefix: string, files: DownloadFileRequest[], onEnd: (end: JobEnd) => void): string {
    const jobId = `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    this.#pending.set(jobId, onEnd);
    browser.runtime.sendMessage({ type: DOWNLOAD_START, jobId, files }).catch(() => {
      if (!this.#pending.delete(jobId)) return;
      onEnd({ state: 'unavailable', done: 0, total: files.length });
    });
    return jobId;
  }

  cancel(jobId: string): void {
    void browser.runtime.sendMessage({ type: DOWNLOAD_CANCEL, jobId }).catch(() => undefined);
  }
}
