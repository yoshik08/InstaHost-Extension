/**
 * Appearance of InstaHost's own pages (popup and dashboard). The OLED dark
 * feature's "Use it in InstaHost too" option switches the dark tokens to pure
 * black; tokens.css applies it only when the system uses dark mode.
 */
import { isSettingActive } from '../core/settings/resolve';
import type { ExtensionState } from '../core/settings/types';
import { OLED_THEME, SETTINGS_BY_ID } from '../features/catalog';

export const PAGE_OLED_ATTR = 'data-ih-oled';

export function applyPageTheme(doc: Document, state: ExtensionState): void {
  doc.documentElement.toggleAttribute(
    PAGE_OLED_ATTR,
    isSettingActive(OLED_THEME.extensionPages, state.values, SETTINGS_BY_ID),
  );
}
