/**
 * Messages between the content script's Downloads feature and the background
 * download manager. The content script names the files; the background saves
 * them with the browser's downloads API and reports each job's progress back
 * to the tab that asked.
 */
export const DOWNLOAD_START = 'instahost:download:start';
export const DOWNLOAD_CANCEL = 'instahost:download:cancel';
export const DOWNLOAD_UPDATE = 'instahost:download:update';
export const SAVE_TO_GALLERY = 'instahost:gallery:save';
export const GALLERY_CHANGED = 'instahost:gallery:changed';
export const MEDIA_HOST_PERMISSIONS = ['https://*.cdninstagram.com/*', 'https://*.fbcdn.net/*'] as const;

export interface DownloadFileRequest {
  url: string;
  /** Relative path under the browser's download folder, already sanitized. */
  filename: string;
}

export interface DownloadStart {
  type: typeof DOWNLOAD_START;
  jobId: string;
  files: DownloadFileRequest[];
}

export interface DownloadCancel {
  type: typeof DOWNLOAD_CANCEL;
  jobId: string;
}

export interface GallerySaveRequest {
  type: typeof SAVE_TO_GALLERY;
  account: string;
  files: DownloadFileRequest[];
  /** Name of the collection to file the media in (the author's username); created when missing. */
  collection?: string;
}

export type GallerySaveError = 'unavailable' | 'busy' | 'full' | 'size' | 'type' | 'network' | 'disk' | 'expired';

export interface GallerySaveResult {
  saved: number;
  error?: GallerySaveError;
}

export type JobState = 'active' | 'complete' | 'failed' | 'cancelled';
/** Why a job failed, in terms the content script can explain. */
export type JobError = 'expired' | 'network' | 'disk' | 'refused' | 'cancelled';

export interface DownloadUpdate {
  type: typeof DOWNLOAD_UPDATE;
  jobId: string;
  state: JobState;
  total: number;
  done: number;
  failed: number;
  error?: JobError;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

export function isDownloadStart(message: unknown): message is DownloadStart {
  if (!isObject(message) || message.type !== DOWNLOAD_START || typeof message.jobId !== 'string') return false;
  return validFiles(message.files);
}

export function isGallerySave(message: unknown): message is GallerySaveRequest {
  return isObject(message) && message.type === SAVE_TO_GALLERY && typeof message.account === 'string'
    && validFiles(message.files) && message.files.every((file) => !file.filename.includes('/'))
    && (message.collection === undefined || (typeof message.collection === 'string' && /^[A-Za-z0-9._-]{1,60}$/.test(message.collection)));
}

function validFiles(files: unknown): files is DownloadFileRequest[] {
  return (
    Array.isArray(files) &&
    files.length > 0 &&
    files.length <= MAX_FILES_PER_JOB &&
    files.every((f) => isObject(f) && typeof f.url === 'string' && isAllowedMediaUrl(f.url) && typeof f.filename === 'string' && isSafeFilename(f.filename))
  );
}

export function isDownloadCancel(message: unknown): message is DownloadCancel {
  return isObject(message) && message.type === DOWNLOAD_CANCEL && typeof message.jobId === 'string';
}

export function isDownloadUpdate(message: unknown): message is DownloadUpdate {
  return isObject(message) && message.type === DOWNLOAD_UPDATE && typeof message.jobId === 'string' && typeof message.state === 'string';
}

/** A carousel holds at most 20 items; anything larger is refused. */
export const MAX_FILES_PER_JOB = 20;

/**
 * Only Instagram's media hosts may be downloaded, so a compromised page
 * cannot use InstaHost to save arbitrary files.
 */
export function isAllowedMediaUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port) return false;
    const host = parsed.hostname;
    return host.endsWith('.cdninstagram.com') || host.endsWith('.fbcdn.net');
  } catch {
    return false;
  }
}

/** A relative path of safe segments: no traversal, no absolute paths, no reserved characters. */
export function isSafeFilename(name: string): boolean {
  if (name.length === 0 || name.length > 180) return false;
  const segments = name.split('/');
  return segments.every((s) => s.length > 0 && s !== '.' && s !== '..' && /^[A-Za-z0-9._ -]+$/.test(s) && !s.startsWith('.'));
}
