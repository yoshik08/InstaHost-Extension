/**
 * Content script on instagram.com. Hosts features and applies the kill switch
 * and settings live. Everything is stopped when the extension is updated,
 * disabled or removed (ctx.onInvalidated).
 */
import { defineContentScript } from 'wxt/utils/define-content-script';
import { FeatureHost } from '../core/feature-host';
import { watchState } from '../core/settings/store';
import { FEATURES } from '../features/catalog';
import { FEATURE_MODULES } from '../features/runtime';

export default defineContentScript({
  matches: ['https://www.instagram.com/*'],
  runAt: 'document_idle',
  main(ctx) {
    const host = new FeatureHost(FEATURE_MODULES, FEATURES, { doc: document, win: window });
    let active = true;
    const unwatch = watchState(
      (state) => {
        if (active) host.apply(state);
      },
      { immediate: true },
    );
    ctx.onInvalidated(() => {
      active = false;
      unwatch();
      host.stopAll();
    });
  },
});
