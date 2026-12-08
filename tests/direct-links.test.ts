import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { FeatureHost } from '../src/core/feature-host';
import { getLiveScopeCount } from '../src/core/scope';
import { resolveValues } from '../src/core/settings/resolve';
import type { ExtensionState } from '../src/core/settings/types';
import { ALL_SETTINGS, DIRECT_LINKS, FEATURES } from '../src/features/catalog';
import { REWRITTEN_ATTR, stripTracking, unshim } from '../src/features/direct-links';
import { FEATURE_MODULES } from '../src/features/runtime';
import { feedPage } from './fixtures/instagram';

const shim = (target: string) => `https://l.instagram.com/?u=${encodeURIComponent(target)}&e=AT0abc`;
const TARGET = 'https://shop.example/item?id=7&utm_source=ig&utm_medium=social&fbclid=XYZ#reviews';

describe('outside link rules', () => {
  it('reads the address an Instagram redirect points to', () => {
    expect(unshim(shim('https://example.com/a?b=1'))).toBe('https://example.com/a?b=1');
    expect(unshim(`https://l.facebook.com/l.php?u=${encodeURIComponent('http://example.org/')}`)).toBe('http://example.org/');
    expect(unshim(`https://www.instagram.com/linkshim/?u=${encodeURIComponent('https://example.net/')}`)).toBe('https://example.net/');
  });

  it('refuses anything else, and addresses that are not http or https', () => {
    expect(unshim('https://example.com/?u=https://evil.example/')).toBeNull();
    expect(unshim('https://www.instagram.com/p/ABC/')).toBeNull();
    expect(unshim(shim('javascript:alert(1)'))).toBeNull();
    expect(unshim(shim('data:text/html,hi'))).toBeNull();
    expect(unshim('https://l.instagram.com/?e=only')).toBeNull();
    expect(unshim('not a url')).toBeNull();
  });

  it('removes tracking tags and keeps the rest', () => {
    expect(stripTracking(TARGET)).toBe('https://shop.example/item?id=7#reviews');
    expect(stripTracking('https://example.com/?UTM_SOURCE=a&q=x&igsh=y')).toBe('https://example.com/?q=x');
    expect(stripTracking('https://example.com/plain')).toBe('https://example.com/plain');
  });
});

describe('Direct outside links', () => {
  let host: FeatureHost;
  let baselineScopes: number;
  const state = (values: Record<string, unknown>, killSwitch = false): ExtensionState => ({ killSwitch, profileId: 'default', account: 'alice', values: resolveValues(values, ALL_SETTINGS) });
  const link = () => document.querySelector<HTMLAnchorElement>('[data-test="bio-link"]')!;

  beforeEach(() => {
    fakeBrowser.reset();
    document.body.innerHTML = feedPage();
    document.querySelector('main')!.insertAdjacentHTML('beforeend', `<a data-test="bio-link" href="${shim(TARGET)}" target="_blank" rel="nofollow">shop.example</a>`);
    baselineScopes = getLiveScopeCount();
    host = new FeatureHost(FEATURE_MODULES.filter((m) => m.id === DIRECT_LINKS.id), FEATURES, { doc: document, win: window }, { domDelayMs: 0 });
  });
  afterEach(() => {
    host.stopAll();
    vi.restoreAllMocks();
  });

  it('is off by default', () => {
    host.apply(state({}));
    expect(link().href).toBe(shim(TARGET));
  });

  it('rewrites redirect links to the clean address, and restores them when turned off', () => {
    host.apply(state({ [DIRECT_LINKS.enabled]: true }));
    expect(link().getAttribute('href')).toBe('https://shop.example/item?id=7#reviews');
    expect(link().hasAttribute(REWRITTEN_ATTR)).toBe(true);
    host.apply(state({ [DIRECT_LINKS.enabled]: false }));
    expect(link().getAttribute('href')).toBe(shim(TARGET));
    expect(link().hasAttribute(REWRITTEN_ATTR)).toBe(false);
    expect(getLiveScopeCount()).toBe(baselineScopes);
  });

  it('keeps tracking tags when asked', () => {
    host.apply(state({ [DIRECT_LINKS.enabled]: true, [DIRECT_LINKS.stripTracking]: false }));
    expect(link().getAttribute('href')).toBe(TARGET);
  });

  it('handles links that appear later', async () => {
    host.apply(state({ [DIRECT_LINKS.enabled]: true }));
    document.querySelector('main')!.insertAdjacentHTML('beforeend', `<a data-test="later" href="${shim('https://later.example/?fbclid=1')}">later</a>`);
    await new Promise((resolve) => setTimeout(resolve, 0));
    host.dom.flushNow();
    expect(document.querySelector('[data-test="later"]')!.getAttribute('href')).toBe('https://later.example/');
  });

  it('opens the clean address even if Instagram put the redirect back, without the click reaching Instagram', () => {
    host.apply(state({ [DIRECT_LINKS.enabled]: true }));
    link().setAttribute('href', shim(TARGET)); // Instagram rendered the link again
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const instagram = vi.fn();
    document.querySelector('main')!.addEventListener('click', instagram);
    link().click();
    expect(open).toHaveBeenCalledWith('https://shop.example/item?id=7#reviews', '_blank', 'noopener,noreferrer');
    expect(instagram).not.toHaveBeenCalled();
  });

  it('leaves ordinary links alone', () => {
    document.querySelector('main')!.insertAdjacentHTML('beforeend', '<a data-test="normal" href="https://www.instagram.com/someone/">someone</a>');
    host.apply(state({ [DIRECT_LINKS.enabled]: true }));
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const normal = document.querySelector<HTMLAnchorElement>('[data-test="normal"]')!;
    normal.addEventListener('click', (e) => e.preventDefault());
    normal.click();
    expect(open).not.toHaveBeenCalled();
    expect(normal.getAttribute('href')).toBe('https://www.instagram.com/someone/');
  });
});
