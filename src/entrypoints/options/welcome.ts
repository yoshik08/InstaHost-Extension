/**
 * Dashboard: the first-run welcome. Shown at the top of Quick access after a
 * fresh install (welcomeItem is 'pending'), until the person picks a starting
 * point or skips. It offers a few presets instead of every switch at once and
 * says what each one changes before anything is saved.
 */
import { PRESETS, presetChanges, type Preset } from '../../core/settings/presets';
import { welcomeItem } from '../../core/settings/quick';
import { setSettings } from '../../core/settings/store';
import type { ExtensionState } from '../../core/settings/types';
import { h, uniqueId } from '../../ui/dom';
import { createIcon, type IconName } from '../../ui/icons';

interface Start {
  id: string;
  name: string;
  description: string;
  icon: IconName;
  preset: Preset | null;
}

const preset = (id: string) => PRESETS.find((p) => p.id === id) ?? null;

export const WELCOME_STARTS: readonly Start[] = [
  {
    id: 'standard',
    name: 'Standard',
    description: 'A clean feed without ads or suggestions, download and link buttons, and better video controls. Recommended.',
    icon: 'star',
    preset: null,
  },
  { id: 'privacy', name: 'Private browsing', description: preset('privacy')!.description, icon: 'shield', preset: preset('privacy') },
  { id: 'focus', name: 'Focus', description: preset('focus')!.description, icon: 'target', preset: preset('focus') },
  { id: 'minimal', name: 'Minimal', description: preset('minimal')!.description, icon: 'moon', preset: preset('minimal') },
];

export interface WelcomeCard {
  element: HTMLElement;
  update(state: ExtensionState, profileName: string): void;
}

export function createWelcomeCard(onError: (message: string) => void): WelcomeCard {
  let state: ExtensionState | null = null;
  let profileName = '';
  const name = uniqueId('welcome-start');
  const titleId = uniqueId('welcome-title');
  const status = h('p', { class: 'ih-muted ih-welcome-status', attrs: { 'aria-live': 'polite' } });

  const radios = WELCOME_STARTS.map((start, index) => {
    const id = `${name}-${start.id}`;
    const input = h('input', { attrs: { type: 'radio', name, id, value: start.id } });
    if (index === 0) input.checked = true;
    const label = h('label', { class: 'ih-welcome-choice', attrs: { for: id } },
      input,
      h('span', { class: 'ih-welcome-dot', attrs: { 'aria-hidden': 'true' } }),
      h('span', { class: 'ih-welcome-icon', attrs: { 'aria-hidden': 'true' } }, createIcon(document, start.icon, 20)),
      h('span', { class: 'ih-welcome-text' },
        h('span', { class: 'ih-welcome-name', text: start.name }),
        h('span', { class: 'ih-welcome-desc', text: start.description }),
      ),
    );
    return { start, input, label };
  });

  const chosen = () => radios.find((r) => r.input.checked)?.start ?? WELCOME_STARTS[0]!;
  const apply = h('button', { class: 'ih-btn ih-btn-primary', attrs: { type: 'button' } });
  const skip = h('button', { class: 'ih-btn', text: 'Skip', attrs: { type: 'button' } });
  const renderButton = () => {
    const start = chosen();
    const changes = start.preset && state ? presetChanges(start.preset, state.values).length : 0;
    apply.textContent = `Start with ${start.name}`;
    status.textContent = start.preset ? `${changes === 1 ? '1 setting changes' : `${changes} settings change`} in “${profileName}”. You can change any of them later.` : 'Keeps InstaHost’s defaults.';
  };
  for (const { input } of radios) input.addEventListener('change', renderButton);

  const element = h('section', { class: 'ih-card ih-welcome', attrs: { id: 'welcome', 'aria-labelledby': titleId, hidden: '' } },
    h('h3', { text: 'Welcome to InstaHost', attrs: { id: titleId, tabindex: '-1' } }),
    h('p', { class: 'ih-muted', text: 'Pick a starting point. Every setting stays changeable in this dashboard, and nothing leaves this browser.' }),
    h('fieldset', { class: 'ih-welcome-choices' }, h('legend', { class: 'ih-sr-only', text: 'Starting point' }), ...radios.map((r) => r.label)),
    status,
    h('div', { class: 'ih-actions' }, apply, skip),
  );

  const finish = (message: string) => {
    void welcomeItem.setValue('done').catch(() => undefined);
    element.hidden = true;
    const done = element.parentElement?.querySelector<HTMLElement>('.ih-quick-status');
    if (done) done.textContent = message;
    // The page opened at #welcome, scrolled to the card: once it is gone, start from the top with the
    // page title in view (seen live in Firefox, 2026-12-11), and keep focus off the hidden button.
    if (location.hash === '#welcome') history.replaceState(null, '', location.pathname + location.search);
    window.scrollTo({ top: 0 });
    // An empty status line is not rendered (Skip), so focus the page title then.
    const target = message && done ? done : document.querySelector<HTMLElement>('h1');
    if (target) {
      target.tabIndex = -1;
      target.focus({ preventScroll: true });
    }
  };
  apply.addEventListener('click', () => {
    const start = chosen();
    if (!start.preset || !state) {
      finish('InstaHost is ready with its standard settings.');
      return;
    }
    setSettings(state.profileId, start.preset.values)
      .then(() => finish(`${start.name} applied to “${profileName}”. Star features to keep them in the popup.`))
      .catch(() => onError("Couldn't apply that starting point."));
  });
  skip.addEventListener('click', () => finish(''));

  const show = (value: unknown) => {
    element.hidden = value !== 'pending';
  };
  void welcomeItem.getValue().then(show);
  welcomeItem.watch(show);

  return {
    element,
    update(next, name) {
      state = next;
      profileName = name;
      renderButton();
    },
  };
}
