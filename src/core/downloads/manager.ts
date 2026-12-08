/**
 * Background download manager. Saves a job's files with the browser's
 * downloads API, at most MAX_PARALLEL at once across all tabs, retries
 * network failures with backoff, and reports each job's progress to the tab
 * that asked. Job state is saved after every change (session storage in the
 * background), so a service worker that is stopped mid-download picks its
 * jobs up again from the browser's download events.
 *
 * No network access of its own: the browser fetches the files.
 */
import type { DownloadFileRequest, DownloadUpdate, JobError, JobState } from './protocol';
import { DOWNLOAD_UPDATE } from './protocol';

export const MAX_PARALLEL = 3;
export const MAX_ATTEMPTS = 3;
export const RETRY_BASE_MS = 1000;

/** The part of browser.downloads the manager uses. */
export interface DownloadsApi {
  download(options: { url: string; filename: string; conflictAction: 'uniquify'; saveAs: false }): Promise<number>;
  cancel(id: number): Promise<void>;
}

/** A downloads.onChanged delta, reduced to what is used. */
export interface DownloadDelta {
  id: number;
  state?: { current?: string };
  error?: { current?: string };
}

type FileStatus = 'queued' | 'waiting' | 'active' | 'complete' | 'failed';

interface FileState extends DownloadFileRequest {
  status: FileStatus;
  attempts: number;
  downloadId?: number;
  error?: JobError;
}

interface Job {
  id: string;
  tabId: number;
  cancelled: boolean;
  files: FileState[];
}

export interface ManagerSnapshot {
  jobs: Job[];
}

export interface ManagerOptions {
  api: DownloadsApi;
  notify(tabId: number, update: DownloadUpdate): void;
  save?(snapshot: ManagerSnapshot): void | Promise<void>;
  setTimer?(callback: () => void, ms: number): unknown;
}

const RETRYABLE = new Set(['NETWORK_FAILED', 'NETWORK_TIMEOUT', 'NETWORK_DISCONNECTED', 'NETWORK_SERVER_DOWN', 'SERVER_FAILED', 'CRASH']);

/** Map a browser interrupt reason to what the user is told. */
export function classifyError(reason: string | undefined): { retry: boolean; error: JobError } {
  if (!reason) return { retry: true, error: 'network' };
  if (reason === 'USER_CANCELED') return { retry: false, error: 'cancelled' };
  if (RETRYABLE.has(reason)) return { retry: true, error: 'network' };
  if (reason.startsWith('SERVER_')) return { retry: false, error: 'expired' };
  if (reason.startsWith('FILE_')) return { retry: false, error: 'disk' };
  if (reason.startsWith('NETWORK_')) return { retry: true, error: 'network' };
  return { retry: false, error: 'refused' };
}

export class DownloadManager {
  readonly #api: DownloadsApi;
  readonly #notify: ManagerOptions['notify'];
  readonly #save: ManagerOptions['save'];
  readonly #setTimer: (callback: () => void, ms: number) => unknown;
  readonly #jobs = new Map<string, Job>();
  readonly #byDownload = new Map<number, { job: Job; file: FileState }>();

  constructor(options: ManagerOptions) {
    this.#api = options.api;
    this.#notify = options.notify;
    this.#save = options.save;
    this.#setTimer = options.setTimer ?? ((callback, ms) => setTimeout(callback, ms));
  }

  /** Pick saved jobs up again after the background restarted. */
  restore(snapshot: ManagerSnapshot | undefined | null): void {
    for (const job of snapshot?.jobs ?? []) {
      if (this.#jobs.has(job.id)) continue;
      this.#jobs.set(job.id, job);
      for (const file of job.files) {
        if (file.status === 'active' && file.downloadId !== undefined) this.#byDownload.set(file.downloadId, { job, file });
        // A retry timer did not survive the restart: queue it again.
        if (file.status === 'waiting') file.status = 'queued';
      }
    }
    this.#pump();
  }

  get activeCount(): number {
    let count = 0;
    for (const job of this.#jobs.values()) count += job.files.filter((f) => f.status === 'active').length;
    return count;
  }

  start(jobId: string, tabId: number, files: readonly DownloadFileRequest[]): void {
    if (this.#jobs.has(jobId)) return;
    const job: Job = {
      id: jobId,
      tabId,
      cancelled: false,
      files: files.map((f) => ({ url: f.url, filename: f.filename, status: 'queued', attempts: 0 })),
    };
    this.#jobs.set(jobId, job);
    this.#report(job);
    this.#pump();
  }

  cancel(jobId: string): void {
    const job = this.#jobs.get(jobId);
    if (!job || job.cancelled) return;
    job.cancelled = true;
    for (const file of job.files) {
      if (file.status === 'active' && file.downloadId !== undefined) void this.#api.cancel(file.downloadId).catch(() => undefined);
      if (file.status !== 'complete') {
        file.status = 'failed';
        file.error = 'cancelled';
      }
    }
    this.#report(job);
    this.#pump();
  }

  /** Feed browser.downloads.onChanged here. */
  onChanged(delta: DownloadDelta): void {
    const entry = this.#byDownload.get(delta.id);
    if (!entry) return;
    const { job, file } = entry;
    const state = delta.state?.current;
    if (job.cancelled) {
      // cancel() already reported the job; only forget the download.
      if (state === 'complete' || state === 'interrupted') this.#byDownload.delete(delta.id);
      return;
    }
    if (state === 'complete') {
      this.#byDownload.delete(delta.id);
      file.status = 'complete';
    } else if (state === 'interrupted') {
      this.#byDownload.delete(delta.id);
      this.#failOrRetry(job, file, delta.error?.current);
      // Cancelled from the browser's download list: cancel() already reported.
      if (job.cancelled) return;
    } else {
      return;
    }
    this.#report(job);
    this.#pump();
  }

  #failOrRetry(job: Job, file: FileState, reason: string | undefined): void {
    const { retry, error } = classifyError(reason);
    if (error === 'cancelled') {
      // Cancelled in the browser's own download list: the whole job stops.
      file.status = 'failed';
      file.error = 'cancelled';
      this.cancel(job.id);
      return;
    }
    if (retry && file.attempts < MAX_ATTEMPTS) {
      file.status = 'waiting';
      this.#setTimer(() => {
        if (job.cancelled || file.status !== 'waiting') return;
        file.status = 'queued';
        this.#pump();
      }, RETRY_BASE_MS * 2 ** (file.attempts - 1));
      return;
    }
    file.status = 'failed';
    file.error = error;
  }

  #pump(): void {
    for (const job of this.#jobs.values()) {
      if (job.cancelled) continue;
      for (const file of job.files) {
        if (this.activeCount >= MAX_PARALLEL) return;
        if (file.status === 'queued') this.#begin(job, file);
      }
    }
  }

  #begin(job: Job, file: FileState): void {
    file.status = 'active';
    file.attempts++;
    file.downloadId = undefined;
    this.#api
      .download({ url: file.url, filename: file.filename, conflictAction: 'uniquify', saveAs: false })
      .then(
        (id) => {
          if (job.cancelled) {
            void this.#api.cancel(id).catch(() => undefined);
            return;
          }
          file.downloadId = id;
          this.#byDownload.set(id, { job, file });
          void this.#persist();
        },
        () => {
          file.status = 'failed';
          file.error = 'refused';
          this.#report(job);
          this.#pump();
        },
      );
    void this.#persist();
  }

  #report(job: Job): void {
    const total = job.files.length;
    const done = job.files.filter((f) => f.status === 'complete').length;
    const failedFiles = job.files.filter((f) => f.status === 'failed');
    const settled = done + failedFiles.length === total;
    let state: JobState = 'active';
    if (job.cancelled) state = 'cancelled';
    else if (settled) state = failedFiles.length === 0 ? 'complete' : 'failed';
    const update: DownloadUpdate = { type: DOWNLOAD_UPDATE, jobId: job.id, state, total, done, failed: failedFiles.length };
    const error = failedFiles.find((f) => f.error)?.error;
    if (error && state !== 'active') update.error = error;
    if (state !== 'active') this.#jobs.delete(job.id);
    this.#notify(job.tabId, update);
    void this.#persist();
  }

  async #persist(): Promise<void> {
    await this.#save?.({ jobs: Array.from(this.#jobs.values()) });
  }
}
