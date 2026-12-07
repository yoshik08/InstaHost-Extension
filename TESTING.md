# InstaHost testing

## Commands

Commands come from `package.json` and the npm lockfile (`package-lock.json`). All were run on 2026-12-07 on Windows 11 with Node 26.13.0 and npm 11.20.0, on the working tree that adds account isolation, settings profiles and OLED dark (uncommitted at the time of the run, on top of `f7eef2e`). The version number is still 0.1.0.

| Purpose | Command | Result on 2026-12-07 |
| --- | --- | --- |
| Install dependencies | `npm ci` | ok on retry earlier the same day; the first attempt failed with a transient Windows `EBUSY` lock (see Known issues). Not re-run for this change set. |
| Type check (src, tests, scripts) | `npm run typecheck` | pass, 0 errors |
| Unit and fixture tests | `npm test` | pass, 173/173 tests in 11 files. Some runs fail before any test executes; see Known issues. |
| Chrome build | `npm run build:chrome` | ok → `.output/chrome-mv3/` |
| Firefox build (MV3, `--mv3` explicit) | `npm run build:firefox` | ok → `.output/firefox-mv3/` |
| Both packages | `npm run package` | ok → `.output/instahost-0.1.0-chrome.zip` (50.97 kB), `.output/instahost-0.1.0-firefox.zip` (51.03 kB), `.output/instahost-0.1.0-sources.zip` |
| Firefox add-on lint | `npm run lint:firefox` | 0 errors, 0 notices, 1 warning (Firefox for Android minimum version; desktop only, see COMPATIBILITY.md) |
| Installed-browser smoke test | `npm run smoke` (after `npm run package`) | Chrome 32/32 pass. Firefox 29 pass, 1 not verifiable (see below). |
| Everything except smoke | `npm run check` | typecheck + tests + package |
| Regenerate icons | `npm run icons` | writes `public/icon/*.png` |
| Development mode with live reload | `npm run dev`, `npm run dev:firefox` | not run |

### Notes on running tests

- Run Vitest through `npm test`, not `npx vitest`. On Windows a lower-case drive letter in the working directory (`c:\InstaHost`, as Git Bash and some terminals report it) makes Vite load modules under two spellings. Every suite then fails with "Vitest failed to find the runner". `scripts/vitest.mjs` restarts Vitest from the upper-case path.
- `npm run smoke` needs Node 22.18+ or 23.6+ (built-in TypeScript type stripping, used to import the fixture module). It drives the locally installed browsers through `puppeteer-core`. `CHROME_PATH` and `FIREFOX_PATH` override the default Windows install paths. It never contacts Instagram: requests to `https://www.instagram.com/` are answered with the markup from `tests/fixtures/instagram.ts`, and all other requests are aborted.

## Automated coverage

| Area | Suite | What is covered |
| --- | --- | --- |
| Link cleaning | `tests/urls.test.ts` | igsh, igshid, igsi, utm_*, img_index and fragments removed. Username-prefixed, `/reels/`, `/tv/`, `m.` and `instagr.am` links canonicalized. Audio, profile, story, explore, look-alike domain, scheme-less foreign host and non-http inputs rejected. |
| Search | `tests/search.test.ts` | Label and keyword matches, typos (`clen lnik`, `trackng`, `reals`, `olde`), synonyms (`amoled`, `dark mode`), prefixes, ranking, empty and unrelated queries, edit distance |
| Settings persistence | `tests/settings-store.test.ts` | Defaults, per-profile keys, kill switch stored outside every profile, invalid ids, types and profiles, concurrent writes, watchers with a changing target and stop(), corrupt data, migration of `settings:default` to the first account, isolation of a second account, concurrent registration from two tabs, fallback to the last account, shared profiles, rename, delete (accounts move to default, settings removed), forgetting an account (its data only, also not `bobby`'s for `bob`), per-account data writes not reloading settings, dependency chains and cycles |
| Profiles and accounts (rules) | `tests/accounts-directory.test.ts` | Username validation, first account adopts default, later accounts get their own profile, a returning account reuses it, write throttling, profile choice for known, unregistered and unconfirmed accounts, linking, name cleaning, removal rules, normalization of malformed data, popup account view and "Used by" text |
| Account detection | `tests/account-detect.test.ts` | Profile-link parsing (reserved paths, deeper paths, other hosts, bad characters), sidebar and narrow bottom bar, feed/reels/messages pages, post authors never taken for the account, login page and story viewer without a bar, ambiguity refused, page regions rejected as the bar, watcher: start, late render, account switch, href change, sticky through the story viewer, no page scan while unchanged, subscription released |
| Content runtime (PRD check 4 at fixture level) | `tests/content-runtime.test.ts` | Features wait for the account; settings stay with the account they were made for across in-place switches and reloads; previous account's features stop before the next account's settings load; features receive the confirmed account and restart on change; grace-period fallback with `account: null`; forgotten open account registered again without a restart; failed registration recorded without the username and not retried in a loop; kill switch stops account observation and resuming picks up a switch made while paused; starting paused observes nothing; stop() releases features, observers, timers and the storage listener; answer to the popup, also while paused |
| Feature isolation and lifecycle | `tests/feature-host.test.ts` | Start and stop, injected styles, failing feature cleaned up while others keep running, no retry loop, capability detection, kill switch releasing listeners, observers, timers and scopes, restart on settings change |
| Observation and navigation | `tests/dom-watcher.test.ts` | Observer only while subscribed, top-most batching, own nodes ignored, overflow bound, subscriber errors isolated, listeners removed during a delivery not called (DOM and navigation), pushState and popstate detection without timers |
| Copy clean link | `tests/copy-clean-link.test.ts` | Placement after Share, accessible name, copied link, idle reset, click and key isolation from Instagram, lazy posts, no duplicates on re-render, recycled nodes, non-English fallback bar, Reels viewer (current reel, refusal for others, own permalink, audio links ignored), Messages composer not mistaken for a reel, per-surface options, live removal, kill switch cleanup with native controls still working, late clipboard result after pause, three feed → reels → messages → feed rounds, clipboard fallback and failure |
| OLED dark | `tests/oled-theme.test.ts` | Color parsing (triplets, hex, rgb/rgba, translucent and invalid values refused), luminance, planning (light page untouched, dark backgrounds black in their own format, menus lifted, Full OLED, light values never darkened, background fallback), generated stylesheet, real cascade on a modeled stylesheet, live light ↔ dark switching, off by default, turning off and kill switch restore colors and stop observing, page without known variables with one content-free warning, coexistence with Copy clean link, InstaHost page theme follows its option |
| Popup quick action | `tests/popup-quick-action.test.ts` | Ready, paused, disabled, no host access, not a post |

Each of these behaviors was also checked by temporarily breaking it in the source and confirming the matching tests failed:

- click isolation
- observer delivery
- the centered-reel guard
- the Reels-route guard
- skipping DOM-watcher listeners removed during a flush (3 tests fail: the watcher test and two runtime tests)
- features waiting for the account (4 runtime tests fail once both guards are removed; removing only the first guard is caught by the stale-snapshot guard, so behavior is unchanged)
- the kill switch stopping account detection (2 runtime tests fail)
- rejecting page regions as the navigation bar (1 detection test fails)
- re-registering a forgotten open account (1 runtime test fails)

Not covered by automated tests yet:

- downloads and feed filters (not implemented)
- performance under extended browsing
- dashboard profile management in a real browser (create, rename, delete, forget). It was rendered and screenshotted in Chrome only, in light and dark mode, with the rename form and delete confirmation open.
- the popup's "On this tab" label: the message it relies on is smoke-tested, but the smoke harness opens the popup as its own tab, so the label shown is "Seen most recently"

### Fixtures versus live verification

All fixture markup is synthetic and modeled on Instagram Web's structure. This includes the navigation bar used for account detection (`navBar()`) and the color variables used by OLED dark (`THEME_FIXTURE_CSS`). None of it was captured from instagram.com.
Fixture and smoke results show that InstaHost behaves correctly **on that markup**. They do not show that live Instagram matches it.

## Installed-browser smoke test (synthetic page)

Run on 2026-12-07 against the packaged build directories. The synthetic page is served in Instagram's dark appearance with Instagram-like color variables, and shows one of two synthetic accounts (`smoke.alice`, `smoke.bob`) as signed in.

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
| Popup names the signed-in account (`@smoke.alice`) | pass | pass |
| Content script answers the popup's account message with the tab's account | pass | pass |
| Account switch (reload as `smoke.bob`): second account starts with its own defaults | pass | pass |
| Dashboard lists both accounts under Profiles and accounts | pass | pass |
| Account switch back: first account keeps its change | pass | pass |
| Popup profile menu: linking Alice to Bob's profile changes the tab live, and back | pass | pass |
| OLED dark by keyboard: `--ig-secondary-background` 18 → 0, body black, live | pass | pass |
| OLED dark: menus `12, 12, 12`; text and a light surface untouched | pass | pass |
| OLED dark: dashboard switches to its pure-black theme | pass | pass |
| OLED dark: kill switch restores Instagram's colors live; resume reapplies | pass | pass |
| OLED dark: turning it off by keyboard restores Instagram's colors live | pass | pass |
| No console errors in popup or dashboard | pass | **not verifiable**: Puppeteer's WebDriver BiDi client receives no console events from Firefox extension pages (confirmed with a probe error) |
| Setting persists after browser restart | pass | **not run**: Firefox removes temporary add-ons and their storage at shutdown |

The packaged zips are archives of the same two directories. Installing from the zip files themselves was not exercised.

## PRD core release acceptance checks

Status as of 2026-12-07, version 0.1.0 working tree. "Synthetic" means the smoke test page above, not instagram.com.

| # | Check | Chrome | Firefox |
| --- | --- | --- | --- |
| 1 | Clean install; popup and dashboard open without errors | pass (synthetic, clean temporary profile) | partial: installs and renders; console errors not observable, needs a manual Browser Console check |
| 2 | Keyboard settings change takes effect on Instagram and persists after restart | pass on synthetic page; live pending | effect pass on synthetic page; restart persistence pending (needs signed build) |
| 3 | Feed → reels → messages navigation without duplicate controls or stale actions | fixture-tested only; live pending | fixture-tested only; live pending |
| 4 | Account switch keeps settings and history isolated | pass on synthetic page (settings; no feature stores history yet); live pending | pass on synthetic page (settings); live pending |
| 5 | Permitted media download, completion, cancellation or failure recovery | **not applicable yet**: no download feature | **not applicable yet** |
| 6 | Feed filter on and off restores content | **not applicable yet**: no filter feature | **not applicable yet** |
| 7 | Kill switch removes injected controls; native interactions still work | pass on synthetic page (controls and OLED colors); live pending | pass on synthetic page (controls and OLED colors); live pending |
| 8 | Extended browsing with and without the extension; scrolling and observer counts | not run | not run |

**Release readiness: not ready.** Checks 5, 6 and 8 are not yet possible or not run, and no check has been run on live Instagram.

## Known issues

- **Vitest sometimes runs no tests.**
  - What happens: every suite fails before any test executes, with "Vitest failed to find the runner" or "TypeError: Cannot read properties of undefined (reading 'config')" at the first `describe` or `beforeEach`. The summary reads "Tests no tests".
  - Frequency on 2026-12-07: 7 of about 65 runs. The failures came in clusters of up to two consecutive runs, usually right after source or test edits. Once, two consecutive runs failed with only documentation edited since the previous passing run. A third run has always passed.
  - Ruled out:
    - lower-case paths in the module cache: `node_modules/.vitest-cache` has one manifest, rooted at `C:/InstaHost`;
    - a Vitest IDE extension: none is installed;
    - a reliable trigger: 16 consecutive runs did not reproduce it, 8 with `VITEST_FS_MODULE_CACHE=false` and 8 with the default cache.
  - Cause: unknown. If it happens, rerun. If it persists, run `VITEST_FS_MODULE_CACHE=false npm test` and record the result here.
- `npm audit` reports 3 moderate advisories in `minimatch` via `web-ext` 10.9.0 → `multimatch`. `web-ext` is a dev-only lint tool. Nothing from it ships in the extension packages.
- On Windows, `npm ci` once failed with `EBUSY: resource busy or locked, rmdir node_modulesast-uri` after partly deleting `node_modules`. An immediate retry succeeded. If it happens, close editors or tools watching `node_modules` and retry.
- The smoke test opens a fresh popup page for each kill-switch toggle, because Firefox's WebDriver BiDi cannot activate a tab showing an extension page.
- happy-dom does not inherit CSS custom properties to descendants. The OLED dark module reads variables from `<body>` (correct in browsers) and falls back to `<html>`, so fixture tests can use real stylesheets. The smoke test confirms the cascade in both real browsers.

## Outstanding live checks

These need a signed-in Instagram account in each browser, and two accounts for item 3.

1. All "Remaining manual checks" for `links.copy-clean-link`, `core.kill-switch`, `core.account-isolation` and `theme.oled` in FEATURES.md, in Chrome and Firefox.
2. Compare live markup with `tests/fixtures/instagram.ts`:
   - article structure, Like/Share labels, timestamp permalink and Reels item structure;
   - the navigation bar: Explore and Reels links and the profile link with an `img`, in the wide and narrow layouts;
   - which `THEME_VARIABLES` Instagram defines in dark mode, and their formats.

   Update `src/instagram/selectors.ts` and the fixtures together.
3. PRD check 4 on instagram.com: switch accounts with Instagram's own account switcher and confirm settings stay with each account.
4. Firefox: open the Browser Console (Ctrl+Shift+J) with the popup and dashboard open and confirm no InstaHost errors.
5. Firefox: install a signed build (AMO unlisted signing) or use Developer Edition with `xpinstall.signatures.required=false`. Change a setting, restart and confirm it persisted.
6. PRD checks 3, 7 and 8 on instagram.com in both browsers.
