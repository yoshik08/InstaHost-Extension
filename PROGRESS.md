# InstaHost progress

## Last verified state (2026-12-07, version 0.1.0, ghost mode on top of `3466381`)

- Type check: pass
- Unit and fixture tests: 206/206 pass in 13 files
- Chrome and Firefox MV3 builds and packages: built
- `web-ext lint`: 0 errors
- Installed-browser smoke test on synthetic pages:
  - Chrome 156.0.8078.48: 40/40 pass
  - Firefox 161.0.1: 37 pass, 1 not verifiable

Details are in [TESTING.md](TESTING.md). Nothing has been verified on live instagram.com yet.

## Completed

- Tracking files: FEATURES.md (audit path, upstream release references, first-pass inventory), ARCHITECTURE.md, PROGRESS.md, COMPATIBILITY.md, TESTING.md, README.md
- Toolchain: WXT 0.21.5, TypeScript 5.9 (strict), Vitest 5 with happy-dom, separate Chrome and Firefox MV3 builds and zips
- Extension shell:
  - Feature host with per-feature scopes, capability detection, failure isolation and restart on settings or account change
  - Settings store with dependency resolution, per-profile keys and a watcher with a changeable target
  - Shared batched DOM watcher and poll-free navigation watcher. Both now skip listeners removed during a delivery, which fixed a stale-control bug found by the account-switch tests.
  - Centralized selectors and media discovery
  - Background badge
- Global kill switch wired through popup, dashboard, content script and badge. It also stops account detection.
- **Account isolation (`core.account-isolation`), new:**
  - Signed-in account detected from Instagram's navigation bar, never from cookies
  - Features wait for the account, stop at once on an account change and restart with that account's profile
  - Fallback after 5 seconds without a navigation bar, with `account: null`
  - `ctx.account` and `accountDataKey()` for per-account data
  - Forget an account, which removes its data
  - PRD check 4 passes on synthetic pages in both browsers
- **Settings profiles (`adv.setting-profiles`), new:**
  - The first account keeps the existing `default` settings; later accounts get their own profile
  - Popup shows the account and switches its profile
  - Dashboard has "Editing settings for" and a "Profiles and accounts" section (create, rename, delete, relink, forget)
- Popup:
  - Kill switch
  - Account and settings profile
  - "Copy clean link" quick action with a preview of the clean URL
  - Host-permission prompt for Firefox
  - Typo-tolerant settings search with inline toggles
  - Dashboard link
- Dashboard:
  - Category navigation and `/` to search, Escape to clear
  - Typo-tolerant search
  - Profile picker
  - Feature cards with plain-language compatibility and verification badges
  - Options with dependency indicators
  - Live previews
  - Profiles and accounts
  - Pause banner
  - About and privacy section
- Features:
  - `links.copy-clean-link`: buttons beside feed posts, post pages and reels
  - **`privacy.ghost-mode` Ghost mode, new:**
    - Hides story views, read receipts and typing, each switchable, with a quick switch and a "held back on this tab" count in the popup
    - A page-world script stops only recognized signals and holds them until the account's settings are known
    - Verified at the network layer on synthetic pages in both browsers
    - Read receipts are partial: a reported SharedWorker path cannot be reached
    - Upstream bullets and the three research sources are quoted in FEATURES.md
  - **`theme.oled` OLED dark, new:**
    - True black on top of Instagram's dark mode, with Full OLED for menus and dialogs
    - Pure-black InstaHost popup and dashboard
    - Changes only Instagram color variables that are already dark
    - Upstream v1.2.2 and v1.3.0 theme bullets checked and quoted in FEATURES.md
- Browser smoke test (`npm run smoke`) against the installed Chrome and Firefox, now including accounts, OLED dark and ghost mode at the network layer
- Fixed the intermittent "Vitest ran no tests" failure. The test wrapper now spells the Vitest CLI path with an upper-case drive letter (TESTING.md).

## Blockers

- No authenticated Instagram session is available to this environment. Live verification on instagram.com is pending for every feature. The fixture markup (posts, reels, navigation bar, color variables) is unconfirmed against live Instagram.
- Firefox settings persistence across a restart needs a signed build or Developer Edition.

## Not started (shell items required by CLAUDE.md and PRD)

- Dashboard favorites, recently changed settings and presets
- Profile colors and icons (`adv.setting-profiles`)
- Diagnostics view (entries are recorded in memory only)
- Localized accessible labels for placement in non-English Instagram
- Force theme (`theme.force`): needs a live look at how Instagram Web applies dark mode
- Ghost mode follow-ups:
  - manual mark-as-seen with an allow-list (`stories.manual-seen`, `dm.manual-seen`), which needs story-viewer and thread selectors
  - hiding active status (`dm.active-status-dot`)
  - anonymous live viewing (`live.anonymous`)

## Next actionable task

Implement a feed filter, for example `filter.ads` (sponsored posts) or `feed.hide-suggested-posts`. That makes PRD check 6 testable, and it is the next PRD core check fully within InstaHost's control.

- Check the matching RyukGram release bullets against their release pages first, and quote them in FEATURES.md.
- Use `ctx.account` if the filter keeps any per-account state.
- Hide content reversibly, so turning the filter off restores it without a reload.
- Add the filter to the smoke test.

Whoever has a signed-in session should first run the live checks listed in TESTING.md, "Outstanding live checks". Ghost mode is the most important: check with a second account that story views, read receipts and typing really stay hidden. Also compare the request names in `src/instagram/signals.ts` with what Instagram sends. The navigation-bar and color-variable comparisons decide whether account detection and OLED dark work on instagram.com.
