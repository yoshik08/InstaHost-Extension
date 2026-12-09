// Store screenshots (1280×800 PNG) from synthetic pages, in headless Chrome
// with the built extension. Instagram is never contacted: instagram.com is
// answered with the fixture markup from tests/fixtures, pictures with drawn
// placeholders. No real account or person appears.
//
// Usage: npm run build && node scripts/store-screenshots.mjs
// Output: docs/store/screenshots/*.png
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { feedPageAs, feedPost, photoSrcset, postWithCounts, sponsoredPost, storiesTray, THEME_FIXTURE_CSS } from '../tests/fixtures/instagram.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'docs', 'store', 'screenshots');
const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const ACCOUNT = 'your.account';
const SIZE = { width: 1280, height: 800 };

const picture = (hue) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080" viewBox="0 0 1080 1080"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},70%,45%)"/><stop offset="1" stop-color="hsl(${(hue + 60) % 360},70%,20%)"/></linearGradient></defs><rect width="1080" height="1080" fill="url(#g)"/><circle cx="540" cy="470" r="220" fill="rgba(255,255,255,.18)"/></svg>`;

const page = (body) => `<!doctype html><html class="__fb-dark-mode"><head><title>Instagram (synthetic)</title><style>${THEME_FIXTURE_CSS}
  body { margin: 0; background: rgb(var(--ig-primary-background)); color: rgb(var(--ig-primary-text)); font: 14px system-ui, sans-serif; }
  .sidebar { position: fixed; left: 0; top: 0; bottom: 0; width: 220px; display: flex; flex-direction: column; justify-content: space-between; padding: 24px 12px; box-sizing: border-box; border-right: 1px solid #262626; }
  .sidebar-links { display: flex; flex-direction: column; gap: 6px; }
  .sidebar a, .sidebar [role="button"] { display: flex; align-items: center; gap: 12px; padding: 10px; color: inherit; text-decoration: none; border-radius: 8px; }
  .sidebar svg { display: block; width: 24px; height: 24px; border: 2px solid currentColor; border-radius: 6px; box-sizing: border-box; }
  .sidebar img { width: 24px; height: 24px; border-radius: 50%; background: #555; }
  main { margin-left: 300px; max-width: 470px; padding-top: 16px; }
  article { margin: 0 0 24px; border-bottom: 1px solid #262626; padding-bottom: 12px; }
  article .header { display: flex; gap: 10px; align-items: center; padding: 8px 0; }
  article .header a { color: inherit; font-weight: 600; text-decoration: none; }
  .media img { display: block; width: 100%; aspect-ratio: 1; object-fit: cover; background: #333; border-radius: 4px; }
  .row { display: flex; gap: 14px; align-items: center; padding-top: 8px; }
  [role="button"] svg { display: inline-block; width: 24px; height: 24px; border: 2px solid currentColor; border-radius: 50%; box-sizing: border-box; }
  .stories ul { display: flex; gap: 14px; list-style: none; padding: 0; }
  .stories img { width: 60px; height: 60px; border-radius: 50%; background: linear-gradient(45deg, #f9ce34, #ee2a7b, #6228d7); }
  a { color: rgb(224, 241, 255); }
  </style></head><body>${body}</body></html>`;

function feed() {
  return page(
    feedPageAs(
      ACCOUNT,
      storiesTray(),
      feedPost('SHOT1', { photoSrcset: photoSrcset('SHOT1') }),
      sponsoredPost('SHOTAD'),
      postWithCounts('SHOT2'),
    ),
  );
}

async function serve(tab) {
  await tab.setRequestInterception(true);
  let hue = 200;
  tab.on('request', (request) => {
    const url = request.url();
    if (url.startsWith('https://www.instagram.com/api/')) void request.respond({ status: 200, contentType: 'application/json', body: '{}' });
    else if (url.startsWith('https://www.instagram.com/')) void request.respond({ status: 200, contentType: 'text/html; charset=utf-8', body: feed() });
    else if (url.startsWith('https://scontent.cdninstagram.com/')) void request.respond({ status: 200, contentType: 'image/svg+xml', body: picture((hue += 70) % 360) });
    else if (url.startsWith('data:')) void request.continue();
    else void request.abort();
  });
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const profile = mkdtempSync(join(tmpdir(), 'instahost-shots-'));
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    browser: 'chrome',
    headless: true,
    pipe: true,
    enableExtensions: [join(ROOT, '.output', 'chrome-mv3')],
    userDataDir: profile,
    args: ['--no-first-run', '--no-default-browser-check'],
  });
  const written = [];
  try {
    const worker = await browser.waitForTarget((t) => t.type() === 'service_worker' && t.url().startsWith('chrome-extension://'), { timeout: 10000 });
    const base = `chrome-extension://${new URL(worker.url()).host}`;

    // 1. Instagram (synthetic) with InstaHost's controls and the ghost button; the sponsored post is gone.
    const instagram = await browser.newPage();
    await instagram.setViewport(SIZE);
    await serve(instagram);
    await instagram.goto('https://www.instagram.com/');
    await instagram.waitForSelector('[data-instahost-control="download"]', { timeout: 15000 });
    await instagram.waitForFunction(() => document.documentElement.querySelector('[data-instahost="ghost-button"]'), { timeout: 15000 });
    // Drawn avatars in place of the fixture's empty images, so no broken-image icon or alt text shows.
    await instagram.evaluate(() => {
      const avatar = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><defs><linearGradient id="a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f9ce34"/><stop offset=".5" stop-color="#ee2a7b"/><stop offset="1" stop-color="#6228d7"/></linearGradient></defs><circle cx="32" cy="32" r="32" fill="url(#a)"/><circle cx="32" cy="32" r="27" fill="#222"/><circle cx="32" cy="26" r="9" fill="#777"/><ellipse cx="32" cy="48" rx="15" ry="10" fill="#777"/></svg>');
      for (const img of document.querySelectorAll('img')) if (img.getAttribute('src') === 'data:,') img.src = avatar;
      for (const img of document.querySelectorAll('.sidebar img, .stories img')) img.style.background = 'none';
    });
    await new Promise((r) => setTimeout(r, 800));
    await instagram.screenshot({ path: join(OUT, '1-instagram-controls.png') });
    written.push('1-instagram-controls.png');

    // 2. The download menu open beside a post.
    await instagram.evaluate(() => document.querySelector('[data-test="post-SHOT1"] [data-instahost-control="download"]').click());
    await new Promise((r) => setTimeout(r, 400));
    await instagram.screenshot({ path: join(OUT, '2-download-menu.png') });
    written.push('2-download-menu.png');

    // 3. The dashboard.
    const dashboard = await browser.newPage();
    await dashboard.setViewport(SIZE);
    await dashboard.goto(`${base}/options.html`);
    await dashboard.waitForSelector('#feature-ghostMode', { timeout: 15000 });
    await new Promise((r) => setTimeout(r, 600));
    await dashboard.screenshot({ path: join(OUT, '3-dashboard.png') });
    written.push('3-dashboard.png');

    // 4. The dashboard's search, with a typo, and a feature's options with a live preview.
    await dashboard.focus('#dashboard-search').catch(() => undefined);
    await dashboard.keyboard.type('acent colr');
    await new Promise((r) => setTimeout(r, 600));
    await dashboard.screenshot({ path: join(OUT, '4-dashboard-search.png') });
    written.push('4-dashboard-search.png');

    // 5. The popup, centered on a black canvas at store size.
    const popup = await browser.newPage();
    await popup.setViewport({ width: 360, height: 620, deviceScaleFactor: 1 });
    await popup.goto(`${base}/popup.html`);
    await popup.waitForSelector('.ih-kill .ih-switch', { timeout: 15000 });
    await new Promise((r) => setTimeout(r, 600));
    const shot = await popup.screenshot({ encoding: 'base64' });
    const canvas = await browser.newPage();
    await canvas.setViewport(SIZE);
    await canvas.setContent(`<body style="margin:0;background:#000;display:grid;place-items:center;height:100vh;font:600 22px system-ui;color:#f4f4f6">
      <div style="display:flex;gap:56px;align-items:center"><img src="data:image/png;base64,${shot}" style="border:1px solid #2a2a2e;border-radius:12px">
      <div style="max-width:420px;line-height:1.4">One pause switch, your account’s profile, quick actions and a search that forgives typos.<div style="font-weight:400;font-size:16px;color:#8d8d96;margin-top:12px">Everything stays in your browser.</div></div></div></body>`);
    await new Promise((r) => setTimeout(r, 300));
    await canvas.screenshot({ path: join(OUT, '5-popup.png') });
    written.push('5-popup.png');

    // 6. The Gallery (empty state: no real media).
    const gallery = await browser.newPage();
    await gallery.setViewport(SIZE);
    await gallery.goto(`${base}/gallery.html`);
    await gallery.waitForSelector('#gallery-account', { timeout: 15000 });
    await new Promise((r) => setTimeout(r, 600));
    await gallery.screenshot({ path: join(OUT, '6-gallery.png') });
    written.push('6-gallery.png');
  } finally {
    await browser.close().catch(() => undefined);
    rmSync(profile, { recursive: true, force: true });
  }
  console.log(`Wrote ${written.length} screenshots to ${OUT}:\n${written.join('\n')}`);
}

await main();
