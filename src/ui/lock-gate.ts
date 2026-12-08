/**
 * The app lock on InstaHost's own pages (popup, dashboard, Gallery). While
 * locked, the page's content is hidden and inert and a passcode form takes
 * its place. This is the only place the passcode is typed: an extension
 * page, which Instagram's scripts cannot read.
 */
import { MIN_LOCK_PASSCODE, unlock, watchLock } from '../core/app-lock';
import { h, uniqueId } from './dom';

export interface LockGate {
  readonly locked: boolean;
  dispose(): void;
}

export interface LockGateOptions {
  /** What to hide while locked. */
  content: HTMLElement;
  /** Called when the lock applies (for example to forget keys in memory). */
  onLock?(): void;
  /** Words for this page, e.g. "the dashboard". */
  what?: string;
}

export function installLockGate({ content, onLock, what = 'InstaHost' }: LockGateOptions): LockGate {
  const inputId = uniqueId('unlock-passcode');
  const input = h('input', { class: 'ih-input', attrs: { id: inputId, type: 'password', autocomplete: 'current-password', required: '' } });
  const submit = h('button', { class: 'ih-btn ih-btn-primary', text: 'Unlock', attrs: { type: 'submit' } });
  const message = h('p', { class: 'ih-lock-message', attrs: { role: 'status' } });
  const form = h(
    'form',
    { class: 'ih-lock-gate', attrs: { 'aria-labelledby': 'ih-lock-title', hidden: '' } },
    h('h1', { text: 'Locked', attrs: { id: 'ih-lock-title' } }),
    h('p', { class: 'ih-muted', text: `Enter your App lock passcode to open ${what} and your Instagram tabs.` }),
    h('label', { text: 'Passcode', attrs: { for: inputId } }),
    input,
    submit,
    message,
  );
  document.body.append(form);
  let locked = false;
  // Nothing is shown until the lock state is known.
  content.hidden = true;
  content.inert = true;
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (input.value.length < MIN_LOCK_PASSCODE) {
      message.textContent = 'That passcode is not right.';
      return;
    }
    submit.disabled = true;
    message.textContent = 'Checking…';
    void unlock(input.value)
      .then((ok) => {
        message.textContent = ok ? 'Unlocked.' : 'That passcode is not right.';
        if (!ok) input.select();
      })
      .catch(() => (message.textContent = "Couldn't check the passcode."))
      .finally(() => (submit.disabled = false));
  });

  const stop = watchLock((next) => {
    const was = locked;
    locked = next;
    form.hidden = !next;
    content.hidden = next;
    content.inert = next;
    if (next) {
      input.value = '';
      if (!was) {
        message.textContent = '';
        onLock?.();
      }
      input.focus();
    } else if (was) {
      input.value = '';
    }
  });

  return {
    get locked() {
      return locked;
    },
    dispose() {
      stop();
      form.remove();
      content.hidden = false;
      content.inert = false;
    },
  };
}
