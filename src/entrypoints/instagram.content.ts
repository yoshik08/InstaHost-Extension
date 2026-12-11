/**
 * Content script on instagram.com. Follows the signed-in account, hosts
 * features with that account's settings and applies the kill switch and
 * settings live. Everything is stopped when the extension is updated,
 * disabled or removed (ctx.onInvalidated).
 */
import { browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { ContentRuntime } from '../core/content-runtime';
import { quietDiagnosticsConsole } from '../core/diagnostics';
import { clearLeftovers } from '../core/leftovers';
import { isContextInvalidated, isDiagnosticsRequest, isStatusRequest, type TabStatus } from '../core/messages';
import { FEATURES } from '../features/catalog';
import { ghostStatus } from '../features/ghost-mode';
import { FEATURE_MODULES } from '../features/runtime';
import { showReloadNote } from '../ui/reload-note';

export default defineContentScript({
  matches: ['https://www.instagram.com/*'],
  runAt: 'document_idle',
  main(ctx) {
    // Firefox injects this script again into open tabs after a reload or update of the add-on, and
    // the old copy's controls and styles are still in the page with nobody to remove them.
    clearLeftovers(document);
    const runtime = new ContentRuntime({ doc: document, win: window, modules: FEATURE_MODULES, catalog: FEATURES });
    runtime.start();

    // The popup asks which account this tab shows and what ghost mode held back. Answered synchronously in both browsers.
    const onMessage = (message: unknown, _sender: unknown, sendResponse: (response: unknown) => void) => {
      if (isStatusRequest(message)) {
        const status: TabStatus = { ...runtime.describeAccount(), ghost: ghostStatus(document) };
        sendResponse(status);
      } else if (isDiagnosticsRequest(message)) {
        sendResponse(runtime.diagnosticsReport());
      }
      return undefined;
    };
    browser.runtime.onMessage.addListener(onMessage);

    let stopped = false;
    const shutdown = () => {
      if (stopped) return;
      stopped = true;
      document.removeEventListener('visibilitychange', checkAlive);
      document.removeEventListener('pointerdown', checkAlive, true);
      quietDiagnosticsConsole();
      try {
        browser.runtime.onMessage.removeListener(onMessage);
      } catch {
        // The extension API is already gone.
      }
      runtime.stop();
      showReloadNote(document);
    };
    // The extension was reloaded or removed under this tab: the first failed call says so, often
    // before ctx.onInvalidated does. Stop everything at once instead of failing on every action; the
    // listener stays so cleanup that touches the dead API stays quiet too.
    const onRejection = (event: PromiseRejectionEvent) => {
      if (!isContextInvalidated(event.reason)) return;
      event.preventDefault();
      shutdown();
    };
    window.addEventListener('unhandledrejection', onRejection);
    ctx.onInvalidated(shutdown);
    // Chrome does not always tell an old content script that its extension was reloaded (seen live,
    // 2026-12-10). Check when the person comes back to the tab or presses anything, never on a timer,
    // so stale controls go away before they can be used.
    const checkAlive = () => {
      let alive = false;
      try {
        alive = Boolean(browser.runtime?.id);
      } catch {
        alive = false;
      }
      if (alive) return;
      shutdown();
    };
    document.addEventListener('visibilitychange', checkAlive);
    document.addEventListener('pointerdown', checkAlive, { capture: true, passive: true });
  },
});

