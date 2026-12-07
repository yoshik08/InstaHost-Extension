# InstaHost progress

## Last verified state (2026-12-07, version 0.1.0)

- Type check: pass
- Unit and fixture tests: 98/98 pass
- Chrome and Firefox MV3 builds and packages: built
- `web-ext lint`: 0 errors
- Installed-browser smoke test on a synthetic page: Chrome 156.0.8078.48 19/19 pass; Firefox 161.0.1 16 pass, 1 not verifiable

Details are in [TESTING.md](TESTING.md). Nothing has been verified on live instagram.com yet.

## Completed

- Tracking files: FEATURES.md (audit path, upstream release references, first-pass inventory), ARCHITECTURE.md, PROGRESS.md, COMPATIBILITY.md, TESTING.md, README.md
- Toolchain: WXT 0.21.5, TypeScript 5.9 (strict), Vitest 5 with happy-dom, separate Chrome and Firefox MV3 builds and zips
- Extension shell:
  - Feature host with per-feature scopes, capability detection, failure isolation and restart on settings change
  - Settings store with dependency resolution
  - Shared batched DOM watcher and poll-free navigation watcher
  - Centralized selectors and media discovery
  - Background badge
- Global kill switch wired through popup, dashboard, content script and badge
- Popup:
  - Kill switch
  - "Copy clean link" quick action with a preview of the clean URL
  - Host-permission prompt for Firefox
  - Typo-tolerant settings search with inline toggles
  - Dashboard link
- Dashboard:
  - Category navigation and `/` to search, Escape to clear
  - Typo-tolerant search
  - Feature card with plain-language compatibility and verification badges
  - Options with dependency indicators
  - Live "Try a link" preview
  - Pause banner
  - About and privacy section
- First feature `links.copy-clean-link`: buttons beside feed posts, post pages and reels; copies `https://www.instagram.com/p|reel|tv/<code>/` with every parameter removed
- Browser smoke test (`npm run smoke`) against the installed Chrome and Firefox

## Blockers

- No authenticated Instagram session is available to this environment. Live verification on instagram.com is pending for every feature, and the fixture markup is unconfirmed against live Instagram.
- Firefox settings persistence across a restart needs a signed build or Developer Edition.

## Not started (shell items required by CLAUDE.md and PRD)

- Instagram account detection, per-account settings and cleanup on account change (PRD check 4 fails until this exists)
- Settings profiles and profile switching in the popup
- Dashboard favorites, recently changed settings and presets
- Diagnostics view (entries are recorded in memory only)
- Localized accessible labels for placement in non-English Instagram

## Next actionable task

Implement Instagram account detection and per-account settings isolation:

- Detect the signed-in account from the page, never from cookies.
- Map accounts to the settings profile, migrating `settings:default`.
- Stop and restart features on account change.
- Show the account in the popup.

This is the only failing PRD core check that is fully within InstaHost's control. Every later feature that stores history depends on it.
After that, pick the next unblocked feature from FEATURES.md. A feed filter (for example `filter.ads` or `feed.hide-suggested-posts`) would make PRD check 6 testable.
