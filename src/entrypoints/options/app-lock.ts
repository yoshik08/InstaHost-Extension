/**
 * Dashboard: "App lock" (privacy.app-lock). Turn the lock on with a
 * passcode, choose when it locks again, lock now, change the passcode, or
 * turn it off (with the passcode). The lock itself is src/core/app-lock.ts.
 */
import {
  AUTO_LOCK_CHOICES,
  lockNow,
  MIN_LOCK_PASSCODE,
  passcodeMatches,
  removeLock,
  setAutoLock,
  setLock,
  watchLock,
  type LockConfig,
} from '../../core/app-lock';
import { h, uniqueId } from '../../ui/dom';

const choiceLabel = (minutes: number) =>
  minutes === 0 ? 'Only when the browser starts or I lock it' : minutes < 60 ? `After ${minutes} minutes` : minutes === 60 ? 'After 1 hour' : `After ${minutes / 60} hours`;

function passField(label: string, autocomplete: string): { field: HTMLElement; input: HTMLInputElement } {
  const id = uniqueId('lock-pass');
  const input = h('input', { class: 'ih-input', attrs: { id, type: 'password', autocomplete } });
  return { field: h('div', { class: 'ih-field' }, h('label', { text: label, attrs: { for: id } }), input), input };
}

function autoSelect(value: number): HTMLSelectElement {
  const select = h('select', { class: 'ih-select', attrs: { id: uniqueId('lock-auto') } }, ...AUTO_LOCK_CHOICES.map((m) => h('option', { text: choiceLabel(m), attrs: { value: String(m) } })));
  select.value = String(value);
  return select;
}

export function createAppLockSection(): HTMLElement {
  const status = h('p', { class: 'ih-small', attrs: { role: 'status' } });
  const say = (text: string) => (status.textContent = text);
  const body = h('div', { class: 'ih-card ih-lock-settings' });
  const section = h(
    'section',
    { class: 'ih-category', attrs: { id: 'app-lock', 'aria-labelledby': 'app-lock-title' } },
    h('h2', { text: 'App lock', attrs: { id: 'app-lock-title', tabindex: '-1' } }),
    h('p', {
      class: 'ih-muted',
      text: 'Hide Instagram in this browser behind a passcode, for when others use your computer. Instagram tabs, this dashboard, the Gallery and the toolbar popup stay locked until the passcode is entered in InstaHost, never on Instagram’s page. It locks when the browser starts. It does not protect your Instagram account: anyone with your login can still use Instagram elsewhere.',
    }),
    body,
    status,
  );

  const renderOff = () => {
    const pass = passField('Passcode', 'new-password');
    const repeat = passField('Repeat passcode', 'new-password');
    const auto = autoSelect(15);
    const autoId = auto.id;
    const turnOn = h('button', { class: 'ih-btn ih-btn-primary', text: 'Turn on App lock', attrs: { type: 'submit' } });
    const form = h(
      'form',
      { class: 'ih-lock-form' },
      pass.field,
      repeat.field,
      h('div', { class: 'ih-field' }, h('label', { text: 'Lock again', attrs: { for: autoId } }), auto),
      h('p', { class: 'ih-small ih-muted', text: `At least ${MIN_LOCK_PASSCODE} characters. If you forget it, remove InstaHost’s data or reinstall it; nothing else is lost but your InstaHost settings.` }),
      h('div', { class: 'ih-actions' }, turnOn),
    );
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (pass.input.value.length < MIN_LOCK_PASSCODE) return say(`Use a passcode of at least ${MIN_LOCK_PASSCODE} characters.`);
      if (pass.input.value !== repeat.input.value) return say('The two passcodes are different.');
      turnOn.disabled = true;
      say('Turning on…');
      void setLock(pass.input.value, Number(auto.value))
        .then(() => say('App lock is on. This browser stays unlocked until it locks again.'))
        .catch(() => say("Couldn't turn it on."))
        .finally(() => (turnOn.disabled = false));
    });
    body.replaceChildren(h('h3', { text: 'Off' }), form);
  };

  const renderOn = (config: LockConfig) => {
    const lock = h('button', { class: 'ih-btn ih-btn-primary', text: 'Lock now', attrs: { type: 'button' } });
    lock.addEventListener('click', () => void lockNow().catch(() => say("Couldn't lock.")));
    const auto = autoSelect(config.autoLockMinutes);
    auto.addEventListener('change', () => {
      void setAutoLock(Number(auto.value))
        .then(() => say(`Saved: ${choiceLabel(Number(auto.value)).toLowerCase()}.`))
        .catch(() => say("Couldn't save it."));
    });

    const current = passField('Current passcode', 'current-password');
    const next = passField('New passcode', 'new-password');
    const repeat = passField('Repeat new passcode', 'new-password');
    const change = h('button', { class: 'ih-btn', text: 'Change passcode', attrs: { type: 'submit' } });
    const changeForm = h('form', { class: 'ih-lock-form' }, current.field, next.field, repeat.field, h('div', { class: 'ih-actions' }, change));
    changeForm.addEventListener('submit', (event) => {
      event.preventDefault();
      if (next.input.value.length < MIN_LOCK_PASSCODE) return say(`Use a passcode of at least ${MIN_LOCK_PASSCODE} characters.`);
      if (next.input.value !== repeat.input.value) return say('The two new passcodes are different.');
      change.disabled = true;
      void passcodeMatches(config, current.input.value)
        .then(async (ok) => {
          if (!ok) return say('The current passcode is not right.');
          await setLock(next.input.value, config.autoLockMinutes);
          say('Passcode changed.');
        })
        .catch(() => say("Couldn't change it."))
        .finally(() => (change.disabled = false));
    });

    const off = passField('Passcode', 'current-password');
    const turnOff = h('button', { class: 'ih-btn ih-btn-quiet-danger', text: 'Turn off App lock', attrs: { type: 'submit' } });
    const offForm = h('form', { class: 'ih-lock-form' }, off.field, h('div', { class: 'ih-actions' }, turnOff));
    offForm.addEventListener('submit', (event) => {
      event.preventDefault();
      turnOff.disabled = true;
      void removeLock(off.input.value)
        .then((ok) => say(ok ? 'App lock is off.' : 'That passcode is not right.'))
        .catch(() => say("Couldn't turn it off."))
        .finally(() => (turnOff.disabled = false));
    });

    body.replaceChildren(
      h('div', { class: 'ih-history-head' }, h('h3', { text: 'On' }), lock),
      h('div', { class: 'ih-field' }, h('label', { text: 'Lock again', attrs: { for: auto.id } }), auto),
      h('details', { class: 'ih-lock-more' }, h('summary', { text: 'Change passcode' }), changeForm),
      h('details', { class: 'ih-lock-more' }, h('summary', { text: 'Turn off' }), offForm),
    );
  };

  // Re-render when the lock is turned on or off or its passcode changes (the forms hold its config);
  // a new lock time only updates the select, so focus and typed text are kept.
  let shownSalt: string | null | undefined;
  watchLock((_locked, config) => {
    const salt = config?.salt ?? null;
    if (salt === shownSalt) {
      const select = body.querySelector('select');
      if (config && select) select.value = String(config.autoLockMinutes);
      return;
    }
    shownSalt = salt;
    if (config) renderOn(config);
    else renderOff();
  });
  return section;
}
