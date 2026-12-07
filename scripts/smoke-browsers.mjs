// Installs the built extension in the locally installed Chrome and Firefox and
// drives it with the keyboard. Instagram is never contacted: requests to
// https://www.instagram.com/ are answered with the synthetic fixture markup
// from tests/fixtures, so the content script runs on its real match pattern.
//
// Usage: npm run build && node scripts/smoke-browsers.mjs [chrome|firefox|all]
// Paths: CHROME_PATH and FIREFOX_PATH override the default install locations.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { feedPageAs, feedPost, THEME_FIXTURE_CSS } from '../tests/fixtures/instagram.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const FIREFOX = process.env.FIREFOX_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe';
const FIREFOX_ID = 'instahost@instahost';
const FIREFOX_UUID = '6f1b1d2e-7c43-4f0e-9b6a-2a3c9e0d5b11';
// Two synthetic accounts. The page served for instagram.com shows `fixtureAccount` as signed in.
const ALICE = 'smoke.alice';
const BOB = 'smoke.bob';
let fixtureAccount = ALICE;
// Dark appearance with Instagram-like color variables, for the OLED dark checks.
const fixture = () =>
  `<!doctype html><html class="__fb-dark-mode"><head><title>Instagram fixture</title><style>${THEME_FIXTURE_CSS}</style></head><body>${feedPageAs(
    fixtureAccount,
    feedPost('SMOKE111', { href: '/someone/p/SMOKE111/?utm_source=ig_web_copy_link&igsh=abc' }),
    feedPost('SMOKE222'),
  )}</body></html>`;
const CONTROL = '[data-instahost-control="copy-clean-link"]';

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
      void request.respond({ status: 200, contentType: 'text/html; charset=utf-8', body: fixture() });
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
  check(
    browserName,
    'popup: InstaHost starts active',
    (await popup.$eval(KILL_SWITCH, (el) => el.getAttribute('aria-checked'))) === 'true',
  );

  const instagram = await browser.newPage();
  collectErrors(instagram, []);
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

  // 4. OLED dark: real cascade of the !important variable overrides, kill switch, and turning it off.
  step = 'oled: turn on with the keyboard';
  const OLED_SWITCH = '#feature-oledTheme .ih-card-head .ih-switch';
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
  const before = await themeState();
  await front(dashboard);
  await pressSwitch(dashboard, OLED_SWITCH);
  const applied = await waitForOled(true);
  const on = await themeState();
  check(
    browserName,
    'OLED dark: keyboard toggle turns dark grey surfaces black live',
    applied && before.secondary === '18, 18, 18' && on.secondary === '0, 0, 0' && on.body === 'rgb(0, 0, 0)',
    `before ${before.secondary}; after ${on.secondary}, body ${on.body}`,
  );
  check(
    browserName,
    'OLED dark: menus a shade lighter; text and light surfaces untouched',
    on.elevated === '12, 12, 12' && on.text === '245, 245, 245' && on.light === '#e4e6eb',
    `elevated ${on.elevated}; text ${on.text}; light ${on.light}`,
  );
  const dashboardOled = await dashboard.evaluate(() => document.documentElement.hasAttribute('data-ih-oled'));
  check(browserName, 'OLED dark: dashboard switches to its pure-black theme', dashboardOled);

  step = 'oled: kill switch';
  const pausedAgain = await toggleKillSwitchInNewPopup(browser, base, errors, false);
  const restoredByPause = (await waitForOled(false)) && (await themeState()).secondary === '18, 18, 18';
  check(browserName, "OLED dark: kill switch restores Instagram's colors live", restoredByPause);
  await pausedAgain.close();
  const resumedAgain = await toggleKillSwitchInNewPopup(browser, base, errors, true);
  check(browserName, 'OLED dark: resume applies it again', await waitForOled(true));
  await resumedAgain.close();

  step = 'oled: turn off with the keyboard';
  await front(dashboard);
  await pressSwitch(dashboard, OLED_SWITCH);
  const removed = (await waitForOled(false)) && (await themeState()).secondary === '18, 18, 18';
  check(browserName, "OLED dark: turning it off restores Instagram's colors live", removed);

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
