import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import {
  createLock,
  isLocked,
  loadLock,
  lockConfigItem,
  lockNow,
  lockStateItem,
  msUntilLock,
  normalizeConfig,
  passcodeMatches,
  removeLock,
  setLock,
  unlock,
  watchLock,
} from '../src/core/app-lock';
import { createPageLock, LOCK_HOST, LOCKED_ATTR } from '../src/features/app-lock-page';
import { createAppLockSection } from '../src/entrypoints/options/app-lock';
import { installLockGate } from '../src/ui/lock-gate';

const ITER = 1000;
const flush = async () => {
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};
const until = async (check: () => boolean, tries = 200) => {
  for (let i = 0; i < tries && !check(); i++) await new Promise((resolve) => setTimeout(resolve, 5));
  expect(check()).toBe(true);
};

beforeEach(() => {
  fakeBrowser.reset();
  document.body.innerHTML = '';
  document.documentElement.removeAttribute(LOCKED_ATTR);
});
afterEach(() => vi.useRealTimers());

describe('app lock rules', () => {
  const config = { salt: 's', iterations: 1, check: 'c', autoLockMinutes: 15 };
  it('applies when set and not unlocked, or when the unlock has run out', () => {
    expect(isLocked(null, { unlockedAt: null }, 0)).toBe(false);
    expect(isLocked(config, { unlockedAt: null }, 0)).toBe(true);
    expect(isLocked(config, { unlockedAt: 1000 }, 1000 + 14 * 60_000)).toBe(false);
    expect(isLocked(config, { unlockedAt: 1000 }, 1000 + 15 * 60_000)).toBe(true);
    expect(isLocked({ ...config, autoLockMinutes: 0 }, { unlockedAt: 1000 }, 1e12)).toBe(false);
    // A clock set back does not unlock early.
    expect(isLocked(config, { unlockedAt: 5000 }, 1000)).toBe(true);
    expect(msUntilLock(config, { unlockedAt: 1000 }, 1000 + 60_000)).toBe(14 * 60_000);
    expect(msUntilLock({ ...config, autoLockMinutes: 0 }, { unlockedAt: 1000 }, 2000)).toBeNull();
  });

  it('accepts only complete settings, with a known lock time', () => {
    expect(normalizeConfig(null)).toBeNull();
    expect(normalizeConfig({ salt: 's' })).toBeNull();
    expect(normalizeConfig({ salt: 's', iterations: 1, check: 'c', autoLockMinutes: 7 })!.autoLockMinutes).toBe(0);
  });

  it('stores no passcode, only a check that the right one opens', async () => {
    const lock = await createLock('1234 secret', 5, ITER);
    expect(JSON.stringify(lock)).not.toContain('secret');
    expect(await passcodeMatches(lock, '1234 secret')).toBe(true);
    expect(await passcodeMatches(lock, '1234 secreT')).toBe(false);
    await expect(createLock('123', 0, ITER)).rejects.toThrow();
  });

  it('turns on unlocked, locks now, unlocks only with the passcode, and turns off only with it', async () => {
    await setLock('2468', 0, ITER);
    let { config, state } = await loadLock();
    expect(isLocked(config, state, Date.now())).toBe(false);
    await lockNow();
    ({ config, state } = await loadLock());
    expect(isLocked(config, state, Date.now())).toBe(true);
    expect(await unlock('0000')).toBe(false);
    expect(await unlock('2468')).toBe(true);
    ({ config, state } = await loadLock());
    expect(isLocked(config, state, Date.now())).toBe(false);
    expect(await removeLock('0000')).toBe(false);
    expect(await removeLock('2468')).toBe(true);
    expect(await lockConfigItem.getValue()).toBeNull();
  });

  it('tells watchers at once, on changes, and when the unlock runs out', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    await lockConfigItem.setValue({ ...(await createLock('2468', 5, ITER)) });
    await lockStateItem.setValue({ unlockedAt: Date.now() });
    const calls: boolean[] = [];
    const stop = watchLock((locked) => calls.push(locked));
    await vi.advanceTimersByTimeAsync(10);
    expect(calls.at(-1)).toBe(false);
    await vi.advanceTimersByTimeAsync(5 * 60_000 - 1000);
    expect(calls.at(-1)).toBe(false);
    // The watcher checks again just after the five minutes run out.
    await vi.advanceTimersByTimeAsync(1100);
    expect(calls.at(-1)).toBe(true);
    stop();
    const count = calls.length;
    await lockStateItem.setValue({ unlockedAt: Date.now() });
    await vi.advanceTimersByTimeAsync(10);
    expect(calls.length).toBe(count);
  });
});

describe('the lock on instagram.com', () => {
  const coverShadow = (run: () => void): ShadowRoot => {
    let root: ShadowRoot | null = null;
    const real = HTMLElement.prototype.attachShadow;
    const spy = vi.spyOn(HTMLElement.prototype, 'attachShadow').mockImplementation(function (this: HTMLElement, init: ShadowRootInit) {
      root = real.call(this, init);
      return root;
    });
    try {
      run();
    } finally {
      spy.mockRestore();
    }
    return root!;
  };

  it('asks for the passcode on the lock screen in InstaHost\'s own framed page, never in an input of Instagram\'s page', () => {
    const url = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop/unlock.html';
    const lock = createPageLock(document, { unlockUrl: url });
    const shadow = coverShadow(() => lock.set(true));
    const frame = shadow.querySelector('iframe')!;
    expect(frame.getAttribute('src')).toBe(url);
    expect(frame.title).toBe('Unlock with your App lock passcode');
    expect(shadow.querySelector('input')).toBeNull();
    expect(document.querySelector('input')).toBeNull();
    expect(shadow.textContent).toContain('Instagram’s page cannot read what you type');
    lock.set(false);
    expect(document.documentElement.querySelector(`[data-instahost="${LOCK_HOST}"]`)).toBeNull();
    lock.dispose();
  });

  it('falls back to the toolbar instructions when no unlock page is available', () => {
    const lock = createPageLock(document);
    const shadow = coverShadow(() => lock.set(true));
    expect(shadow.querySelector('iframe')).toBeNull();
    expect(shadow.textContent).toContain('Click the InstaHost button in the toolbar');
    lock.dispose();
  });

  it('holds the page hidden without a lock screen while the state is read', () => {
    const lock = createPageLock(document);
    lock.hold();
    expect(document.documentElement.hasAttribute(LOCKED_ATTR)).toBe(true);
    expect(document.documentElement.querySelector(`[data-instahost="${LOCK_HOST}"]`)).toBeNull();
    lock.set(false);
    expect(document.documentElement.hasAttribute(LOCKED_ATTR)).toBe(false);
    lock.dispose();
  });

  it('hides the page behind a closed lock screen, pauses media, and restores everything', () => {
    document.body.innerHTML = '<main><video></video></main>';
    const video = document.querySelector('video')!;
    const pause = vi.spyOn(video, 'pause').mockImplementation(() => undefined);
    const lock = createPageLock(document);
    lock.set(true);
    const host = document.documentElement.querySelector(`[data-instahost="${LOCK_HOST}"]`) as HTMLElement;
    expect(host).not.toBeNull();
    expect(host.shadowRoot).toBeNull(); // closed: Instagram's scripts cannot reach into it
    expect(document.documentElement.hasAttribute(LOCKED_ATTR)).toBe(true);
    expect(document.querySelector('style[data-instahost="app-lock-style"]')!.textContent).toContain('visibility: hidden');
    expect(pause).toHaveBeenCalled();
    pause.mockClear();
    video.dispatchEvent(new Event('play'));
    expect(pause).toHaveBeenCalledTimes(1);
    lock.set(false);
    expect(document.documentElement.querySelector(`[data-instahost="${LOCK_HOST}"]`)).toBeNull();
    expect(document.querySelector('style[data-instahost="app-lock-style"]')).toBeNull();
    pause.mockClear();
    video.dispatchEvent(new Event('play'));
    expect(pause).not.toHaveBeenCalled();
    lock.dispose();
  });
});

describe('the lock on InstaHost pages', () => {
  it('keeps the page hidden until the state is known, then shows it when there is no lock', async () => {
    const content = document.createElement('div');
    document.body.append(content);
    const gate = installLockGate({ content });
    expect(content.hidden).toBe(true);
    await until(() => !content.hidden);
    expect(content.inert).toBe(false);
    expect(document.querySelector<HTMLFormElement>('.ih-lock-gate')!.hidden).toBe(true);
    gate.dispose();
  });

  it('replaces the page with a passcode form while locked; a wrong passcode is refused, the right one opens it', async () => {
    await setLock('2468', 0, ITER);
    await lockNow();
    const content = document.createElement('div');
    document.body.append(content);
    const onLock = vi.fn();
    const gate = installLockGate({ content, onLock });
    const form = document.querySelector<HTMLFormElement>('.ih-lock-gate')!;
    await until(() => !form.hidden);
    expect(content.hidden && content.inert).toBe(true);
    expect(onLock).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(form.querySelector('input'));
    const input = form.querySelector('input')!;
    input.value = '1357';
    form.requestSubmit();
    await until(() => form.querySelector('[role="status"]')!.textContent === 'That passcode is not right.');
    input.value = '2468';
    form.requestSubmit();
    await until(() => !content.hidden);
    expect(form.hidden).toBe(true);
    expect(input.value).toBe('');
    await lockNow();
    await until(() => content.hidden);
    expect(onLock).toHaveBeenCalledTimes(2);
    gate.dispose();
  });
});

describe('App lock in the dashboard', () => {
  it('turns on with two matching passcodes, locks now, changes the passcode and turns off', async () => {
    const section = createAppLockSection();
    document.body.append(section);
    await until(() => section.querySelector('h3')?.textContent === 'Off');
    const passwords = () => Array.from(section.querySelectorAll<HTMLInputElement>('input[type="password"]'));
    const status = section.querySelector('[role="status"]')!;
    const [pass, repeat] = passwords();
    pass!.value = '2468';
    repeat!.value = '2469';
    section.querySelector<HTMLFormElement>('form')!.requestSubmit();
    expect(status.textContent).toBe('The two passcodes are different.');
    repeat!.value = '2468';
    section.querySelector<HTMLFormElement>('form')!.requestSubmit();
    await until(() => section.querySelector('h3')?.textContent === 'On', 1000);
    expect(status.textContent).toMatch(/App lock is on/);

    Array.from(section.querySelectorAll('button')).find((b) => b.textContent === 'Lock now')!.click();
    await flush();
    const { config, state } = await loadLock();
    expect(isLocked(config, state, Date.now())).toBe(true);

    const select = section.querySelector('select')!;
    select.value = '60';
    select.dispatchEvent(new Event('change'));
    await until(() => /after 1 hour/.test(status.textContent ?? ''));
    expect((await loadLock()).config!.autoLockMinutes).toBe(60);

    const [changeForm, offForm] = Array.from(section.querySelectorAll<HTMLFormElement>('details form'));
    offForm!.querySelector('input')!.value = 'nope';
    offForm!.requestSubmit();
    await until(() => status.textContent === 'That passcode is not right.', 1000);
    const [current, next, again] = Array.from(changeForm!.querySelectorAll('input'));
    current!.value = '2468';
    next!.value = '9999';
    again!.value = '9999';
    changeForm!.requestSubmit();
    await until(() => status.textContent === 'Passcode changed.', 1000);
    expect(await passcodeMatches((await loadLock()).config!, '9999')).toBe(true);
    // The forms now check against the new passcode.
    const offForm2 = Array.from(section.querySelectorAll<HTMLFormElement>('details form'))[1]!;
    offForm2.querySelector('input')!.value = '9999';
    offForm2.requestSubmit();
    await until(() => section.querySelector('h3')?.textContent === 'Off', 1000);
    expect(await lockConfigItem.getValue()).toBeNull();
  });
});
