/**
 * Controls shared by the popup and the dashboard. Each returns a handle whose
 * update() refreshes it in place, so focus is never lost to a re-render.
 */
import { blockingDependency } from '../core/settings/resolve';
import { setKillSwitch, setSetting } from '../core/settings/store';
import type { ExtensionState, FeatureMeta, SettingDefinition } from '../core/settings/types';
import { SETTINGS_BY_ID } from '../features/catalog';
import { h, uniqueId } from './dom';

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
  value: boolean,
  onError?: (message: string) => void,
): void {
  if (profileId === null) return;
  setSetting(profileId, id, value).catch(() => onError?.("Couldn't save that change."));
}

export interface RowHandle {
  element: HTMLElement;
  update(state: ExtensionState): void;
}

export function createSettingRow(
  setting: SettingDefinition,
  feature: FeatureMeta,
  options: { showFeature?: boolean; onError?(message: string): void } = {},
): RowHandle {
  const labelId = uniqueId('label');
  const descId = uniqueId('desc');
  const depId = uniqueId('dep');
  const dep = h('p', { class: 'ih-row-dep', attrs: { id: depId, hidden: '' } });
  // The profile shown by the last update; changes are saved to it.
  let profileId: string | null = null;
  const control = createSwitch({
    labelledBy: labelId,
    describedBy: `${descId} ${depId}`,
    onToggle(next) {
      saveSetting(profileId, setting.id, next, options.onError);
    },
  });
  const element = h(
    'div',
    { class: 'ih-row', attrs: { 'data-setting': setting.id } },
    h(
      'div',
      { class: 'ih-row-text' },
      h('span', { class: 'ih-row-label', text: setting.label, attrs: { id: labelId } }),
      options.showFeature && setting.id !== feature.masterSetting
        ? h('span', { class: 'ih-row-context', text: feature.name })
        : null,
      h('p', { class: 'ih-row-desc', text: setting.description, attrs: { id: descId } }),
      dep,
    ),
    control.button,
  );
  return {
    element,
    update(state) {
      profileId = state.profileId;
      const blocker = blockingDependency(setting.id, state.values, SETTINGS_BY_ID);
      control.set(state.values[setting.id] === true, blocker !== undefined);
      if (blocker) {
        dep.textContent = `Requires “${blocker.label}” to be on.`;
        dep.hidden = false;
      } else {
        dep.textContent = '';
        dep.hidden = true;
      }
      element.classList.toggle('is-blocked', blocker !== undefined);
    },
  };
}

export const KILL_SWITCH_TEXT = {
  label: 'Run InstaHost on Instagram',
  active: 'Active on Instagram',
  paused: 'Paused. InstaHost controls are removed from every Instagram tab.',
} as const;

export function createKillSwitch(options: { onError?(message: string): void } = {}): RowHandle {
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
      status.textContent = state.killSwitch ? KILL_SWITCH_TEXT.paused : KILL_SWITCH_TEXT.active;
      element.classList.toggle('is-paused', state.killSwitch);
    },
  };
}
