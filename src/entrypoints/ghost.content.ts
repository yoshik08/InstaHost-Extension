/**
 * InstaHost's page-world scripts: Ghost mode's shim and the page cache.
 * Ghost mode's page-world half (see src/features/ghost-mode/shim.ts). Runs in
 * Instagram's own JavaScript world at document_start, before Instagram's code,
 * so its fetch, XMLHttpRequest, sendBeacon and WebSocket wrappers are the ones
 * Instagram captures. Inert until InstaHost's content script sends settings:
 * only recognized activity signals ever wait, and only for those settings.
 */
import { defineContentScript } from 'wxt/utils/define-content-script';
import { installGhostShim } from '../features/ghost-mode/shim';
import { installPageCache } from '../instagram/page-cache';

export default defineContentScript({
  matches: ['https://www.instagram.com/*'],
  runAt: 'document_start',
  world: 'MAIN',
  main() {
    installGhostShim(window);
    // What Instagram loads for this page, for Downloads and the profile and story tools (src/instagram/page-cache.ts).
    installPageCache(window);
  },
});
