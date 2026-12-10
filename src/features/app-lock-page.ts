/**
 * The lock screen on instagram.com (privacy.app-lock). While the app lock
 * applies, Instagram's page is hidden (its body gets visibility: hidden, so
 * nothing in it can be seen, clicked or focused) and its media is paused; a
 * cover in a closed shadow root holds the passcode form. The form is not part
 * of Instagram's page: keys typed into instagram.com can be read by the page's
 * own scripts, so the form is InstaHost's own page (unlock.html) in a frame,
 * which Instagram's scripts cannot read. Without a frame URL the cover only
 * says to unlock from the toolbar button.
 */
export const LOCK_HOST = 'app-lock';
/** How long the page stays hidden waiting for the lock state before it is shown anyway. */
export const FAIL_OPEN_MS = 1500;
export const LOCKED_ATTR = 'data-instahost-locked';

const PAGE_STYLE = `html[${LOCKED_ATTR}] body { visibility: hidden !important; }`;

const COVER_STYLE = `
:host { all: initial; position: fixed; inset: 0; z-index: 2147483647; display: grid; place-items: center;
  background: #000; color: #f5f5f5; font: 400 15px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
.card { display: grid; justify-items: center; gap: 12px; width: min(360px, calc(100vw - 32px)); padding: 32px; text-align: center; }
iframe { display: block; width: 100%; height: 170px; border: 0; background: transparent; color-scheme: dark; visibility: hidden; }
iframe.ready { visibility: visible; }
.hint { font-size: 13px; }
svg { width: 40px; height: 40px; color: #0095f6; }
h1 { margin: 0; font-size: 20px; font-weight: 600; }
p { margin: 0; color: #a8a8a8; }
`;

export interface PageLock {
  /** Hide the page without the lock screen, while the lock state is being read. */
  hold(): void;
  /** Show or remove the lock. */
  set(locked: boolean): void;
  readonly locked: boolean;
  dispose(): void;
}

export interface PageLockOptions {
  /** InstaHost's unlock page (unlock.html), framed on the cover so the passcode is typed there. */
  unlockUrl?: string;
}

export function createPageLock(doc: Document, options: PageLockOptions = {}): PageLock {
  const root = doc.documentElement;
  const style = doc.createElement('style');
  style.setAttribute('data-instahost', 'app-lock-style');
  style.textContent = PAGE_STYLE;
  let host: HTMLElement | null = null;
  let locked = false;

  const pauseMedia = (event: Event) => {
    if (locked && event.target instanceof HTMLMediaElement) event.target.pause();
  };
  doc.addEventListener('play', pauseMedia, true);

  const cover = () => {
    const element = doc.createElement('div');
    element.setAttribute('data-instahost', LOCK_HOST);
    const shadow = element.attachShadow({ mode: 'closed' });
    const css = doc.createElement('style');
    css.textContent = COVER_STYLE;
    const card = doc.createElement('div');
    card.className = 'card';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-labelledby', 'lock-title');
    const svgNs = 'http://www.w3.org/2000/svg';
    const icon = doc.createElementNS(svgNs, 'svg');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('aria-hidden', 'true');
    for (const d of ['M6 11h12v9H6z', 'M8.5 11V8a3.5 3.5 0 0 1 7 0v3']) {
      const path = doc.createElementNS(svgNs, 'path');
      path.setAttribute('d', d);
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', 'currentColor');
      path.setAttribute('stroke-width', '1.8');
      path.setAttribute('stroke-linejoin', 'round');
      icon.append(path);
    }
    const title = doc.createElement('h1');
    title.id = 'lock-title';
    title.textContent = 'Instagram is locked';
    card.append(icon, title);
    if (options.unlockUrl) {
      const frame = doc.createElement('iframe');
      frame.src = options.unlockUrl;
      frame.title = 'Unlock with your App lock passcode';
      // No sandbox: a sandboxed frame loses the extension storage the passcode check needs.
      // Shown once loaded, so the page never flashes an empty box.
      frame.addEventListener('load', () => {
        frame.classList.add('ready');
        if (locked) frame.focus();
      });
      const hint = doc.createElement('p');
      hint.className = 'hint';
      hint.textContent = 'The passcode box belongs to InstaHost, not Instagram: Instagram’s page cannot read what you type in it.';
      card.append(frame, hint);
    } else {
      const text = doc.createElement('p');
      text.textContent = 'Click the InstaHost button in the toolbar and enter your passcode to unlock. For your safety, the passcode is never typed into this page.';
      card.append(text);
    }
    shadow.append(css, card);
    return element;
  };

  const apply = () => {
    if (locked) {
      if (!style.isConnected) (doc.head ?? root).append(style);
      root.setAttribute(LOCKED_ATTR, '');
      if (!host) host = cover();
      if (!host.isConnected) root.append(host);
      for (const media of Array.from(doc.querySelectorAll('video, audio'))) (media as HTMLMediaElement).pause();
    } else {
      root.removeAttribute(LOCKED_ATTR);
      host?.remove();
      style.remove();
    }
  };

  return {
    hold() {
      if (!style.isConnected) (doc.head ?? root).append(style);
      root.setAttribute(LOCKED_ATTR, '');
    },
    set(next) {
      locked = next;
      apply();
    },
    get locked() {
      return locked;
    },
    dispose() {
      locked = false;
      apply();
      doc.removeEventListener('play', pauseMedia, true);
    },
  };
}
