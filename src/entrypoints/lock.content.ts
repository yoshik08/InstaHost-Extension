/**
 * App lock on instagram.com, at document_start so Instagram is never shown
 * before the lock is known. The page is hidden until the first storage read
 * says whether the lock applies (normally before the first paint). Runs on
 * its own, outside the feature host and the kill switch: pausing InstaHost is
 * not possible while locked, because the popup and dashboard are locked too.
 */
import { browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { watchLock } from '../core/app-lock';
import { createPageLock, FAIL_OPEN_MS } from '../features/app-lock-page';

export default defineContentScript({
  matches: ['https://www.instagram.com/*'],
  runAt: 'document_start',
  main(ctx) {
    // The passcode is typed in InstaHost's own page, framed on the cover (web-accessible on instagram.com only).
    let unlockUrl: string | undefined;
    try {
      unlockUrl = browser.runtime.getURL('/unlock.html');
    } catch {
      unlockUrl = undefined;
    }
    const lock = createPageLock(document, { unlockUrl });
    // Hidden, without the lock screen, until the lock state is known.
    lock.hold();
    let known = false;
    // If storage never answers, Instagram must stay usable (CLAUDE.md): show it after a moment.
    const failOpen = setTimeout(() => {
      if (!known) lock.set(false);
    }, FAIL_OPEN_MS);
    const stop = watchLock((locked) => {
      known = true;
      lock.set(locked);
    });
    ctx.onInvalidated(() => {
      clearTimeout(failOpen);
      stop();
      lock.dispose();
    });
  },
});
