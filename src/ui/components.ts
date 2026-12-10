/**
 * Controls shared by the popup and the dashboard. Each returns a handle whose
 * update() refreshes it in place, so focus is never lost to a re-render.
 */
import { blockingDependency } from '../core/settings/resolve';
import { recordChange } from '../core/settings/quick';
import { setKillSwitch, setSetting } from '../core/settings/store';
import type { ExtensionState, FeatureMeta, SettingDefinition, SettingValue } from '../core/settings/types';
import { FEATURES_BY_ID, SETTINGS_BY_ID } from '../features/catalog';
import { h, uniqueId } from './dom';
import { createIcon } from './icons';

export function createSearchField(input: HTMLInputElement, label: string, hint?: HTMLElement): HTMLElement {
  const clear = h('button', {
    class: 'ih-search-clear',
    attrs: { type: 'button', 'aria-label': `Clear ${label.toLowerCase()}`, hidden: '' },
  }, createIcon(document, 'close', 16));
  const sync = () => {
    clear.hidden = input.value.length === 0;
    if (hint) hint.hidden = !clear.hidden;
  };
  const reset = () => {
    input.value = '';
    input.focus();
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  clear.addEventListener('click', reset);
  input.addEventListener('input', sync);
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !input.value) return;
    event.preventDefault();
    reset();
  });
  sync();
  return h('div', { class: 'ih-search ih-search-clearable' },
    h('label', { class: 'ih-sr-only', text: label, attrs: { for: input.id } }),
    createIcon(document, 'search', 18), input, clear, hint,
  );
}

export interface SwitchHandle {
  button: HTMLButtonElement;
  set(checked: boolean, blocked?: boolean): void;
}

export function createSwitch(options: {
  labelledBy: string;
  describedBy?: string;
  onToggle(next: boolean): void;
}): SwitchHandle {
  const button = h(
    'button',
    {
      class: 'ih-switch',
      attrs: {
        type: 'button',
        role: 'switch',
        'aria-checked': 'false',
        'aria-labelledby': options.labelledBy,
        'aria-describedby': options.describedBy,
      },
    },
    h('span', { class: 'ih-switch-thumb', attrs: { 'aria-hidden': 'true' } }),
  );
  button.addEventListener('click', () => {
    if (button.getAttribute('aria-disabled') === 'true') return;
    const next = button.getAttribute('aria-checked') !== 'true';
    button.setAttribute('aria-checked', String(next)); // optimistic; storage confirms
    options.onToggle(next);
  });
  return {
    button,
    set(checked, blocked = false) {
      button.setAttribute('aria-checked', String(checked));
      if (blocked) button.setAttribute('aria-disabled', 'true');
      else button.removeAttribute('aria-disabled');
    },
  };
}

/** Save a setting to the profile a control is showing. Before the first state arrives there is none. */
export function saveSetting(
  profileId: string | null,
  id: string,
  value: SettingValue,
  onError?: (message: string) => void,
): void {
  if (profileId === null) return;
  setSetting(profileId, id, value)
    .then(() => recordChange(id))
    .catch(() => onError?.("Couldn't save that change."));
}

export interface RowHandle {
  element: HTMLElement;
  update(state: ExtensionState): void;
}

export function createSettingRow(
  setting: SettingDefinition,
  feature: FeatureMeta,
  options: {
    showFeature?: boolean;
    featureHref?: string;
    description?: string;
    /** Inside its own feature card, which says once that the feature is off: keep that note for screen readers only. */
    quietMaster?: boolean;
    onError?(message: string): void;
  } = {},
): RowHandle {
  const labelId = uniqueId('label');
  const descId = uniqueId('desc');
  const depId = uniqueId('dep');
  const depText = h('span', {});
  // One press turns on what this option needs, so a search result is never a dead end.
  const enable = h('button', { class: 'ih-row-dep-enable', attrs: { type: 'button' } });
  const dep = h('p', { class: 'ih-row-dep', attrs: { id: depId, hidden: '' } }, depText, enable);
  let blockerId: string | null = null;
  enable.addEventListener('click', () => {
    if (blockerId) saveSetting(profileId, blockerId, true, options.onError);
  });
  // The profile shown by the last update; changes are saved to it.
  let profileId: string | null = null;
  const control: { element: HTMLElement; set(value: SettingValue, blocked: boolean): void } =
    setting.type === 'choice' ? createChoice(setting, labelId, `${descId} ${depId}`, (next) => saveSetting(profileId, setting.id, next, options.onError)) : wrapSwitch();
  function wrapSwitch() {
    const toggle = createSwitch({
      labelledBy: labelId,
      describedBy: `${descId} ${depId}`,
      onToggle(next) {
        saveSetting(profileId, setting.id, next, options.onError);
      },
    });
    return { element: toggle.button as HTMLElement, set: (value: SettingValue, blocked: boolean) => toggle.set(value === true, blocked) };
  }
  const element = h(
    'div',
    { class: 'ih-row', attrs: { 'data-setting': setting.id } },
    h(
      'div',
      { class: 'ih-row-text' },
      h('span', { class: 'ih-row-label', text: setting.label, attrs: { id: labelId } }),
      options.featureHref
        ? h('a', { class: 'ih-row-context ih-row-link', text: setting.id === feature.masterSetting ? 'View feature' : feature.name, attrs: { href: options.featureHref, 'aria-label': `View ${feature.name} settings` } })
        : options.showFeature && setting.id !== feature.masterSetting
        ? h('span', { class: 'ih-row-context', text: feature.name })
        : null,
      h('p', { class: 'ih-row-desc', text: options.description ?? setting.description, attrs: { id: descId } }),
      dep,
    ),
    control.element,
  );
  return {
    element,
    update(state) {
      profileId = state.profileId;
      const blocker = blockingDependency(setting.id, state.values, SETTINGS_BY_ID);
      control.set(state.values[setting.id] ?? setting.default, blocker !== undefined);
      blockerId = blocker?.id ?? null;
      if (blocker) {
        depText.textContent = `Requires “${blocker.label}” to be on. `;
        const name = blocker.id === FEATURES_BY_ID.get(blocker.featureId)?.masterSetting ? FEATURES_BY_ID.get(blocker.featureId)!.name : blocker.label;
        enable.textContent = `Turn on ${name}`;
        dep.hidden = false;
        const quiet = options.quietMaster === true && blocker.id === feature.masterSetting;
        dep.classList.toggle('ih-sr-only', quiet);
        // In its own card the feature's switch is right above; no hidden button to tab onto.
        enable.hidden = quiet;
      } else {
        depText.textContent = '';
        dep.hidden = true;
      }
      element.classList.toggle('is-blocked', blocker !== undefined);
    },
  };
}

/** A select for a 'choice' setting. Disabled (not hidden) while a dependency is off. */
function createChoice(
  setting: SettingDefinition,
  labelledBy: string,
  describedBy: string,
  onChange: (value: number) => void,
): { element: HTMLElement; set(value: SettingValue, blocked: boolean): void } {
  const select = h(
    'select',
    { class: 'ih-select ih-row-select', attrs: { 'aria-labelledby': labelledBy, 'aria-describedby': describedBy } },
    ...(setting.choices ?? []).map((choice) => h('option', { text: choice.label, attrs: { value: String(choice.value) } })),
  );
  select.addEventListener('change', () => onChange(Number(select.value)));
  return {
    element: select,
    set(value, blocked) {
      if (document.activeElement !== select || select.value !== String(value)) select.value = String(value);
      select.disabled = blocked;
    },
  };
}

export const KILL_SWITCH_TEXT = {
  label: 'Run InstaHost on Instagram',
  active: 'Active on Instagram',
  paused: 'Paused. InstaHost controls are removed from every Instagram tab.',
} as const;

export function createKillSwitch(options: { compact?: boolean; onError?(message: string): void } = {}): RowHandle {
  const labelId = uniqueId('kill-label');
  const statusId = uniqueId('kill-status');
  const status = h('span', { class: 'ih-kill-status', attrs: { id: statusId } });
  const control = createSwitch({
    labelledBy: labelId,
    describedBy: statusId,
    onToggle(next) {
      setKillSwitch(!next).catch(() => options.onError?.("Couldn't save that change."));
    },
  });
  const element = h(
    'div',
    { class: 'ih-kill' },
    h(
      'div',
      { class: 'ih-kill-text' },
      h('span', { class: 'ih-kill-label', text: KILL_SWITCH_TEXT.label, attrs: { id: labelId } }),
      status,
    ),
    control.button,
  );
  return {
    element,
    update(state) {
      control.set(!state.killSwitch);
      status.textContent = state.killSwitch && options.compact ? 'Paused on Instagram' : state.killSwitch ? KILL_SWITCH_TEXT.paused : KILL_SWITCH_TEXT.active;
      element.classList.toggle('is-paused', state.killSwitch);
    },
  };
}
