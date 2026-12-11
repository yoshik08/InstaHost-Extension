// UI audit: installs the built extension in the locally installed Chrome and
// Firefox, opens the popup, the dashboard (wide and narrow) and InstaHost's
// controls on synthetic Instagram pages, and checks:
// - every visible control has an accessible name;
// - every control reached with Tab shows a visible focus indicator, in order,
//   with nothing focused off screen;
// - text contrast (WCAG 2.2 AA: 4.5:1, or 3:1 for large text);
// - target size (WCAG 2.5.8: at least 24 × 24 px, inline text links excepted);
// - no horizontal page overflow.
// It also exercises the dashboard's typo-tolerant search and saves screenshots
// to .output/ui-audit/<browser>/ for a visual review. Instagram is never
// contacted: like the smoke test, instagram.com requests get fixture markup.
//
// Usage: npm run build && node scripts/ui-audit.mjs [chrome|firefox|all]
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import {
  explorePage,
  feedPageAs,
  postWithCounts,
  profileInfoJson,
  profilePage,
  reelItem,
  sponsoredPost,
  storiesTray,
  THEME_FIXTURE_CSS,
  videoPost,
} from '../tests/fixtures/instagram.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, '.output', 'ui-audit');
const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const FIREFOX = process.env.FIREFOX_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe';
const FIREFOX_ID = 'instahost@instahost';
const FIREFOX_UUID = '6f1b1d2e-7c43-4f0e-9b6a-2a3c9e0d5b11';
const ACCOUNT = 'audit.user';

const page = (body) =>
  `<!doctype html><html class="__fb-dark-mode"><head><title>Instagram fixture</title><style>${THEME_FIXTURE_CSS}
  body { margin: 0; background: rgb(var(--ig-primary-background)); color: rgb(var(--ig-primary-text)); font: 14px system-ui, sans-serif; }
  .sidebar { position: fixed; left: 0; top: 0; bottom: 0; width: 72px; display: flex; flex-direction: column; justify-content: space-between; padding: 8px; box-sizing: border-box; }
  .sidebar svg { display: block; width: 24px; height: 24px; }
  .sidebar span { display: none; }
  main { margin-left: 96px; max-width: 470px; }
  article { margin: 16px 0; }
  .media img, .media video { display: block; width: 100%; aspect-ratio: 1; background: #333; }
  .row { display: flex; gap: 8px; align-items: center; }
  [role="button"] svg { display: inline-block; width: 24px; height: 24px; }
  .stories ul { display: flex; gap: 12px; list-style: none; padding: 0; }
  .stories img { width: 56px; height: 56px; border-radius: 50%; }
  .explore-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px; }
  .explore-grid img { width: 100%; aspect-ratio: 1; background: #333; display: block; }
  </style></head><body>${body}</body></html>`;

function fixtureFor(url) {
  const path = new URL(url).pathname;
  if (path === '/explore/') return page(explorePage().replaceAll('fixture.user', ACCOUNT));
  // Signed in as the audit's account, like every other page here.
  if (path === '/someone/') return page(profilePage('someone').replaceAll('fixture.user', ACCOUNT));
  return page(
    feedPageAs(
      ACCOUNT,
      storiesTray(),
      postWithCounts('AUD1'),
      sponsoredPost('AUDAD'),
      videoPost('AUDV'),
      reelItem('AUDR', { withCaptionOverlay: true }),
    ),
  );
}

async function serveFixture(tab) {
  await tab.setRequestInterception(true);
  tab.on('request', (request) => {
    const url = request.url();
    if (url.startsWith('https://www.instagram.com/api/v1/users/web_profile_info/')) {
      void request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(profileInfoJson(new URL(url).searchParams.get('username') ?? 'someone')) });
    } else if (url.startsWith('https://www.instagram.com/api/')) {
      void request.respond({ status: 200, contentType: 'application/json', body: '{}' });
    } else if (url.startsWith('https://www.instagram.com/')) {
      void request.respond({ status: 200, contentType: 'text/html; charset=utf-8', body: fixtureFor(url) });
    } else if (url.startsWith('https://scontent.cdninstagram.com/')) {
      // A synthetic picture for the image viewer; Instagram's CDN is never contacted.
      void request.respond({
        status: 200,
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080"><rect width="1080" height="1080" fill="#222"/><circle cx="540" cy="540" r="400" fill="#8f89ff"/></svg>',
      });
    } else if (/^(data:|chrome-extension:|moz-extension:)/.test(url)) void request.continue(); // local: data URLs and InstaHost's own files (the App lock's framed unlock page)
    else void request.abort();
  });
}

async function openExtensionPage(tab, url, readySelector) {
  const firefox = url.startsWith('moz-extension:');
  try {
    await tab.goto(url, { timeout: firefox ? 4000 : 30000 });
  } catch (error) {
    if (!firefox) throw error;
  }
  await tab.waitForSelector(readySelector, { timeout: 10000 });
}

/**
 * Runs in the page. Audits everything under the given scope: the whole
 * document, or only InstaHost's own nodes and shadow roots ('instahost').
 */
function auditInPage(scopeKind) {
  const canvas = document.createElement('canvas').getContext('2d');
  const parse = (value) => {
    if (!value || value === 'transparent') return [0, 0, 0, 0];
    canvas.fillStyle = '#010203';
    canvas.fillStyle = value;
    const normalized = canvas.fillStyle;
    if (normalized.startsWith('#')) {
      const n = parseInt(normalized.slice(1), 16);
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
    }
    const m = normalized.match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const [r, g, b, a = '1'] = m[1].split(',').map((s) => s.trim());
    return [Number(r), Number(g), Number(b), Number(a)];
  };
  const over = (top, bottom) => {
    const a = top[3] + bottom[3] * (1 - top[3]);
    if (a === 0) return [0, 0, 0, 0];
    return [0, 1, 2].map((i) => (top[i] * top[3] + bottom[i] * bottom[3] * (1 - top[3])) / a).concat(a);
  };
  const luminance = ([r, g, b]) => {
    const c = [r, g, b].map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const ratio = (a, b) => {
    const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (l1 + 0.05) / (l2 + 0.05);
  };
  const parentOf = (el) => el.parentElement ?? (el.getRootNode() instanceof ShadowRoot ? el.getRootNode().host : null);
  /** Composited background behind an element, or null when an image or unknown color is in the way. */
  const backgroundOf = (el) => {
    const layers = [];
    for (let node = el; node; node = parentOf(node)) {
      const style = getComputedStyle(node);
      if (style.backgroundImage !== 'none') return null;
      const color = parse(style.backgroundColor);
      if (!color) return null;
      if (color[3] > 0) layers.push(color);
      if (color[3] >= 1) break;
    }
    let result = [255, 255, 255, 1];
    for (const layer of layers.reverse()) result = over(layer, result);
    return result;
  };
  const visible = (el) => {
    const style = getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none') return false;
    // Fully transparent through an ancestor (a closed or fading panel) counts as not shown.
    for (let node = el; node; node = parentOf(node)) if (Number(getComputedStyle(node).opacity) === 0) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  };
  const describe = (el) => {
    const id = el.id ? `#${el.id}` : '';
    const cls = typeof el.className === 'string' && el.className ? `.${el.className.trim().split(/\s+/).slice(0, 2).join('.')}` : '';
    const data = el.getAttribute('data-setting') ?? el.getAttribute('data-instahost-control') ?? '';
    const text = (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
    return `${el.tagName.toLowerCase()}${id}${cls}${data ? `[${data}]` : ''} "${text}"`;
  };
  const nameOf = (el) => {
    const root = el.getRootNode();
    const labelledby = el.getAttribute('aria-labelledby');
    if (labelledby) {
      const text = labelledby
        .split(/\s+/)
        .map((id) => root.getElementById?.(id)?.textContent ?? '')
        .join(' ')
        .trim();
      if (text) return text;
    }
    const label = el.getAttribute('aria-label')?.trim();
    if (label) return label;
    if (el.id && root.querySelector) {
      const forLabel = root.querySelector(`label[for="${el.id}"]`);
      if (forLabel?.textContent.trim()) return forLabel.textContent.trim();
    }
    const wrapping = el.closest('label');
    if (wrapping?.textContent.trim()) return wrapping.textContent.trim();
    if (!['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName)) {
      const text = (el.textContent ?? '').trim();
      if (text) return text;
      const alt = el.querySelector('img[alt]:not([alt=""]), svg[aria-label]');
      if (alt) return alt.getAttribute('alt') ?? alt.getAttribute('aria-label');
    }
    return el.getAttribute('title')?.trim() ?? '';
  };

  // Collect the elements in scope, through open shadow roots.
  const elements = [];
  const walk = (root) => {
    for (const el of root.querySelectorAll('*')) {
      elements.push(el);
      if (el.shadowRoot) walk(el.shadowRoot);
    }
  };
  if (scopeKind === 'instahost') {
    for (const host of document.querySelectorAll('[data-instahost]:not(style)')) {
      if (host.parentElement?.closest('[data-instahost]')) continue;
      elements.push(host);
      walk(host.shadowRoot ?? host);
      if (host.shadowRoot) walk(host);
    }
  } else walk(document);

  const issues = [];
  const add = (severity, check, el, detail) => issues.push({ severity, check, element: describe(el), detail });
  const interactive =
    'a[href], button, input:not([type="hidden"]), select, textarea, [role="button"], [role="switch"], [role="link"], [role="checkbox"], [role="tab"], [role="option"], [role="menuitem"], [role="radio"], [tabindex]:not([tabindex="-1"])';
  let controls = 0;
  let texts = 0;
  for (const el of elements) {
    if (!visible(el)) continue;
    if (el.matches(interactive)) {
      controls++;
      if (!nameOf(el)) add('error', 'accessible name', el, 'no name from label, aria, text or title');
      const rect = el.getBoundingClientRect();
      const inlineLink = el.tagName === 'A' && getComputedStyle(el).display === 'inline';
      if (!inlineLink && (rect.width < 24 || rect.height < 24)) {
        add('error', 'target size', el, `${Math.round(rect.width)}×${Math.round(rect.height)} px`);
      }
    }
    const ownText = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim());
    if (ownText && !el.closest('[aria-hidden="true"]')) {
      texts++;
      const style = getComputedStyle(el);
      const fg = parse(style.color);
      const bg = backgroundOf(el);
      if (!fg || !bg) continue;
      // Opacity on the element or an ancestor fades the text.
      let opacity = 1;
      for (let node = el; node; node = parentOf(node)) opacity *= Number(getComputedStyle(node).opacity);
      const color = over([fg[0], fg[1], fg[2], fg[3] * opacity], bg);
      const value = ratio(color, bg);
      const size = parseFloat(style.fontSize);
      const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
      const disabled = el.closest('[disabled], [aria-disabled="true"]');
      const need = large ? 3 : 4.5;
      if (!disabled && value < need) add('error', 'contrast', el, `${value.toFixed(2)}:1 < ${need}:1 (${size}px)`);
    }
  }
  const scroller = document.scrollingElement;
  if (scopeKind !== 'instahost' && scroller.scrollWidth > scroller.clientWidth + 1) {
    issues.push({ severity: 'error', check: 'horizontal overflow', element: 'document', detail: `${scroller.scrollWidth} > ${scroller.clientWidth}` });
  }
  return { controls, texts, issues };
}

/** Runs in the page: the focused element, through shadow roots, and whether its focus is visible. */
function focusedInPage() {
  let el = document.activeElement;
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
  if (!el || el === document.body || el === document.documentElement) return null;
  const style = getComputedStyle(el);
  const outline = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 1;
  const ring = style.boxShadow !== 'none';
  const rect = el.getBoundingClientRect();
  const onScreen = rect.bottom > 0 && rect.right > 0 && rect.top < innerHeight + scrollY && rect.left < innerWidth;
  const label = (el.getAttribute('aria-label') ?? el.textContent ?? el.getAttribute('placeholder') ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
  // Focus Not Obscured (WCAG 2.4.11): what is drawn at the control's centre must be the control itself.
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  const top = y >= 0 && y < innerHeight ? document.elementFromPoint(x, y) : null;
  const obscured = Boolean(top && top !== el && !el.contains(top) && !top.contains(el) && !(top.closest('label') && top.closest('label').contains(el)));
  return {
    obscured,
    obscuredBy: obscured ? `${top.tagName.toLowerCase()}${top.className && typeof top.className === 'string' ? '.' + top.className.split(' ')[0] : ''}` : '',
    hasFocus: document.hasFocus(),
    key: `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}|${label}|${Math.round(rect.top + scrollY)}|${Math.round(rect.left)}`,
    element: `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''} "${label}"`,
    visibleFocus: outline || ring,
    onScreen,
  };
}

/** Press Shift+Tab `count` times from the current focus; report focus hidden under sticky bars. */
async function reverseWalk(tab, count) {
  const issues = [];
  await tab.keyboard.down('Shift');
  try {
    for (let i = 0; i < count; i++) {
      await tab.keyboard.press('Tab');
      const focused = await tab.evaluate(focusedInPage);
      if (!focused || !focused.hasFocus) break;
      if (focused.obscured) issues.push({ severity: 'error', check: 'focus not obscured (Shift+Tab)', element: focused.element, detail: `covered by ${focused.obscuredBy}` });
    }
  } finally {
    await tab.keyboard.up('Shift');
  }
  return { issues };
}

/** Press Tab until focus returns to the first stop (or `limit` presses); report each stop. */
async function tabWalk(tab, limit) {
  const stops = [];
  const issues = [];
  await tab.evaluate(() => {
    document.activeElement?.blur?.();
    window.scrollTo(0, 0);
  });
  for (let i = 0; i < limit; i++) {
    await tab.keyboard.press('Tab');
    const focused = await tab.evaluate(focusedInPage);
    if (!focused) continue;
    if (stops.length && focused.key === stops[0].key) break;
    stops.push(focused);
    if (!focused.hasFocus) {
      // Headless Firefox under WebDriver BiDi never gives the document system focus, so :focus never matches.
      issues.push({ severity: 'info', check: 'focus visible', element: 'document', detail: 'not verifiable: document.hasFocus() is false in this browser harness' });
      break;
    }
    if (focused.obscured) issues.push({ severity: 'error', check: 'focus not obscured', element: focused.element, detail: `covered by ${focused.obscuredBy}` });
    if (!focused.visibleFocus) issues.push({ severity: 'error', check: 'focus visible', element: focused.element, detail: 'no outline or ring while focused' });
  }
  return { stops: stops.length, issues };
}

const report = [];
function record(browserName, surface, result) {
  for (const issue of result.issues) report.push({ browser: browserName, surface, ...issue });
  return result;
}
const summary = [];

async function audit(browserName, browser, base) {
  const dir = join(OUT, browserName);
  mkdirSync(dir, { recursive: true });
  const shot = (tab, name, fullPage = false) => tab.screenshot({ path: join(dir, `${name}.png`), fullPage }).catch(() => undefined);
  const surface = async (tab, name, scope, tabLimit, fullPage) => {
    const result = record(browserName, name, await tab.evaluate(auditInPage, scope));
    let walk = { stops: 0, issues: [] };
    if (tabLimit) {
      walk = record(browserName, name, await tabWalk(tab, tabLimit));
      // Back up the page from the end, where a sticky header can cover the focused control.
      if (walk.stops > 10) walk.issues.push(...record(browserName, name, await reverseWalk(tab, walk.stops)).issues);
    }
    await shot(tab, name, fullPage);
    const count = [...result.issues, ...walk.issues].filter((i) => i.severity === 'error').length;
    const info = walk.issues.find((i) => i.severity === 'info');
    summary.push({ browser: browserName, surface: name, controls: result.controls, texts: result.texts, tabStops: info ? 'n/v' : walk.stops, issues: count });
  };

  // Instagram first, so the account is known and the popup shows it.
  const instagram = await browser.newPage();
  await instagram.setViewport({ width: 1100, height: 900 });
  await serveFixture(instagram);
  await instagram.goto('https://www.instagram.com/');
  await instagram.waitForFunction(() => document.documentElement.querySelector('[data-instahost="ghost-button"]'), { timeout: 15000 });

  // Popup.
  const popup = await browser.newPage();
  await popup.setViewport({ width: 340, height: 640 });
  await openExtensionPage(popup, `${base}/popup.html`, '.ih-kill .ih-switch');
  await new Promise((r) => setTimeout(r, 400));
  await surface(popup, 'popup', 'document', 60, true);
  await popup.focus('#popup-search');
  await popup.keyboard.type('autoplya');
  await new Promise((r) => setTimeout(r, 300));
  const popupSearch = await popup.evaluate(() => document.querySelector('#popup-search-status')?.textContent?.trim() ?? '');
  await shot(popup, 'popup-search', true);
  summary.push({ browser: browserName, surface: 'popup search "autoplya"', controls: '', texts: '', tabStops: '', issues: popupSearch, });
  const popupSearchRestored = await popup.evaluate(() => {
    const search = document.querySelector('#popup-search');
    const browsing = document.querySelector('.ih-popup-browse');
    if (!search.value || !browsing.hidden) return false;
    document.querySelector('.ih-search-clear').click();
    return !search.value && !browsing.hidden && document.activeElement === search;
  });
  if (!popupSearchRestored) report.push({ browser: browserName, surface: 'popup', severity: 'error', check: 'clear search restores browsing', element: '#popup-search', detail: 'search, browse state or focus did not reset' });

  // Synthetic follower scans for this account, so the growth charts in "Your history" are audited too.
  await popup.evaluate((account) => {
    const day = 86_400_000;
    const start = Date.now() - 40 * day;
    const followers = [1203, 1219, 1214, 1248, 1261, 1284];
    const following = [402, 405, 409, 407, 411, 412];
    const counts = [0, 6, 13, 21, 30, 40].map((d, i) => ({ at: start + d * day, followers: followers[i], following: following[i] }));
    const users = (n, p) => Array.from({ length: n }, (_, i) => [`${p}${i}`, `${p}.${i}`]);
    const api = globalThis.browser ?? globalThis.chrome;
    return api.storage.local.set({
      [`acct:${account}:followCounts`]: counts,
      // The latest scan's lists, consistent with its counts (a snapshot's lists win over a stored count at the same time).
      // A watched profile with one unseen change, so the Watchlist card is audited with content.
      [`acct:${account}:watchlist`]: [
        {
          username: 'a.watched.profile.long.name',
          addedAt: start,
          checkedAt: Date.now() - 3_600_000,
          claimedAt: null,
          fields: { fullName: 'New Name', biography: 'Bio', links: [], pronouns: [], isPrivate: false, pictureId: 'p.jpg' },
          missing: false,
          changes: [{ at: Date.now() - 3_600_000, field: 'biography', before: 'A rather long previous biography line that should wrap inside the card without overflowing it at all', after: 'Bio', seen: false }],
        },
      ],
      [`acct:${account}:followSnapshots`]: [{ at: counts[5].at, followers: users(followers[5], 'f'), following: users(following[5], 'g') }],
    });
  }, ACCOUNT);

  // Dashboard, wide: turn on every Fewer distractions option and confirm actions by keyboard.
  const dashboard = await browser.newPage();
  await dashboard.setViewport({ width: 1280, height: 900 });
  await openExtensionPage(dashboard, `${base}/options.html`, '#feature-distractions');
  await dashboard.waitForFunction(() => document.querySelector('.ih-profile-bar select')?.options.length > 0, { timeout: 5000 });
  await shot(dashboard, 'dashboard-top');
  // First-run welcome: shown after a fresh install, as the background marks it.
  await dashboard.evaluate(() => (globalThis.browser ?? globalThis.chrome).storage.local.set({ 'quick:welcome': 'pending' }));
  const welcomeShown = await dashboard.waitForFunction(() => document.querySelector('#welcome') && !document.querySelector('#welcome').hidden, { timeout: 5000, polling: 100 }).then(() => true).catch(() => false);
  if (!welcomeShown) report.push({ browser: browserName, surface: 'dashboard-welcome', severity: 'error', check: 'welcome shown', element: '#welcome', detail: 'never appeared after marking it pending' });
  else {
    await dashboard.evaluate(() => { location.hash = '#welcome'; });
    await new Promise((r) => setTimeout(r, 300));
    await surface(dashboard, 'dashboard-welcome', 'document', 40, false);
    await shot(dashboard, 'dashboard-welcome');
    await dashboard.evaluate(() => [...document.querySelectorAll('#welcome button')].find((b) => b.textContent === 'Skip').click());
    const gone = await dashboard.waitForFunction(() => document.querySelector('#welcome').hidden, { timeout: 5000, polling: 100 }).then(() => true).catch(() => false);
    if (!gone) report.push({ browser: browserName, surface: 'dashboard-welcome', severity: 'error', check: 'skip hides welcome', element: '#welcome', detail: 'still shown after Skip' });
  }
  /** The dashboard shows one section at a time: open the page that holds the element, as its link would. */
  const revealPage = async (selector) => {
    await dashboard.evaluate((sel) => {
      const el = document.querySelector(sel);
      const page = el?.closest('main > section');
      if (page?.hidden) location.hash = `#${el.closest('[id]')?.id ?? page.id}`;
    }, selector);
    await new Promise((r) => setTimeout(r, 200));
  };
  /** Turn a switch on by keyboard; fall back to a click when this browser's keyboard input does not arrive. */
  const switchOn = async (selector) => {
    const state = () => dashboard.$eval(selector, (el) => el.getAttribute('aria-checked')).catch(() => null);
    if ((await state()) === 'true') return;
    await revealPage(selector);
    await dashboard.focus(selector);
    await dashboard.keyboard.press('Space');
    await new Promise((r) => setTimeout(r, 300));
    if ((await state()) !== 'true') {
      await dashboard.$eval(selector, (el) => el.click());
      await new Promise((r) => setTimeout(r, 300));
    }
    if ((await state()) !== 'true') report.push({ browser: browserName, surface: 'dashboard', severity: 'error', check: 'switch turns on', element: selector, detail: `aria-checked=${await state()}` });
  };
  await new Promise((r) => setTimeout(r, 500));
  await switchOn('#feature-distractions .ih-card-head .ih-switch');
  await switchOn('#feature-confirmActions .ih-card-head .ih-switch');
  await new Promise((r) => setTimeout(r, 300));
  // Options are progressively disclosed: open the card's options if they are collapsed.
  await dashboard.evaluate(() => {
    document.querySelector('#feature-distractions .ih-options').open = true;
  });
  await new Promise((r) => setTimeout(r, 200));
  for (const id of ['distractions.storiesTray', 'distractions.exploreGrid']) await switchOn(`[data-setting="${id}"] .ih-switch`);
  await new Promise((r) => setTimeout(r, 300));
  await revealPage('#feature-distractions');
  await surface(dashboard, 'dashboard-wide', 'document', 300, true);
  // Every other page of the dashboard, one at a time, with every card's options open.
  const pages = await dashboard.evaluate(() => [...document.querySelectorAll('main > section.ih-category')].map((el) => el.id).filter((id) => id && id !== 'search-results'));
  // A tall window, as on a desktop monitor, is where a short page could stretch.
  await dashboard.setViewport({ width: 1280, height: 1400 }).catch(() => undefined);
  for (const id of pages) {
    await dashboard.evaluate((hash) => { location.hash = hash; }, `#${id}`);
    await new Promise((r) => setTimeout(r, 250));
    // A short page must not stretch its rows to fill the window (seen live on Stories, 2026-12-11):
    // the page and main column have no space left over beyond their children and gaps.
    const slack = await dashboard.evaluate((pageId) => {
      // Collapsed, as a page first appears: shorter than the sidebar beside it.
      for (const d of document.querySelectorAll(`#${pageId} details`)) d.open = false;
      // Stretched rows grow with their items, so compare positions with every row packed to the top.
      const page = document.getElementById(pageId);
      const marks = () => [page.querySelector('h2'), page.querySelector('.ih-card, article'), document.querySelector('.ih-settings-intro h1')]
        .map((el) => (el ? Math.round(el.getBoundingClientRect().top) : 0));
      const before = marks();
      const packed = [document.querySelector('main'), page, ...page.querySelectorAll('.ih-card')];
      const saved = packed.map((el) => el.style.alignContent);
      for (const el of packed) el.style.alignContent = 'start';
      const after = marks();
      packed.forEach((el, n) => (el.style.alignContent = saved[n]));
      return { moved: Math.max(...before.map((top, n) => Math.abs(top - after[n]))), before, after };
    }, id);
    if (slack.moved > 4) report.push({ browser: browserName, surface: `dashboard-page ${id}`, severity: 'error', check: 'stretched layout', element: `#${id}`, detail: JSON.stringify(slack) });
    await dashboard.evaluate((pageId) => { for (const d of document.querySelectorAll(`#${pageId} details`)) d.open = true; }, id);
    await new Promise((r) => setTimeout(r, 150));
    const visible = await dashboard.evaluate((pageId) => !document.getElementById(pageId).hidden && [...document.querySelectorAll('main > section.ih-category')].filter((el) => !el.hidden).length === 1, id);
    if (!visible) report.push({ browser: browserName, surface: `dashboard-page ${id}`, severity: 'error', check: 'one page at a time', element: `#${id}`, detail: 'the page was not the only one shown' });

    await surface(dashboard, `dashboard-page-${id}`, 'document', 0, true);
  }
  await dashboard.setViewport({ width: 1280, height: 900 }).catch(() => undefined);
  await revealPage('#feature-distractions');
  const wideHeader = await dashboard.evaluate(() => ({
    topbar: Math.round(document.querySelector('.ih-topbar')?.getBoundingClientRect().height ?? 0),
    clearance: getComputedStyle(document.documentElement).scrollPaddingTop,
  }));
  if (parseFloat(wideHeader.clearance) < wideHeader.topbar) {
    report.push({ browser: browserName, surface: 'dashboard-wide', severity: 'error', check: 'focus not obscured', element: '.ih-topbar', detail: `scroll padding ${wideHeader.clearance} < sticky top bar ${wideHeader.topbar}px` });
  }
  await revealPage('#feature-distractions');
  await dashboard.evaluate(() => {
    const el = document.querySelector('#feature-distractions');
    el?.scrollIntoView({ block: 'start' });
  });
  await shot(dashboard, 'dashboard-distractions-card');

  // Your history: the growth charts, with the tooltip shown on the second-to-last scan by keyboard.
  await revealPage('#history');
  const growth = await dashboard
    .waitForFunction(() => document.querySelectorAll('#history .ih-growth-plot').length === 2, { timeout: 5000 })
    .then(() => true)
    .catch(() => false);
  if (!growth) report.push({ browser: browserName, surface: 'dashboard-history', severity: 'error', check: 'growth charts render', element: '#history', detail: 'two chart plots never appeared' });
  else {
    await dashboard.evaluate(() => document.querySelector('#history .ih-growth-row').scrollIntoView({ block: 'center' }));
    await dashboard.focus('#history .ih-growth-plot');
    await dashboard.keyboard.press('ArrowLeft');
    await new Promise((r) => setTimeout(r, 200));
    const chartBox = await dashboard.evaluate(() => {
      const row = document.querySelector('#history .ih-growth-row').getBoundingClientRect();
      const overflow = Array.from(document.querySelectorAll('#history .ih-growth-tick, #history .ih-growth-tip:not([hidden]), #history .ih-growth-x span')).filter((el) => {
        const r = el.getBoundingClientRect();
        return r.left < row.left - 1 || r.right > row.right + 1;
      });
      return { overflow: overflow.map((el) => `${el.className}:${el.textContent}`), tip: document.querySelector('#history .ih-growth-tip')?.textContent ?? '' };
    });
    for (const item of chartBox.overflow) report.push({ browser: browserName, surface: 'dashboard-history', severity: 'error', check: 'overflow', element: item, detail: 'outside the chart row' });
    summary.push({ browser: browserName, surface: 'dashboard-history growth', controls: '', texts: '', tabStops: '', issues: chartBox.tip ? `tooltip "${chartBox.tip}"` : 'no tooltip' });
    await shot(dashboard, 'dashboard-history-growth');
  }
  await revealPage('#watchlist');
  await dashboard.evaluate(() => document.querySelector('#watchlist')?.scrollIntoView({ block: 'start' }));
  await new Promise((r) => setTimeout(r, 200));
  await shot(dashboard, 'dashboard-watchlist');
  await revealPage('#backup');
  await dashboard.evaluate(() => document.querySelector('#backup')?.scrollIntoView({ block: 'start' }));
  await shot(dashboard, 'dashboard-backup');

  // Typo-tolerant search.
  await dashboard.evaluate(() => window.scrollTo(0, 0));
  await dashboard.focus('#dashboard-search');
  await dashboard.keyboard.type('autoplya');
  await new Promise((r) => setTimeout(r, 300));
  const found = await dashboard.evaluate(() =>
    Array.from(document.querySelectorAll('#search-results [data-setting]')).map((el) => el.getAttribute('data-setting')),
  );
  summary.push({
    browser: browserName,
    surface: 'dashboard search "autoplya"',
    controls: '',
    texts: '',
    tabStops: '',
    issues: found.includes('distractions.autoplay') ? 'finds distractions.autoplay' : `MISSING (got ${found.join(', ') || 'nothing'})`,
  });
  if (!found.includes('distractions.autoplay')) report.push({ browser: browserName, surface: 'dashboard search', severity: 'error', check: 'typo-tolerant search', element: '#dashboard-search', detail: `"autoplya" → ${found.join(', ') || 'nothing'}` });
  await shot(dashboard, 'dashboard-search');
  const skipKeepsSearch = await dashboard.evaluate(async () => {
    const changed = new Promise((resolve) => {
      window.addEventListener('hashchange', () => resolve(true), { once: true });
      setTimeout(() => resolve(false), 1000);
    });
    document.querySelector('.ih-skip').click();
    return await changed && !document.querySelector('#search-results').hidden && document.querySelector('#dashboard-search').value === 'autoplya';
  });
  if (!skipKeepsSearch) report.push({ browser: browserName, surface: 'dashboard search', severity: 'error', check: 'skip link keeps search', element: '.ih-skip', detail: 'the search query or results were cleared' });
  const searchJump = await dashboard.evaluate(() => {
    const result = document.querySelector('#search-results [data-setting="distractions.autoplay"] a');
    result?.click();
    return location.hash === '#feature-distractions'
      && document.activeElement === document.querySelector('#feature-distractions h3')
      && document.querySelector('#feature-distractions .ih-options').open
      && document.querySelector('.ih-nav a[href="#cat-feed"]')?.getAttribute('aria-current') === 'location';
  });
  if (!searchJump) report.push({ browser: browserName, surface: 'dashboard search', severity: 'error', check: 'open feature from search', element: '#search-results', detail: 'the link did not reveal and focus its feature' });

  // Dashboard, narrow. Firefox refuses to resize extension pages ("privileged scope").
  const narrowed = await dashboard
    .setViewport({ width: 390, height: 844 })
    .then(() => true)
    .catch(() => false);
  if (narrowed) {
    await new Promise((r) => setTimeout(r, 300));
    await dashboard.evaluate(() => window.scrollTo(0, 0));
    await shot(dashboard, 'dashboard-narrow-top');
    const header = await dashboard.evaluate(() => ({
      topbar: Math.round(document.querySelector('.ih-topbar')?.getBoundingClientRect().height ?? 0),
      clearance: getComputedStyle(document.documentElement).scrollPaddingTop,
    }));
    if (parseFloat(header.clearance) < header.topbar) {
      report.push({ browser: browserName, surface: 'dashboard-narrow', severity: 'error', check: 'focus not obscured', element: '.ih-topbar', detail: `scroll padding ${header.clearance} < sticky top bar ${header.topbar}px` });
    }
    summary.push({ browser: browserName, surface: 'dashboard-narrow header', controls: '', texts: '', tabStops: '', issues: `top bar ${header.topbar}px, scroll padding ${header.clearance}` });
    await surface(dashboard, 'dashboard-narrow', 'document', 300, true);
    await dashboard.setViewport({ width: 320, height: 750 });
    await dashboard.evaluate(() => window.scrollTo(0, 0));
    const compactHeader = await dashboard.evaluate(() => {
      const brand = document.querySelector('.ih-brand').lastElementChild.getBoundingClientRect();
      const controls = document.querySelector('.ih-topbar .ih-kill').getBoundingClientRect();
      return Math.round(controls.left - brand.right);
    });
    if (compactHeader < 4) report.push({ browser: browserName, surface: 'dashboard-compact', severity: 'error', check: 'header items clear each other', element: '.ih-topbar', detail: `${compactHeader}px gap between wordmark and status` });
    await surface(dashboard, 'dashboard-compact', 'document', 0, false);
  } else {
    report.push({ browser: browserName, surface: 'dashboard-narrow', severity: 'info', check: 'narrow layout', element: 'viewport', detail: 'not verifiable: this browser harness cannot resize extension pages' });
  }

  // The Gallery page with a few files and a collection (files handed over with a DataTransfer, which works in both browsers).
  const galleryTab = await browser.newPage();
  await galleryTab.setViewport({ width: 1280, height: 900 });
  await openExtensionPage(galleryTab, `${base}/gallery.html`, '#gallery-file');
  await galleryTab.waitForFunction(() => document.querySelector('#gallery-account')?.value, { timeout: 5000 }).catch(() => undefined);
  await galleryTab.waitForSelector('.ih-gallery-empty:not([hidden]) h3', { timeout: 5000 }).catch(() => undefined);
  await shot(galleryTab, 'gallery-empty');
  await galleryTab.evaluate(async () => {
    const png = (color) => {
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 480;
      const g = canvas.getContext('2d');
      g.fillStyle = color;
      g.fillRect(0, 0, 640, 480);
      return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    };
    const transfer = new DataTransfer();
    const colors = ['#3b3b6d', '#6d3b4f', '#2f5d50', '#5d4a2f', '#444'];
    for (const [i, color] of colors.entries()) transfer.items.add(new File([await png(color)], `a-rather-long-photo-name-number-${i + 1}.png`, { type: 'image/png' }));
    const input = document.querySelector('#gallery-file');
    input.files = transfer.files;
    input.dispatchEvent(new Event('change'));
  });
  await galleryTab.waitForFunction(() => document.querySelectorAll('.ih-gallery-card img').length === 5, { timeout: 10000 }).catch(() => undefined);
  const bulkSelection = await galleryTab.evaluate(() => {
    const toolbar = document.querySelector('.ih-gallery-toolbar');
    const initial = toolbar.querySelector('button');
    initial.click();
    const clear = toolbar.querySelector('button');
    const selected = document.querySelectorAll('.ih-gallery-card input:checked').length === 5 && document.activeElement === clear;
    clear.click();
    return selected && !document.querySelector('.ih-gallery-card input:checked') && document.activeElement === toolbar.querySelector('button');
  });
  if (!bulkSelection) report.push({ browser: browserName, surface: 'gallery', severity: 'error', check: 'bulk selection keeps focus', element: '.ih-gallery-toolbar', detail: 'selection or its focused button was lost' });
  await galleryTab.evaluate(() => {
    const first = document.querySelector('.ih-gallery-card input[type="checkbox"]');
    first?.click();
  });
  await new Promise((r) => setTimeout(r, 300));
  await surface(galleryTab, 'gallery', 'document', 120, true);
  const narrowGallery = await galleryTab
    .setViewport({ width: 390, height: 844 })
    .then(() => true)
    .catch(() => false);
  if (narrowGallery) {
    await new Promise((r) => setTimeout(r, 300));
    await surface(galleryTab, 'gallery-narrow', 'document', 0, true);
  }
  // The photo editor, open on the first photo, with the Square frame.
  await galleryTab.setViewport({ width: 1280, height: 900 }).catch(() => undefined);
  const editorOpen = await galleryTab
    .evaluate(() => [...document.querySelectorAll('.ih-gallery-card button')].find((b) => b.textContent === 'Crop or rotate').click())
    .then(() => galleryTab.waitForFunction(() => document.querySelector('.ih-editor canvas')?.width > 0, { timeout: 5000, polling: 100 }))
    .then(() => galleryTab.evaluate(() => [...document.querySelectorAll('.ih-editor button')].find((b) => b.textContent === 'Square').click()))
    .then(() => true)
    .catch(() => false);
  if (!editorOpen) report.push({ browser: browserName, surface: 'gallery-editor', severity: 'error', check: 'editor opens', element: 'Crop or rotate', detail: 'the editor never showed the photo' });
  else {
    await new Promise((r) => setTimeout(r, 300));
    await surface(galleryTab, 'gallery-editor', 'document', 0, false);
  }
  await galleryTab.close();

  // InstaHost inside Instagram: feed with the ghost panel open and a confirm question.
  // In front, as for a real user: Firefox does not run transitions in background tabs.
  await instagram.bringToFront().catch(() => undefined);
  await instagram.reload();
  await instagram.waitForFunction(() => document.querySelector('[data-instahost-quiet]'), { timeout: 10000 }).catch(() => undefined);
  await surface(instagram, 'instagram-feed', 'instahost', 0, false);
  const downloadMenu = await instagram.evaluate(() => {
    document.querySelector('[data-instahost-control="download"]:not([data-kind])')?.click();
    const root = document.querySelector('[data-instahost="download-menu"]')?.shadowRoot;
    return root && !root.querySelector('.menu').hidden && root.querySelectorAll('[role="menuitem"]').length === 2;
  });
  if (!downloadMenu) report.push({ browser: browserName, surface: 'instagram-download-menu', severity: 'error', check: 'download choices open', element: '[data-instahost="download-menu"]', detail: 'the two choices were not visible' });
  else {
    await new Promise((resolve) => setTimeout(resolve, 250));
    await surface(instagram, 'instagram-download-menu', 'instahost', 0, false);
  }
  await instagram.evaluate(() => document.querySelector('[data-instahost-control="download"][aria-expanded="true"]')?.click());
  // Messages can put More inside the same tall list as the other navigation items.
  await instagram.evaluate(() => {
    const sidebar = document.querySelector('.sidebar');
    const more = sidebar.querySelector('.sidebar-more [role="button"]');
    const icon = more.querySelector('svg');
    icon.setAttribute('viewBox', '0 0 24 24');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', 'M3 6h18M3 12h18M3 18h18');
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '2');
    icon.append(path);
    sidebar.querySelector('.sidebar-links').append(more);
    Object.assign(sidebar.style, { transition: 'width 180ms linear', overflow: 'hidden' });
    Object.assign(more.style, {
      position: 'absolute', inset: 'auto 8px 32px', height: '32px', display: 'flex', alignItems: 'center', paddingLeft: '16px',
      transition: 'height 180ms linear, bottom 180ms linear, padding-left 180ms linear',
    });
    more.dataset.auditMore = '';
  });
  await new Promise((r) => setTimeout(r, 380));
  const rail = await instagram.evaluate(async () => {
    const sidebar = document.querySelector('.sidebar');
    const more = sidebar.querySelector('[data-audit-more]');
    const dock = document.querySelector('[data-instahost="ghost-button"]').shadowRoot.querySelector('.dock');
    const read = () => {
      const button = dock.getBoundingClientRect();
      const native = more.getBoundingClientRect();
      const icon = more.querySelector('svg').getBoundingClientRect();
      return {
        left: Math.round(button.left), top: Math.round(button.top), width: button.width, height: button.height,
        gap: Math.round(native.top - button.bottom),
        hit: more.contains(document.elementFromPoint(icon.left + icon.width / 2, icon.top + icon.height / 2)),
      };
    };
    const start = read();
    const samples = [];
    for (const width of [245, 72]) {
      const expanded = width === 245;
      sidebar.style.width = `${width}px`;
      // Instagram's expanded More row changes size and nudges the visible icon.
      more.style.height = expanded ? '64px' : '32px';
      more.style.bottom = expanded ? '18px' : '32px';
      more.style.paddingLeft = expanded ? '18px' : '16px';
      const deadline = performance.now() + 390;
      while (performance.now() < deadline) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        samples.push(read());
      }
    }
    const same = (sample) => ['left', 'top', 'width', 'height'].every((key) => sample[key] === start[key]);
    const gaps = [start, ...samples].map((sample) => sample.gap);
    return {
      start, changed: samples.find((sample) => !same(sample) || !sample.hit) ?? null,
      minGap: Math.min(...gaps), maxGap: Math.max(...gaps), frames: samples.length,
    };
  });
  if (rail.start.width !== 48 || rail.minGap < 5 || rail.minGap === rail.maxGap || !rail.start.hit || rail.changed || rail.frames < 2) {
    report.push({ browser: browserName, surface: 'instagram-rail', severity: 'error', check: 'Ghost stays steady above More', element: '.dock', detail: JSON.stringify(rail) });
  }
  summary.push({ browser: browserName, surface: 'instagram-rail transition', controls: '', texts: '', tabStops: '', issues: `${rail.frames} frames, ${rail.start.width}px wide, ${rail.minGap}–${rail.maxGap}px clear of More` });
  await shot(instagram, 'instagram-ghost-above-more');
  await instagram.evaluate(() => document.documentElement.querySelector('[data-instahost="ghost-button"]')?.shadowRoot?.querySelector('.more')?.click());
  const panelOpen = await instagram
    .waitForFunction(() => document.documentElement.querySelector('[data-instahost="ghost-button"]')?.shadowRoot?.querySelector('.more')?.getAttribute('aria-expanded') === 'true', { timeout: 3000 })
    .then(() => true)
    .catch(() => false);
  if (!panelOpen) report.push({ browser: browserName, surface: 'instagram-ghost-panel', severity: 'error', check: 'ghost panel opens', element: '.more', detail: 'aria-expanded never became true' });
  await new Promise((r) => setTimeout(r, 400)); // let the open transition finish
  await surface(instagram, 'instagram-ghost-panel', 'instahost', 0, false);
  await instagram.evaluate(() => document.documentElement.querySelector('[data-instahost="ghost-button"]')?.shadowRoot?.querySelector('.more')?.click());
  await instagram.evaluate(() => document.querySelector('[data-test="like-AUD1"]')?.click());
  await new Promise((r) => setTimeout(r, 300));
  await surface(instagram, 'instagram-confirm', 'instahost', 0, false);
  await instagram.keyboard.press('Escape');

  // Profile picture viewer (Profile tools), open on a synthetic 1080px picture.
  await instagram.goto('https://www.instagram.com/someone/');
  const viewerOpen = await instagram
    .waitForFunction(() => document.querySelector('[data-instahost-control="profile-menu"]'), { timeout: 10000 })
    .then(async () => {
      await instagram.evaluate(() => document.querySelector('[data-instahost-control="profile-menu"]').click());
      await instagram.waitForFunction(
        () => Array.from(document.documentElement.querySelector('[data-instahost="profile-menu"]')?.shadowRoot?.querySelectorAll('[role="menuitem"]') ?? []).some((b) => b.textContent.startsWith('View profile picture') && b.getAttribute('aria-disabled') !== 'true'),
        { timeout: 5000 },
      );
      await instagram.evaluate(() =>
        Array.from(document.documentElement.querySelector('[data-instahost="profile-menu"]').shadowRoot.querySelectorAll('[role="menuitem"]')).find((b) => b.textContent.startsWith('View profile picture')).click(),
      );
      await instagram.waitForFunction(() => document.documentElement.querySelector('[data-instahost="image-viewer"]')?.shadowRoot?.querySelector('img')?.naturalWidth > 0, { timeout: 5000 });
      return true;
    })
    .catch(() => false);
  if (!viewerOpen) report.push({ browser: browserName, surface: 'instagram-image-viewer', severity: 'error', check: 'viewer opens', element: 'profile menu', detail: 'the picture viewer never showed the picture' });
  else {
    await instagram.evaluate(() => document.documentElement.querySelector('[data-instahost="image-viewer"]').shadowRoot.querySelector('button[aria-label="Zoom in"]').click());
    await new Promise((r) => setTimeout(r, 300));
    await surface(instagram, 'instagram-image-viewer', 'instahost', 0, false);
    await instagram.evaluate(() => document.documentElement.querySelector('[data-instahost="image-viewer"]').shadowRoot.querySelector('button[aria-label="Close"]').click());
  }

  // Explore note.
  await instagram.goto('https://www.instagram.com/explore/');
  const note = await instagram
    .waitForFunction(() => document.querySelector('[data-instahost-control="explore-note"]'), { timeout: 10000 })
    .then(() => true)
    .catch(() => false);
  if (!note) report.push({ browser: browserName, surface: 'instagram-explore', severity: 'error', check: 'explore note shown', element: 'main', detail: 'no note at /explore/' });
  await surface(instagram, 'instagram-explore', 'instahost', 0, false);
  // Reach the note's button with Tab, as a keyboard user would.
  await instagram.evaluate(() => document.activeElement?.blur?.());
  let reveal = null;
  for (let i = 0; i < 20 && !reveal; i++) {
    await instagram.keyboard.press('Tab');
    reveal = await instagram.evaluate(() => {
      const el = document.activeElement;
      if (!el?.closest('[data-instahost-control="explore-note"]')) return null;
      const s = getComputedStyle(el);
      return { hasFocus: document.hasFocus(), outline: s.outlineStyle, width: s.outlineWidth };
    });
  }
  if (reveal && !reveal.hasFocus) {
    report.push({ browser: browserName, surface: 'instagram-explore', severity: 'info', check: 'focus visible', element: 'explore note button', detail: 'not verifiable: document.hasFocus() is false in this browser harness' });
  } else if (!reveal || reveal.outline === 'none') {
    report.push({ browser: browserName, surface: 'instagram-explore', severity: 'error', check: 'focus visible', element: 'explore note button', detail: reveal ? JSON.stringify(reveal) : 'not reachable with Tab' });
  } else await shot(instagram, 'instagram-explore-focus');


  // ---------- PLANS.md P2 item 4: the controls and screens added in P1 (2026-12-09) ----------
  const setFeature = async (id, on) => {
    const sel = `#feature-${id} .ih-card-head .ih-switch`;
    await dashboard.evaluate((s, v) => {
      const el = document.querySelector(s);
      if (el && (el.getAttribute('aria-checked') === 'true') !== v) el.click();
    }, sel, on);
    await dashboard.waitForFunction((s, v) => (document.querySelector(s)?.getAttribute('aria-checked') === 'true') === v, { timeout: 5000, polling: 100 }, sel, on).catch(() => undefined);
  };
  const missing = (surfaceName, check, element) => report.push({ browser: browserName, surface: surfaceName, severity: 'error', check, element, detail: 'never appeared' });

  // Dashboard with every feature's options open: live previews and the new list editors.
  await dashboard.setViewport({ width: 1280, height: 900 }).catch(() => undefined);
  await dashboard.evaluate(() => {
    for (const details of document.querySelectorAll('.ih-feature-card details.ih-options')) details.open = true;
  });
  const previews = await dashboard.evaluate(() => document.querySelectorAll('.ih-live-preview').length);
  if (previews < 4) report.push({ browser: browserName, surface: 'dashboard-options-open', severity: 'error', check: 'live previews render', element: '.ih-live-preview', detail: `${previews} of 4` });
  await surface(dashboard, 'dashboard-options-open', 'document', 0, true);
  await dashboard.evaluate(() => {
    for (const details of document.querySelectorAll('.ih-feature-card details.ih-options')) details.open = false;
  });

  // A chat with Ghost mode holding read receipts: "Hide this chat" and "Mark as read".
  await setFeature('ghostMode', true);
  await instagram.bringToFront().catch(() => undefined);
  await instagram.goto('https://www.instagram.com/direct/t/111/');
  await instagram.waitForSelector('main');
  await instagram.evaluate(() => document.querySelector('main').insertAdjacentHTML('beforeend', '<div role="textbox" contenteditable="true" aria-label="Message"></div>'));
  const chatButtons = await instagram
    .waitForFunction(() => document.querySelector('[data-instahost-control="hide-chat"]') && document.querySelector('[data-instahost-control="ghost-mark-read"]'), { timeout: 8000, polling: 100 })
    .then(() => true)
    .catch(() => false);
  if (!chatButtons) missing('instagram-chat', 'chat buttons shown', '[data-instahost-control="hide-chat"], [data-instahost-control="ghost-mark-read"]');
  else await surface(instagram, 'instagram-chat', 'instahost', 0, false);

  // The inbox line for hidden chats.
  await instagram.evaluate(() => document.querySelector('[data-instahost-control="hide-chat"]')?.click());
  await new Promise((resolve) => setTimeout(resolve, 400));
  await instagram.goto('https://www.instagram.com/direct/inbox/');
  await instagram.evaluate(() =>
    document.querySelector('main').insertAdjacentHTML('beforeend', '<div role="list"><a href="/direct/t/111/"><span>friend</span></a><a href="/direct/t/222/"><span>other</span></a></div>'),
  );
  const inboxNote = await instagram
    .waitForFunction(() => document.querySelector('[data-instahost-control="hidden-chats-note"] button'), { timeout: 8000, polling: 100 })
    .then(() => true)
    .catch(() => false);
  if (!inboxNote) missing('instagram-inbox', 'hidden chats line shown', '[data-instahost-control="hidden-chats-note"]');
  else await surface(instagram, 'instagram-inbox', 'instahost', 0, false);
  await dashboard.evaluate((key) => (globalThis.browser ?? globalThis.chrome).storage.local.remove(key), `acct:${ACCOUNT}:hiddenChats`);
  await setFeature('ghostMode', false);

  // Find in lists over a followers dialog.
  await instagram.goto('https://www.instagram.com/');
  await instagram.evaluate(() => {
    const rows = ['ava', 'ben', 'zoe.k', 'dan'].map((u) => `<div class="row" style="display:flex;gap:8px;padding:8px"><a href="/${u}/"><img alt="" src="data:," style="width:32px;height:32px"></a><a href="/${u}/">${u}</a></div>`).join('');
    document.body.insertAdjacentHTML('beforeend', `<div role="dialog" aria-label="Followers" style="position:fixed;top:80px;left:300px;width:400px;background:#000;color:#fff;border:1px solid #333"><h1 style="font-size:16px">Followers</h1><div class="rows">${rows}</div></div>`);
  });
  const filterBox = await instagram
    .waitForFunction(() => document.querySelector('[data-instahost-control="list-filter"] input'), { timeout: 8000, polling: 100 })
    .then(() => true)
    .catch(() => false);
  if (!filterBox) missing('instagram-list-filter', 'search box shown', '[data-instahost-control="list-filter"]');
  else {
    await instagram.type('[data-instahost-control="list-filter"] input', 'zo');
    await surface(instagram, 'instagram-list-filter', 'instahost', 0, false);
  }

  // The follow-request note on a profile whose request is no longer pending.
  await dashboard.evaluate((key) => (globalThis.browser ?? globalThis.chrome).storage.local.set({ [key]: [{ username: 'someone', at: Date.now() - 86_400_000, state: 'pending' }] }), `acct:${ACCOUNT}:followRequests`);
  await setFeature('followRequests', true);
  await instagram.goto('https://www.instagram.com/someone/');
  const followNote = await instagram
    .waitForFunction(() => document.querySelector('[data-instahost-control="follow-request-note"] button'), { timeout: 8000, polling: 100 })
    .then(() => true)
    .catch(() => false);
  if (!followNote) {
    const header = await instagram.evaluate(() => [...document.querySelectorAll('header [role="button"], header button')].map((b) => b.textContent.trim()).join('|'));
    report.push({ browser: browserName, surface: 'instagram-follow-note', severity: 'error', check: 'note shown', element: '[data-instahost-control="follow-request-note"]', detail: `header buttons: ${header}` });
  } else await surface(instagram, 'instagram-follow-note', 'instahost', 0, false);
  await setFeature('followRequests', false);
  await dashboard.evaluate((key) => (globalThis.browser ?? globalThis.chrome).storage.local.remove(key), `acct:${ACCOUNT}:followRequests`);
  await instagram.goto('https://www.instagram.com/');

  // App lock: the popup's unlock form and the cover on Instagram (a closed shadow root: screenshot only).
  await dashboard.setViewport({ width: 1280, height: 900 }).catch(() => undefined);
  const lockOn = await dashboard
    .evaluate(() => {
      const form = document.querySelector('#app-lock form');
      for (const input of form.querySelectorAll('input[type="password"]')) input.value = 'audit-2468';
      form.requestSubmit();
    })
    .then(() => dashboard.waitForFunction(() => document.querySelector('#app-lock h3')?.textContent === 'On', { timeout: 15000, polling: 100 }))
    .then(() => dashboard.evaluate(() => [...document.querySelectorAll('#app-lock button')].find((b) => b.textContent === 'Lock now').click()))
    .then(() => true)
    .catch((error) => String(error).slice(0, 150));
  if (lockOn !== true) report.push({ browser: browserName, surface: 'app-lock', severity: 'error', check: 'lock turns on', element: '#app-lock', detail: `could not turn on and lock: ${lockOn}` });
  else {
    await dashboard.waitForFunction(() => !document.querySelector('.ih-lock-gate').hidden, { timeout: 5000, polling: 100 });
    await surface(dashboard, 'dashboard-locked', 'document', 0, false);
    await instagram.bringToFront().catch(() => undefined);
    await instagram.waitForFunction(() => document.documentElement.hasAttribute('data-instahost-locked'), { timeout: 5000, polling: 100 }).catch(() => undefined);
    // Let the framed unlock form load before the picture.
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await shot(instagram, 'instagram-locked');
    const lockPopup = await browser.newPage();
    await lockPopup.setViewport({ width: 340, height: 640 });
    await openExtensionPage(lockPopup, `${base}/popup.html`, '.ih-lock-gate');
    await lockPopup.waitForFunction(() => !document.querySelector('.ih-lock-gate').hidden, { timeout: 5000, polling: 100 }).catch(() => undefined);
    await surface(lockPopup, 'popup-locked', 'document', 10, true);
    await lockPopup.evaluate(() => {
      const form = document.querySelector('.ih-lock-gate');
      form.querySelector('input').value = 'audit-2468';
      form.requestSubmit();
    });
    await dashboard.waitForFunction(() => !document.querySelector('#app').hidden, { timeout: 15000, polling: 100 }).catch(() => undefined);
    await lockPopup.close();
    await dashboard.evaluate(() => {
      const offForm = [...document.querySelectorAll('#app-lock details form')][1];
      offForm.querySelector('input').value = 'audit-2468';
      offForm.requestSubmit();
    });
    await dashboard.waitForFunction(() => document.querySelector('#app-lock h3')?.textContent === 'Off', { timeout: 15000, polling: 100 }).catch(() => undefined);
  }
}

async function runChrome() {
  const profile = mkdtempSync(join(tmpdir(), 'instahost-ui-'));
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    browser: 'chrome',
    headless: true,
    pipe: true,
    enableExtensions: [join(ROOT, '.output', 'chrome-mv3')],
    userDataDir: profile,
    args: ['--no-first-run', '--no-default-browser-check'],
  });
  try {
    const worker = await browser.waitForTarget((t) => t.type() === 'service_worker' && t.url().startsWith('chrome-extension://'), { timeout: 10000 });
    await audit('chrome', browser, `chrome-extension://${new URL(worker.url()).host}`);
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
    env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' },
    extraPrefsFirefox: { 'extensions.webextensions.uuids': JSON.stringify({ [FIREFOX_ID]: FIREFOX_UUID }) },
  });
  try {
    await browser.installExtension(join(ROOT, '.output', 'firefox-mv3'));
    await audit('firefox', browser, `moz-extension://${FIREFOX_UUID}`);
  } finally {
    await browser.close().catch(() => undefined);
  }
}

const which = process.argv[2] ?? 'all';
rmSync(OUT, { recursive: true, force: true });
for (const [name, run] of [['chrome', runChrome], ['firefox', runFirefox]]) {
  if (which !== 'all' && which !== name) continue;
  try {
    await run();
  } catch (error) {
    report.push({ browser: name, surface: 'run', severity: 'error', check: 'audit completed', element: '', detail: error instanceof Error ? error.message : String(error) });
  }
}
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'report.json'), JSON.stringify({ summary, issues: report }, null, 2));
console.table(summary);
console.table(report.map(({ browser, surface, severity, check, element, detail }) => ({ browser, surface, severity, check, element: element.slice(0, 60), detail: String(detail).slice(0, 50) })));
console.log(`Screenshots and report.json in ${OUT}`);
process.exit(report.some((r) => r.severity === 'error') ? 1 : 0);
