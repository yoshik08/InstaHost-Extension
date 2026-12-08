import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { FeatureHost } from '../src/core/feature-host';
import { getLiveScopeCount } from '../src/core/scope';
import { resolveValues } from '../src/core/settings/resolve';
import type { ExtensionState } from '../src/core/settings/types';
import { ALL_SETTINGS, EXACT_DATES, FEATURES } from '../src/features/catalog';
import { DATE_ATTR, dateLabel, formatDate } from '../src/features/exact-dates';
import { FEATURE_MODULES } from '../src/features/runtime';
import { feedPage, feedPost } from './fixtures/instagram';

let host: FeatureHost;
let baselineScopes: number;
const state = (values: Record<string, unknown> = {}, killSwitch = false): ExtensionState => ({
  killSwitch,
  profileId: 'default',
  account: 'alice',
  values: resolveValues({ [EXACT_DATES.enabled]: true, ...values }, ALL_SETTINGS),
});
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const time = (code = 'D1') => document.querySelector<HTMLElement>(`[data-test="post-${code}"] time`)!;

beforeEach(() => {
  fakeBrowser.reset();
  document.body.innerHTML = feedPage(feedPost('D1'));
  baselineScopes = getLiveScopeCount();
  host = new FeatureHost(FEATURE_MODULES.filter((m) => m.id === EXACT_DATES.id), FEATURES, { doc: document, win: window }, { domDelayMs: 0 });
});
afterEach(() => host.stopAll());

describe('date formats', () => {
  const date = new Date(2026, 11, 5, 14, 5);
  it('writes the four formats', () => {
    expect(formatDate(date, 1, 'en-US')).toBe('Dec 5, 2026');
    expect(formatDate(date, 2, 'en-US')).toMatch(/^Dec 5, 2026, 2:05\s?PM$/);
    expect(formatDate(date, 3)).toBe('2026-12-05');
    expect(formatDate(date, 4)).toBe('2026-12-05 14:05');
    expect(formatDate(date, 99, 'en-US')).toBe('Dec 5, 2026');
  });

  it('keeps ages under a day when asked, and ignores unreadable dates', () => {
    const now = date.getTime();
    const hourAgo = new Date(now - 3_600_000).toISOString();
    expect(dateLabel(hourAgo, 3, true, now)).toBeNull();
    expect(dateLabel(hourAgo, 3, false, now)).toBe('2026-12-05');
    expect(dateLabel(new Date(now - 2 * 86_400_000).toISOString(), 3, true, now)).toBe('2026-12-03');
    expect(dateLabel('not a date', 1, false, now)).toBeNull();
    expect(dateLabel('', 1, false, now)).toBeNull();
  });
});

describe('Exact dates', () => {
  it('is off by default', () => {
    host.apply({ ...state(), values: resolveValues({}, ALL_SETTINGS) });
    expect(time().hasAttribute(DATE_ATTR)).toBe(false);
  });

  it('marks a post’s time with its date and leaves Instagram’s text untouched', () => {
    host.apply(state({ [EXACT_DATES.format]: 3 }));
    expect(time().getAttribute(DATE_ATTR)).toBe(formatDate(new Date('2026-12-01T10:00:00.000Z'), 3));
    expect(time().textContent).toBe('6d');
    expect(time().style.getPropertyValue('--instahost-date-size')).not.toBe('');
  });

  it('handles posts that arrive later, and recycled elements whose datetime changes', async () => {
    host.apply(state({ [EXACT_DATES.format]: 3 }));
    document.querySelector('.feed')!.insertAdjacentHTML('beforeend', feedPost('D2'));
    await tick();
    host.dom.flushNow();
    expect(time('D2').getAttribute(DATE_ATTR)).toBe(formatDate(new Date('2026-12-01T10:00:00.000Z'), 3));
    time('D2').setAttribute('datetime', '2025-01-31T12:00:00.000Z');
    await tick();
    expect(time('D2').getAttribute(DATE_ATTR)).toBe(formatDate(new Date('2025-01-31T12:00:00.000Z'), 3));
  });

  it('keeps a recent age, and switches a recycled element back to it', async () => {
    host.apply(state());
    time().setAttribute('datetime', new Date(Date.now() - 600_000).toISOString());
    await tick();
    expect(time().hasAttribute(DATE_ATTR)).toBe(false);
    expect(time().hasAttribute('style')).toBe(false);
  });

  it('leaves InstaHost’s own elements alone', () => {
    document.body.insertAdjacentHTML('beforeend', '<div data-instahost><time datetime="2020-01-01T00:00:00Z">old</time></div>');
    host.apply(state());
    expect(document.querySelector('[data-instahost] time')!.hasAttribute(DATE_ATTR)).toBe(false);
  });

  it('restores everything when turned off or by the kill switch, and releases its observers', async () => {
    const before = time().outerHTML;
    host.apply(state());
    expect(time().hasAttribute(DATE_ATTR)).toBe(true);
    host.apply(state({ [EXACT_DATES.enabled]: false }));
    expect(time().outerHTML).toBe(before);
    expect(getLiveScopeCount()).toBe(baselineScopes);
    expect(host.dom.subscriberCount).toBe(0);
    // No observer left: a changed datetime is no longer marked.
    time().setAttribute('datetime', '2024-03-03T00:00:00Z');
    await tick();
    expect(time().hasAttribute(DATE_ATTR)).toBe(false);

    host.apply(state());
    expect(time().hasAttribute(DATE_ATTR)).toBe(true);
    host.apply(state({}, true));
    expect(time().hasAttribute(DATE_ATTR)).toBe(false);
  });
});
