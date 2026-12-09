import { isAllowedMediaUrl, type DownloadFileRequest, type GallerySaveError, type GallerySaveRequest, type GallerySaveResult } from '../downloads/protocol';
import { Gallery, MAX_FILE_BYTES, MAX_ITEMS_PER_ACCOUNT } from './store';

const FILE_TIMEOUT_MS = 25_000;
const SAVE_TIMEOUT_MS = 120_000;
/** Photos, videos and audio (a reel's sound from the audio button, gallery.audio-download). */
const MEDIA_TYPES = /^(image|video|audio)\//;
/** Types for the few answers that name none (or a generic one), by file extension. */
const TYPE_BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  m4a: 'audio/mp4',
  mp3: 'audio/mpeg',
  aac: 'audio/aac',
};
const GENERIC_TYPES = new Set(['', 'application/octet-stream', 'binary/octet-stream']);

/** Whether a 206 answer carries the whole file (Content-Range from the first byte to the last). */
function wholeRange(response: Response): boolean {
  const match = /^bytes 0-(\d+)\/(\d+)$/.exec(response.headers.get('Content-Range') ?? '');
  return !!match && Number(match[1]) + 1 === Number(match[2]);
}

class MediaSaveError extends Error {
  constructor(readonly reason: GallerySaveError) {
    super(reason);
  }
}

async function readMedia(file: DownloadFileRequest, fetchMedia: typeof fetch, signal: AbortSignal): Promise<File> {
  if (!isAllowedMediaUrl(file.url)) throw new MediaSaveError('unavailable');
  // Redirects are followed, but only to Instagram's own media hosts.
  const response = await fetchMedia(file.url, { credentials: 'omit', signal });
  const body = response.body;
  let type = response.headers.get('Content-Type')?.split(';')[0]?.trim().toLowerCase() ?? '';
  if (GENERIC_TYPES.has(type)) type = TYPE_BY_EXTENSION[file.filename.split('.').at(-1)?.toLowerCase() ?? ''] ?? type;
  let error: GallerySaveError | undefined;
  if (response.url && !isAllowedMediaUrl(response.url)) error = 'unavailable';
  else if (response.status === 403 || response.status === 404 || response.status === 410) error = 'expired';
  else if (!response.ok || !body || (response.status === 206 && !wholeRange(response))) error = 'network';
  else if (!MEDIA_TYPES.test(type) || type === 'image/svg+xml') error = 'type';
  else if (Number(response.headers.get('Content-Length')) > MAX_FILE_BYTES) error = 'size';
  if (error || !body) {
    await body?.cancel().catch(() => undefined);
    throw new MediaSaveError(error ?? 'network');
  }

  const reader = body.getReader();
  const chunks: BlobPart[] = [];
  let size = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > MAX_FILE_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw new MediaSaveError('size');
      }
      chunks.push(part.value as BlobPart);
    }
  } finally {
    reader.releaseLock();
  }
  if (!size) throw new MediaSaveError('network');
  return new File(chunks, file.filename, { type });
}

/** Import one media file at a time into the account’s unfiled Gallery items. */
export async function saveMedia(
  gallery: Gallery,
  request: GallerySaveRequest,
  canSave: () => Promise<boolean>,
  fetchMedia: typeof fetch = fetch,
): Promise<GallerySaveResult> {
  let saved = 0;
  let error: GallerySaveError | undefined;
  const deadline = AbortSignal.timeout(SAVE_TIMEOUT_MS);
  // One folder per author. If it cannot be made, the media still saves, unfiled.
  let collectionId: string | null = null;
  if (request.collection) {
    try {
      collectionId = (await gallery.ensureCollection(request.account, request.collection)).id;
    } catch {
      collectionId = null;
    }
  }
  for (const file of request.files) {
    if (!await canSave()) return { saved, error: 'unavailable' };
    if (deadline.aborted) return { saved, error: 'network' };
    if (await gallery.count(request.account) >= MAX_ITEMS_PER_ACCOUNT) return { saved, error: 'full' };
    let media: File;
    try {
      const signal = AbortSignal.any([deadline, AbortSignal.timeout(FILE_TIMEOUT_MS)]);
      media = await readMedia(file, fetchMedia, signal);
    } catch (failure) {
      error ??= failure instanceof MediaSaveError ? failure.reason : 'network';
      continue;
    }
    if (!await canSave()) return { saved, error: 'unavailable' };
    try {
      const [result] = await gallery.import(request.account, collectionId, [media], new Map());
      if (result?.ok) saved++;
      else if (result?.reason === 'full') return { saved, error: 'full' };
      else error ??= result?.reason === 'size' ? 'size' : 'type';
    } catch {
      return { saved, error: 'disk' };
    }
  }
  return { saved, error };
}
