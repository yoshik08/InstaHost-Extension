# InstaHost testing

## Commands

Commands come from `package.json` and the npm lockfile (`package-lock.json`). All were run on 2026-12-07 on Windows 11 with Node 26.13.0 and npm 11.20.0.

| Purpose | Command | Result on 2026-12-07 |
| --- | --- | --- |
| Install dependencies | `npm ci` | ok on retry; the first attempt failed with a transient Windows `EBUSY` lock (see Known issues). The type check, tests, packages, lint and smoke results in this table were re-run after this clean install. |
| Type check (src, tests, scripts) | `npm run typecheck` | pass, 0 errors |
| Unit and fixture tests | `npm test` | pass, 98/98 tests in 7 files |
| Chrome build | `npm run build:chrome` | ok → `.output/chrome-mv3/` |
| Firefox build (MV3, `--mv3` explicit) | `npm run build:firefox` | ok → `.output/firefox-mv3/` |
| Both packages | `npm run package` | ok → `.output/instahost-0.1.0-chrome.zip`, `.output/instahost-0.1.0-firefox.zip`, `.output/instahost-0.1.0-sources.zip` |
| Firefox add-on lint | `npm run lint:firefox` | 0 errors, 0 notices, 1 warning (Firefox for Android minimum version; desktop only, see COMPATIBILITY.md) |
| Installed-browser smoke test | `npm run smoke` (after `npm run package`) | Chrome 19/19 pass. Firefox 16 pass, 1 not verifiable (see below). |
| Everything except smoke | `npm run check` | typecheck + tests + package |
| Regenerate icons | `npm run icons` | writes `public/icon/*.png` |
| Development mode with live reload | `npm run dev`, `npm run dev:firefox` | not run in this session |

### Notes on running tests

- Run Vitest through `npm test`, not `npx vitest`. On Windows a lower-case drive letter in the working directory (`c:\InstaHost`, as Git Bash and some terminals report it) makes Vite load modules under two spellings. Every suite then fails with "Vitest failed to find the runner". `scripts/vitest.mjs` restarts Vitest from the upper-case path.
- `npm run smoke` needs Node 22.18+ or 23.6+ (built-in TypeScript type stripping, used to import the fixture module). It drives the locally installed browsers through `puppeteer-core`. `CHROME_PATH` and `FIREFOX_PATH` override the default Windows install paths. It never contacts Instagram: requests to `https://www.instagram.com/` are answered with the markup from `tests/fixtures/instagram.ts`, and all other requests are aborted.

## Automated coverage

| Area | Suite | What is covered |
| --- | --- | --- |
| Link cleaning | `tests/urls.test.ts` | igsh, igshid, igsi, utm_*, img_index and fragments removed. Username-prefixed, `/reels/`, `/tv/`, `m.` and `instagr.am` links canonicalized. Audio, profile, story, explore, look-alike domain, scheme-less foreign host and non-http inputs rejected. |
| Search | `tests/search.test.ts` | Label and keyword matches, typos (`clen lnik`, `trackng`, `reals`), prefixes, ranking, empty and unrelated queries, edit distance |
| Settings persistence | `tests/settings-store.test.ts` | Defaults, profile key, kill switch stored outside the profile, invalid ids and types, concurrent writes, watchers and unsubscribe, corrupt data, dependency chains and cycles |
| Feature isolation and lifecycle | `tests/feature-host.test.ts` | Start and stop, injected styles, failing feature cleaned up while others keep running, no retry loop, capability detection, kill switch releasing listeners, observers, timers and scopes, restart on settings change |
| Observation and navigation | `tests/dom-watcher.test.ts` | Observer only while subscribed, top-most batching, own nodes ignored, overflow bound, subscriber errors isolated, pushState and popstate detection without timers |
| Copy clean link | `tests/copy-clean-link.test.ts` | Placement after Share, accessible name, copied link, idle reset, click and key isolation from Instagram, lazy posts, no duplicates on re-render, recycled nodes, non-English fallback bar, Reels viewer (current reel, refusal for others, own permalink, audio links ignored), Messages composer not mistaken for a reel, per-surface options, live removal, kill switch cleanup with native controls still working, late clipboard result after pause, three feed → reels → messages → feed rounds, clipboard fallback and failure |
| Popup quick action | `tests/popup-quick-action.test.ts` | Ready, paused, disabled, no host access, not a post |

Each of these behaviors was also checked by temporarily breaking it in the source and confirming the matching test failed:

- click isolation
- observer delivery
- the centered-reel guard
- the Reels-route guard

Not covered by automated tests yet:

- account separation (not implemented)
- downloads and feed filters (not implemented)
- performance under extended browsing

### Fixtures versus live verification

All fixture markup is synthetic and modeled on Instagram Web's structure. It was not captured from instagram.com.
Fixture and smoke results show that InstaHost behaves correctly **on that markup**. They do not show that live Instagram matches it.

## Installed-browser smoke test (synthetic page)

Run on 2026-12-07 against the packaged build directories.

| Check | Chrome 156.0.8078.48 | Firefox 161.0.1 |
| --- | --- | --- |
| Installs from the build output | pass (`.output/chrome-mv3`, unpacked) | pass (`.output/firefox-mv3`, temporary add-on) |
| Popup renders, InstaHost starts active | pass | pass |
| Content script adds one button per post, accessible name | pass | pass |
| Click copies; clipboard holds `https://www.instagram.com/p/SMOKE111/` | pass | pass |
| Kill switch by keyboard in popup: buttons and styles removed live, 0 InstaHost nodes left | pass | pass |
| Kill switch: toolbar badge `OFF` | pass | pass |
| Kill switch: native Share control still receives clicks | pass | pass |
| Resume: buttons return live | pass | pass |
| Dashboard renders, `/` focuses search, typo search `reals` finds the reels option | pass | pass |
| Keyboard settings change removes post buttons live | pass | pass |
| No console errors in popup or dashboard | pass | **not verifiable**: Puppeteer's WebDriver BiDi client receives no console events from Firefox extension pages (confirmed with a probe error) |
| Setting persists after browser restart | pass | **not run**: Firefox removes temporary add-ons and their storage at shutdown |

The packaged zips are archives of the same two directories. Installing from the zip files themselves was not exercised.

## PRD core release acceptance checks

Status as of 2026-12-07, version 0.1.0. "Synthetic" means the smoke test page above, not instagram.com.

| # | Check | Chrome | Firefox |
| --- | --- | --- | --- |
| 1 | Clean install; popup and dashboard open without errors | pass (synthetic, clean temporary profile) | partial: installs and renders; console errors not observable, needs a manual Browser Console check |
| 2 | Keyboard settings change takes effect on Instagram and persists after restart | pass on synthetic page; live pending | effect pass on synthetic page; restart persistence pending (needs signed build) |
| 3 | Feed → reels → messages navigation without duplicate controls or stale actions | fixture-tested only; live pending | fixture-tested only; live pending |
| 4 | Account switch keeps settings and history isolated | **fail**: account detection not implemented | **fail**: not implemented |
| 5 | Permitted media download, completion, cancellation or failure recovery | **not applicable yet**: no download feature | **not applicable yet** |
| 6 | Feed filter on and off restores content | **not applicable yet**: no filter feature | **not applicable yet** |
| 7 | Kill switch removes injected controls; native interactions still work | pass on synthetic page; live pending | pass on synthetic page; live pending |
| 8 | Extended browsing with and without the extension; scrolling and observer counts | not run | not run |

**Release readiness: not ready.** Check 4 fails, checks 5, 6 and 8 are not yet possible or not run, and no check has been run on live Instagram.

## Known issues

- `npm audit` reports 3 moderate advisories in `minimatch` via `web-ext` 10.9.0 → `multimatch`. `web-ext` is a dev-only lint tool. Nothing from it ships in the extension packages.
- Once during development, two consecutive `npm test` runs reported "no tests" and the next run passed normally. It did not recur in later runs. If it does, rerun and record the output here.
- On Windows, `npm ci` once failed with `EBUSY: resource busy or locked, rmdir node_modulesast-uri` after partly deleting `node_modules`. An immediate retry succeeded. If it happens, close editors or tools watching `node_modules` and retry.
- The smoke test opens a fresh popup page for each kill-switch toggle, because Firefox's WebDriver BiDi cannot activate a tab showing an extension page.

## Outstanding live checks

These need a signed-in Instagram account in each browser.

1. All "Remaining manual checks" for `links.copy-clean-link` and `core.kill-switch` in FEATURES.md, in Chrome and Firefox.
2. Compare live markup with `tests/fixtures/instagram.ts`: article structure, Like/Share labels, timestamp permalink, Reels item structure. Update `src/instagram/selectors.ts` and the fixtures together.
3. Firefox: open the Browser Console (Ctrl+Shift+J) with the popup and dashboard open and confirm no InstaHost errors.
4. Firefox: install a signed build (AMO unlisted signing) or use Developer Edition with `xpinstall.signatures.required=false`. Change a setting, restart and confirm it persisted.
5. PRD checks 3, 7 and 8 on instagram.com in both browsers.
