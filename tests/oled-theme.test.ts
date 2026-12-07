import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FeatureHost } from '../src/core/feature-host';
import { getLiveScopeCount } from '../src/core/scope';
import { resolveValues } from '../src/core/settings/resolve';
import type { ExtensionState } from '../src/core/settings/types';
import { ALL_SETTINGS, FEATURES, OLED_THEME } from '../src/features/catalog';
import { OLED_ATTR, oledStyles } from '../src/features/oled-theme';
import { ELEVATED_LIFT, luminance, parseCssColor, planOled } from '../src/features/oled-theme/plan';
import { FEATURE_MODULES } from '../src/features/runtime';
import { applyPageTheme, PAGE_OLED_ATTR } from '../src/ui/theme';
import { feedPage, feedPost, THEME_FIXTURE_CSS } from './fixtures/instagram';

const reader = (vars: Record<string, string>) => (name: string) => vars[name] ?? '';

describe('parseCssColor', () => {
  it('reads Instagram triplets and CSS colors', () => {
    expect(parseCssColor(' 18, 18, 18 ')).toEqual({ r: 18, g: 18, b: 18, format: 'triplet' });
    expect(parseCssColor('#123')).toEqual({ r: 0x11, g: 0x22, b: 0x33, format: 'color' });
    expect(parseCssColor('#18191A')).toEqual({ r: 0x18, g: 0x19, b: 0x1a, format: 'color' });
    expect(parseCssColor('rgb(38, 38, 38)')).toMatchObject({ r: 38, format: 'color' });
    expect(parseCssColor('rgba(38, 38, 38, 1)')).toMatchObject({ r: 38 });
    expect(parseCssColor('rgb(38 38 38 / 100%)')).toMatchObject({ r: 38 });
    expect(parseCssColor('black')).toMatchObject({ r: 0 });
  });

  it('rejects translucent, out-of-range and unknown values', () => {
    for (const value of ['rgba(0, 0, 0, 0)', 'rgba(38,38,38,0.9)', 'rgb(1 2 3 / 50%)', '300, 0, 0', 'var(--x)', '', 'transparent']) {
      expect(parseCssColor(value), value).toBeNull();
    }
  });

  it('computes relative luminance', () => {
    expect(luminance({ r: 0, g: 0, b: 0, format: 'color' })).toBe(0);
    expect(luminance({ r: 255, g: 255, b: 255, format: 'color' })).toBeCloseTo(1);
  });
});

describe('planOled', () => {
  const dark = {
    '--ig-primary-background': '0, 0, 0',
    '--ig-secondary-background': '18, 18, 18',
    '--ig-elevated-background': '38, 38, 38',
    '--web-wash': '#18191a',
    '--surface-background': '#e4e6eb',
  };

  it('does nothing while Instagram is light', () => {
    expect(planOled(reader({ '--ig-primary-background': '255, 255, 255', '--ig-secondary-background': '18, 18, 18' }), '', false)).toEqual({
      dark: false,
      overrides: [],
    });
  });

  it('blackens dark backgrounds in their own format and lifts menus and dialogs', () => {
    const plan = planOled(reader(dark), '', false);
    expect(plan.dark).toBe(true);
    expect(Object.fromEntries(plan.overrides)).toEqual({
      '--ig-primary-background': '0, 0, 0',
      '--ig-secondary-background': '0, 0, 0',
      '--web-wash': 'rgb(0, 0, 0)',
      '--ig-elevated-background': `${ELEVATED_LIFT}, ${ELEVATED_LIFT}, ${ELEVATED_LIFT}`,
    });
  });

  it('makes menus and dialogs black too with Full OLED', () => {
    const plan = planOled(reader(dark), '', true);
    expect(Object.fromEntries(plan.overrides)['--ig-elevated-background']).toBe('0, 0, 0');
  });

  it('never turns a light value black, even with a background-like name', () => {
    const plan = planOled(reader(dark), '', true);
    expect(plan.overrides.some(([name]) => name === '--surface-background')).toBe(false);
  });

  it('falls back to the page background color when Instagram defines no page variable', () => {
    expect(planOled(reader({}), 'rgb(18, 18, 18)', false)).toEqual({ dark: true, overrides: [] });
    expect(planOled(reader({}), 'rgb(255, 255, 255)', false).dark).toBe(false);
    expect(planOled(reader({}), '', false).dark).toBe(false);
  });

  it('writes one important rule for <html> and the dark scopes below it', () => {
    const css = oledStyles(planOled(reader(dark), '', false));
    expect(css).toContain(`html[${OLED_ATTR}] .__fb-dark-mode`);
    expect(css).toContain('--ig-secondary-background: 0, 0, 0 !important;');
    expect(css).toContain('background-color: #000 !important;');
    expect(oledStyles({ dark: false, overrides: [] })).toBe('');
  });
});

describe('OLED dark on a page', () => {
  let host: FeatureHost;
  let baselineScopes: number;
  const root = document.documentElement;
  const state = (overrides: Record<string, boolean> = {}, killSwitch = false): ExtensionState => ({
    killSwitch,
    profileId: 'default',
    account: 'fixture.user',
    values: resolveValues({ [OLED_THEME.enabled]: true, ...overrides }, ALL_SETTINGS),
  });
  const variable = (name: string) => getComputedStyle(root).getPropertyValue(name).trim();
  const themeStyle = () => document.head.querySelector<HTMLStyleElement>(`style[data-instahost="${OLED_THEME.id}"]`);
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  beforeEach(() => {
    document.head.innerHTML = `<style>${THEME_FIXTURE_CSS}</style>`;
    document.body.innerHTML = feedPage(feedPost('AAA111'));
    root.className = '__fb-dark-mode';
    baselineScopes = getLiveScopeCount();
    host = new FeatureHost(FEATURE_MODULES, FEATURES, { doc: document, win: window }, { domDelayMs: 0 });
  });

  afterEach(() => {
    host.stopAll();
    root.className = '';
    root.removeAttribute(OLED_ATTR);
    document.head.innerHTML = '';
  });

  it('is off by default', () => {
    host.apply({ ...state(), values: resolveValues({}, ALL_SETTINGS) });
    expect(host.status(OLED_THEME.id)).toBe('stopped');
    expect(root.hasAttribute(OLED_ATTR)).toBe(false);
  });

  it('turns Instagram’s dark surfaces black and keeps menus a shade lighter', () => {
    host.apply(state());
    expect(root.hasAttribute(OLED_ATTR)).toBe(true);
    expect(variable('--ig-secondary-background')).toBe('0, 0, 0');
    expect(variable('--ig-banner-background')).toBe('0, 0, 0');
    expect(variable('--card-background')).toBe('rgb(0, 0, 0)');
    expect(variable('--ig-elevated-background')).toBe(`${ELEVATED_LIFT}, ${ELEVATED_LIFT}, ${ELEVATED_LIFT}`);
    // Left alone: text, a light surface and a translucent one.
    expect(variable('--ig-primary-text')).toBe('245, 245, 245');
    expect(variable('--surface-background')).toBe('#e4e6eb');
    expect(variable('--popover-background')).toBe('rgba(38, 38, 38, 0.9)');
  });

  it('Full OLED makes menus and dialogs black', () => {
    host.apply(state({ [OLED_THEME.fullBlack]: true }));
    expect(variable('--ig-elevated-background')).toBe('0, 0, 0');
  });

  it('follows Instagram switching between light and dark without a reload', async () => {
    root.className = '';
    host.apply(state());
    expect(root.hasAttribute(OLED_ATTR)).toBe(false);
    expect(variable('--ig-secondary-background')).toBe('250, 250, 250');

    root.className = '__fb-dark-mode';
    await settle();
    expect(root.hasAttribute(OLED_ATTR)).toBe(true);
    expect(variable('--ig-secondary-background')).toBe('0, 0, 0');

    root.className = '';
    await settle();
    expect(root.hasAttribute(OLED_ATTR)).toBe(false);
    expect(themeStyle()?.textContent).toBe('');
  });

  it('turning it off restores Instagram’s colors and stops watching the page', async () => {
    host.apply(state());
    host.apply(state({ [OLED_THEME.enabled]: false }));
    expect(root.hasAttribute(OLED_ATTR)).toBe(false);
    expect(themeStyle()).toBeNull();
    expect(variable('--ig-secondary-background')).toBe('18, 18, 18');
    // Only Copy clean link (on by default) still holds a scope.
    expect(host.status('copyCleanLink')).toBe('running');
    expect(getLiveScopeCount()).toBe(baselineScopes + 1);

    root.className = '';
    root.className = '__fb-dark-mode';
    await settle();
    expect(root.hasAttribute(OLED_ATTR)).toBe(false);
  });

  it('the kill switch restores Instagram’s colors too', () => {
    host.apply(state());
    host.apply(state({}, true));
    expect(root.hasAttribute(OLED_ATTR)).toBe(false);
    expect(document.querySelectorAll('[data-instahost]')).toHaveLength(0);
    expect(host.dom.observing).toBe(false);
  });

  it('on a dark page without known variables, blackens only the page and records a content-free warning once', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    document.head.innerHTML = '<style>body { background-color: rgb(18, 18, 18); }</style>';
    host.apply(state());
    root.className = 'something-else';
    await settle();
    expect(root.hasAttribute(OLED_ATTR)).toBe(true);
    expect(themeStyle()?.textContent).not.toContain('--');
    const warnings = host.diagnostics.entries().filter((e) => e.source === OLED_THEME.id && e.event === 'warning');
    expect(warnings).toHaveLength(1);
  });

  it('runs alongside Copy clean link without affecting it', () => {
    host.apply(state());
    expect(host.status('copyCleanLink')).toBe('running');
    expect(document.querySelectorAll('[data-instahost-control="copy-clean-link"]')).toHaveLength(1);
  });
});

describe('OLED dark for InstaHost’s own pages', () => {
  const page = (values: Record<string, boolean>): ExtensionState => ({
    killSwitch: false,
    profileId: 'default',
    account: null,
    values: resolveValues(values, ALL_SETTINGS),
  });

  afterEach(() => document.documentElement.removeAttribute(PAGE_OLED_ATTR));

  it('applies only while the feature and its option are on', () => {
    applyPageTheme(document, page({ [OLED_THEME.enabled]: true }));
    expect(document.documentElement.hasAttribute(PAGE_OLED_ATTR)).toBe(true);
    applyPageTheme(document, page({ [OLED_THEME.enabled]: true, [OLED_THEME.extensionPages]: false }));
    expect(document.documentElement.hasAttribute(PAGE_OLED_ATTR)).toBe(false);
    applyPageTheme(document, page({ [OLED_THEME.enabled]: false, [OLED_THEME.extensionPages]: true }));
    expect(document.documentElement.hasAttribute(PAGE_OLED_ATTR)).toBe(false);
  });
});
