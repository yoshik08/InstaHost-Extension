/** Plain-language messages of the Gallery page, kept apart so they can be tested. */
import { MAX_FILE_BYTES, type ImportResult } from '../../core/gallery/store';

export function importSummary(results: readonly ImportResult[]): string {
  const added = results.filter((r) => r.ok).length;
  const reasons = { type: 'not a photo, video or audio file', size: `larger than ${MAX_FILE_BYTES / 1024 / 1024} MB`, full: 'the gallery is full', locked: 'the collection is locked' } as const;
  const failed = results.filter((r): r is Extract<ImportResult, { ok: false }> => !r.ok);
  const parts = [`${added === 1 ? '1 file' : `${added} files`} added.`];
  for (const reason of Object.keys(reasons) as (keyof typeof reasons)[]) {
    const names = failed.filter((f) => f.reason === reason).map((f) => f.name);
    if (names.length) parts.push(`Not added, ${reasons[reason]}: ${names.slice(0, 5).join(', ')}${names.length > 5 ? ` and ${names.length - 5} more` : ''}.`);
  }
  return parts.join(' ');
}
