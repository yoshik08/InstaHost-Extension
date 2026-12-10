/**
 * Live previews in the dashboard (FEATURES.md: theme.live-previews). Each
 * preview follows the profile's values as they change, and says plainly when
 * the feature is off.
 */
import { describe, expect, it } from 'vitest';
import { resolveValues } from '../src/core/settings/resolve';
import type { ExtensionState, SettingValue } from '../src/core/settings/types';
import { accentPreview, chatBackgroundPreview, datePreview, fontPreview } from '../src/entrypoints/options/previews';
import { ACCENT, ALL_SETTINGS, CHAT_BACKGROUND_PRESETS, CHAT_BACKGROUNDS, EXACT_DATES, FONT } from '../src/features/catalog';
import { FONT_STACKS } from '../src/features/instagram-font';

const state = (values: Record<string, SettingValue>): ExtensionState => ({
  killSwitch: false,
  profileId: 'default',
  account: null,
  values: resolveValues(values, ALL_SETTINGS),
});

describe('Live previews', () => {
  it('shows the accent color on a sample button and link, and Instagram’s blue while off', () => {
    const preview = accentPreview();
    preview.update(state({}));
    expect(preview.element.style.getPropertyValue('--ih-sample-accent')).toBe('#0074e0');
    expect(preview.element.textContent).toContain('Instagram’s own blue');
    expect(preview.element.getAttribute('role')).toBe('group');
    expect(preview.element.getAttribute('aria-label')).toBe('Preview');
    preview.update(state({ [ACCENT.enabled]: true, [ACCENT.color]: 2 }));
    expect(preview.element.style.getPropertyValue('--ih-sample-accent')).toBe('#ff5fa2');
    expect(preview.element.textContent).toContain('Pink buttons and links');
    expect(preview.element.querySelector<HTMLElement>('.ih-sample-icon')!.hidden).toBe(true);
    preview.update(state({ [ACCENT.enabled]: true, [ACCENT.icons]: true }));
    expect(preview.element.querySelector<HTMLElement>('.ih-sample-icon')!.hidden).toBe(false);
  });

  it('draws the sample text in the chosen font', () => {
    const preview = fontPreview();
    preview.update(state({}));
    expect(preview.element.querySelector<HTMLElement>('.ih-sample-text')!.style.fontFamily).toBe('');
    preview.update(state({ [FONT.enabled]: true, [FONT.family]: 5 }));
    expect(preview.element.querySelector<HTMLElement>('.ih-sample-text')!.style.fontFamily).toBe(FONT_STACKS[5]!.replace(/"/g, '"'));
  });

  it('writes a sample date in the chosen format', () => {
    const preview = datePreview();
    preview.update(state({}));
    expect(preview.element.querySelector('.ih-sample-date')!.textContent).toBe('4d (unchanged)');
    preview.update(state({ [EXACT_DATES.enabled]: true, [EXACT_DATES.format]: 3 }));
    expect(preview.element.querySelector('.ih-sample-date')!.textContent).toBe('2026-12-05');
    preview.update(state({ [EXACT_DATES.enabled]: true, [EXACT_DATES.format]: 4 }));
    expect(preview.element.querySelector('.ih-sample-date')!.textContent).toBe('2026-12-05 14:05');
  });

  it('shows sample bubbles over the chosen chat background', () => {
    const preview = chatBackgroundPreview();
    preview.update(state({}));
    expect(preview.element.querySelector<HTMLElement>('.ih-sample-chat')!.style.background).toBe('');
    preview.update(state({ [CHAT_BACKGROUNDS.enabled]: true, [CHAT_BACKGROUNDS.default]: 1 }));
    expect(preview.element.querySelector<HTMLElement>('.ih-sample-chat')!.style.background).not.toBe('');
    expect(preview.element.textContent).toContain(CHAT_BACKGROUND_PRESETS[1]!.label);
    expect(preview.element.querySelectorAll('.ih-sample-bubble')).toHaveLength(2);
  });
});
