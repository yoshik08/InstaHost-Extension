/**
 * Bounded in-memory diagnostic log. Entries record which feature did what and
 * an error's name and message from InstaHost code. Never pass page content,
 * message text, URLs with user data, tokens or clipboard text here.
 */
export interface DiagnosticEntry {
  at: number;
  source: string;
  event: 'started' | 'stopped' | 'failed' | 'unsupported' | 'warning';
  detail?: string;
}

const LIMIT = 100;

export class Diagnostics {
  #entries: DiagnosticEntry[] = [];

  record(source: string, event: DiagnosticEntry['event'], detail?: string): void {
    this.#entries.push({ at: Date.now(), source, event, detail });
    if (this.#entries.length > LIMIT) this.#entries.splice(0, this.#entries.length - LIMIT);
    if (event === 'failed' || event === 'warning') {
      console.warn(`[InstaHost] ${source}: ${event}${detail ? ` (${detail})` : ''}`);
    }
  }

  entries(): readonly DiagnosticEntry[] {
    return this.#entries;
  }
}

/** Reduce an unknown thrown value to a short, content-free description. */
export function describeError(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`.slice(0, 200);
  return typeof error;
}
