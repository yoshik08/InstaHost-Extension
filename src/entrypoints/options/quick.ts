/**
 * Dashboard: "Quick access" — presets for the settings profile being edited,
 * favorite features (their main switches), and recently changed settings.
 * Rows are rebuilt only when the favorites or the recent list change, and
 * refreshed in place on every state update, so focus is kept.
 */
import { favoritesItem, normalizeFavorites, normalizeRecent, recentItem } from '../../core/settings/quick';
import { PRESETS, presetChanges, type Preset } from '../../core/settings/presets';
import { setSettings } from '../../core/settings/store';
import type { ExtensionState } from '../../core/settings/types';
import { FEATURES_BY_ID, SETTINGS_BY_ID } from '../../features/catalog';
import { createSettingRow, type RowHandle } from '../../ui/components';
import { h } from '../../ui/dom';
import { createWelcomeCard } from './welcome';
import { createShortcutsCard } from './shortcuts';
import { createIcon, type IconName } from '../../ui/icons';

const presetIcons: Record<string, IconName> = { privacy: 'shield', focus: 'target', clean: 'filter', minimal: 'moon', defaults: 'reset' };

export interface QuickSection {
  element: HTMLElement;
  update(state: ExtensionState, profileName: string): void;
}

export function createQuickSection(onError: (message: string) => void): QuickSection {
  let state: ExtensionState | null = null;
  let profileName = '';
  let favoriteRows: RowHandle[] = [];
  let recentRows: RowHandle[] = [];
  const status = h('p', { class: 'ih-muted ih-quick-status', attrs: { role: 'status' } });
  const welcome = createWelcomeCard(onError);

  // --- Presets ---
  const confirmRow = h('div', { class: 'ih-actions ih-preset-confirm', attrs: { hidden: '', role: 'group', 'aria-label': 'Confirm preset' } });
  const presetButtons = PRESETS.map((preset) => {
    const button = h('button', { class: 'ih-btn', attrs: { type: 'button', title: preset.description, 'data-preset': preset.id } },
      createIcon(document, presetIcons[preset.id] ?? 'sliders', 18), h('span', { text: preset.name }),
    );
    button.addEventListener('click', () => ask(preset, button));
    return button;
  });
  const ask = (preset: Preset, button: HTMLButtonElement) => {
    if (!state) return;
    const changes = presetChanges(preset, state.values);
    if (changes.length === 0) {
      confirmRow.hidden = true;
      status.textContent = `“${preset.name}” is already in effect for ${profileName}.`;
      return;
    }
    const question = h('p', {
      text: `${preset.description} This changes ${changes.length === 1 ? '1 setting' : `${changes.length} settings`} in “${profileName}”.`,
    });
    const yes = h('button', { class: 'ih-btn ih-btn-primary', text: `Apply ${preset.name}`, attrs: { type: 'button' } });
    const no = h('button', { class: 'ih-btn', text: 'Cancel', attrs: { type: 'button' } });
    confirmRow.replaceChildren(question, yes, no);
    confirmRow.hidden = false;
    yes.focus();
    const target = state.profileId;
    no.addEventListener('click', () => {
      confirmRow.hidden = true;
      button.focus();
    });
    yes.addEventListener('click', () => {
      setSettings(target, preset.values, preset.reset === true)
        .then(() => (status.textContent = `${preset.name} applied to “${profileName}”.`))
        .catch(() => onError("Couldn't apply the preset."))
        .finally(() => {
          confirmRow.hidden = true;
          button.focus();
        });
    });
  };

  // --- Favorites and recent ---
  const favoritesList = h('div', { class: 'ih-quick-rows' });
  const favoritesEmpty = h('p', { class: 'ih-quick-empty', text: 'Star a feature to pin it here and in the popup.' });
  const recentList = h('div', { class: 'ih-quick-rows' });
  const recentEmpty = h('p', { class: 'ih-quick-empty', text: 'Settings you change will appear here.' });

  const renderFavorites = (ids: string[]) => {
    favoriteRows = ids
      .map((id) => FEATURES_BY_ID.get(id))
      .filter((f) => f !== undefined && !f.alwaysOn)
      .map((feature) => {
        const setting = SETTINGS_BY_ID.get(feature!.masterSetting)!;
        return createSettingRow(setting, feature!, { onError });
      });
    favoritesList.replaceChildren(...favoriteRows.map((r) => r.element));
    favoritesEmpty.hidden = favoriteRows.length > 0;
    if (state) for (const row of favoriteRows) row.update(state);
  };
  const renderRecent = (ids: string[]) => {
    recentRows = ids
      .map((id) => SETTINGS_BY_ID.get(id))
      .filter((s) => s !== undefined)
      .map((setting) => createSettingRow(setting!, FEATURES_BY_ID.get(setting!.featureId)!, { showFeature: true, onError }));
    recentList.replaceChildren(...recentRows.map((r) => r.element));
    recentEmpty.hidden = recentRows.length > 0;
    if (state) for (const row of recentRows) row.update(state);
  };
  void favoritesItem.getValue().then((v) => renderFavorites(normalizeFavorites(v)));
  void recentItem.getValue().then((v) => renderRecent(normalizeRecent(v).map((r) => r.id)));
  favoritesItem.watch((v) => renderFavorites(normalizeFavorites(v)));
  recentItem.watch((v) => {
    const ids = normalizeRecent(v).map((r) => r.id);
    // Rebuild only when the set or order changed, so the switch just pressed keeps focus.
    const same = ids.length === recentRows.length && ids.every((id, i) => recentRows[i]?.element.getAttribute('data-setting') === id);
    if (!same) renderRecent(ids);
  });

  const element = h(
    'section',
    { class: 'ih-category', attrs: { id: 'quick', 'aria-labelledby': 'quick-title' } },
    h('h2', { text: 'Quick access', attrs: { id: 'quick-title', tabindex: '-1' } }),
    welcome.element,
    h(
      'div',
      { class: 'ih-card ih-presets' },
      h('h3', {}, createIcon(document, 'sliders', 20), h('span', { text: 'Presets' })),
      h('p', { class: 'ih-muted', text: 'Preview a set of changes before applying it to this profile.' }),
      h('div', { class: 'ih-actions ih-preset-buttons' }, ...presetButtons),
      confirmRow,
      status,
    ),
    h('div', { class: 'ih-card' }, h('h3', {}, createIcon(document, 'star', 20), h('span', { text: 'Favorites' })), favoritesEmpty, favoritesList),
    h('div', { class: 'ih-card ih-recent' }, h('h3', {}, createIcon(document, 'clock', 20), h('span', { text: 'Recently changed' })), recentEmpty, recentList),
    createShortcutsCard(),
  );

  return {
    element,
    update(next, name) {
      state = next;
      profileName = name;
      welcome.update(next, name);
      for (const row of favoriteRows) row.update(next);
      for (const row of recentRows) row.update(next);
    },
  };
}
