/**
 * Background: reflects the global kill switch on the toolbar icon.
 * No network access, no tab access beyond the badge.
 */
import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { globalItem } from '../core/settings/store';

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
  browser.runtime.onInstalled.addListener(sync);
  sync();
});
