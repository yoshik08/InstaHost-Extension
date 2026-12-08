/**
 * Content script on instagram.com. Follows the signed-in account, hosts
 * features with that account's settings and applies the kill switch and
 * settings live. Everything is stopped when the extension is updated,
 * disabled or removed (ctx.onInvalidated).
 */
import { browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { ContentRuntime } from '../core/content-runtime';
import { isDiagnosticsRequest, isStatusRequest, type TabStatus } from '../core/messages';
import { FEATURES } from '../features/catalog';
import { ghostStatus } from '../features/ghost-mode';
import { FEATURE_MODULES } from '../features/runtime';

export default defineContentScript({
  matches: ['https://www.instagram.com/*'],
  runAt: 'document_idle',
  main(ctx) {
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

    ctx.onInvalidated(() => {
      browser.runtime.onMessage.removeListener(onMessage);
      runtime.stop();
    });
  },
});
