import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { FeatureHost } from '../src/core/feature-host';
import { resolveValues } from '../src/core/settings/resolve';
import type { ExtensionState } from '../src/core/settings/types';
import { ALL_SETTINGS, FEATURES, FONT } from '../src/features/catalog';
import { FONT_ATTR, FONT_STACKS } from '../src/features/instagram-font';
import { FEATURE_MODULES } from '../src/features/runtime';
import { feedPage, feedPost } from './fixtures/instagram';

let host: FeatureHost;
const state = (values: Record<string, unknown>, killSwitch = false): ExtensionState => ({ killSwitch, profileId: 'default', account: 'alice', values: resolveValues(values, ALL_SETTINGS) });

beforeEach(() => {
  fakeBrowser.reset();
  document.documentElement.removeAttribute(FONT_ATTR);
  document.body.innerHTML = feedPage(feedPost('F1'));
  host = new FeatureHost(FEATURE_MODULES.filter((m) => m.id === FONT.id), FEATURES, { doc: document, win: window }, { domDelayMs: 0 });
});
afterEach(() => host.stopAll());

describe('Instagram font', () => {
  it('is off by default', () => {
    host.apply(state({}));
    expect(document.documentElement.hasAttribute(FONT_ATTR)).toBe(false);
  });

  it('names the chosen font on the page and styles text, not icons', () => {
    host.apply(state({ [FONT.enabled]: true, [FONT.family]: 2 }));
    expect(document.documentElement.getAttribute(FONT_ATTR)).toBe('2');
    const css = Array.from(document.querySelectorAll('style')).map((s) => s.textContent).join('\n');
    expect(css).toContain(`html[${FONT_ATTR}="2"] body`);
    expect(css).toContain('Georgia, serif');
    expect(css).not.toMatch(/\bsvg\b[^{]*\{/);
  });

  it('follows a new choice, and removes everything when off or by the kill switch', () => {
    host.apply(state({ [FONT.enabled]: true, [FONT.family]: 5 }));
    expect(document.documentElement.getAttribute(FONT_ATTR)).toBe('5');
    host.apply(state({ [FONT.enabled]: true, [FONT.family]: 4 }));
    expect(document.documentElement.getAttribute(FONT_ATTR)).toBe('4');
    host.apply(state({ [FONT.enabled]: false }));
    expect(document.documentElement.hasAttribute(FONT_ATTR)).toBe(false);
    host.apply(state({ [FONT.enabled]: true }, true));
    expect(document.documentElement.hasAttribute(FONT_ATTR)).toBe(false);
  });

  it('has a font for every choice in the catalog', () => {
    const setting = ALL_SETTINGS.find((s) => s.id === FONT.family) as { choices: readonly { value: number }[] };
    expect(setting.choices.map((c) => c.value).sort()).toEqual(Object.keys(FONT_STACKS).map(Number).sort());
  });
});
