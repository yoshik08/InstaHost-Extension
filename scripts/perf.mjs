// Synthetic performance comparison (PRD check 8, CLAUDE.md "Compare scrolling
// and responsiveness and memory with the extension enabled and disabled").
// Runs the same workload on the synthetic Instagram page twice in Chrome:
// with InstaHost paused (kill switch on: no feature runs), active with
// default settings, and active with every feature turned on (except Start
// page and Reels auto-scroll, which navigate or scroll by themselves and
// would change the workload). Instagram is never contacted.
//
// Workload, per run:
//   ROUNDS rounds of: append POSTS_PER_ROUND feed posts and REELS_PER_ROUND
//   reel players, scroll to the bottom, then navigate / -> /reels/ ->
//   /direct/inbox/ -> / with the page re-rendering <main> each time
//   (client-side navigation, recycled DOM).
// Measured with Chrome's Performance.getMetrics before and after the
// workload, after a forced garbage collection.
//
// Usage: npm run build && node scripts/perf.mjs
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { feedPageAs, feedPost, reelItem, THEME_FIXTURE_CSS, videoPost } from '../tests/fixtures/instagram.ts';
import { FEATURES } from '../src/features/catalog.ts';

/** Every feature's master switch on, except those that move the page by themselves. */
// PERF_EXCLUDE: further feature ids to leave at their defaults, to find which feature costs what.
const EXCLUDE = ['startPage', 'reelAutoScroll', ...(process.env.PERF_EXCLUDE ?? '').split(',').filter(Boolean)];
const EVERYTHING = Object.fromEntries(FEATURES.filter((f) => f.masterSetting && !EXCLUDE.includes(f.id)).map((f) => [f.masterSetting, true]));
// PERF_OFF: feature ids to turn off entirely (defaults included), to bisect a cost.
for (const id of (process.env.PERF_OFF ?? '').split(',').filter(Boolean)) {
  const feature = FEATURES.find((f) => f.id === id);
  if (feature?.masterSetting) EVERYTHING[feature.masterSetting] = false;
}

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const ROUNDS = Number(process.env.PERF_ROUNDS ?? 20);
const POSTS_PER_ROUND = 25;
const REELS_PER_ROUND = 3;
const ACCOUNT = 'perf.user';

const page = () =>
  `<!doctype html><html class="__fb-dark-mode"><head><title>Instagram fixture</title><style>${THEME_FIXTURE_CSS}</style></head><body>${feedPageAs(ACCOUNT, feedPost('P0'))}</body></html>`;

async function serve(tab) {
  await tab.setRequestInterception(true);
  tab.on('request', (request) => {
    const url = request.url();
    if (url.startsWith('https://www.instagram.com/')) {
      const path = new URL(url).pathname;
      if (path.startsWith('/api/')) void request.respond({ status: 200, contentType: 'application/json', body: '{}' });
      else void request.respond({ status: 200, contentType: 'text/html; charset=utf-8', body: page() });
    } else if (url.startsWith('data:')) void request.continue();
    else void request.abort();
  });
}

async function metrics(client) {
  await client.send('HeapProfiler.collectGarbage');
  const { metrics } = await client.send('Performance.getMetrics');
  return Object.fromEntries(metrics.map((m) => [m.name, m.value]));
}

async function workload(tab) {
  const posts = [];
  for (let round = 0; round < ROUNDS; round++) {
    const html = [];
    for (let i = 0; i < POSTS_PER_ROUND; i++) html.push(i % 5 === 4 ? videoPost(`V${round}_${i}`) : feedPost(`P${round}_${i}`));
    for (let i = 0; i < REELS_PER_ROUND; i++) html.push(reelItem(`R${round}_${i}`, { withCaptionOverlay: true }));
    posts.push(html.join(''));
  }
  return tab.evaluate(async (batches) => {
    const frame = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
    const durations = [];
    const feedHtml = document.querySelector('main').innerHTML;
    for (const batch of batches) {
      const start = performance.now();
      document.querySelector('.feed')?.insertAdjacentHTML('beforeend', batch);
      window.scrollTo(0, document.body.scrollHeight);
      await frame();
      for (const path of ['/reels/', '/direct/inbox/', '/']) {
        history.pushState(null, '', path);
        document.querySelector('main').innerHTML = path === '/' ? feedHtml + `<div class="feed">${batch}</div>` : `<section>${path}</section>`;
        await frame();
      }
      durations.push(performance.now() - start);
    }
    durations.sort((a, b) => a - b);
    return {
      totalMs: durations.reduce((a, b) => a + b, 0),
      medianRoundMs: durations[Math.floor(durations.length / 2)],
      worstRoundMs: durations[durations.length - 1],
      injected: document.querySelectorAll('[data-instahost]').length,
    };
  }, posts);
}

async function run(paused, everything = false) {
  const profile = mkdtempSync(join(tmpdir(), 'instahost-perf-'));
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
    const workerTarget = await browser.waitForTarget((t) => t.type() === 'service_worker' && t.url().startsWith('chrome-extension://'), { timeout: 10000 });
    const worker = await workerTarget.worker();
    await worker.evaluate((killSwitch) => chrome.storage.local.set({ global: { killSwitch } }), paused);
    if (everything) await worker.evaluate((values) => chrome.storage.local.set({ 'settings:default': values }), EVERYTHING);
    const tab = await browser.newPage();
    await serve(tab);
    await tab.goto('https://www.instagram.com/');
    await new Promise((r) => setTimeout(r, 1500)); // account detection and feature start
    const client = await tab.createCDPSession();
    await client.send('Performance.enable');
    const before = await metrics(client);
    const result = await workload(tab);
    await new Promise((r) => setTimeout(r, 500));
    const after = await metrics(client);
    // PERF_SNAPSHOT=<path prefix>: also save a heap snapshot after the workload, for a diff between round counts.
    if (process.env.PERF_SNAPSHOT && everything) {
      const chunks = [];
      client.on('HeapProfiler.addHeapSnapshotChunk', ({ chunk }) => chunks.push(chunk));
      await client.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false });
      writeFileSync(`${process.env.PERF_SNAPSHOT}-${ROUNDS}.heapsnapshot`, chunks.join(''));
    }
    const delta = (name) => after[name] - before[name];
    return {
      mode: paused ? 'paused (no features)' : everything ? `active (${Object.keys(EVERYTHING).length} features on)` : 'active (defaults)',
      totalMs: Math.round(result.totalMs),
      medianRoundMs: Math.round(result.medianRoundMs),
      worstRoundMs: Math.round(result.worstRoundMs),
      scriptMs: Math.round(delta('ScriptDuration') * 1000),
      layoutMs: Math.round(delta('LayoutDuration') * 1000),
      heapGrowthKB: Math.round(delta('JSHeapUsedSize') / 1024),
      nodesAfter: after.Nodes,
      listenersAfter: after.JSEventListeners,
      injected: result.injected,
    };
  } finally {
    await browser.close();
    rmSync(profile, { recursive: true, force: true });
  }
}

// PERF_MODES=all runs only the "everything on" mode, twice.
const results =
  process.env.PERF_MODES === 'all'
    ? [await run(false, true), await run(false, true)]
    : [await run(true), await run(false), await run(false, true), await run(true), await run(false), await run(false, true)];
console.log(`Workload: ${ROUNDS} rounds × (${POSTS_PER_ROUND} posts + ${REELS_PER_ROUND} reels, scroll, 3 navigations); Chrome ${CHROME}`);
console.table(results);
