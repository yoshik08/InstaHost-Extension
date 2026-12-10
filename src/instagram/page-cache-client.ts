/**
 * InstaHost's side of the page cache (src/instagram/page-cache.ts): ask the
 * page-world script for a media item or profile Instagram already loaded.
 * Synchronous: the page answers during dispatch, like Ghost mode's ping.
 * Returns null when nothing is cached or the page script is missing (a tab
 * opened before InstaHost was installed), so callers fall back.
 */
import { CACHE_ANSWER, CACHE_REQUEST, type CacheRequest } from './page-cache';

export interface PageLookup {
  media(key: { code?: string; pk?: string }): Record<string, unknown> | null;
  user(username: string): Record<string, unknown> | null;
}

function ask(doc: Document, request: CacheRequest): Record<string, unknown> | null {
  let answer: Record<string, unknown> | null = null;
  const onAnswer = (event: Event) => {
    // Firefox: an event created by the page may expose its detail only through wrappedJSObject.
    const detail = (event as CustomEvent).detail ?? (event as Event & { wrappedJSObject?: CustomEvent }).wrappedJSObject?.detail;
    if (typeof detail !== 'string') return;
    try {
      const value = JSON.parse(detail) as unknown;
      if (value && typeof value === 'object' && !Array.isArray(value)) answer = value as Record<string, unknown>;
    } catch {
      // malformed: no answer
    }
  };
  doc.addEventListener(CACHE_ANSWER, onAnswer);
  try {
    doc.dispatchEvent(new CustomEvent(CACHE_REQUEST, { detail: JSON.stringify(request) }));
  } finally {
    doc.removeEventListener(CACHE_ANSWER, onAnswer);
  }
  return answer;
}

export function pageLookup(doc: Document): PageLookup {
  return {
    media: (key) => (key.code || key.pk ? ask(doc, { kind: 'media', ...key }) : null),
    user: (username) => ask(doc, { kind: 'user', username: username.toLowerCase() }),
  };
}
