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
  `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080" viewBox="0 0 1080 1080"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},70%,45%)"/><stop offset="1" stop-color="hsl(${(hue + 60) % 360},70%,20%)"/></linearGradient></defs><rect width="1080" height="1080" fill="url(#g)"/><circle cx="720" cy="360" r="130" fill="rgba(255,236,200,.55)"/><path d="M0 760 L260 520 L470 700 L700 460 L1080 800 V1080 H0z" fill="rgba(0,0,0,.35)"/><path d="M0 880 L330 690 L620 860 L860 740 L1080 860 V1080 H0z" fill="rgba(0,0,0,.45)"/></svg>`;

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

// Headless Chrome sometimes stalls a capture of a tab that is not in front
// (Page.captureScreenshot timed out, 2 of 4 runs on 2026-12-11): bring the tab
// forward first and try once more. The launch sets protocolTimeout, so a
// stalled capture rejects and releases puppeteer's per-context screenshot lock
// before the retry starts.
async function capture(tab, options) {
  for (let attempt = 1; ; attempt++) {
    await tab.bringToFront();
    try {
      return await tab.screenshot(options);
    } catch (error) {
      if (attempt >= 2) throw error;
      console.warn(`Retrying a screenshot: ${error.message}`);
    }
  }
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const profile = mkdtempSync(join(tmpdir(), 'instahost-shots-'));
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    browser: 'chrome',
    headless: true,
    pipe: true,
    protocolTimeout: 30000,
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
      // Generic line icons in place of the fixture's empty <svg>s (not Instagram's own artwork).
      const heart = '<path d="M12 20s-7-4.4-9-8.6C1.6 8.2 3.6 5 7 5c2 0 3.2 1.1 5 3 1.8-1.9 3-3 5-3 3.4 0 5.4 3.2 4 6.4-2 4.2-9 8.6-9 8.6z"/>';
      const dots = '<circle cx="5" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="19" cy="12" r="1.4" fill="currentColor"/>';
      const icons = {
        Home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
        Search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4.2-4.2"/>',
        Explore: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
        Reels: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M3 8h18M8 3l3 5M14 3l3 5"/><path d="m10 11 5 3-5 3z"/>',
        Messenger: '<path d="M21 12a9 9 0 0 1-13.5 7.8L3 21l1.2-4.5A9 9 0 1 1 21 12z"/>',
        Notifications: heart,
        'New post': '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M12 8v8M8 12h8"/>',
        Threads: '<circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"/>',
        Settings: '<path d="M4 6h16M4 12h16M4 18h16"/>',
        Like: heart,
        Comment: '<path d="M21 11.5a8.5 8.5 0 0 1-12.6 7.4L3 20.5l1.6-5A8.5 8.5 0 1 1 21 11.5z"/>',
        'Share Post': '<path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4z"/>',
        Share: '<path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4z"/>',
        Save: '<path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>',
        'More options': dots,
        More: dots,
        Next: '<path d="m9 6 6 6-6 6"/>',
      };
      for (const svg of document.querySelectorAll('#ig-root svg[aria-label]')) {
        const path = icons[svg.getAttribute('aria-label')];
        if (!path || svg.childElementCount) continue;
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('fill', 'none');
        svg.setAttribute('stroke', 'currentColor');
        svg.setAttribute('stroke-width', '1.8');
        svg.setAttribute('stroke-linecap', 'round');
        svg.setAttribute('stroke-linejoin', 'round');
        svg.innerHTML = path;
        svg.style.border = '0';
        svg.style.borderRadius = '0';
      }
      const style = document.createElement('style');
      style.textContent = `
        .stories { display: flex; align-items: center; gap: 8px; }
        .stories > [role="button"] { order: 2; opacity: .7; }
        .stories button { background: none; border: 0; padding: 0; cursor: pointer; }
        article .header > [role="button"] { margin-left: auto; }
        article section { display: flex; justify-content: space-between; align-items: center; }`;
      document.head.append(style);
    });
    await new Promise((r) => setTimeout(r, 800));
    await capture(instagram, { path: join(OUT, '1-instagram-controls.png') });
    written.push('1-instagram-controls.png');

    // 2. The download menu open beside a post.
    await instagram.evaluate(() => document.querySelector('[data-test="post-SHOT1"] [data-instahost-control="download"]').click());
    await new Promise((r) => setTimeout(r, 400));
    await capture(instagram, { path: join(OUT, '2-download-menu.png') });
    written.push('2-download-menu.png');

    // 3. The dashboard.
    const dashboard = await browser.newPage();
    await dashboard.setViewport(SIZE);
    await dashboard.goto(`${base}/options.html`);
    await dashboard.waitForSelector('#feature-ghostMode', { timeout: 15000 });
    await new Promise((r) => setTimeout(r, 600));
    await capture(dashboard, { path: join(OUT, '3-dashboard.png') });
    written.push('3-dashboard.png');

    // 4. The dashboard's search, with a typo, and a feature's options with a live preview.
    await dashboard.focus('#dashboard-search').catch(() => undefined);
    await dashboard.keyboard.type('acent colr');
    await new Promise((r) => setTimeout(r, 600));
    await capture(dashboard, { path: join(OUT, '4-dashboard-search.png') });
    written.push('4-dashboard-search.png');

    // 5. The popup, centered on a black canvas at store size.
    const popup = await browser.newPage();
    await popup.setViewport({ width: 360, height: 620, deviceScaleFactor: 1 });
    await popup.goto(`${base}/popup.html`);
    await popup.waitForSelector('.ih-kill .ih-switch', { timeout: 15000 });
    await new Promise((r) => setTimeout(r, 600));
    const shot = await capture(popup, { encoding: 'base64' });
    const canvas = await browser.newPage();
    await canvas.setViewport(SIZE);
    await canvas.setContent(`<body style="margin:0;background:#000;display:grid;place-items:center;height:100vh;font:600 22px system-ui;color:#f4f4f6">
      <div style="display:flex;gap:56px;align-items:center"><img src="data:image/png;base64,${shot}" style="border:1px solid #2a2a2e;border-radius:12px">
      <div style="max-width:420px;line-height:1.4">One pause switch, your account’s profile, quick actions and a search that forgives typos.<div style="font-weight:400;font-size:16px;color:#8d8d96;margin-top:12px">Everything stays in your browser.</div></div></div></body>`);
    await new Promise((r) => setTimeout(r, 300));
    await capture(canvas, { path: join(OUT, '5-popup.png') });
    written.push('5-popup.png');

    // 6. The Gallery (empty state: no real media).
    const gallery = await browser.newPage();
    await gallery.setViewport(SIZE);
    await gallery.goto(`${base}/gallery.html`);
    await gallery.waitForSelector('#gallery-account', { timeout: 15000 });
    await new Promise((r) => setTimeout(r, 600));
    await capture(gallery, { path: join(OUT, '6-gallery.png') });
    written.push('6-gallery.png');

    // Chrome Web Store promo tiles: small (440×280, required) and marquee (1400×560, optional).
    // The icon's mark as vector (same geometry as scripts/generate-icons.mjs), so it stays sharp at any size.
    const mark = `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg"><rect width="100" height="100" rx="22" fill="rgb(75,68,214)"/>
      <g stroke="#fff" stroke-opacity=".7" stroke-width="8.4" stroke-linecap="round"><path d="M24 36H76M24 64H76"/></g>
      <circle cx="38" cy="36" r="10.5" fill="#fff"/><circle cx="62" cy="64" r="10.5" fill="#fff"/></svg>`;
    const fonts = `@font-face { font-family: Archivo; src: url(${base}/fonts/Archivo-Variable.woff2); font-weight: 100 900; }
      @font-face { font-family: Geist; src: url(${base}/fonts/Geist-Variable.woff2); font-weight: 100 900; }`;
    const tile = await browser.newPage();
    for (const [name, width, height, scale] of [['promo-small-440x280.png', 440, 280, 1], ['promo-marquee-1400x560.png', 1400, 560, 2.4]]) {
      await tile.setViewport({ width, height, deviceScaleFactor: 1 });
      // Loaded from the extension's origin so the bundled fonts resolve.
      await tile.goto(`${base}/popup.html`);
      await tile.evaluate(
        (html) => {
          document.open();
          document.write(html);
          document.close();
        },
        `<!doctype html><html><head><style>${fonts}
        html, body { margin: 0; height: 100%; }
        body { background: radial-gradient(120% 140% at 0% 0%, #1c1740 0%, #000 55%); color: #f5f5f5; display: grid; place-items: center; font-family: Geist, system-ui, sans-serif; }
        .wrap { display: flex; align-items: center; gap: ${20 * scale}px; }
        svg { width: ${84 * scale}px; height: ${84 * scale}px; flex: none; }
        h1 { font: 700 ${40 * scale}px/1 Archivo, system-ui, sans-serif; letter-spacing: -.02em; margin: 0 0 ${10 * scale}px; }
        p { margin: 0; font-size: ${15 * scale}px; line-height: 1.35; color: #a8a8b3; max-width: ${230 * scale}px; }
        </style></head><body><div class="wrap">${mark}<div><h1>InstaHost</h1><p>A cleaner, calmer Instagram Web. Local only, no account.</p></div></div></body></html>`,
      );
      await tile.evaluate(() => document.fonts.ready);
      await new Promise((r) => setTimeout(r, 300));
      await capture(tile, { path: join(OUT, name) });
      written.push(name);
    }
  } finally {
    await browser.close().catch(() => undefined);
    rmSync(profile, { recursive: true, force: true });
  }
  console.log(`Wrote ${written.length} screenshots to ${OUT}:\n${written.join('\n')}`);
}

await main();
