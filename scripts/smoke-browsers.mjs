// Installs the built extension in the locally installed Chrome and Firefox and
// drives it with the keyboard. Instagram is never contacted: requests to
// https://www.instagram.com/ are answered with the synthetic fixture markup
// from tests/fixtures, so the content script runs on its real match pattern.
//
// Usage: npm run build && node scripts/smoke-browsers.mjs [chrome|firefox|all]
// Paths: CHROME_PATH and FIREFOX_PATH override the default install locations.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { feedPageAs, feedPost, mediaInfoJson, photoSrcset, postWithCounts, profileInfoJson, profilePage, reelItem, sponsoredPost, THEME_FIXTURE_CSS } from '../tests/fixtures/instagram.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const FIREFOX = process.env.FIREFOX_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe';
const FIREFOX_ID = 'instahost@instahost';
const FIREFOX_UUID = '6f1b1d2e-7c43-4f0e-9b6a-2a3c9e0d5b11';
// Two synthetic accounts. The page served for instagram.com shows `fixtureAccount` as signed in.
const ALICE = 'smoke.alice';
const BOB = 'smoke.bob';
let fixtureAccount = ALICE;
let galleryMediaFixture = false;
// Dark appearance with Instagram-like color variables, for the OLED dark checks.
const fixture = () =>
  `<!doctype html><html class="__fb-dark-mode"><head><title>Instagram fixture</title><style>${THEME_FIXTURE_CSS}</style></head><body>${feedPageAs(
    fixtureAccount,
    feedPost('SMOKE111', { href: '/someone/p/SMOKE111/?utm_source=ig_web_copy_link&igsh=abc' }),
    feedPost('SMOKE222'),
  )}</body></html>`;
/** A synthetic profile page, served at /smoke.someone/ for the Profile tools checks. */
const PROFILE_PATH = '/smoke.someone/';
const profileFixture = (username = 'smoke.someone') =>
  `<!doctype html><html class="__fb-dark-mode"><head><title>Instagram fixture</title><style>${THEME_FIXTURE_CSS}</style></head><body>${profilePage(
    username,
  ).replaceAll('fixture.user', fixtureAccount)}</body></html>`;
const CONTROL = '[data-instahost-control="copy-clean-link"]';
const SYNTHETIC_PICTURE =
  '<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080" viewBox="0 0 1080 1080"><rect width="1080" height="1080" fill="#222"/><circle cx="540" cy="540" r="400" fill="#8f89ff"/></svg>';

const results = [];
let step = 'start';
function check(browserName, name, pass, detail = '') {
  results.push({ browser: browserName, check: name, result: pass ? 'pass' : 'FAIL', detail });
}

/** Every request the synthetic Instagram page sent to www.instagram.com, for the ghost mode checks. */
let instagramRequests = [];

async function serveFixture(page) {
  await page.setRequestInterception(true);
  page.on('request', (request) => {
    if (request.url().startsWith('https://www.instagram.com/')) {
      // Only the URL: Firefox's WebDriver BiDi client cannot read request bodies synchronously.
      instagramRequests.push(request.url());
      const path = new URL(request.url()).pathname;
      if (path === '/api/v1/users/web_profile_info/') {
        // A synthetic profile (no numeric id, so Follower analysis still stops), for Profile tools' picture viewer.
        const username = new URL(request.url()).searchParams.get('username') ?? 'someone';
        void request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(profileInfoJson(username)) });
      } else if (galleryMediaFixture && path.startsWith('/api/v1/media/')) {
        void request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(mediaInfoJson('SMOKE111', 'gallery.fixture')) });
      } else if (path.startsWith('/api/')) {
        // Instagram's JSON endpoints: an empty answer, so features report "not available" without any real data.
        void request.respond({ status: 200, contentType: 'application/json', body: '{}' });
      } else {
        void request.respond({ status: 200, contentType: 'text/html; charset=utf-8', body: path === PROFILE_PATH ? profileFixture() : path === `/${fixtureAccount}/` ? profileFixture(fixtureAccount) : fixture() });
      }
    } else if (request.url().startsWith('https://scontent.cdninstagram.com/')) {
      // Synthetic "CDN" pictures: a 1080×1080 drawing, never fetched from Instagram.
      void request.respond({ status: 200, contentType: 'image/svg+xml', body: SYNTHETIC_PICTURE });
    } else if (request.url().startsWith('data:')) {
      void request.continue();
    } else {
      void request.abort();
    }
  });
}

function collectErrors(page, sink) {
  page.on('pageerror', (error) => sink.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') sink.push(`console: ${message.text()}`);
  });
}

const countControls = (page) => page.$$eval(CONTROL, (nodes) => nodes.length);

// Puppeteer's WebDriver BiDi client does not observe navigations into Firefox's
// extension process, so goto() times out although the page loads. For
// moz-extension:// pages, wait for the page's own ready selector instead.
async function openExtensionPage(page, url, readySelector) {
  const isFirefoxExtensionPage = url.startsWith('moz-extension:');
  try {
    await page.goto(url, { timeout: isFirefoxExtensionPage ? 4000 : 30000 });
  } catch (error) {
    if (!isFirefoxExtensionPage) throw error;
  }
  await page.waitForSelector(readySelector, { timeout: 10000 });
}

async function waitForControls(page, expected, timeout = 5000) {
  try {
    // Mutation polling: rAF polling never fires in a background tab.
    await page.waitForFunction((sel, n) => document.querySelectorAll(sel).length === n, {
      timeout,
      polling: 'mutation',
    }, CONTROL, expected);
    return true;
  } catch {
    return false;
  }
}

// Firefox's BiDi cannot activate tabs showing extension pages; input still reaches them.
async function front(page) {
  await page.bringToFront().catch(() => undefined);
}

async function pressSwitch(page, selector) {
  await page.$eval(selector, (control) => {
    const options = control.closest('details');
    if (options) options.open = true;
  });
  await page.focus(selector);
  await page.keyboard.press('Space');
}

const KILL_SWITCH = '.ih-kill .ih-switch';

/**
 * Press the popup's kill switch with the keyboard in a newly opened popup page.
 * A new tab is the active one, which Firefox needs for keyboard input.
 * Returns the page so the caller can read from it, then close it.
 */
async function toggleKillSwitchInNewPopup(browser, base, errors, expectedChecked) {
  const popup = await browser.newPage();
  collectErrors(popup, errors);
  await openExtensionPage(popup, `${base}/popup.html`, KILL_SWITCH);
  await pressSwitch(popup, KILL_SWITCH);
  await popup.waitForFunction(
    (sel, value) => document.querySelector(sel)?.getAttribute('aria-checked') === value,
    { timeout: 3000 },
    KILL_SWITCH,
    String(expectedChecked),
  );
  return popup;
}

/** Open a new popup page and wait until it names `account` (the most recently seen account). */
async function popupShowing(browser, base, errors, account) {
  const popup = await browser.newPage();
  collectErrors(popup, errors);
  await openExtensionPage(popup, `${base}/popup.html`, KILL_SWITCH);
  const shown = await popup
    .waitForFunction(
      (name) => document.querySelector('.ih-account-name')?.textContent === name,
      { timeout: 5000 },
      `@${account}`,
    )
    .then(() => true)
    .catch(() => false);
  return { popup, shown };
}

async function exercise(browserName, browser, base, { restart }) {
  const errors = [];
  fixtureAccount = ALICE;

  // 1. Popup and dashboard open without errors; kill switch by keyboard.
  const popup = await browser.newPage();
  collectErrors(popup, errors);
  step = 'open popup';
  await openExtensionPage(popup, `${base}/popup.html`, KILL_SWITCH);
  check(browserName, 'popup renders', true);
  // The switch exists before the popup has read its state (and the App lock's): wait for the state, not just the element.
  check(
    browserName,
    'popup: InstaHost starts active',
    await popup
      .waitForFunction((sel) => document.querySelector(sel)?.getAttribute('aria-checked') === 'true' && !document.querySelector('#app').hidden, { timeout: 5000, polling: 100 }, KILL_SWITCH)
      .then(() => true)
      .catch(() => false),
  );

  const instagram = await browser.newPage();
  const instagramLog = [];
  collectErrors(instagram, instagramLog);
  instagram.on('console', (message) => {
    if (message.type() === 'warn' || message.type() === 'warning') instagramLog.push(`warn: ${message.text()}`);
  });
  await serveFixture(instagram);
  step = 'open instagram fixture';
  await instagram.goto('https://www.instagram.com/');
  check(browserName, 'content script adds one button per post (2)', await waitForControls(instagram, 2));
  const firstButtonLabel = await instagram
    .$eval(CONTROL, (el) => el.getAttribute('aria-label'))
    .catch(() => null);
  check(browserName, 'button has accessible name', firstButtonLabel === 'Copy clean link', String(firstButtonLabel));

  step = 'click control';
  await front(instagram);
  await instagram.click(CONTROL);
  const state = await instagram
    .waitForFunction((sel) => {
      const value = document.querySelector(sel)?.getAttribute('data-state');
      return value && value !== 'idle' ? value : false;
    }, { timeout: 3000 }, CONTROL)
    .then((handle) => handle.jsonValue())
    .catch(() => 'idle');
  check(browserName, 'click copies (button reports copied)', state === 'copied', `data-state=${state}`);
  const clipboard = await instagram
    .evaluate(() => navigator.clipboard.readText())
    .catch((error) => `unreadable: ${error instanceof Error ? error.message : String(error)}`);
  results.push({
    browser: browserName,
    check: 'clipboard holds the clean link (informational)',
    result: clipboard === 'https://www.instagram.com/p/SMOKE111/' ? 'pass' : 'info',
    detail: String(clipboard).slice(0, 80),
  });

  step = 'pause from popup';
  const pausedPopup = await toggleKillSwitchInNewPopup(browser, base, errors, false);
  check(browserName, 'kill switch: removes buttons live, no reload', await waitForControls(instagram, 0));
  const leftovers = await instagram.$$eval('[data-instahost]', (nodes) => nodes.length);
  check(browserName, 'kill switch: no InstaHost nodes or styles remain', leftovers === 0, `${leftovers} nodes`);
  const badge = await pausedPopup.evaluate(() => (globalThis.browser ?? globalThis.chrome).action.getBadgeText({}));
  check(browserName, 'kill switch: toolbar badge shows OFF', badge === 'OFF', `badge=${JSON.stringify(badge)}`);
  await pausedPopup.close();
  const nativeStillWorks = await instagram.evaluate(() => {
    let clicked = false;
    const share = document.querySelector('[data-test="share-SMOKE111"]');
    share?.addEventListener('click', () => (clicked = true), { once: true });
    share?.click();
    return clicked;
  });
  check(browserName, 'kill switch: native share control still receives clicks', nativeStillWorks);

  step = 'resume from popup';
  const resumedPopup = await toggleKillSwitchInNewPopup(browser, base, errors, true);
  check(browserName, 'resume: buttons return live', await waitForControls(instagram, 2));
  await resumedPopup.close();

  // 2. Dashboard: keyboard search and a keyboard settings change.
  const dashboard = await browser.newPage();
  collectErrors(dashboard, errors);
  step = 'open dashboard';
  await openExtensionPage(dashboard, `${base}/options.html`, '#feature-copyCleanLink');
  check(browserName, 'dashboard renders', true);
  await dashboard.keyboard.press('/');
  const searchFocused = await dashboard.evaluate(() => document.activeElement?.id === 'dashboard-search');
  check(browserName, 'dashboard: "/" focuses search', searchFocused);
  await dashboard.keyboard.type('reals');
  const typoHit = await dashboard
    .waitForFunction(() => document.querySelector('#search-results [data-setting="copyCleanLink.inReels"]'), {
      timeout: 3000,
    })
    .then(() => true)
    .catch(() => false);
  check(browserName, 'dashboard: typo search "reals" finds the reels option', typoHit);
  await dashboard.keyboard.press('Escape');

  const postsSwitch = '#feature-copyCleanLink [data-setting="copyCleanLink.inPosts"] .ih-switch';
  await pressSwitch(dashboard, postsSwitch);
  check(browserName, 'keyboard setting change: post buttons removed live', await waitForControls(instagram, 0));

  // 3. PRD check 4 on the synthetic page: settings stay with the account they were made for.
  step = 'accounts: popup names the account';
  {
    const { popup: accountPopup, shown } = await popupShowing(browser, base, errors, ALICE);
    check(browserName, `popup names the signed-in account (@${ALICE})`, shown);
    // The real popup asks the Instagram tab under it. Send the same message from an extension page.
    const answer = await accountPopup.evaluate(async () => {
      const api = globalThis.browser ?? globalThis.chrome;
      const [tab] = await api.tabs.query({ url: 'https://www.instagram.com/*' });
      if (!tab?.id) return 'no instagram tab';
      return api.tabs.sendMessage(tab.id, { type: 'instahost:status' });
    }).catch((error) => `error: ${error instanceof Error ? error.message : String(error)}`);
    check(
      browserName,
      'content script answers the popup with the tab’s account',
      answer?.account === ALICE,
      JSON.stringify(answer),
    );
    await accountPopup.close();
  }

  step = 'accounts: switch to the second account';
  fixtureAccount = BOB;
  await instagram.reload();
  check(
    browserName,
    'account switch: second account starts with its own defaults (2 buttons)',
    await waitForControls(instagram, 2),
  );
  const listed = await dashboard
    .waitForFunction(
      (a, b) => document.querySelector(`#profiles [data-account="${a}"]`) && document.querySelector(`#profiles [data-account="${b}"]`),
      { timeout: 5000 },
      ALICE,
      BOB,
    )
    .then(() => true)
    .catch(() => false);
  check(browserName, 'dashboard lists both accounts under Profiles and accounts', listed);

  step = 'accounts: back to the first account';
  fixtureAccount = ALICE;
  await instagram.reload();
  {
    // The popup naming Alice again proves the content script ran on the reloaded page.
    const { popup: backPopup, shown } = await popupShowing(browser, base, errors, ALICE);
    await new Promise((resolve) => setTimeout(resolve, 750));
    const count = await countControls(instagram);
    check(
      browserName,
      'account switch back: first account keeps its change (0 buttons)',
      shown && count === 0,
      `popup named ${ALICE}: ${shown}; buttons: ${count}`,
    );

    step = 'accounts: switch profile from the popup';
    await backPopup.select('#profile-select', `acct-${BOB}`);
    check(
      browserName,
      "popup profile switch: Alice on Bob's profile shows buttons live (2)",
      await waitForControls(instagram, 2),
    );
    await backPopup.select('#profile-select', 'default');
    check(browserName, 'popup profile switch back: buttons removed live (0)', await waitForControls(instagram, 0));
    await backPopup.close();
  }

  // 4. OLED dark: on by default, real cascade of the !important variable overrides, keyboard toggle, kill switch.
  step = 'oled: always on';
  const themeState = () =>
    instagram.evaluate(() => {
      const style = getComputedStyle(document.body);
      return {
        attr: document.documentElement.hasAttribute('data-instahost-oled'),
        secondary: style.getPropertyValue('--ig-secondary-background').trim(),
        elevated: style.getPropertyValue('--ig-elevated-background').trim(),
        text: style.getPropertyValue('--ig-primary-text').trim(),
        light: style.getPropertyValue('--surface-background').trim(),
        body: style.backgroundColor,
      };
    });
  const waitForOled = (on) =>
    instagram
      .waitForFunction((value) => document.documentElement.hasAttribute('data-instahost-oled') === value, {
        timeout: 5000,
        polling: 'mutation',
      }, on)
      .then(() => true)
      .catch(() => false);
  // Full OLED is the default: black from the first paint, menus included.
  await waitForOled(true);
  const byDefault = await themeState();
  check(
    browserName,
    'OLED dark (default, Full OLED): dark grey surfaces and menus are black; text and light surfaces untouched',
    byDefault.attr &&
      byDefault.secondary === '0, 0, 0' &&
      byDefault.elevated === '0, 0, 0' &&
      byDefault.body === 'rgb(0, 0, 0)' &&
      byDefault.text === '245, 245, 245' &&
      byDefault.light === '#e4e6eb',
    JSON.stringify(byDefault),
  );
  const alwaysOn = await dashboard.evaluate(() => {
    const card = document.querySelector('#feature-oledTheme');
    return { switch: Boolean(card?.querySelector('.ih-switch')), label: card?.querySelector('.ih-always-on')?.textContent };
  });
  check(browserName, 'OLED dark: always on, the dashboard shows no switch for it', !alwaysOn.switch && alwaysOn.label === 'Always on', JSON.stringify(alwaysOn));
  const dashboardTheme = await dashboard.evaluate(() => {
    const title = getComputedStyle(document.querySelector('.ih-settings-intro'));
    return { canvas: getComputedStyle(document.body).backgroundColor, masthead: title.backgroundColor, shadow: title.boxShadow };
  });
  check(browserName, 'InstaHost settings uses its paper canvas, lavender masthead and offset shadow',
    dashboardTheme.canvas === 'rgb(248, 243, 231)' && dashboardTheme.masthead === 'rgb(216, 197, 255)' && dashboardTheme.shadow !== 'none',
    JSON.stringify(dashboardTheme));

  step = 'oled: kill switch';
  const pausedAgain = await toggleKillSwitchInNewPopup(browser, base, errors, false);
  const restoredByPause = (await waitForOled(false)) && (await themeState()).secondary === '18, 18, 18';
  check(browserName, "OLED dark: kill switch restores Instagram's colors live", restoredByPause);
  await pausedAgain.close();
  const resumedAgain = await toggleKillSwitchInNewPopup(browser, base, errors, true);
  check(browserName, 'OLED dark: resume applies it again', await waitForOled(true));
  await resumedAgain.close();


  // 5. Ghost mode: what actually leaves the browser, observed at the network layer.
  step = 'ghost: signals with ghost mode off';
  const GHOST_SWITCH = '.ih-qa-ghost .ih-switch';
  const sendSignals = async () => {
    instagramRequests = [];
    const page = await instagram.evaluate(async () => {
      const story = await fetch('/api/graphql?smoke=story', {
        method: 'POST',
        body: 'fb_api_req_friendly_name=PolarisStoriesV3SeenMutation&variables=%7B%7D',
      }).then((r) => r.status, (e) => `error ${e.message}`);
      const read = await new Promise((resolve) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', '/api/graphql?smoke=read');
        xhr.setRequestHeader('X-FB-Friendly-Name', 'useIGDMarkThreadAsReadMutation');
        xhr.onload = () => resolve(xhr.status);
        xhr.onerror = () => resolve('error');
        xhr.send('variables=%7B%7D');
      });
      // A forwarded frame reaches the native send, which rejects this stand-in socket.
      let typing;
      try {
        WebSocket.prototype.send.call({ url: 'wss://edge-chat.instagram.com/chat' }, '{"payload":"{\\"is_typing\\":1}"}');
        typing = 'held back';
      } catch {
        typing = 'sent';
      }
      const other = await fetch('/api/graphql?smoke=other', {
        method: 'POST',
        body: 'fb_api_req_friendly_name=PolarisFeedTimelineQuery',
      }).then((r) => r.status, (e) => `error ${e.message}`);
      return { story, read, typing, other };
    });
    await new Promise((resolve) => setTimeout(resolve, 300));
    const reached = (marker) => instagramRequests.some((url) => url.includes(`smoke=${marker}`));
    return { ...page, storyReached: reached('story'), readReached: reached('read'), otherReached: reached('other') };
  };
  const shimConfig = () =>
    instagram.evaluate(() => window[Symbol.for('instahost.ghost-shim')]?.config ?? 'no shim');
  const waitForShim = (enabled) =>
    instagram
      .waitForFunction(
        (on) => {
          const config = window[Symbol.for('instahost.ghost-shim')]?.config;
          return config && config.storySeen === on && config.dmRead === on && config.typing === on;
        },
        // Interval polling: animation frames never fire in a background tab, and no DOM changes.
        { timeout: 5000, polling: 100 },
        enabled,
      )
      .then(() => true)
      .catch(() => false);

  const offResult = await sendSignals();
  check(
    browserName,
    'ghost mode off (default): story view, read receipt and typing are sent',
    offResult.storyReached && offResult.readReached && offResult.typing === 'sent' && offResult.otherReached,
    JSON.stringify(offResult),
  );

  step = 'ghost: turn on from the popup';
  {
    const ghostPopup = await browser.newPage();
    collectErrors(ghostPopup, errors);
    await openExtensionPage(ghostPopup, `${base}/popup.html`, GHOST_SWITCH);
    await pressSwitch(ghostPopup, GHOST_SWITCH);
    check(browserName, 'ghost mode: popup switch by keyboard reaches the page script', await waitForShim(true), JSON.stringify(await shimConfig()));
    await ghostPopup.close();
  }
  const onResult = await sendSignals();
  check(
    browserName,
    'ghost mode on: story view, read receipt and typing never reach the network',
    !onResult.storyReached && !onResult.readReached && onResult.typing === 'held back',
    JSON.stringify(onResult),
  );
  check(
    browserName,
    'ghost mode on: Instagram gets a normal 200 and other requests still go out',
    onResult.story === 200 && onResult.read === 200 && onResult.otherReached && onResult.other === 200,
    JSON.stringify(onResult),
  );
  {
    const statusPage = await browser.newPage();
    await openExtensionPage(statusPage, `${base}/popup.html`, KILL_SWITCH);
    const status = await statusPage
      .evaluate(async () => {
        const api = globalThis.browser ?? globalThis.chrome;
        const [tab] = await api.tabs.query({ url: 'https://www.instagram.com/*' });
        return api.tabs.sendMessage(tab.id, { type: 'instahost:status' });
      })
      .catch((error) => ({ error: String(error) }));
    const held = status?.ghost?.held;
    check(
      browserName,
      'ghost mode: the tab reports what it held back (for the popup)',
      status?.ghost?.shim === true && held?.storySeen >= 1 && held?.dmRead >= 1 && held?.typing >= 1,
      JSON.stringify(status?.ghost ?? status),
    );
    await statusPage.close();
  }

  step = 'ghost: kill switch';
  {
    const paused = await toggleKillSwitchInNewPopup(browser, base, errors, false);
    const released = await waitForShim(false);
    const pausedResult = await sendSignals();
    check(
      browserName,
      'ghost mode: kill switch lets every signal through again',
      released && pausedResult.storyReached && pausedResult.readReached && pausedResult.typing === 'sent',
      JSON.stringify(pausedResult),
    );
    await paused.close();
    const resumed = await toggleKillSwitchInNewPopup(browser, base, errors, true);
    check(browserName, 'ghost mode: resume holds signals back again', await waitForShim(true));
    await resumed.close();
  }

  step = 'ghost: turn off from the popup';
  {
    const ghostPopup = await browser.newPage();
    collectErrors(ghostPopup, errors);
    await openExtensionPage(ghostPopup, `${base}/popup.html`, GHOST_SWITCH);
    await pressSwitch(ghostPopup, GHOST_SWITCH);
    const off = await waitForShim(false);
    const afterOff = await sendSignals();
    check(
      browserName,
      'ghost mode turned off: signals are sent again',
      off && afterOff.storyReached && afterOff.readReached && afterOff.typing === 'sent',
      JSON.stringify(afterOff),
    );
    await ghostPopup.close();
  }

  // 6. The ghost button inside Instagram's page.
  step = 'ghost button: present and operable by keyboard';
  const buttonState = () =>
    instagram.evaluate(() => {
      const host = document.documentElement.querySelector('[data-instahost="ghost-button"]');
      const root = host?.shadowRoot;
      if (!root) return null;
      return {
        parent: host.parentElement === document.documentElement,
        pressed: root.querySelector('.ghost')?.getAttribute('aria-pressed'),
        name: root.querySelector('.ghost')?.getAttribute('aria-label'),
        panelOpen: root.querySelector('.panel')?.hidden === false,
        position: getComputedStyle(host).position,
        focused: root.activeElement?.className ?? null,
      };
    });
  const waitForButton = (test) =>
    instagram
      .waitForFunction(
        (testSource) => {
          const host = document.documentElement.querySelector('[data-instahost="ghost-button"]');
          return new Function('host', `return (${testSource})(host)`)(host);
        },
        { timeout: 5000, polling: 100 },
        test.toString(),
      )
      .then(() => true)
      .catch(() => false);
  const present = await waitForButton((host) => Boolean(host?.shadowRoot?.querySelector('.ghost')));
  const initial = await buttonState();
  check(
    browserName,
    'ghost button: in the page, on <html>, fixed, named, ghost mode off',
    present && initial?.parent && initial.position === 'fixed' && initial.name === 'Ghost mode' && initial.pressed === 'false',
    JSON.stringify(initial),
  );
  await front(instagram);
  await instagram.evaluate(() =>
    document.documentElement.querySelector('[data-instahost="ghost-button"]').shadowRoot.querySelector('.ghost').focus(),
  );
  await instagram.keyboard.press('Enter');
  const turnedOn = (await waitForShim(true)) && (await waitForButton((host) => host?.hasAttribute('data-on')));
  const viaButton = await sendSignals();
  check(
    browserName,
    'ghost button: Enter turns ghost mode on; signals stay off the network',
    turnedOn && !viaButton.storyReached && !viaButton.readReached && viaButton.typing === 'held back',
    JSON.stringify(viaButton),
  );
  // Counts cover the page's lifetime: the ghost mode checks above already held back 3 here.
  const counted = await waitForButton((host) => Number(host?.shadowRoot?.querySelector('.count')?.textContent) >= 6);
  const shown = await instagram.evaluate(
    () => document.documentElement.querySelector('[data-instahost="ghost-button"]')?.shadowRoot?.querySelector('.count')?.textContent,
  );
  check(browserName, 'ghost button: count includes the 3 signals just held back (3 earlier + 3)', counted, `count=${shown}`);
  await instagram.evaluate(() =>
    document.documentElement.querySelector('[data-instahost="ghost-button"]').shadowRoot.querySelector('.more').focus(),
  );
  await instagram.keyboard.press('Enter');
  const opened = await buttonState();
  await instagram.keyboard.press('Escape');
  const closed = await buttonState();
  check(
    browserName,
    'ghost button: chevron opens the panel with focus inside; Escape closes it',
    opened?.panelOpen && opened.focused === 'switch' && closed && !closed.panelOpen && closed.focused === 'more',
    JSON.stringify({ opened, closed }),
  );
  {
    const paused = await toggleKillSwitchInNewPopup(browser, base, errors, false);
    const gone = await waitForButton((host) => host === null);
    check(browserName, 'ghost button: kill switch removes it', gone);
    await paused.close();
    const resumed = await toggleKillSwitchInNewPopup(browser, base, errors, true);
    await waitForButton((host) => Boolean(host));
    await resumed.close();
  }
  // Leave ghost mode off for the checks that follow.
  await instagram.evaluate(() =>
    document.documentElement.querySelector('[data-instahost="ghost-button"]').shadowRoot.querySelector('.ghost').click(),
  );
  check(browserName, 'ghost button: a click turns ghost mode off again', await waitForShim(false));

  // 7. Clean feed (PRD check 6), video speed and confirm actions, inside Instagram's page.
  step = 'clean feed: sponsored post hidden by default';
  await instagram.evaluate((html) => document.querySelector('.feed').insertAdjacentHTML('beforeend', html), sponsoredPost('SMOKEAD'));
  const adHidden = (value) =>
    instagram
      .waitForFunction(
        (want) => {
          const ad = document.querySelector('[data-test="post-SMOKEAD"]');
          return ad && (ad.getAttribute('data-instahost-hidden') === 'sponsored') === want && (getComputedStyle(ad).display === 'none') === want;
        },
        { timeout: 5000, polling: 100 },
        value,
      )
      .then(() => true)
      .catch(() => false);
  check(browserName, 'clean feed: a sponsored post disappears by default', await adHidden(true));
  const CLEAN_SWITCH = '#feature-cleanFeed .ih-card-head .ih-switch';
  await front(dashboard);
  await pressSwitch(dashboard, CLEAN_SWITCH);
  const back = await adHidden(false);
  await pressSwitch(dashboard, CLEAN_SWITCH);
  const again = await adHidden(true);
  check(browserName, 'PRD check 6: turning Clean feed off by keyboard brings the post back; on hides it again', back && again);

  step = 'fewer distractions';
  await instagram.evaluate((html) => document.querySelector('.feed').insertAdjacentHTML('beforeend', html), postWithCounts('SMOKECNT'));
  const countHidden = (value) =>
    instagram
      .waitForFunction(
        (want) => {
          const count = document.querySelector('[data-test="like-count-SMOKECNT"]');
          const year = document.querySelector('[data-test="caption-year-SMOKECNT"]');
          return count && year && (getComputedStyle(count).display === 'none') === want && getComputedStyle(year).display !== 'none';
        },
        { timeout: 5000, polling: 100 },
        value,
      )
      .then(() => true)
      .catch(() => false);
  const QUIET_SWITCH = '#feature-distractions .ih-card-head .ih-switch';
  const offByDefault = await countHidden(false);
  await front(dashboard);
  await pressSwitch(dashboard, QUIET_SWITCH);
  const quietOn = await countHidden(true);
  await pressSwitch(dashboard, QUIET_SWITCH);
  const quietOff = await countHidden(false);
  check(
    browserName,
    'fewer distractions: off by default; on by keyboard hides a like count but not a caption number; off shows it again',
    offByDefault && quietOn && quietOff,
    JSON.stringify({ offByDefault, quietOn, quietOff }),
  );

  step = 'video speed';
  await instagram.evaluate(
    (html) => document.querySelector('.feed').insertAdjacentHTML('beforeend', html),
    reelItem('SMOKEV', { withCaptionOverlay: true }),
  );
  const speedButton = await instagram
    .waitForFunction(() => document.querySelector('[data-test="video-SMOKEV"] [data-instahost-control="video-speed"]'), {
      timeout: 5000,
      polling: 100,
    })
    .then(() => true)
    .catch(() => false);
  // No front(instagram) here: Firefox cannot re-activate the dashboard tab afterwards for keyboard input.
  const speed = await instagram.evaluate(() => {
    const button = document.querySelector('[data-test="video-SMOKEV"] [data-instahost-control="video-speed"]');
    button?.click();
    const video = document.querySelector('[data-test="video-el-SMOKEV"]');
    return { rate: video?.playbackRate, label: button?.textContent };
  });
  check(browserName, 'video speed: button on the reel changes its speed to 1.25×', speedButton && speed.rate === 1.25 && speed.label === '1.25×', JSON.stringify(speed));
  const placement = await instagram.evaluate(() => {
    const player = document.querySelector('[data-test="video-SMOKEV"]');
    const button = player.querySelector('[data-instahost-control="video-speed"]')?.getBoundingClientRect();
    if (!button) return null;
    const mute = player.querySelector('[data-test="audio-SMOKEV"]').getBoundingClientRect();
    const caption = player.querySelector('[data-test="caption-SMOKEV"]').getBoundingClientRect();
    return {
      muteGap: mute.left - button.right,
      bottomOffset: mute.bottom - button.bottom,
      captionGap: button.left - caption.right,
    };
  });
  check(
    browserName,
    'video speed: button sits beside mute and clears the reel caption',
    placement !== null && Math.abs(placement.muteGap - 8) < 1 && Math.abs(placement.bottomOffset) < 1 && placement.captionGap >= 0,
    JSON.stringify(placement),
  );

  step = 'video controls';
  const videoControls = await instagram.evaluate(() => {
    const player = document.querySelector('[data-test="video-SMOKEV"]');
    const seek = player?.querySelector('[data-instahost-control="video-seek"] input');
    const pip = player?.querySelector('[data-instahost-control="video-pip"]');
    return {
      seekName: seek?.getAttribute('aria-label') ?? null,
      seekType: seek?.getAttribute('type') ?? null,
      pipSupported: document.pictureInPictureEnabled === true,
      pipShown: Boolean(pip),
      pipName: pip?.getAttribute('aria-label') ?? null,
      pipInStrip: pip?.parentElement?.hasAttribute('data-instahost-strip') ?? null,
    };
  });
  check(browserName, 'video controls: named seek bar on the reel', videoControls.seekName === 'Seek video' && videoControls.seekType === 'range', JSON.stringify(videoControls));
  check(
    browserName,
    'video controls: picture-in-picture button only where the page may open it, in the strip',
    videoControls.pipSupported ? videoControls.pipShown && videoControls.pipName === 'Picture in picture' && videoControls.pipInStrip === true : !videoControls.pipShown,
    JSON.stringify(videoControls),
  );

  step = 'downloads';
  const downloadButton = await instagram.evaluate(() => {
    const button = document.querySelector('[data-test="post-SMOKE222"] [data-instahost-control="download"]');
    if (!button) return null;
    const previous = button.previousElementSibling;
    // Copy clean link is off in posts by now (the persistence check turned it off), so Share comes right before.
    return {
      name: button.getAttribute('aria-label'),
      after: previous?.getAttribute('data-instahost-control') ?? (previous?.querySelector('svg[aria-label="Share Post"], svg[aria-label="Share"]') ? 'share' : null),
    };
  });
  check(browserName, 'downloads: named button right after Share (or Copy clean link) in a post', downloadButton?.name === 'Download' && ['share', 'copy-clean-link'].includes(downloadButton.after), JSON.stringify(downloadButton));
  const before = instagramRequests.length;
  const destinations = await instagram.evaluate(() => {
    document.querySelector('[data-test="post-SMOKE222"] [data-instahost-control="download"]')?.click();
    return [...document.querySelector('[data-instahost="download-menu"]').shadowRoot.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent);
  });
  check(browserName, 'downloads: the icon opens two destinations before fetching media',
    JSON.stringify(destinations) === JSON.stringify(['Download locally', 'Save to Gallery']) && instagramRequests.length === before,
    JSON.stringify(destinations));
  await instagram.evaluate(() => document.querySelector('[data-instahost="download-menu"]').shadowRoot.querySelector('[data-id="local"]').click());
  const downloadAnswer = await instagram
    .waitForFunction(() => document.querySelector('[data-test="post-SMOKE222"] [data-instahost-control="download"]')?.getAttribute('data-state') === 'error', { timeout: 5000, polling: 100 })
    .then(() => instagram.evaluate(() => document.querySelector('[data-test="post-SMOKE222"] [data-instahost-control="download"]').getAttribute('aria-label')))
    .catch(() => null);
  const lookups = instagramRequests.slice(before).filter((url) => url.includes('/api/v1/media/'));
  check(
    browserName,
    'downloads: one media-info lookup on click; an empty answer is explained, nothing downloaded',
    lookups.length === 1 && downloadAnswer === "Couldn't read this post's files",
    JSON.stringify({ lookups, downloadAnswer }),
  );

  step = 'confirm actions';
  const CONFIRM_SWITCH = '#feature-confirmActions .ih-card-head .ih-switch';
  await front(dashboard);
  await pressSwitch(dashboard, CONFIRM_SWITCH);
  const confirmReady = await instagram
    .waitForFunction(() => document.documentElement.querySelector('[data-instahost="confirm-actions"]'), { timeout: 10000, polling: 100 })
    .then(() => true)
    .catch(() => false);
  const held = await instagram.evaluate(() => {
    const host = document.documentElement.querySelector('[data-instahost="confirm-actions"]');
    if (!host?.shadowRoot) return { error: host ? 'no shadow root' : 'feature not running' };
    let likes = 0;
    const like = document.querySelector('[data-test="like-SMOKE222"]');
    like.addEventListener('click', () => likes++);
    like.click();
    const root = host.shadowRoot;
    const asked = root.querySelector('p')?.textContent;
    const before = likes;
    root.querySelector('.confirm')?.click();
    return { asked, before, after: likes };
  });
  check(
    browserName,
    'confirm actions: a like waits for "Like this post?" and happens once after confirming',
    confirmReady && held.asked === 'Like this post?' && held.before === 0 && held.after === 1,
    `${JSON.stringify(held)} switch=${await dashboard.$eval(CONFIRM_SWITCH, (el) => el.getAttribute('aria-checked')).catch(() => '?')} log=${instagramLog.filter((l) => l.includes('InstaHost')).join(' | ').slice(0, 300)}`,
  );
  await front(dashboard);
  await pressSwitch(dashboard, CONFIRM_SWITCH);

  // Prove the error capture works on extension pages before trusting "no errors".
  await dashboard.evaluate(() => console.error('instahost-smoke-probe'));
  await new Promise((resolve) => setTimeout(resolve, 500));
  const captureWorks = errors.some((entry) => entry.includes('instahost-smoke-probe'));
  const realErrors = errors.filter((entry) => !entry.includes('instahost-smoke-probe'));
  if (captureWorks) {
    check(browserName, 'no errors in popup or dashboard', realErrors.length === 0, realErrors.join(' | '));
  } else {
    results.push({
      browser: browserName,
      check: 'no errors in popup or dashboard',
      result: 'info',
      detail: 'not verifiable: the harness receives no console events from extension pages in this browser',
    });
  }

  step = 'profile tools';
  await instagram.goto(`https://www.instagram.com${PROFILE_PATH}`);
  const profileButton = await instagram
    .waitForFunction(() => document.querySelector('[data-instahost-control="profile-menu"]'), { timeout: 10000, polling: 100 })
    .then(() => true)
    .catch(() => false);
  const profileTools = await instagram.evaluate(() => {
    const button = document.querySelector('[data-instahost-control="profile-menu"]');
    button?.click();
    const root = document.documentElement.querySelector('[data-instahost="profile-menu"]')?.shadowRoot;
    const followers = document.querySelector('[data-test="followers-count"]');
    return {
      name: button?.getAttribute('aria-label') ?? null,
      expanded: button?.getAttribute('aria-expanded') ?? null,
      items: root ? Array.from(root.querySelectorAll('[role="menuitem"]'), (b) => b.firstChild?.textContent) : [],
      exactCount: followers ? getComputedStyle(followers, '::before').content : null,
    };
  });
  check(
    browserName,
    'profile tools: menu button beside the username opens a menu with the copy items',
    profileButton && profileTools.name === 'Profile tools' && profileTools.expanded === 'true' && profileTools.items.includes('Copy username'),
    JSON.stringify(profileTools),
  );
  check(browserName, 'profile tools: "12.5K" followers shows the exact "12,534"', profileTools.exactCount === '"12,534"', JSON.stringify(profileTools.exactCount));

  step = 'profile picture viewer';
  await instagram.waitForFunction(
    () => {
      const root = document.documentElement.querySelector('[data-instahost="profile-menu"]')?.shadowRoot;
      return Array.from(root?.querySelectorAll('[role="menuitem"]') ?? []).some((b) => b.textContent.startsWith('View profile picture') && b.getAttribute('aria-disabled') !== 'true');
    },
    { timeout: 5000, polling: 100 },
  ).catch(() => undefined);
  await instagram.evaluate(() => {
    const root = document.documentElement.querySelector('[data-instahost="profile-menu"]').shadowRoot;
    Array.from(root.querySelectorAll('[role="menuitem"]')).find((b) => b.textContent.startsWith('View profile picture'))?.click();
  });
  const viewerShown = await instagram
    .waitForFunction(
      () => {
        const img = document.documentElement.querySelector('[data-instahost="image-viewer"]')?.shadowRoot?.querySelector('img');
        return img && img.complete && img.naturalWidth > 0;
      },
      { timeout: 5000, polling: 100 },
    )
    .then(() =>
      instagram.evaluate(() => {
        const root = document.documentElement.querySelector('[data-instahost="image-viewer"]').shadowRoot;
        const img = root.querySelector('img').getBoundingClientRect();
        const fits = img.top >= 0 && img.left >= 0 && img.bottom <= innerHeight && img.right <= innerWidth;
        root.querySelector('button[aria-label="Zoom in"]').click();
        const zoomed = getComputedStyle(root.querySelector('img')).transform;
        root.querySelector('[role="dialog"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        return {
          fits,
          zoomed: zoomed !== 'none',
          closed: document.documentElement.querySelector('[data-instahost="image-viewer"]').hidden,
          focusBack: document.activeElement?.getAttribute('data-instahost-control') ?? null,
        };
      }),
    )
    .catch((error) => ({ error: String(error).slice(0, 100) }));
  check(
    browserName,
    'profile tools: "View profile picture" shows the full-size picture fitted to the window, zooms, and Escape returns focus to the menu button',
    viewerShown.fits && viewerShown.zoomed && viewerShown.closed && viewerShown.focusBack === 'profile-menu',
    JSON.stringify(viewerShown),
  );

  step = 'watchlist';
  const WATCH_SWITCH = '#feature-watchlist .ih-card-head .ih-switch';
  await instagram.keyboard.press('Escape');
  await dashboard.evaluate((sel) => document.querySelector(sel).click(), WATCH_SWITCH);
  const watchButton = await instagram
    .waitForFunction(() => document.querySelector('[data-instahost-control="watch-profile"]')?.getAttribute('aria-label'), { timeout: 10000, polling: 100 })
    .then((handle) => handle.jsonValue())
    .catch(() => null);
  const watchRequestsBefore = instagramRequests.filter((url) => url.includes('web_profile_info')).length;
  await instagram.evaluate(() => document.querySelector('[data-instahost-control="watch-profile"]')?.click());
  const watching = await instagram
    .waitForFunction(() => document.querySelector('[data-instahost-control="watch-profile"]')?.getAttribute('aria-pressed') === 'true', { timeout: 5000, polling: 100 })
    .then(() => true)
    .catch(() => false);
  const inDashboard = await dashboard
    .waitForFunction(() => Array.from(document.querySelectorAll('#watchlist .ih-list-title')).some((a) => a.textContent === '@smoke.someone'), { timeout: 5000, polling: 100 })
    .then(() => true)
    .catch(() => false);
  await new Promise((resolve) => setTimeout(resolve, 500));
  const watchLookups = instagramRequests.filter((url) => url.includes('web_profile_info')).length - watchRequestsBefore;
  await dashboard.evaluate((sel) => document.querySelector(sel).click(), WATCH_SWITCH);
  const watchGone = await instagram
    .waitForFunction(() => !document.querySelector('[data-instahost-control="watch-profile"]'), { timeout: 5000, polling: 100 })
    .then(() => true)
    .catch(() => false);
  check(
    browserName,
    'watchlist: the eye button watches the profile (one lookup), the dashboard lists it; off removes the button',
    watchButton === 'Watch @smoke.someone for changes' && watching && inDashboard && watchLookups === 1 && watchGone,
    JSON.stringify({ watchButton, watching, inDashboard, watchLookups, watchGone }),
  );

  step = 'profile notes';
  const noteResult = {};
  try {
    await dashboard.evaluate(() => document.querySelector('#notes').scrollIntoView());
    await dashboard.evaluate(() => {
      const card = document.querySelector('#notes');
      card.querySelector('input').value = '@smoke.someone';
      card.querySelector('textarea').value = 'Private smoke note';
      card.querySelector('form').requestSubmit();
    });
    noteResult.saved = await dashboard
      .waitForFunction(() => document.querySelector('#notes [data-note="smoke.someone"]'), { timeout: 5000, polling: 100 })
      .then(() => true)
      .catch(() => false);
    noteResult.chip = await instagram
      .waitForFunction(() => document.querySelector('[data-instahost-control="profile-note"]'), { timeout: 5000, polling: 100 })
      .then(() =>
        instagram.evaluate(() => {
          const chip = document.querySelector('[data-instahost-control="profile-note"]');
          return { closed: chip.shadowRoot === null, pageCanRead: document.body.innerText.includes('Private smoke note'), shown: chip.getBoundingClientRect().height > 0 };
        }),
      )
      .catch(() => null);
    await instagram.evaluate(() => document.querySelector('[data-instahost-control="profile-menu"]').click());
    noteResult.menuItem = await instagram.evaluate(() =>
      Array.from(document.documentElement.querySelector('[data-instahost="profile-menu"]').shadowRoot.querySelectorAll('[role="menuitem"]')).some((b) => b.textContent.startsWith('Edit your note')),
    );
    await instagram.keyboard.press('Escape');
    await dashboard.evaluate(() => document.querySelector('#notes [aria-label="Delete the note about @smoke.someone"]').click());
    noteResult.removed = await instagram
      .waitForFunction(() => !document.querySelector('[data-instahost-control="profile-note"]'), { timeout: 5000, polling: 100 })
      .then(() => true)
      .catch(() => false);
  } catch (error) {
    noteResult.error = String(error).slice(0, 160);
  }
  check(
    browserName,
    'profile notes: a note written in the dashboard shows on the profile in a closed shadow root the page cannot read; the menu offers to edit it; deleting removes it',
    noteResult.saved === true && noteResult.chip?.closed === true && noteResult.chip?.pageCanRead === false && noteResult.chip?.shown === true && noteResult.menuItem === true && noteResult.removed === true,
    JSON.stringify(noteResult),
  );

  step = 'follower analysis';
  await instagram.goto(`https://www.instagram.com/${fixtureAccount}/`);
  const analysis = await instagram
    .waitForFunction(() => document.querySelector('[data-instahost-control="follower-analysis"]'), { timeout: 10000, polling: 100 })
    .then(async () => {
      await instagram.evaluate(() => document.querySelector('[data-instahost-control="follower-analysis"]').click());
      await instagram.waitForFunction(() => document.documentElement.querySelector('[data-instahost="follower-analysis-dialog"]')?.shadowRoot?.querySelector('button.primary'), { timeout: 5000, polling: 100 });
      await instagram.evaluate(() => document.documentElement.querySelector('[data-instahost="follower-analysis-dialog"]').shadowRoot.querySelector('button.primary').click());
      await instagram.waitForFunction(
        () => /unexpected/.test(document.documentElement.querySelector('[data-instahost="follower-analysis-dialog"]')?.shadowRoot?.querySelector('[role="status"]')?.textContent ?? ''),
        { timeout: 10000, polling: 100 },
      );
      return instagram.evaluate(() => {
        const root = document.documentElement.querySelector('[data-instahost="follower-analysis-dialog"]').shadowRoot;
        return { modal: root.querySelector('[role="dialog"]').getAttribute('aria-modal'), status: root.querySelector('[role="status"]').textContent, lists: root.querySelectorAll('summary').length };
      });
    })
    .catch((error) => ({ error: String(error).slice(0, 120) }));
  check(
    browserName,
    'follower analysis: on your own profile the dialog opens; Scan with no real data stops with a message and shows no results',
    analysis.modal === 'true' && /unexpected/.test(analysis.status ?? '') && analysis.lists === 0,
    JSON.stringify(analysis),
  );

  step = 'instagram menu entry';
  await instagram.evaluate(() =>
    document.body.insertAdjacentHTML(
      'beforeend',
      `<div role="dialog" data-test="more"><div><div><a href="/accounts/edit/" role="link"><span>Settings</span></a></div>
       <div><a href="/your_activity/" role="link"><span>Your activity</span></a></div></div></div>`,
    ),
  );
  const menuEntry = await instagram
    .waitForFunction(() => document.querySelector('[data-test="more"] [data-instahost-control="instagram-menu-entry"]')?.textContent, { timeout: 5000, polling: 100 })
    .then((handle) => handle.jsonValue())
    .catch(() => null);
  check(browserName, 'InstaHost in Instagram\'s menu: "InstaHost settings" appears in the More menu', menuEntry === 'InstaHost settings', JSON.stringify(menuEntry));

  step = 'story tools';
  await instagram.goto('https://www.instagram.com/stories/smoke.someone/3141592653589793238/');
  const storyMenu = await instagram
    .waitForFunction(() => document.querySelector('[data-instahost-control="story-tools"]'), { timeout: 10000, polling: 100 })
    .then(() =>
      instagram.evaluate(() => {
        const button = document.querySelector('[data-instahost-control="story-tools"]');
        button.click();
        const root = document.documentElement.querySelector('[data-instahost="story-menu"]')?.shadowRoot;
        return {
          name: button.getAttribute('aria-label'),
          position: getComputedStyle(button).position,
          items: root ? Array.from(root.querySelectorAll('[role="menuitem"]'), (b) => b.textContent) : [],
        };
      }),
    )
    .catch(() => null);
  check(
    browserName,
    'story tools: on a story page, a fixed named button opens Copy story link and Download story',
    storyMenu?.name === 'Story tools' && storyMenu.position === 'fixed' && storyMenu.items.join('|') === 'Copy story link|Download story',
    JSON.stringify(storyMenu),
  );

  step = 'message templates';
  await instagram.goto('https://www.instagram.com/direct/t/1/');
  await instagram.evaluate(() =>
    document.querySelector('main').insertAdjacentHTML(
      'beforeend',
      '<div class="composer"><div class="holder"><div role="textbox" contenteditable="true" aria-label="Message" data-test="box"></div></div></div>',
    ),
  );
  const templates = await instagram
    .waitForFunction(() => document.querySelector('[data-instahost-control="dm-templates"]'), { timeout: 5000, polling: 100 })
    .then(() =>
      instagram.evaluate(() => {
        const box = document.querySelector('[data-test="box"]');
        box.textContent = 'See you at six';
        document.querySelector('[data-instahost-control="dm-templates"]').click();
        const root = document.documentElement.querySelector('[data-instahost="templates-menu"]')?.shadowRoot;
        const items = root ? Array.from(root.querySelectorAll('[role="menuitem"]')) : [];
        items.at(-1)?.click();
        return { items: items.map((b) => b.textContent) };
      }),
    )
    .catch(() => null);
  const savedTemplate = await instagram
    .waitForFunction(
      () => document.documentElement.querySelector('[data-instahost="templates-menu"]')?.shadowRoot?.querySelector('[role="status"]')?.textContent === 'Template saved',
      { timeout: 5000, polling: 100 },
    )
    .then(() => true)
    .catch(() => false);
  const templateInDashboard = await dashboard
    .waitForFunction(() => Array.from(document.querySelectorAll('#feature-dmTemplates textarea')).some((t) => t.value === 'See you at six'), { timeout: 5000, polling: 100 })
    .then(() => true)
    .catch(() => false);
  check(
    browserName,
    'message templates: the button beside the message box saves typed text; the dashboard shows it',
    templates?.items.at(-1) === 'Save this message as a template' && savedTemplate && templateInDashboard,
    JSON.stringify({ templates, savedTemplate, templateInDashboard }),
  );

  step = 'hidden words and accounts';
  await instagram.goto('https://www.instagram.com/');
  await instagram.waitForSelector('[data-test="post-SMOKE111"]');
  const setAccounts = (value) =>
    dashboard.evaluate((text) => {
      const card = document.querySelector('#feature-contentFilters');
      const area = card.querySelectorAll('textarea')[1];
      area.value = text;
      Array.from(card.querySelectorAll('button')).find((b) => b.textContent === 'Save lists').click();
    }, value);
  await setAccounts('@someone');
  const folded = await instagram
    .waitForFunction(() => document.querySelector('[data-test="post-SMOKE111"] [data-instahost-control="filtered-note"]')?.textContent, { timeout: 5000, polling: 100 })
    .then((handle) => handle.jsonValue())
    .catch(() => null);
  await setAccounts('');
  const unfolded = await instagram
    .waitForFunction(() => !document.querySelector('[data-instahost-control="filtered-note"]'), { timeout: 5000, polling: 100 })
    .then(() => true)
    .catch(() => false);
  check(
    browserName,
    'hidden accounts: saving @someone in the dashboard folds their posts live; clearing the list brings them back',
    typeof folded === 'string' && folded.includes('@someone') && unfolded,
    JSON.stringify({ folded, unfolded }),
  );

  step = 'like thresholds';
  await instagram.evaluate(() =>
    document.querySelector('.feed').insertAdjacentHTML(
      'beforeend',
      '<article data-test="post-VIRAL"><div class="header"><a href="/someone/">someone</a></div><div><section><div class="row"><span><div role="button"><svg aria-label="Like"></svg></div></span><span><div role="button"><svg aria-label="Comment"></svg></div></span><div role="button"><svg aria-label="Share Post"></svg></div></div></section></div><section><a href="/p/VIRAL/liked_by/">2.4M likes</a></section></article>',
    ),
  );
  const setMaxLikes = (value) =>
    dashboard.evaluate((v) => {
      const select = document.querySelector('[data-setting="contentFilters.maxLikes"] select');
      select.value = String(v);
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }, value);
  await setMaxLikes(1_000_000);
  const viral = await instagram
    .waitForFunction(() => document.querySelector('[data-test="post-VIRAL"] [data-instahost-control="filtered-note"]')?.textContent, { timeout: 5000, polling: 100 })
    .then((handle) => handle.jsonValue())
    .catch(() => null);
  await setMaxLikes(0);
  const viralBack = await instagram
    .waitForFunction(() => !document.querySelector('[data-test="post-VIRAL"] [data-instahost-control="filtered-note"]'), { timeout: 5000, polling: 100 })
    .then(() => true)
    .catch(() => false);
  check(
    browserName,
    'like thresholds: "more than 1,000,000 likes" in the dashboard folds a 2.4M-like post live, with the reason; no limit brings it back',
    typeof viral === 'string' && viral.includes('more than 1,000,000 likes') && viralBack,
    JSON.stringify({ viral, viralBack }),
  );

  step = 'simplify';
  const SIMPLIFY_SWITCH = '#feature-simplify .ih-card-head .ih-switch';
  await dashboard.evaluate((sel) => document.querySelector(sel).click(), SIMPLIFY_SWITCH);
  const reelsHidden = await instagram
    .waitForFunction(() => document.querySelector('[data-test="nav"] a[href="/reels/"]')?.closest('[data-instahost-trim]') !== null, { timeout: 5000, polling: 100 })
    .then(() => instagram.evaluate(() => getComputedStyle(document.querySelector('[data-test="nav"] a[href="/reels/"]')).display === 'none' || document.querySelector('[data-test="nav"] a[href="/reels/"]').getClientRects().length === 0))
    .catch(() => false);
  await dashboard.evaluate((sel) => document.querySelector(sel).click(), SIMPLIFY_SWITCH);
  const reelsBack = await instagram
    .waitForFunction(() => !document.querySelector('[data-instahost-trim]'), { timeout: 5000, polling: 100 })
    .then(() => true)
    .catch(() => false);
  check(browserName, 'simplify: turning it on hides the Reels entry in the sidebar; off brings it back', reelsHidden && reelsBack, JSON.stringify({ reelsHidden, reelsBack }));

  step = 'messages-only schedule';
  // A schedule that does not apply right now: Weekends on a weekday, Work hours at a weekend.
  const now = new Date();
  const offSchedule = now.getDay() === 0 || now.getDay() === 6 ? 1 : 4;
  /** Set a dashboard setting once its control is enabled (dependent options wait for their parent), and confirm it took. */
  const setSetting = async (id, value) => {
    const control = `[data-setting="${id}"] select, [data-setting="${id}"] .ih-switch`;
    await dashboard.waitForFunction((sel) => {
      const el = document.querySelector(sel);
      return el && !el.disabled && el.getAttribute('aria-disabled') !== 'true';
    }, { timeout: 5000, polling: 100 }, control);
    await dashboard.evaluate(
      (sel, v) => {
        const el = document.querySelector(sel);
        if (el.tagName === 'SELECT') {
          el.value = String(v);
          el.dispatchEvent(new Event('change', { bubbles: true }));
        } else if ((el.getAttribute('aria-checked') === 'true') !== v) el.click();
      },
      control,
      value,
    );
    await dashboard.waitForFunction(
      (sel, v) => {
        const el = document.querySelector(sel);
        return el.tagName === 'SELECT' ? el.value === String(v) : (el.getAttribute('aria-checked') === 'true') === v;
      },
      { timeout: 5000, polling: 100 },
      control,
      value,
    );
  };
  await dashboard.evaluate((sel) => document.querySelector(sel).click(), SIMPLIFY_SWITCH);
  await setSetting('simplify.messagesOnly', true);
  await setSetting('simplify.messagesOnlySchedule', offSchedule);
  await instagram.goto('https://www.instagram.com/');
  await instagram.waitForSelector('[data-test="post-SMOKE111"]');
  await new Promise((resolve) => setTimeout(resolve, 1500));
  const outside = await instagram.evaluate(() => !document.querySelector('[data-instahost-control="messages-only-note"]') && !document.querySelector('[data-test="nav"] a[href="/"]')?.closest('[data-instahost-trim]'));
  await setSetting('simplify.messagesOnlySchedule', 0);
  const always = await instagram
    .waitForFunction(() => document.querySelector('[data-instahost-control="messages-only-note"]'), { timeout: 5000, polling: 100 })
    .then(() => true)
    .catch(() => false);
  await setSetting('simplify.messagesOnly', false);
  await dashboard.evaluate((sel) => document.querySelector(sel).click(), SIMPLIFY_SWITCH);
  await instagram
    .waitForFunction(() => !document.querySelector('[data-instahost-control="messages-only-note"]') && !document.querySelector('[data-instahost-trim]'), { timeout: 5000, polling: 100 })
    .catch(() => undefined);
  check(
    browserName,
    'messages-only schedule: outside its hours Home stays as usual; "Always" covers Home with the note',
    outside && always,
    JSON.stringify({ offSchedule, outside, always }),
  );

  step = 'gallery';
  // Real files from disk, as a user would add them: a 1×1 PNG, a short WAV and a text file (refused).
  const galleryFiles = mkdtempSync(join(tmpdir(), 'instahost-gallery-files-'));
  writeFileSync(join(galleryFiles, 'beach.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
  const wav = Buffer.alloc(44 + 800);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + 800, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(8000, 28);
  wav.writeUInt16LE(1, 32);
  wav.writeUInt16LE(8, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(800, 40);
  writeFileSync(join(galleryFiles, 'note.wav'), wav);
  writeFileSync(join(galleryFiles, 'notes.txt'), 'not media');
  let galleryPage = await browser.newPage();
  collectErrors(galleryPage, errors);
  const galleryResult = {};
  try {
    await openExtensionPage(galleryPage, `${base}/gallery.html`, '#gallery-file');
    await galleryPage.waitForFunction(() => document.querySelector('#gallery-account')?.value, { timeout: 5000, polling: 100 });
    galleryResult.account = await galleryPage.$eval('#gallery-account', (el) => el.value);
    const names = ['beach.png', 'note.wav', 'notes.txt'];
    if (browserName === 'chrome') {
      const input = await galleryPage.$('#gallery-file');
      await input.uploadFile(...names.map((n) => join(galleryFiles, n)));
    } else {
      // Firefox's WebDriver BiDi refuses input.setFiles on extension pages ("privileged scope"):
      // hand the same files to the input through a DataTransfer, which runs the same change handler.
      const payload = names.map((n) => ({ name: n, type: n.endsWith('.png') ? 'image/png' : n.endsWith('.wav') ? 'audio/wav' : 'text/plain', data: readFileSync(join(galleryFiles, n)).toString('base64') }));
      await galleryPage.evaluate((files) => {
        const transfer = new DataTransfer();
        for (const f of files) transfer.items.add(new File([Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0))], f.name, { type: f.type }));
        const input = document.querySelector('#gallery-file');
        input.files = transfer.files;
        input.dispatchEvent(new Event('change'));
      }, payload);
      galleryResult.picker = 'DataTransfer (Firefox cannot set files on extension pages)';
    }
    await galleryPage.waitForFunction(() => document.querySelectorAll('.ih-gallery-card').length === 2, { timeout: 10000, polling: 100 });
    await galleryPage.waitForFunction(() => document.querySelector('.ih-gallery-thumb img')?.naturalWidth === 1, { timeout: 5000, polling: 100 });
    galleryResult.added = await galleryPage.$eval('.ih-gallery-status', (el) => el.textContent);
    // A protected collection, the photo moved into it, locked, a wrong passcode refused, unlocked.
    await galleryPage.evaluate(() => [...document.querySelectorAll('.ih-gallery-side > .ih-btn')].find((b) => b.textContent === 'New collection').click());
    await galleryPage.evaluate(() => {
      const form = document.querySelector('.ih-gallery-new');
      form.querySelector('input[type="text"]').value = 'Private';
      const protect = form.querySelector('input[type="checkbox"]');
      protect.click();
      for (const pass of form.querySelectorAll('input[type="password"]')) pass.value = 'smoke-passcode';
      form.requestSubmit();
    });
    await galleryPage.waitForFunction(() => document.querySelector('#gallery-heading')?.textContent === 'Private', { timeout: 15000, polling: 100 });
    await galleryPage.evaluate(() => document.querySelector('[data-view="all"]').click());
    await galleryPage.waitForFunction(() => document.querySelectorAll('.ih-gallery-card').length === 2, { timeout: 5000, polling: 100 });
    await galleryPage.evaluate(() => {
      const card = [...document.querySelectorAll('.ih-gallery-card')].find((c) => c.textContent.includes('beach.png'));
      card.querySelector('input[type="checkbox"]').click();
      const select = document.querySelector('.ih-gallery-toolbar select');
      select.value = [...select.options].find((o) => o.text === 'Private').value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      [...document.querySelectorAll('.ih-gallery-toolbar button')].find((b) => b.textContent === 'Move').click();
    });
    await galleryPage.waitForFunction(() => /moved/.test(document.querySelector('.ih-gallery-status')?.textContent ?? ''), { timeout: 10000, polling: 100 });
    // Closed and opened again: data persists in IndexedDB, and the protected collection is locked again.
    await galleryPage.close();
    galleryPage = await browser.newPage();
    collectErrors(galleryPage, errors);
    await openExtensionPage(galleryPage, `${base}/gallery.html`, '#gallery-file');
    await galleryPage.waitForFunction(() => document.querySelectorAll('.ih-gallery-card').length >= 1, { timeout: 10000, polling: 100 });
    galleryResult.afterReload = await galleryPage.evaluate(() => [...document.querySelectorAll('.ih-gallery-card .ih-gallery-name')].map((n) => n.textContent));
    await galleryPage.evaluate(() => [...document.querySelectorAll('.ih-gallery-nav-item')].find((b) => b.textContent.startsWith('Private')).click());
    galleryResult.lockedPanel = await galleryPage.evaluate(() => !document.querySelector('.ih-gallery-lock').hidden && document.querySelector('.ih-gallery-grid').hidden);
    const tryPasscode = (code) =>
      galleryPage.evaluate((value) => {
        const form = document.querySelector('.ih-gallery-lock');
        form.querySelector('input').value = value;
        form.requestSubmit();
      }, code);
    await tryPasscode('wrong-passcode');
    await galleryPage.waitForFunction(() => /not right/.test(document.querySelector('.ih-gallery-status')?.textContent ?? ''), { timeout: 15000, polling: 100 });
    galleryResult.wrongRefused = true;
    await tryPasscode('smoke-passcode');
    await galleryPage.waitForFunction(() => document.querySelector('.ih-gallery-thumb img')?.naturalWidth === 1, { timeout: 15000, polling: 100 });
    galleryResult.unlocked = await galleryPage.evaluate(() => [...document.querySelectorAll('.ih-gallery-card .ih-gallery-name')].map((n) => n.textContent));
  } catch (error) {
    galleryResult.error = `${step}: ${String(error).slice(0, 160)}`;
  }
  await galleryPage.close();
  rmSync(galleryFiles, { recursive: true, force: true });
  check(
    browserName,
    'gallery: files from disk are added (text refused); a protected collection keeps the photo locked when the gallery is opened again, refuses a wrong passcode and opens with the right one',
    galleryResult.account === fixtureAccount &&
      /^2 files added\. Not added, not a photo, video or audio file: notes\.txt\.$/.test(galleryResult.added ?? '') &&
      JSON.stringify(galleryResult.afterReload) === JSON.stringify(['note.wav']) &&
      galleryResult.lockedPanel === true &&
      galleryResult.wrongRefused === true &&
      JSON.stringify(galleryResult.unlocked) === JSON.stringify(['beach.png']),
    JSON.stringify(galleryResult),
  );

  step = 'gallery editor';
  const editorResult = {};
  const editorPage = await browser.newPage();
  collectErrors(editorPage, errors);
  try {
    await openExtensionPage(editorPage, `${base}/gallery.html`, '#gallery-file');
    await editorPage.waitForFunction(() => document.querySelector('#gallery-account')?.value && !document.querySelector('#app').hidden, { timeout: 5000, polling: 100 });
    // A 640×480 photo, drawn in the page and handed to the file input.
    await editorPage.evaluate(async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 480;
      const g = canvas.getContext('2d');
      g.fillStyle = '#334';
      g.fillRect(0, 0, 640, 480);
      g.fillStyle = '#8f89ff';
      g.fillRect(0, 0, 80, 480);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      const transfer = new DataTransfer();
      transfer.items.add(new File([blob], 'wide.png', { type: 'image/png' }));
      const input = document.querySelector('#gallery-file');
      input.files = transfer.files;
      input.dispatchEvent(new Event('change'));
    });
    const openEditorFor = async () => {
      await editorPage.waitForFunction(() => [...document.querySelectorAll('.ih-gallery-card')].some((c) => c.textContent.includes('wide.png') && c.querySelector('img')?.naturalWidth === 640), { timeout: 10000, polling: 100 });
      await editorPage.evaluate(() => {
        const card = [...document.querySelectorAll('.ih-gallery-card')].find((c) => c.querySelector('.ih-gallery-name')?.textContent === 'wide.png');
        [...card.querySelectorAll('button')].find((b) => b.textContent === 'Crop or rotate').click();
      });
      await editorPage.waitForFunction(() => document.querySelector('.ih-editor canvas')?.width > 0, { timeout: 5000, polling: 100 });
    };
    const savedSizes = () =>
      editorPage.evaluate(() =>
        [...document.querySelectorAll('.ih-gallery-card')]
          .filter((c) => c.querySelector('.ih-gallery-name')?.textContent === 'wide (edited).png')
          .map((c) => `${c.querySelector('img')?.naturalWidth}x${c.querySelector('img')?.naturalHeight}`)
          .sort(),
      );
    await openEditorFor();
    editorResult.focusOnFrame = await editorPage.evaluate(() => document.activeElement?.classList.contains('ih-editor-frame'));
    await editorPage.evaluate(() => {
      [...document.querySelectorAll('.ih-editor button')].find((b) => b.textContent === 'Square').click();
      [...document.querySelectorAll('.ih-editor button')].find((b) => b.textContent === 'Save a copy').click();
    });
    await editorPage.waitForFunction(() => !document.querySelector('.ih-editor') && [...document.querySelectorAll('.ih-gallery-card img')].some((i) => i.naturalWidth === 480 && i.naturalHeight === 480), { timeout: 10000, polling: 100 });
    await openEditorFor();
    await editorPage.evaluate(() => {
      [...document.querySelectorAll('.ih-editor button')].find((b) => b.textContent === 'Rotate right').click();
      [...document.querySelectorAll('.ih-editor button')].find((b) => b.textContent === 'Save a copy').click();
    });
    await editorPage.waitForFunction(() => [...document.querySelectorAll('.ih-gallery-card img')].some((i) => i.naturalWidth === 480 && i.naturalHeight === 640), { timeout: 10000, polling: 100 });
    editorResult.copies = await savedSizes();
    editorResult.originalKept = await editorPage.evaluate(() => [...document.querySelectorAll('.ih-gallery-card')].some((c) => c.querySelector('.ih-gallery-name')?.textContent === 'wide.png'));
  } catch (error) {
    editorResult.error = String(error).slice(0, 160);
  }
  await editorPage.close();
  check(
    browserName,
    'gallery editor: a 640×480 photo cropped to Square saves a 480×480 copy, rotated right a 480×640 copy; the original stays',
    editorResult.focusOnFrame === true && JSON.stringify(editorResult.copies) === JSON.stringify(['480x480', '480x640']) && editorResult.originalKept === true,
    JSON.stringify(editorResult),
  );

  step = 'popup open link';
  // The real tab would contact instagram.com: record what the popup asks to open instead.
  const linkPopup = await browser.newPage();
  collectErrors(linkPopup, errors);
  await openExtensionPage(linkPopup, `${base}/popup.html`, KILL_SWITCH);
  const linkOpened = await linkPopup.evaluate(async () => {
    const api = globalThis.browser ?? globalThis.chrome;
    window.__opened = [];
    api.tabs.create = (options) => {
      window.__opened.push(options.url);
      return Promise.resolve({});
    };
    window.close = () => undefined;
    const input = document.querySelector('#popup-search');
    input.value = 'https://www.instagram.com/smoke.someone?igsh=abc123';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const row = document.querySelector('[data-open-target]');
    const label = row?.querySelector('.ih-row-label')?.textContent ?? null;
    row?.querySelector('button')?.click();
    await new Promise((resolve) => setTimeout(resolve, 100));
    input.value = 'reels';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return { label, urls: window.__opened, settingsStillSearched: !document.querySelector('[data-open-target]') && document.querySelectorAll('.ih-results [data-setting]').length > 0 };
  });
  await linkPopup.close();
  check(
    browserName,
    'popup: a pasted profile link offers "Open @smoke.someone" and opens it without tracking parameters; a plain word still searches settings',
    linkOpened.label === 'Open @smoke.someone' && linkOpened.urls.join() === 'https://www.instagram.com/smoke.someone/' && linkOpened.settingsStillSearched,
    JSON.stringify(linkOpened),
  );

  step = 'exact dates';
  await instagram.goto('https://www.instagram.com/');
  await instagram.waitForSelector('[data-test="post-SMOKE111"] time');
  const EXACT_SWITCH = '#feature-exactDates .ih-card-head .ih-switch';
  const readDate = () =>
    instagram.evaluate(() => {
      const time = document.querySelector('[data-test="post-SMOKE111"] time');
      const after = getComputedStyle(time, '::after');
      // The browser's own language decides the order ("Dec 1, 2026" or "1 Dec 2026").
      const expected = `"${new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(time.getAttribute('datetime')))}"`;
      return { text: time.textContent, shown: after.content, expected, own: getComputedStyle(time).fontSize, afterSize: after.fontSize, width: Math.round(time.getBoundingClientRect().width) };
    });
  const datesBefore = await readDate();
  await dashboard.evaluate((sel) => document.querySelector(sel).click(), EXACT_SWITCH);
  const datesOn = await instagram
    .waitForFunction(() => document.querySelector('[data-test="post-SMOKE111"] time')?.hasAttribute('data-instahost-date'), { timeout: 5000, polling: 100 })
    .then(readDate)
    .catch(() => null);
  await dashboard.evaluate((sel) => document.querySelector(sel).click(), EXACT_SWITCH);
  const datesOff = await instagram
    .waitForFunction(() => !document.querySelector('[data-instahost-date]'), { timeout: 5000, polling: 100 })
    .then(readDate)
    .catch(() => null);
  check(
    browserName,
    'exact dates: "6d" is shown as its date at the original text size, Instagram\'s text kept; off restores it',
    datesOn !== null &&
      datesOn.text === '6d' &&
      datesOn.shown === datesOn.expected &&
      datesOn.own === '0px' &&
      datesOn.afterSize === datesBefore.own &&
      datesOn.width > datesBefore.width &&
      datesOff?.own === datesBefore.own &&
      ['none', 'normal'].includes(datesOff.shown),
    JSON.stringify({ datesBefore, datesOn, datesOff }),
  );

  step = 'direct outside links';
  // A redirect link as Instagram renders it. Only the address is checked: clicking would open a real site.
  const shimHref = `https://l.instagram.com/?u=${encodeURIComponent('https://shop.example/item?id=7&utm_source=ig&fbclid=XYZ')}&e=AT0abc`;
  await instagram.evaluate((href) => document.querySelector('main').insertAdjacentHTML('beforeend', `<a data-test="bio-link" href="${href}" target="_blank">shop.example</a>`), shimHref);
  const DIRECT_SWITCH = '#feature-directLinks .ih-card-head .ih-switch';
  await dashboard.evaluate((sel) => document.querySelector(sel).click(), DIRECT_SWITCH);
  const directHref = await instagram
    .waitForFunction(() => document.querySelector('[data-test="bio-link"]')?.hasAttribute('data-instahost-direct'), { timeout: 5000, polling: 100 })
    .then(() => instagram.evaluate(() => document.querySelector('[data-test="bio-link"]').getAttribute('href')))
    .catch(() => null);
  await dashboard.evaluate((sel) => document.querySelector(sel).click(), DIRECT_SWITCH);
  const shimBack = await instagram
    .waitForFunction((href) => document.querySelector('[data-test="bio-link"]')?.getAttribute('href') === href, { timeout: 5000, polling: 100 }, shimHref)
    .then(() => true)
    .catch(() => false);
  check(
    browserName,
    'direct outside links: a redirect link points straight at the site, without utm_source and fbclid; off restores the original link',
    directHref === 'https://shop.example/item?id=7' && shimBack,
    JSON.stringify({ directHref, shimBack }),
  );

  step = 'instagram font';
  const authorFont = () => instagram.evaluate(() => getComputedStyle(document.querySelector('[data-test="post-SMOKE111"] .header a')).fontFamily);
  const fontBefore = await authorFont();
  const FONT_SWITCH = '#feature-instagramFont .ih-card-head .ih-switch';
  await dashboard.evaluate((sel) => document.querySelector(sel).click(), FONT_SWITCH);
  await dashboard.waitForFunction(() => !document.querySelector('[data-setting="instagramFont.family"] select')?.disabled, { timeout: 5000, polling: 100 });
  await dashboard.evaluate(() => {
    const select = document.querySelector('[data-setting="instagramFont.family"] select');
    select.value = '5';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  const fontOn = await instagram
    .waitForFunction(() => document.documentElement.getAttribute('data-instahost-font') === '5', { timeout: 5000, polling: 100 })
    .then(authorFont)
    .catch(() => null);
  await dashboard.evaluate((sel) => document.querySelector(sel).click(), FONT_SWITCH);
  const fontOff = await instagram
    .waitForFunction(() => !document.documentElement.hasAttribute('data-instahost-font'), { timeout: 5000, polling: 100 })
    .then(authorFont)
    .catch(() => null);
  check(
    browserName,
    'instagram font: "Monospace" sets the text of Instagram in a monospace stack; off restores the original',
    typeof fontOn === 'string' && /monospace/.test(fontOn) && fontOff === fontBefore,
    JSON.stringify({ fontBefore, fontOn, fontOff }),
  );

  step = 'full-size photos';
  await instagram.evaluate((html) => document.querySelector('.feed').insertAdjacentHTML('beforeend', html), feedPost('SMOKEPH', { photoSrcset: photoSrcset('SMOKEPH') }));
  const PHOTO_SWITCH = '#feature-photoViewer .ih-card-head .ih-switch';
  await dashboard.evaluate((sel) => document.querySelector(sel).click(), PHOTO_SWITCH);
  const photo = await instagram
    .waitForFunction(() => document.querySelector('[data-test="post-SMOKEPH"] [data-instahost-control="photo-viewer"]'), { timeout: 5000, polling: 100 })
    .then(async () => {
      await instagram.evaluate(() => document.querySelector('[data-test="post-SMOKEPH"] [data-instahost-control="photo-viewer"]').click());
      await instagram.waitForFunction(() => document.documentElement.querySelector('[data-instahost="image-viewer"]')?.shadowRoot?.querySelector('img')?.naturalWidth > 0, { timeout: 5000, polling: 100 });
      return instagram.evaluate(() => {
        const root = document.documentElement.querySelector('[data-instahost="image-viewer"]').shadowRoot;
        const img = root.querySelector('img');
        const result = { src: img.getAttribute('src'), natural: img.naturalWidth, title: root.querySelector('h2').textContent };
        root.querySelector('button[aria-label="Close"]').click();
        return result;
      });
    })
    .catch((error) => ({ error: String(error).slice(0, 100) }));
  await dashboard.evaluate((sel) => document.querySelector(sel).click(), PHOTO_SWITCH);
  const photoGone = await instagram
    .waitForFunction(() => !document.querySelector('[data-instahost-control="photo-viewer"]'), { timeout: 5000, polling: 100 })
    .then(() => true)
    .catch(() => false);
  check(
    browserName,
    'full-size photos: the button opens the post photo at its largest size (1080) in the viewer; off removes the buttons',
    /SMOKEPH_1080\.jpg/.test(photo.src ?? '') && photo.natural === 1080 && photo.title === 'Photo by someone' && photoGone,
    JSON.stringify({ photo, photoGone }),
  );

  step = 'start page';
  const START_SWITCH = '#feature-startPage .ih-card-head .ih-switch';
  await dashboard.evaluate((sel) => document.querySelector(sel).click(), START_SWITCH);
  await new Promise((resolve) => setTimeout(resolve, 500));
  await instagram.goto('https://www.instagram.com/');
  const started = await instagram
    .waitForFunction(() => location.search === '?variant=following', { timeout: 10000, polling: 100 })
    .then(() => instagram.evaluate(() => location.pathname + location.search))
    .catch(() => instagram.evaluate(() => location.pathname + location.search));
  // A reload is not a fresh visit: put the address back to plain Home and reload; it must stay.
  await instagram.evaluate(() => history.replaceState(null, '', '/'));
  await instagram.reload();
  await new Promise((resolve) => setTimeout(resolve, 1500));
  const afterReload = await instagram.evaluate(() => location.pathname + location.search);
  await dashboard.evaluate((sel) => document.querySelector(sel).click(), START_SWITCH);
  await new Promise((resolve) => setTimeout(resolve, 500));
  await instagram.goto('https://www.instagram.com/');
  await new Promise((resolve) => setTimeout(resolve, 1500));
  const offStays = await instagram.evaluate(() => location.pathname + location.search);
  check(
    browserName,
    'start page: on, opening instagram.com goes to the Following feed; reloading Home stays on Home; off, Home stays Home',
    started === '/?variant=following' && afterReload === '/' && offStays === '/',
    JSON.stringify({ started, afterReload, offStays }),
  );

  step = 'diagnostic report';
  await instagram.goto('https://www.instagram.com/');
  await instagram.waitForSelector('[data-test="post-SMOKE111"]');
  await new Promise((resolve) => setTimeout(resolve, 500));
  const diagnosticReport = await dashboard
    .evaluate(() => [...document.querySelectorAll('#troubleshooting button')].find((b) => b.textContent === 'Create a diagnostic report').click())
    .then(() => dashboard.waitForFunction(() => !document.querySelector('#troubleshooting pre').hidden, { timeout: 10000, polling: 100 }))
    .then(() => dashboard.$eval('#troubleshooting pre', (el) => el.textContent))
    .catch((error) => `ERROR ${String(error).slice(0, 100)}`);
  check(
    browserName,
    'troubleshooting: the report reads the Instagram tab (page kind, running features) and holds no account name or address',
    /Tab 1: home page, account confirmed/.test(diagnosticReport) && /Running \(\d+\): /.test(diagnosticReport) && !diagnosticReport.includes(fixtureAccount) && !diagnosticReport.includes('instagram.com/'),
    diagnosticReport.slice(0, 300),
  );

  step = 'app lock';
  const lockResult = {};
  try {
    await dashboard.evaluate(() => document.querySelector('#app-lock').scrollIntoView());
    await dashboard.waitForFunction(() => document.querySelector('#app-lock h3')?.textContent === 'Off', { timeout: 5000, polling: 100 });
    await dashboard.evaluate(() => {
      const form = document.querySelector('#app-lock form');
      for (const input of form.querySelectorAll('input[type="password"]')) input.value = 'smoke-2468';
      form.requestSubmit();
    });
    await dashboard.waitForFunction(() => document.querySelector('#app-lock h3')?.textContent === 'On', { timeout: 15000, polling: 100 });
    await instagram.goto('https://www.instagram.com/');
    await instagram.waitForSelector('[data-test="post-SMOKE111"]');
    lockResult.openWhileUnlocked = await instagram.evaluate(() => !document.documentElement.hasAttribute('data-instahost-locked'));
    // Lock from the popup's "Lock Instagram now" (shown only while a passcode is set).
    const unlockedPopup = await browser.newPage();
    collectErrors(unlockedPopup, errors);
    await openExtensionPage(unlockedPopup, `${base}/popup.html`, KILL_SWITCH);
    lockResult.popupLockButton = await unlockedPopup
      .waitForFunction(() => {
        const button = [...document.querySelectorAll('.ih-popup-footer button')].find((b) => b.textContent === 'Lock Instagram now');
        return button && !button.hidden;
      }, { timeout: 5000, polling: 100 })
      .then(() => unlockedPopup.evaluate(() => [...document.querySelectorAll('.ih-popup-footer button')].find((b) => b.textContent === 'Lock Instagram now').click()))
      .then(() => true)
      .catch(() => false);
    await unlockedPopup.close();
    lockResult.instagramLocked = await instagram
      .waitForFunction(() => document.documentElement.hasAttribute('data-instahost-locked') && document.documentElement.querySelector('[data-instahost="app-lock"]'), { timeout: 5000, polling: 100 })
      .then(() => instagram.evaluate(() => getComputedStyle(document.body).visibility))
      .catch(() => null);
    lockResult.dashboardLocked = await dashboard
      .waitForFunction(() => document.querySelector('#app').hidden && !document.querySelector('.ih-lock-gate').hidden, { timeout: 5000, polling: 100 })
      .then(() => true)
      .catch(() => false);
    // A fresh load stays covered from the start (document_start).
    await instagram.goto('https://www.instagram.com/');
    lockResult.lockedOnLoad = await instagram.evaluate(() => document.documentElement.hasAttribute('data-instahost-locked') && getComputedStyle(document.body).visibility === 'hidden');
    const lockPopup = await browser.newPage();
    collectErrors(lockPopup, errors);
    await openExtensionPage(lockPopup, `${base}/popup.html`, '.ih-lock-gate');
    await lockPopup.waitForFunction(() => !document.querySelector('.ih-lock-gate').hidden, { timeout: 5000, polling: 100 });
    lockResult.popupGate = await lockPopup.evaluate(() => document.querySelector('#app').hidden);
    const tryCode = (code) =>
      lockPopup.evaluate((value) => {
        const form = document.querySelector('.ih-lock-gate');
        form.querySelector('input').value = value;
        form.requestSubmit();
      }, code);
    await tryCode('wrong-1357');
    lockResult.wrongRefused = await lockPopup
      .waitForFunction(() => document.querySelector('.ih-lock-gate [role="status"]').textContent === 'That passcode is not right.', { timeout: 10000, polling: 100 })
      .then(() => true)
      .catch(() => false);
    await tryCode('smoke-2468');
    lockResult.unlockedInstagram = await instagram
      .waitForFunction(() => !document.documentElement.hasAttribute('data-instahost-locked') && getComputedStyle(document.body).visibility === 'visible', { timeout: 10000, polling: 100 })
      .then(() => true)
      .catch(() => false);
    await lockPopup.close();
    await dashboard.waitForFunction(() => !document.querySelector('#app').hidden, { timeout: 5000, polling: 100 });
    await dashboard.evaluate(() => {
      const offForm = [...document.querySelectorAll('#app-lock details form')][1];
      offForm.querySelector('input').value = 'smoke-2468';
      offForm.requestSubmit();
    });
    lockResult.turnedOff = await dashboard
      .waitForFunction(() => document.querySelector('#app-lock h3')?.textContent === 'Off', { timeout: 15000, polling: 100 })
      .then(() => true)
      .catch(() => false);
  } catch (error) {
    lockResult.error = String(error).slice(0, 160);
  }
  check(
    browserName,
    "app lock: the popup's Lock now covers Instagram (also from a fresh load), the dashboard and the popup; the popup refuses a wrong passcode and unlocks with the right one; off with the passcode",
    lockResult.openWhileUnlocked === true &&
      lockResult.popupLockButton === true &&
      lockResult.instagramLocked === 'hidden' &&
      lockResult.dashboardLocked === true &&
      lockResult.lockedOnLoad === true &&
      lockResult.popupGate === true &&
      lockResult.wrongRefused === true &&
      lockResult.unlockedInstagram === true &&
      lockResult.turnedOff === true,
    JSON.stringify(lockResult),
  );

  step = 'reel limits';
  // No fast clock: seed today's usage 3 seconds short of the default 30-minute allowance
  // (weekends use the same by default), so the running clock reaches it during the check.
  const USAGE_KEY = `acct:${fixtureAccount}:reelUsage`;
  const seedUsage = (msLeft) =>
    dashboard.evaluate(
      (key, ms) => {
        const d = new Date();
        const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const api = globalThis.browser ?? globalThis.chrome;
        return api.storage.local.set({ [key]: { [day]: { ms, reels: 0, extraMinutes: 0, seen: [] } } });
      },
      USAGE_KEY,
      30 * 60_000 - msLeft,
    );
  await seedUsage(3000);
  const LIMITS_SWITCH = '#feature-reelLimits .ih-card-head .ih-switch';
  await dashboard.evaluate((sel) => document.querySelector(sel).click(), LIMITS_SWITCH);
  await instagram.goto('https://www.instagram.com/reels/SMOKER1/');
  // The clock runs only while the tab is visible. The dashboard is in front: past the 3 seconds left, nothing may be covered yet.
  await new Promise((resolve) => setTimeout(resolve, 4500));
  const background = await instagram.evaluate(() => ({
    state: document.visibilityState,
    covered: Boolean(document.querySelector('[data-instahost-control="reel-limit-note"]')),
  }));
  check(browserName, 'reel limits: no time counts while the Reels tab is in the background', background.state === 'hidden' && !background.covered, JSON.stringify(background));
  // Later steps here only click, so the dashboard needs no keyboard focus again.
  await front(instagram);
  const shownState = await instagram.evaluate(() => document.visibilityState);
  const limitTimer = await instagram
    .waitForFunction(() => document.querySelector('[data-instahost-control="reel-limit-timer"]')?.textContent, { timeout: 5000, polling: 100 })
    .then((handle) => handle.jsonValue())
    .catch(() => null);
  const coveredAt = Date.now();
  const limitCover = await instagram
    .waitForFunction(() => document.querySelector('main [data-instahost-control="reel-limit-note"] h2')?.textContent, { timeout: 10000, polling: 100 })
    .then((handle) => handle.jsonValue())
    .catch(() => null);
  const coverWait = Date.now() - coveredAt;
  const moreTime = await instagram
    .evaluate(() => {
      const button = Array.from(document.querySelectorAll('[data-instahost-control="reel-limit-note"] button')).find((b) => b.textContent === '5 more minutes');
      button?.click();
      return Boolean(button);
    })
    .then((clicked) =>
      clicked
        ? instagram
            .waitForFunction(
              () => !document.querySelector('[data-instahost-control="reel-limit-note"]') && /^5 minutes left today$/.test(document.querySelector('[data-instahost-control="reel-limit-timer"]')?.textContent ?? ''),
              { timeout: 5000, polling: 100 },
            )
            .then(() => true)
            .catch(() => false)
        : false,
    );
  check(
    browserName,
    'reel limits: the counter shows time left, the Reels page is covered when the allowance runs out, "5 more minutes" uncovers it',
    limitTimer === '1 minute left today' && limitCover === 'Reels limit reached' && moreTime,
    JSON.stringify({ shownState, limitTimer, limitCover, coverWait, moreTime }),
  );
  await dashboard.evaluate((sel) => document.querySelector(sel).click(), LIMITS_SWITCH);
  const limitsGone = await instagram
    .waitForFunction(() => !document.querySelector('[data-instahost-control^="reel-limit"]'), { timeout: 5000, polling: 100 })
    .then(() => true)
    .catch(() => false);
  check(browserName, 'reel limits: turning it off removes the counter and the note', limitsGone);
  await dashboard.evaluate((key) => (globalThis.browser ?? globalThis.chrome).storage.local.remove(key), USAGE_KEY);

  step = 'save Instagram media to Gallery';
  const gallerySaveResult = {};
  const savedGallery = await browser.newPage();
  try {
    // The CDN read happens in the extension origin, outside page request interception.
    // Stub that one fetch in the temporary extension background, with no external network fallback.
    const installFixtureFetch = async (firefox) => {
      const target = firefox ? await globalThis.browser.runtime.getBackgroundPage() : globalThis;
      target.fetch = async (url, init) => {
        if (url !== 'https://scontent.cdninstagram.com/v/big.jpg?stp=1' || init?.credentials !== 'omit' || init.redirect !== 'error') {
          throw new Error('Unexpected network request in Gallery fixture');
        }
        const png = target.atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==');
        return new target.Response(target.Uint8Array.from(png, (c) => c.charCodeAt(0)), { headers: { 'Content-Type': 'image/png' } });
      };
    };
    if (browserName === 'chrome') {
      const target = await browser.waitForTarget((t) => t.type() === 'service_worker' && t.url().startsWith(base), { timeout: 5000 });
      const worker = await target.worker();
      await worker.evaluate(installFixtureFetch, false);
    } else await dashboard.evaluate(installFixtureFetch, true);

    galleryMediaFixture = true;
    await openExtensionPage(savedGallery, `${base}/gallery.html`, '#gallery-account');
    await savedGallery.waitForFunction(() => document.querySelector('#gallery-account')?.value, { timeout: 5000, polling: 100 });
    await instagram.goto('https://www.instagram.com/');
    const button = '[data-test="post-SMOKE111"] [data-instahost-control="download"]';
    await instagram.waitForSelector(button, { timeout: 5000 });
    await instagram.evaluate((selector) => {
      document.querySelector(selector).click();
      document.querySelector('[data-instahost="download-menu"]').shadowRoot.querySelector('[data-id="gallery"]').click();
    }, button);
    await instagram.waitForFunction((selector) => ['saved', 'error'].includes(document.querySelector(selector)?.dataset.state), { timeout: 10000, polling: 100 }, button);
    gallerySaveResult.feedback = await instagram.$eval(button, (el) => el.getAttribute('aria-label'));
    await savedGallery.waitForFunction(() => [...document.querySelectorAll('.ih-gallery-card')].some((card) =>
      card.querySelector('.ih-gallery-name')?.textContent === 'gallery.fixture_SMOKE111.jpg' && card.querySelector('img')?.naturalWidth === 1,
    ), { timeout: 10000, polling: 100 });
    gallerySaveResult.account = await savedGallery.$eval('#gallery-account', (el) => el.value);
  } catch (error) {
    gallerySaveResult.error = String(error);
  } finally {
    galleryMediaFixture = false;
    await savedGallery.close();
  }
  check(browserName, 'downloads: Save to Gallery writes the media and refreshes the open Gallery',
    gallerySaveResult.feedback === 'Saved to Gallery' && gallerySaveResult.account === fixtureAccount, JSON.stringify(gallerySaveResult));

  if (restart) await restart();
  return { popup, dashboard, instagram };
}

async function runChrome() {
  const profile = mkdtempSync(join(tmpdir(), 'instahost-chrome-'));
  const extension = join(ROOT, '.output', 'chrome-mv3');
  const launch = () =>
    puppeteer.launch({
      executablePath: CHROME,
      browser: 'chrome',
      headless: true,
      pipe: true,
      enableExtensions: [extension],
      userDataDir: profile,
      args: ['--no-first-run', '--no-default-browser-check'],
    });
  let browser = await launch();
  try {
    const version = await browser.version();
    const worker = await browser.waitForTarget(
      (t) => t.type() === 'service_worker' && t.url().startsWith('chrome-extension://'),
      { timeout: 10000 },
    );
    const id = new URL(worker.url()).host;
    check('chrome', `installs from .output/chrome-mv3 (${version})`, Boolean(id), id);
    const base = `chrome-extension://${id}`;
    await browser
      .defaultBrowserContext()
      .overridePermissions('https://www.instagram.com', ['clipboard-read', 'clipboard-sanitized-write']);
    await exercise('chrome', browser, base, { restart: null });

    // Persistence across a browser restart (same profile).
    await browser.close();
    browser = await launch();
    await browser.waitForTarget((t) => t.type() === 'service_worker' && t.url().startsWith(base), {
      timeout: 10000,
    });
    const dashboard = await browser.newPage();
    await dashboard.goto(`${base}/options.html`);
    await dashboard.waitForSelector('#feature-copyCleanLink');
    const persisted = await dashboard.$eval(
      '[data-setting="copyCleanLink.inPosts"] .ih-switch',
      (el) => el.getAttribute('aria-checked'),
    );
    check('chrome', 'setting persists after browser restart', persisted === 'false', `aria-checked=${persisted}`);
    const instagram = await browser.newPage();
    await serveFixture(instagram);
    await instagram.goto('https://www.instagram.com/');
    await new Promise((r) => setTimeout(r, 1000));
    check('chrome', 'after restart: post buttons stay off', (await countControls(instagram)) === 0);
  } finally {
    await browser.close().catch(() => undefined);
    rmSync(profile, { recursive: true, force: true });
  }
}

async function runFirefox() {
  const browser = await puppeteer.launch({
    executablePath: FIREFOX,
    browser: 'firefox',
    headless: true,
    // Lets WebDriver BiDi open moz-extension:// pages, in this test browser only.
    env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' },
    extraPrefsFirefox: {
      'extensions.webextensions.uuids': JSON.stringify({ [FIREFOX_ID]: FIREFOX_UUID }),
    },
  });
  try {
    const version = await browser.version();
    const installed = await browser.installExtension(join(ROOT, '.output', 'firefox-mv3'));
    const id = typeof installed === 'string' ? installed : installed.id;
    check('firefox', `installs from .output/firefox-mv3 as a temporary add-on (${version})`, id === FIREFOX_ID, id);
    await exercise('firefox', browser, `moz-extension://${FIREFOX_UUID}`, { restart: null });
  } finally {
    await browser.close().catch(() => undefined);
  }
}

const which = process.argv[2] ?? 'all';
const runs = [];
if (which === 'all' || which === 'chrome') runs.push(['chrome', runChrome]);
if (which === 'all' || which === 'firefox') runs.push(['firefox', runFirefox]);
for (const [name, run] of runs) {
  try {
    await run();
  } catch (error) {
    check(name, 'smoke run completed', false, `${step}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
console.table(results);
process.exit(results.some((r) => r.result === 'FAIL') ? 1 : 0);
