/**
 * Background: reflects the global kill switch on the toolbar icon, and runs
 * local downloads and imports of explicitly selected Instagram media into Gallery.
 */
import { browser } from 'wxt/browser';
import { storage } from 'wxt/utils/storage';
import { defineBackground } from 'wxt/utils/define-background';
import { DownloadManager, type ManagerSnapshot } from '../core/downloads/manager';
import { GALLERY_CHANGED, isDownloadCancel, isDownloadStart, isGallerySave, type GallerySaveResult } from '../core/downloads/protocol';
import { accountKey } from '../core/accounts/directory';
import { isLocked, loadLock, lockNow } from '../core/app-lock';
import { Gallery, IndexedDbBackend } from '../core/gallery/store';
import { saveMedia } from '../core/gallery/save-media';
import { dashboardHash, isOpenDashboard } from '../core/messages';
import { runCommand } from '../core/shortcuts';
import { globalItem, loadSnapshot } from '../core/settings/store';
import { welcomeItem } from '../core/settings/quick';
import { DOWNLOADS } from '../features/catalog';

const jobsItem = storage.defineItem<ManagerSnapshot>('session:downloadJobs');

function startDownloads(): void {
  const downloads = browser.downloads;
  if (!downloads) return;
  const manager = new DownloadManager({
    api: {
      download: (options) => downloads.download(options),
      cancel: (id) => downloads.cancel(id),
    },
    notify: (tabId, update) => {
      void browser.tabs.sendMessage(tabId, update).catch(() => undefined);
    },
    save: (snapshot) => jobsItem.setValue(snapshot).catch(() => undefined),
  });
  // Listeners are registered synchronously so the browser wakes the worker for them.
  downloads.onChanged.addListener((delta) => manager.onChanged(delta));
  browser.runtime.onMessage.addListener((message, sender) => {
    // Only Instagram tabs running InstaHost's content script start downloads.
    const tabId = sender.tab?.id;
    if (tabId === undefined || sender.id !== browser.runtime.id) return undefined;
    if (!sender.url?.startsWith('https://www.instagram.com/')) return undefined;
    if (isDownloadStart(message)) manager.start(message.jobId, tabId, message.files);
    else if (isDownloadCancel(message)) manager.cancel(message.jobId);
    return undefined;
  });
  void jobsItem.getValue().then((snapshot) => manager.restore(snapshot)).catch(() => undefined);
}

function startGallerySaves(): void {
  const gallery = new Gallery(new IndexedDbBackend());
  let saving = false;
  browser.runtime.onMessage.addListener((message, sender, respond) => {
    if (!isGallerySave(message) || sender.id !== browser.runtime.id || sender.tab?.id === undefined
      || sender.frameId !== 0 || !sender.url?.startsWith('https://www.instagram.com/')) return undefined;
    const account = accountKey(message.account);
    if (!account || account !== message.account || saving) {
      respond({ saved: 0, error: saving ? 'busy' : 'unavailable' } satisfies GallerySaveResult);
      return undefined;
    }
    const canSave = async () => {
      const [snapshot, lock] = await Promise.all([loadSnapshot({ account }), loadLock()]);
      return Object.hasOwn(snapshot.directory.accounts, account) && !snapshot.state.killSwitch
        && snapshot.state.values[DOWNLOADS.enabled] === true && !isLocked(lock.config, lock.state, Date.now());
    };
    saving = true;
    void saveMedia(gallery, message, canSave)
      .then((result) => {
        if (result.saved > 0) void browser.runtime.sendMessage({ type: GALLERY_CHANGED, account }).catch(() => undefined);
        respond(result);
      })
      .catch(() => respond({ saved: 0, error: 'disk' } satisfies GallerySaveResult))
      .finally(() => (saving = false));
    return true;
  });
}

export default defineBackground(() => {
  const render = (paused: boolean) => {
    void browser.action.setBadgeText({ text: paused ? 'OFF' : '' });
    void browser.action.setBadgeBackgroundColor({ color: '#5c5e6e' });
    void browser.action.setTitle({ title: paused ? 'InstaHost (paused)' : 'InstaHost' });
  };
  const sync = () => {
    void globalItem.getValue().then((value) => render(value.killSwitch === true));
  };
  // Registered synchronously so the worker or event page is woken for them.
  globalItem.watch((value) => render(value?.killSwitch === true));
  browser.runtime.onStartup.addListener(sync);
  // App lock: every browser start begins locked (src/core/app-lock.ts).
  browser.runtime.onStartup.addListener(() => void lockNow());
  browser.runtime.onInstalled.addListener(sync);
  // First run only: open the welcome screen on the dashboard (src/entrypoints/options/welcome.ts).
  browser.runtime.onInstalled.addListener((details) => {
    if (details.reason !== 'install') return;
    void welcomeItem.setValue('pending').then(() => browser.tabs.create({ url: browser.runtime.getURL('/options.html#welcome') })).catch(() => undefined);
  });
  sync();
  startDownloads();
  startGallerySaves();
  // Keyboard shortcuts (manifest commands); registered synchronously so they wake the worker.
  browser.commands?.onCommand.addListener((command) => {
    void runCommand(command, { openDashboard: () => browser.runtime.openOptionsPage() }).catch(() => undefined);
  });
  // "InstaHost settings" in Instagram's own More menu (src/features/instagram-menu).
  browser.runtime.onMessage.addListener((message, sender) => {
    if (!isOpenDashboard(message) || sender.id !== browser.runtime.id || !sender.url?.startsWith('https://www.instagram.com/')) return undefined;
    const hash = dashboardHash(message);
    // A section opens the dashboard at that card in a new tab; tabs.create needs no extra permission.
    if (hash) void browser.tabs.create({ url: browser.runtime.getURL(`/options.html${hash}`) });
    else void browser.runtime.openOptionsPage();
    return undefined;
  });
});
