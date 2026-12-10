/**
 * Live previews for appearance settings (FEATURES.md: theme.live-previews).
 * Each preview follows the profile's current values as they change, so a
 * choice in the select above it is shown at once, before Instagram is opened.
 * Previews only draw samples: they never touch Instagram.
 */
import type { ExtensionState } from '../../core/settings/types';
import { ACCENT, ACCENT_COLORS, CHAT_BACKGROUND_PRESETS, CHAT_BACKGROUNDS, EXACT_DATES, FONT } from '../../features/catalog';
import { formatDate } from '../../features/exact-dates';
import { FONT_STACKS } from '../../features/instagram-font';
import type { RowHandle } from '../../ui/components';
import { h } from '../../ui/dom';

/** A fixed sample moment, so the preview does not change from day to day. */
const SAMPLE_DATE = new Date(2026, 11, 5, 14, 5);

function frame(label: string, ...children: HTMLElement[]): HTMLElement {
  return h(
    'div',
    { class: 'ih-preview ih-live-preview', attrs: { role: 'group', 'aria-label': label } },
    h('span', { class: 'ih-preview-label', text: label }),
    ...children,
  );
}

export function accentPreview(): RowHandle {
  const button = h('span', { class: 'ih-sample-button', text: 'Follow' });
  const link = h('span', { class: 'ih-sample-link', text: 'View all 12 comments' });
  const icon = h('span', { class: 'ih-sample-icon', text: '♥', attrs: { 'aria-hidden': 'true' } });
  const caption = h('span', { class: 'ih-preview-output', attrs: { 'aria-live': 'polite' } });
  const element = frame('Preview', h('div', { class: 'ih-sample-row' }, button, link, icon), caption);
  return {
    element,
    update(state: ExtensionState) {
      const on = state.values[ACCENT.enabled] === true;
      const chosen = ACCENT_COLORS.find((c) => c.value === Number(state.values[ACCENT.color] ?? 1)) ?? ACCENT_COLORS[0]!;
      // Instagram's blue takes white text (the readable shade); the accent colours are light and take black.
      const color = on ? chosen.color : '#0074e0';
      element.style.setProperty('--ih-sample-accent', color);
      element.style.setProperty('--ih-sample-ink', on ? '#000000' : '#ffffff');
      // Links on black take the lighter blue, or the chosen colour itself.
      element.style.setProperty('--ih-sample-link', on ? chosen.color : '#4cb5f9');
      icon.hidden = !(on && state.values[ACCENT.icons] === true);
      caption.textContent = on ? `${chosen.label} buttons and links` : 'Instagram’s own blue (turn Accent color on to change it)';
    },
  };
}

export function fontPreview(): RowHandle {
  const sample = h('p', { class: 'ih-sample-text', text: 'someone  Sunset over the bay 🌅 #weekend' });
  const caption = h('span', { class: 'ih-preview-output', attrs: { 'aria-live': 'polite' } });
  const element = frame('Preview', sample, caption);
  return {
    element,
    update(state: ExtensionState) {
      const on = state.values[FONT.enabled] === true;
      const stack = on ? FONT_STACKS[Number(state.values[FONT.family] ?? 1)] : undefined;
      sample.style.fontFamily = stack ?? '';
      caption.textContent = on ? 'Instagram’s text in this font' : 'Instagram’s own font';
    },
  };
}

export function datePreview(): RowHandle {
  const before = h('span', { class: 'ih-sample-age', text: '4d' });
  const after = h('span', { class: 'ih-sample-date', attrs: { 'aria-live': 'polite' } });
  const element = frame('Preview', h('div', { class: 'ih-sample-row' }, before, h('span', { text: '→', attrs: { 'aria-hidden': 'true' } }), after));
  return {
    element,
    update(state: ExtensionState) {
      const on = state.values[EXACT_DATES.enabled] === true;
      after.textContent = on ? formatDate(SAMPLE_DATE, Number(state.values[EXACT_DATES.format] ?? 1)) : '4d (unchanged)';
    },
  };
}

export function chatBackgroundPreview(): RowHandle {
  const theirs = h('span', { class: 'ih-sample-bubble', text: 'See you at 8?' });
  const mine = h('span', { class: 'ih-sample-bubble is-mine', text: 'On my way' });
  const chat = h('div', { class: 'ih-sample-chat' }, theirs, mine);
  const caption = h('span', { class: 'ih-preview-output', attrs: { 'aria-live': 'polite' } });
  const element = frame('Preview', chat, caption);
  return {
    element,
    update(state: ExtensionState) {
      const on = state.values[CHAT_BACKGROUNDS.enabled] === true;
      const preset = CHAT_BACKGROUND_PRESETS.find((p) => p.value === Number(state.values[CHAT_BACKGROUNDS.default] ?? 1));
      chat.style.background = on && preset?.css ? preset.css : '';
      caption.textContent = on && preset ? `${preset.label} in every chat without its own choice` : 'Instagram’s own chat background';
    },
  };
}
