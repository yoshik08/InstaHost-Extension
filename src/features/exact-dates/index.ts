/**
 * Exact dates (FEATURES.md: ui.custom-date-format). Instagram shows ages
 * such as "3d" or "2 weeks ago" in <time datetime="…"> elements. This shows
 * the date itself in the chosen format instead, optionally keeping ages under
 * a day as they are.
 *
 * Instagram's text is never edited: the element gets data-instahost-date
 * with the formatted date, and CSS hides the original text and shows the
 * attribute in its place, at the element's own size. Removing the attribute
 * restores Instagram's text exactly. New elements arrive through the shared DOM
 * watcher; a recycled element whose datetime changes is caught by one
 * observer limited to that attribute.
 */
import type { FeatureContext, FeatureModule } from '../../core/feature';
import { EXACT_DATES } from '../catalog';

export const DATE_ATTR = 'data-instahost-date';
const SIZE_VAR = '--instahost-date-size';
const TIME_SELECTOR = 'time[datetime]';
const DAY_MS = 86_400_000;

export type DateFormat = 1 | 2 | 3 | 4;

const pad = (n: number) => String(n).padStart(2, '0');

/** The date in the chosen format, in the browser's language and time zone. */
export function formatDate(date: Date, format: number, locale?: string): string {
  switch (format) {
    case 2:
      return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
    case 3:
      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
    case 4:
      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
    default:
      return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(date);
  }
}

/** What to show for one datetime value, or null to leave Instagram's text. */
export function dateLabel(datetime: string, format: number, keepRecent: boolean, now: number, locale?: string): string | null {
  const time = Date.parse(datetime);
  if (!Number.isFinite(time)) return null;
  if (keepRecent && now - time < DAY_MS && now >= time) return null;
  return formatDate(new Date(time), format, locale);
}

const STYLES = `
time[${DATE_ATTR}] {
  font-size: 0 !important;
}
time[${DATE_ATTR}]::after {
  content: attr(${DATE_ATTR});
  font-size: var(${SIZE_VAR}, 12px);
  white-space: nowrap;
}
`;

function startExactDates(ctx: FeatureContext): void {
  const { doc, win, scope, values, dom } = ctx;
  const format = Number(values[EXACT_DATES.format] ?? 1);
  const keepRecent = values[EXACT_DATES.keepRecent] !== false;
  /** Elements this feature marked, to clean up exactly those. */
  const marked = new Set<HTMLElement>();

  const apply = (time: HTMLElement) => {
    if (time.closest('[data-instahost]')) return;
    const label = dateLabel(time.getAttribute('datetime') ?? '', format, keepRecent, Date.now());
    if (label === null) {
      if (marked.delete(time)) unmark(time);
      return;
    }
    if (!marked.has(time)) {
      // The element's own size, read before hiding its text, so the date matches Instagram's type.
      time.style.setProperty(SIZE_VAR, win.getComputedStyle(time).fontSize || '12px');
      marked.add(time);
    }
    if (time.getAttribute(DATE_ATTR) !== label) time.setAttribute(DATE_ATTR, label);
  };
  const unmark = (time: HTMLElement) => {
    time.removeAttribute(DATE_ATTR);
    time.style.removeProperty(SIZE_VAR);
    if (time.getAttribute('style') === '') time.removeAttribute('style');
  };
  const scan = (root: ParentNode) => {
    if (root instanceof HTMLElement && root.matches(TIME_SELECTOR)) apply(root);
    for (const time of Array.from(root.querySelectorAll<HTMLElement>(TIME_SELECTOR))) apply(time);
  };

  scan(doc);
  scope.add(dom.subscribe((roots) => {
    for (const root of roots) scan(root);
    // Elements Instagram removed are no longer ours to clean up.
    for (const time of marked) if (!time.isConnected) marked.delete(time);
  }));

  const Observer = (win as Window & { MutationObserver?: typeof MutationObserver }).MutationObserver ?? globalThis.MutationObserver;
  const recycled = new Observer((records: MutationRecord[]) => {
    for (const record of records) {
      if (record.target instanceof HTMLElement && record.target.matches(TIME_SELECTOR)) apply(record.target);
    }
  });
  recycled.observe(doc.body ?? doc.documentElement, { attributes: true, attributeFilter: ['datetime'], subtree: true });
  scope.add(() => recycled.disconnect());

  scope.add(() => {
    for (const time of marked) unmark(time);
    marked.clear();
  });
}

export const exactDatesModule: FeatureModule = {
  id: EXACT_DATES.id,
  styles: STYLES,
  start: startExactDates,
};
