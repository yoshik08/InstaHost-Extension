# InstaHost feature tracking

This file records source coverage, feasibility, implementation and verification for every behavior InstaHost tracks.
Feasibility is tracked separately from implementation and verification. A rendered toggle is never evidence that a feature works.

## Sources and audit path

| Source | Location | Read on |
| --- | --- | --- |
| RyukGram feature audit (SCInsta inheritance through v1.6.0) | [RyukGramAudit.md](RyukGramAudit.md) in the repository root | 2026-12-07 |
| Product requirements | [PRD.md](PRD.md) | 2026-12-07 |
| Upstream repository | https://github.com/faroukbmiled/RyukGram | 2026-12-07 |
| Upstream release bodies | https://api.github.com/repos/faroukbmiled/RyukGram/releases?per_page=100 | 2026-12-07 |

Upstream releases referenced (tag, page, publish date UTC):

| Tag | Release page | Published |
| --- | --- | --- |
| v1.1.4 | https://github.com/faroukbmiled/RyukGram/releases/tag/v1.1.4 | 2026-04-03 |
| v1.1.5.1 | https://github.com/faroukbmiled/RyukGram/releases/tag/v1.1.5.1 | 2026-04-10 |
| v1.2.0 | https://github.com/faroukbmiled/RyukGram/releases/tag/v1.2.0 | 2026-04-16 |
| v1.2.2 | https://github.com/faroukbmiled/RyukGram/releases/tag/v1.2.2 | 2026-04-24 |
| v1.3.0 | https://github.com/faroukbmiled/RyukGram/releases/tag/v1.3.0 | 2026-05-26 |
| v1.3.2 | https://github.com/faroukbmiled/RyukGram/releases/tag/v1.3.2 | 2026-06-19 |
| v1.3.3 | https://github.com/faroukbmiled/RyukGram/releases/tag/v1.3.3 | 2026-07-25 |
| v1.4.0 | https://github.com/faroukbmiled/RyukGram/releases/tag/v1.4.0 | 2026-09-09 |
| v1.4.5 | https://github.com/faroukbmiled/RyukGram/releases/tag/v1.4.5 | 2026-10-03 |
| v1.5.0 | https://github.com/faroukbmiled/RyukGram/releases/tag/v1.5.0 (URL inferred from the tag pattern; the API html_url was not captured) | 2026-10-23 |
| v1.5.1 | https://github.com/faroukbmiled/RyukGram/releases/tag/v1.5.1 | 2026-10-29 |
| v1.6.0 | https://github.com/faroukbmiled/RyukGram/releases/tag/v1.6.0 | 2026-11-22 |

### Coverage limits

- The audit's v0 section comes from SCInsta's current README and the audit itself calls it approximate.
- The audit collapses near-duplicates and states that the release notes run to several hundred bullets. The inventory below is a first pass over the audit summary and is **not exhaustive**.
- Checked against the full upstream release pages on 2026-12-07:
  - link-related bullets (copying links, tracking removal, domain replacement, external opening) in every release listed above;
  - theme bullets of v1.2.2 and v1.3.0, read at https://github.com/faroukbmiled/RyukGram/releases/tag/v1.2.2 and https://github.com/faroukbmiled/RyukGram/releases/tag/v1.3.0 (quoted under `theme.oled`);
  - seen, read-receipt and typing bullets of v1.1.4, v1.1.5.1, v1.2.0 and v1.3.3 and of the README feature list, read at their release pages and https://github.com/faroukbmiled/RyukGram (quoted under `privacy.ghost-mode`).
- Every other row comes from the audit summary alone and must be checked against its release page before implementation. This includes `adv.setting-profiles`, which is implemented from the audit summary and the PRD.
- Upstream build and distribution mechanics (sideload patch, dylib build mode) are listed under "Not product behaviors" and are not tracked as features.

## Status vocabulary

- **Feasibility**: direct support · browser equivalent · partial support · unavailable on Instagram Web · incompatible with security and privacy · unassessed
- **Implementation**: not started · in progress · implemented
- **Verification**: none · fixture-tested (synthetic DOM in Vitest) · browser smoke-tested (the built package installed in a named browser version, driven against synthetic markup served at the `https://www.instagram.com/` URL; Instagram is not contacted) · live-verified (a named browser version on instagram.com with a signed-in account)

Partial and unavailable entries must have a matching section in [COMPATIBILITY.md](COMPATIBILITY.md).

## Assessed entries

### core.kill-switch: Global extension kill switch

- Sources: PRD "Advanced functionality: Global extension kill switch"; PRD core acceptance check 7; RyukGram v1.3.2 "a kill switch for every tweak option" (per-option switches are tracked separately as `adv.per-option-kill-switch`)
- Feasibility: direct support
- Behavior: one switch in the popup and the dashboard pauses InstaHost everywhere. Every running feature on every open Instagram tab is stopped. Stopping removes injected controls and styles and releases observers, listeners and timers. Account detection stops as well, so nothing observes the page while paused. Popup quick actions are disabled while paused. The toolbar badge shows `OFF`. Turning the switch back on detects the account again and restarts the features that are enabled.
- Settings: `global.killSwitch` (stored in `local:global`, not per profile)
- Implementation: implemented (`src/core/feature-host.ts`, `src/core/settings/store.ts`, popup, dashboard, background badge)
- Verification:
  - Fixture-tested: `tests/feature-host.test.ts`, `tests/copy-clean-link.test.ts`
  - Browser smoke-tested (`npm run smoke`, 2026-12-07) in Chrome 156.0.8078.48 and Firefox 161.0.1. Pausing from the popup with the keyboard removed every injected node and style live, the badge showed `OFF`, the native Share control still received clicks, and resuming restored the buttons.
  - Live Chrome: pending. Live Firefox: pending.
- Remaining manual check: PRD check 7 on instagram.com in each browser. With a copy-link button visible on a feed post, pause InstaHost from the popup. Confirm the button disappears without a reload and that Like, Comment and Share still work. Resume and confirm the button returns.

### links.copy-clean-link: Copy clean link for posts and reels

- Sources:
  - RyukGram v1.1.5.1 "Strip tracking params from shared links (igsh, utm)"
  - RyukGram v1.2.0 "Default tap action: added copy URL, repost, and view mentions options"
  - RyukGram v1.4.0 "Link tracking removal strips Instagram's new igsi parameter and works on links using a custom domain" and "Shared links now have the same tracking parameters removed as links opened in the browser"
  - PRD Privacy "Tracking parameter removal"
- Feasibility: browser equivalent. RyukGram rewrites the link that Instagram's own share sheet copies. On Instagram Web, InstaHost adds its own copy control instead of rewriting the native "Copy link" action. The user gets the same result: a canonical `https://www.instagram.com/p/<code>/` or `https://www.instagram.com/reel/<code>/` link with every query parameter and fragment removed, which covers `igsh`, `igshid`, `igsi` and `utm_*`.
- Options (independently configurable):
  - `copyCleanLink.enabled`: master switch for the feature
  - `copyCleanLink.inPosts`: button beside feed posts and post pages (requires the master switch)
  - `copyCleanLink.inReels`: button beside reels in the Reels viewer (requires the master switch)
  - The popup quick action "Copy clean link" for the active tab follows the master switch and the global kill switch
- Behavior details:
  - The link is resolved when the button is clicked, never cached on the button, so recycled DOM nodes copy the link of the content they currently show.
  - Username-prefixed links (`/<user>/p/<code>/`), `/reels/<code>/` viewer links and `/tv/<code>/` links are canonicalized. `/reels/audio/…` and other non-media paths are rejected.
  - Clipboard writing uses `navigator.clipboard.writeText`, with a fallback to a temporary text area and `execCommand('copy')`. The result is announced in a polite live region.
  - Reels-viewer items are recognized only on `/reels/…` and `/reel/…` routes, so the "Like" heart in the Messages composer is never mistaken for a reel.
  - The dashboard has a live preview: paste any link and see the clean version.
- Implementation: implemented (`src/features/copy-clean-link/`, `src/instagram/urls.ts`, `src/instagram/media.ts`, popup quick action, dashboard preview)
- Verification:
  - Fixture-tested: `tests/urls.test.ts`, `tests/copy-clean-link.test.ts`, `tests/popup-quick-action.test.ts`
  - Browser smoke-tested (`npm run smoke`, 2026-12-07) in Chrome 156.0.8078.48 and Firefox 161.0.1. The content script added one button per post on the synthetic feed page, and clicking it put `https://www.instagram.com/p/SMOKE111/` on the clipboard from a link carrying `utm_source` and `igsh`. Turning off "Show beside feed posts" with the keyboard removed the buttons live. In Chrome the setting survived a browser restart.
  - Live Chrome: pending. Live Firefox: pending. No authenticated Instagram session was available.
- Remaining manual checks (both browsers, signed-in session):
  1. Feed: a button appears after the Share icon of each post and copies `https://www.instagram.com/p/<code>/` with no query string.
  2. Reels tab: a button appears in the action column of the current reel. After scrolling to the next reel, it copies that reel's `/reel/<code>/` link.
  3. Turning off `inPosts` or `inReels` in the dashboard removes only the matching buttons, without a reload.
  4. Navigating feed → reels → messages → feed leaves exactly one button per post.
  5. Opening the comments of a reel and a Messages thread containing videos adds no extra buttons.
  6. The markup assumptions in `tests/fixtures/instagram.ts` (article, labelled Like/Share icons, timestamp permalink, Reels item with a video and an action column) match live Instagram. Fix `src/instagram/selectors.ts` if they do not.
- Known limitations: see [COMPATIBILITY.md](COMPATIBILITY.md#links-copy-clean-link).

### links.strip-tracking-native: Rewrite Instagram's native "Copy link" output

- Sources: RyukGram v1.1.5.1 "Strip tracking params from shared links (igsh, utm)"; v1.4.0 "Shared links now have the same tracking parameters removed as links opened in the browser"
- Feasibility: unassessed. Instagram Web may write to the clipboard with the async Clipboard API, which raises no `copy` event that an extension could rewrite. This needs a live investigation.
- Implementation: not started. The user-facing outcome is currently delivered through `links.copy-clean-link`.

### links.strip-tracking-opened: Strip tracking from opened links

- Sources: RyukGram v1.1.5.1 "Strip tracking from browser links"; v1.4.5 "Strip tracking menu — Manage tracking removal for shared and opened links, choose which parameters to remove"
- Feasibility: unassessed
- Implementation: not started

### links.strip-menu: Choose which tracking parameters to remove

- Sources: RyukGram v1.4.5 "Strip tracking menu … choose which parameters to remove", "Embed domains and tracking parameters now support multi-select deletion"
- Feasibility: unassessed. `links.copy-clean-link` removes every parameter, so there is currently nothing to choose. A parameter list is needed only if a feature keeps some parameters.
- Implementation: not started

### links.domain-replace: Replace the domain in shared links with an embed domain

- Sources: RyukGram v1.1.5.1 "Replace domain in shared links with preset or custom embed domains"; v1.2.2 "Shared link embed presets: added eeinstagram.com and vxinstagram.com"; v1.4.0 "…works on links using a custom domain"
- Feasibility: unassessed. This would be an option layered on `links.copy-clean-link`, and the presets would need review against third-party privacy expectations.
- Implementation: not started

### links.open-external: Open links in an external browser

- Sources: RyukGram v1.1.5.1 "Open links in external browser"; v1.4.5 fix "Links open in the external browser again when that option is enabled"; PRD Privacy "External link handling"
- Feasibility: unassessed. On the web the comparable behavior is unwrapping `l.instagram.com` redirect links and opening them in a new tab.
- Implementation: not started

### links.copy-story: Copy story links

- Sources: RyukGram v1.6.0 "copying story links" (audit); "The story action button lists every link in a story, tracking removed, to open, copy or share"; PRD Stories "Copy story links"
- Feasibility: unassessed
- Implementation: not started. `src/instagram/urls.ts` does not yet parse `/stories/<user>/<id>/`.

### core.account-isolation: Per-account configuration and account detection

- Sources: PRD Advanced "Per-account configuration"; PRD Controls and privacy "separate local data by Instagram account"; PRD core acceptance check 4; CLAUDE.md "Keep configuration and history and protected content local and isolated by Instagram account" and "Apply the same cleanup when changing accounts"
- Feasibility: direct support
- Behavior:
  - The content script reads the signed-in username from Instagram's navigation bar. It finds the bar through its Explore and Reels links (not localized), then reads the profile link that shows a profile picture. Cookies, storage and network responses are never read.
  - Features start only once the account is known, using the settings profile linked to that account.
  - On an account change every feature stops at once and restarts with the new account's profile.
  - Without a navigation bar for 5 seconds (for example a story opened from a link), features start with the most recently seen account's settings and `account: null`, which forbids per-account data.
  - Every feature receives the confirmed account. Per-account data must be stored under `accountDataKey(account, …)`.
  - The kill switch also stops account detection.
  - The popup shows the account of the Instagram tab it is opened over (asked from the content script), or the most recently seen account.
  - The dashboard lists accounts with their profile and offers **Forget**: the account's link and every `acct:<account>:` key are removed and its profile is kept. An account forgotten while a tab shows it is registered again without restarting features.
- Implementation: implemented (`src/instagram/account.ts`, `src/core/content-runtime.ts`, `src/core/accounts/`, `src/core/settings/store.ts`, popup, dashboard)
- Verification:
  - Fixture-tested: `tests/account-detect.test.ts`, `tests/content-runtime.test.ts` (PRD check 4 at fixture level), `tests/accounts-directory.test.ts`, `tests/settings-store.test.ts`
  - Browser smoke-tested (`npm run smoke`, 2026-12-07) in Chrome 156.0.8078.48 and Firefox 161.0.1 on two synthetic accounts:
    - the popup named the account, and the content script answered the popup's message;
    - the second account started with its own defaults, and the first kept its change after switching back;
    - re-linking an account from the popup changed the Instagram tab live.
  - Live Chrome: pending. Live Firefox: pending.
- Remaining manual checks (both browsers, two Instagram accounts):
  1. With account A signed in, open the popup on an Instagram tab and confirm it shows `@A`, "On this tab".
  2. Turn off "Show beside feed posts" for A. Switch to account B with Instagram's own account switcher and confirm the post buttons are present for B. Switch back and confirm they are gone for A.
  3. Confirm the navigation-bar markup matches `navBar()` in `tests/fixtures/instagram.ts`: a profile link `/<username>/` with an `img`, in the same container as `/explore/` and `/reels/` links, in the wide and narrow layouts.
  4. Open a story URL directly in a new tab and confirm the page keeps working; InstaHost falls back after 5 seconds.
- Known limitations: see [COMPATIBILITY.md](COMPATIBILITY.md#accounts-and-settings-profiles).

### adv.setting-profiles: Settings profiles linked to accounts

- Sources: RyukGram v1.4.0 "Setting profiles with colors, icons and links to accounts" (audit summary; the v1.4.0 release page was not re-read); PRD Advanced "Multiple settings profiles"; PRD Controls "profile selection" in the popup; PRD Privacy "Local privacy profiles"
- Feasibility: direct support for profiles and account links. Profile colors and icons are not implemented.
- Behavior:
  - A profile is a named set of settings. The `default` profile always exists, cannot be deleted and can be renamed.
  - The first account seen adopts `default`, so settings made before account detection are kept. Every later account gets its own profile (`acct-<username>`, named `@username`) starting from defaults.
  - The popup's **Settings profile** menu links the shown account to another profile.
  - The dashboard's **Editing settings for** menu chooses which profile the feature cards change.
  - **Profiles and accounts** in the dashboard creates, renames and deletes profiles and relinks accounts. Deleting a profile moves its accounts to `default`. Destructive actions ask for confirmation inline.
- Options: none yet. Colors and icons per profile are tracked here as not started.
- Implementation: implemented except colors and icons
- Verification: fixture-tested (`tests/accounts-directory.test.ts`, `tests/settings-store.test.ts`). Browser smoke-tested for the popup's profile menu in Chrome 156.0.8078.48 and Firefox 161.0.1. Dashboard profile management (create, rename, delete, forget) was rendered and screenshotted in Chrome only; it has no automated browser check yet. Live: pending.

### privacy.ghost-mode: Ghost mode (story views, read receipts, typing)

- Merges `stories.block-seen`, `dm.read-receipt-modes` (toggle mode) and `dm.no-typing`. They stay independently configurable as options.
- Sources, quoted from the pages read on 2026-12-07:
  - RyukGram v1.1.4: "Story seen receipt blocking (toggleable at runtime, no restart)"
  - RyukGram v1.1.5.1: "Read receipt modes (button / toggle)"
  - RyukGram README: "Turn off typing status, the vanish swipe, and view once limits"
  - SCInsta (audit v0): "no typing status", "hidden story seen receipts"
  - PRD Privacy: "Configurable read receipt controls where supported", "Typing and activity visibility controls", "Story visibility preferences"
- How Instagram Web sends these signals: not documented by Instagram. The identifiers come from three independent open-source projects, read on 2026-12-07. All are unverified by InstaHost on live Instagram.
  - https://github.com/Chocapikk/instagram-story-research (README). Story seen is `PolarisStoriesV3SeenMutation`. DM read is `useIGDMarkThreadAsReadMutation` and `useIGDMarkThreadAsReadValidationMutation`, the latter said to be sent from a SharedWorker. Typing is a realtime WebSocket frame on `gateway.instagram.com` and `edge-chat.instagram.com` with `is_typing`, `typing_activity` or `indicate_activity`.
  - https://greasyfork.org/en/scripts/472077-instagram-blind-stories/code: the older name `PolarisAPIReelSeenMutation`.
  - https://github.com/X2xuyu/Ghostory: the `PolarisStoriesV3SeenMutation` request, and answering the page with a synthetic 200.
  - Older REST path `/api/v1/stories/reel/seen` is listed as prior art in the first project.
- Feasibility:
  - Story views and typing: browser equivalent.
  - Read receipts: partial support. The validation request is reportedly sent from a SharedWorker, which a page script cannot reach in MV3.
- Behavior:
  - A page-world script installed at `document_start` wraps `fetch`, `XMLHttpRequest`, `navigator.sendBeacon` and `WebSocket.send`. It drops only requests and frames recognized from `src/instagram/signals.ts`, and answers a dropped request with a normal-looking 200.
  - Recognized signals that arrive before the account's settings are known wait for them, so nothing leaks while the page loads or the account changes. After 15 seconds without settings they are sent, so a broken InstaHost cannot break Instagram.
  - A WebSocket frame carrying message text is never treated as typing.
  - Turning ghost mode or an option off, pausing InstaHost, or unloading it lets every signal through again, live.
  - The popup's Quick actions has a Ghost mode switch. On an Instagram tab it shows how many story views, read receipts and typing signals were held back on that tab, or asks to reload a tab opened before InstaHost was installed or updated.
- Options (independently configurable):
  - `ghostMode.enabled`: master switch, off by default
  - `ghostMode.storySeen`: hide story views (requires the master switch, on by default)
  - `ghostMode.dmRead`: hide read receipts (requires the master switch, on by default)
  - `ghostMode.typing`: hide typing (requires the master switch, on by default)
- Not implemented yet, tracked in the inventory: manual mark-as-seen with an allow-list (`stories.manual-seen`, `dm.manual-seen`), keeping stories visually unseen (`stories.keep-unseen-visual`), hiding your online presence (`dm.active-status-dot`), anonymous live viewing (`live.anonymous`).
- Implementation: implemented (`src/features/ghost-mode/`, `src/entrypoints/ghost.content.ts`, `src/instagram/signals.ts`, popup quick switch and status)
- Verification:
  - Fixture-tested: `tests/ghost-shim.test.ts`, `tests/ghost-mode.test.ts`, `tests/feature-host.test.ts` (idle hook), `tests/search.test.ts`. The tests cover recognition, holding, dropping, the fail-open limit, every transport, error resilience, account changes, the kill switch and unloading. Three mutation checks are listed in TESTING.md.
  - Browser smoke-tested (`npm run smoke`, 2026-12-07) in Chrome 156.0.8078.48 and Firefox 161.0.1, observed at the network layer of the synthetic page:
    - with ghost mode off, the story view, read receipt and typing frame were sent;
    - after a keyboard switch in the popup, none reached the network, Instagram's page got 200s, and an unrelated GraphQL request still went out;
    - the tab reported 1 of each held back;
    - the kill switch and turning ghost mode off let them through again.
  - Live Chrome: pending. Live Firefox: pending. **The effect on what another account sees is unverified.**
- Remaining manual checks (both browsers; account A on this browser, account B on another device):
  1. With ghost mode on, A views B's story. B confirms A is not in the viewer list. Repeat with ghost mode off and confirm A appears, to prove the check itself works.
  2. B sends A a message. A opens the chat with ghost mode on. B confirms there is no "Seen". Note whether A's own inbox shows the chat as read.
  3. A types in the chat with ghost mode on. B confirms no typing indicator appears.
  4. In A's DevTools Network panel, confirm the requests named in `src/instagram/signals.ts` are the ones Instagram sends. Look for other requests that report the same activity, including from the SharedWorker (chrome://inspect/#workers or about:debugging). Update `signals.ts` and the fixtures together.
  5. Use Instagram normally for a few minutes with ghost mode on (feed, stories, messages, reels) and confirm nothing breaks and no errors repeat in the console.
- Known limitations: see [COMPATIBILITY.md](COMPATIBILITY.md#ghost-mode).

### theme.oled: OLED dark

- Sources, quoted from the release pages read on 2026-12-07:
  - RyukGram v1.2.2 (2026-04-24): "Theme settings — force dark mode, Full OLED, OLED chat theme, and keyboard theme picker"
  - RyukGram v1.3.0 (2026-05-26): "Theme picker (Off / Light / Dark / OLED) with a Force-theme toggle, replacing the separate Force-dark and Full-OLED switches"
  - RyukGram v1.3.0 fix: "OLED keyboard reverting to translucent on focus"
  - PRD Appearance "Light, dark and AMOLED themes"
  - Neither release page says which surfaces the OLED theme turns black. The browser behavior below is InstaHost's own design.
- Feasibility: partial support. Light and Dark are Instagram Web's own appearance setting. OLED is layered on top of Instagram's dark mode. Force theme, the OLED chat theme as a separate switch, and the keyboard theme are tracked separately below.
- Behavior:
  - While Instagram shows its dark appearance, the page and panel backgrounds become pure black. Menus and dialogs stay at `rgb(12, 12, 12)` so their edges stay visible.
  - The feature sets Instagram's own color variables with one stylesheet. A variable is changed only if the page defines it and its current value is already dark and opaque. A light or translucent value is never changed.
  - Switching Instagram between light and dark is followed live. Detection is a targeted observer on the class and style of `<html>` and `<body>` plus the system color-scheme query and navigation, with no polling.
  - Turning the feature off, pausing InstaHost or changing accounts restores Instagram's colors without a reload.
  - The dashboard preview shows dark grey next to OLED and follows the Full OLED option.
- Options (independently configurable):
  - `oledTheme.enabled`: master switch, off by default
  - `oledTheme.fullBlack`: "Full OLED", which makes menus and dialogs black too (requires the master switch)
  - `oledTheme.extensionPages`: pure black InstaHost popup and dashboard when the device uses dark mode (requires the master switch, on by default)
- Implementation: implemented (`src/features/oled-theme/`, `THEME_VARIABLES` in `src/instagram/selectors.ts`, `src/ui/theme.ts`, `src/ui/tokens.css`)
- Verification:
  - Fixture-tested: `tests/oled-theme.test.ts` (color parsing, planning, real cascade in happy-dom, live light/dark switching, cleanup, kill switch, page without known variables, extension-page theme), `tests/search.test.ts`
  - Browser smoke-tested (`npm run smoke`, 2026-12-07) in Chrome 156.0.8078.48 and Firefox 161.0.1 on a synthetic dark page with Instagram-like variables:
    - a keyboard toggle in the dashboard turned `--ig-secondary-background` from `18, 18, 18` to `0, 0, 0` and the body black, live;
    - elevated surfaces became `12, 12, 12`, and text and light surfaces were untouched;
    - pausing and turning the feature off restored the original colors.
  - Live Chrome: pending. Live Firefox: pending. The variable names come from the fixture model and have not been compared with live Instagram.
- Remaining manual checks (both browsers, signed in, Instagram set to dark with More → Switch appearance):
  1. In DevTools, on `<html>`, record which of the names in `THEME_VARIABLES` Instagram defines in dark mode and their formats. Update `src/instagram/selectors.ts` and `THEME_FIXTURE_CSS` together.
  2. Turn on OLED dark. Confirm the feed, sidebar, Messages list and conversation, search panel and profile page show black backgrounds, and that menus and the post dialog stay distinguishable.
  3. Switch Instagram to light mode without reloading and confirm InstaHost changes nothing. Switch back and confirm black returns.
  4. With the page's DevTools console open, confirm the warning `[InstaHost] oledTheme: warning (dark page without known color variables; …)` does not appear. It means none of the variable names matched.
- Known limitations: see [COMPATIBILITY.md](COMPATIBILITY.md#oled-dark).

## Inventory (first pass, not exhaustive)

Unless a row says otherwise, feasibility is **unassessed**, implementation is **not started** and verification is **none**.
Rows that merge behaviors from several releases list every source. Independently configurable options stay as separate rows.

### Links and sharing

| ID | Behavior | Source |
| --- | --- | --- |
| links.copy-clean-link | Copy clean link for posts and reels (assessed above) | v1.1.5.1, v1.2.0, v1.4.0, PRD |
| links.strip-tracking-native | Rewrite native "Copy link" output (assessed above) | v1.1.5.1, v1.4.0 |
| links.strip-tracking-opened | Strip tracking from opened links (assessed above) | v1.1.5.1, v1.4.5 |
| links.strip-menu | Choose tracking parameters to remove (assessed above) | v1.4.5 |
| links.domain-replace | Embed domain replacement with presets and custom domains (assessed above) | v1.1.5.1, v1.2.2, v1.4.0 |
| links.open-external | Open links externally (assessed above) | v1.1.5.1, v1.4.5, PRD |
| links.copy-story | Copy story links (assessed above) | v1.6.0, PRD |
| links.open-in-app | Safari extension that opens instagram.com links in the app, with banner and auto-open | v1.2.0, v1.4.5, v1.5.0 |
| links.clipboard-open | Open an Instagram link or username from the clipboard via Search | v1.2.2, v1.6.0 |
| links.tappable-text | Links, emails and phone numbers in captions, comments and bios become tappable with copy/share options | v1.4.5 |
| links.profile-copy-url | Tracking removal applied to the profile "Copy URL" action | v1.3.0 |
| links.audio-page | Reels audio page: copy link, download, share, save | v1.3.0 |
| links.private-long-links | Long links to a private account's post open the original post | v1.5.0 |

### Feed, Explore and search

| ID | Behavior | Source |
| --- | --- | --- |
| feed.hide-stories-tray | Hide the stories tray | v0 |
| feed.hide-feed | Hide the whole feed | v0 |
| feed.hide-suggested-posts | Remove suggested posts | v0 |
| feed.hide-suggested-reels | Remove suggested reels | v0 |
| feed.hide-threads-posts | Remove Threads posts and promotion | v0, PRD |
| feed.disable-autoplay | Turn off autoplay | v0 |
| feed.hide-counts | Hide like, comment and share counts | v1.2.0 |
| feed.refresh-controls | Feed refresh controls | v1.2.0 |
| feed.hide-repost-button | Hide the repost button | v1.1.5.1 |
| feed.hide-social-context | Hide the social-context overlay | v1.3.0 |
| feed.grid-layout | Grid feed with hold menu (like, follow, profile, expand, share, copy link) | v1.3.3, PRD |
| feed.reels-in-place | Play feed reels in place | v1.4.0 |
| feed.engagement-filters | Feed engagement filters | v1.4.5 |
| feed.hide-facebook-cards | Hide Facebook cards | v1.4.5 |
| explore.hide-grid | Hide the Explore grid | v0 |
| explore.stat-pills | Stat pills in Search and Explore | v1.3.3 |
| search.no-recent | Don't save recent searches | v0 |
| search.hide-trending | Hide trending searches | v0 |
| search.hide-suggestions | Hide search suggestions | v1.4.5, PRD |
| comments.copy-text | Copy comment text | v1.1.5.1 |
| comments.download-gif | Download GIF comments | v1.1.5.1 |
| comments.media-menu | Long-press on GIF/image comments: download, copy link, expand | v1.3.0 |
| comments.giphy-gifs | Custom GIFs in comments from a Giphy link | v1.3.0 |
| comments.hide-sponsored | Hide sponsored posts between comments | v1.5.1 |
| comments.hide-emoji-bar | Hide the emoji bar in comments | v1.6.0 |
| media.copy-caption | Copy post captions | v0 |

### Content filtering

| ID | Behavior | Source |
| --- | --- | --- |
| filter.ads | Hide ads and sponsored content, configurable per surface | v0, v1.3.0, v1.6.0, PRD |
| filter.ai-posts | Filter AI posts | v1.6.0 |
| filter.reels | Content filter for reels | v1.6.0, PRD |
| filter.stories | Content filter for stories | v1.6.0, PRD |
| filter.hidden-words | Hidden words | v1.6.0, PRD |
| filter.hidden-accounts | Hidden accounts | v1.6.0, PRD |
| filter.engagement-thresholds | Engagement thresholds | v1.6.0, PRD |
| filter.music-cards | Hide music cards | v1.6.0, PRD |
| filter.trending-cards | Hide trending cards | v1.6.0, PRD |
| filter.suggested-cards | Hide suggested cards | v1.6.0 |
| filter.surveys | Block surveys and survey cards | v1.3.3, v1.6.0, PRD |
| filter.suggested-accounts | Hide suggested accounts and users | v0, v1.3.2, PRD |
| filter.suggested-chats | Hide suggested chats | v0 |
| filter.meta-ai | Remove Meta AI, per surface, including the share sheet and Restyle | v0, v1.5.0, v1.5.1, v1.6.0, PRD |
| filter.made-with-edits | Hide "Made with Edits" pills | v1.3.0 |
| filter.threads-button | Hide the Threads button | v1.4.0 |
| filter.shop-button | Hide the Shop button | v1.5.0 |
| filter.plus-upsells | Hide Plus upsells | v1.5.0 |
| filter.lives | Hide lives | v1.5.1 |
| filter.testflight-popup | Hide the TestFlight popup | v1.3.0 |

### Reels

| ID | Behavior | Source |
| --- | --- | --- |
| reels.tap-controls | Custom tap controls | v0, PRD |
| reels.persistent-scrubber | Scrubber that stays visible | v0, PRD |
| reels.no-auto-unmute | No auto-unmute | v0 |
| reels.pause-play | Better pause/play with auto-unmute | v1.1.4 |
| reels.playback-sync | Playback toggle kept in sync while holding or zooming | v1.1.4 |
| reels.confirm-refresh | Confirmation before refresh | v0 |
| reels.tab-refresh | Reels-tab refresh behavior | v1.2.0 |
| reels.disappearing-mode | "Disappearing mode" (audit wording is ambiguous; check the v1.2.0 release page) | v1.2.0 |
| reels.hide-header | Hide the header | v0 |
| reels.hide-blend | Hide the Blend button | v0 |
| reels.disable-scrolling | Disable scrolling | v0 |
| reels.limit-count | Reel count limit | v0, v1.4.5, PRD |
| reels.limit-time | Reel limit by time | v1.4.5, PRD |
| reels.limit-weekday | Reel limits by weekday | v1.5.0, PRD |
| reels.limit-exemptions | Limits with exemptions and a strict countdown | v1.6.0, PRD |
| reels.usage-dashboard | Usage dashboard with strict mode | v1.4.5, PRD |
| reels.auto-scroll | Auto-scroll reels | v1.2.2, PRD |
| reels.auto-scroll-skip-sponsored | Auto-scroll skips sponsored reels | v1.4.5, PRD |
| reels.playback-menu | Reels playback menu and redesigned controls | v1.3.3, v1.4.5, PRD |
| reels.engagement-filters | Reel engagement filters | v1.3.3, PRD |
| reels.hold-controls-pip | Hold controls with picture-in-picture | v1.4.0, PRD |
| reels.remember-speed | Remembered playback speed | v1.4.5, PRD |
| reels.hide-friend-avatars | Hide friends' avatars on Reels | v1.3.0 |
| reels.swipe-left-profile | Swipe a reel left to open the profile | v1.3.0 |
| reels.carousel-bulk-download | Bulk download for photo-carousel reels | v1.3.0 |
| reels.unlock-password | Unlock password-locked reels | v1.1.5.1 |
| reels.author-date | Reel dates shown by the author | v1.6.0 |
| reels.series-download | Download every episode of a series | v1.6.0 |

### Downloads and media

| ID | Behavior | Source |
| --- | --- | --- |
| dl.posts | Download posts | v0, v1.1.4, PRD |
| dl.reels | Download reels | v0, v1.1.4, PRD |
| dl.stories | Download stories, including from the story overlay | v0, v1.1.4, PRD |
| dl.profile-picture | Save profile pictures, HD from the story tray | v0, v1.2.0, PRD |
| dl.highlight-covers | Download highlight covers | v1.1.5.1, PRD |
| dl.buttons | Download buttons on feed, reels and stories | v1.1.4 |
| dl.long-press | Download by long-press, with finger count and hold duration | v0, v1.1.4 |
| dl.destination | Save via share sheet or straight to the photo library | v1.1.4 |
| dl.hud | Non-blocking download progress pill | v1.1.4, PRD |
| dl.album | Optional named album | v1.1.5.1, v1.3.0 |
| dl.hd | HD downloads up to 1080p, full resolution, higher-quality CDN images | v1.2.0, v1.3.0, v1.4.0, PRD |
| dl.hd-encoding | Advanced HD encoding panel | v1.3.0 |
| dl.audio-only | Audio-only quality option | v1.2.2, PRD |
| dl.raw-photo | Raw photo quality option | v1.2.2 |
| dl.manager | Download manager with parallel queue (rebuilt in v1.3.3) | v1.3.0, v1.3.3, PRD |
| dl.progress | Live progress percentage | v1.3.0, PRD |
| dl.retry | Auto-retry | v1.3.0, PRD |
| dl.background | Background downloads | v1.3.0 |
| dl.duplicate-check | Duplicate checks before saving | v1.4.0, PRD |
| dl.filename-prefix | Optional filename prefix | v1.4.0, PRD |
| dl.music-picker-audio | Download audio from any music picker | v1.4.0 |
| dl.photo-with-music | Save photo posts with their music | v1.3.2 |
| dl.photo-story-no-music | Save photo stories without music | v1.3.3 |
| dl.save-all-profile | Save All from any profile | v1.5.0 |
| dl.save-all-tagged | Save All for tagged posts | v1.6.0 |
| dl.upgrade-hd | Upgrade saved items to HD | v1.5.0 |
| media.viewer-zoom | Media viewer with zoom | v1.2.0, PRD |
| media.player | Player with pinch zoom and PiP | v1.5.0, PRD |
| media.landscape-expanded | Landscape for expanded media | v1.5.1 |
| media.long-video-controls | Action button and playback panel for long videos | v1.5.1 |
| media.repost | Repost | v1.2.0 |
| media.skip-sensitive-covers | Skip sensitive-content covers | v1.3.0 |
| media.expanded-start-muted | Start expanded videos muted | v1.3.0 |
| media.always-mute | Always mute | v1.4.0 |

### Gallery

| ID | Behavior | Source |
| --- | --- | --- |
| gallery.local | On-device gallery | v1.3.0, PRD |
| gallery.open-from-dm-tab | Hold the DM tab to open the gallery | v1.3.0 |
| gallery.send | Send from the gallery or photo library | v1.3.0 |
| gallery.import | Import your own files | v1.3.3, PRD |
| gallery.pick-repost-edit | Pick, repost and edit gallery media inside Instagram | v1.4.5 |
| gallery.limits | Gallery media limits | v1.4.5 |
| gallery.flag-deleted | Flag saved items deleted on Instagram | v1.5.0 |
| gallery.multi-select | Multi-select in the picker | v1.5.0 |
| gallery.audio-categories | Audio categories | v1.5.0 |
| gallery.audio-download | Audio download | v1.6.0 |
| gallery.locked-folders | Passcode-locked folders | v1.6.0, PRD |
| gallery.live-text | Live Text in the viewer | v1.6.0 |
| gallery.speed-steps | Speed steps of 0.05× | v1.6.0 |
| gallery.free-crop | Free crop in the video editor | v1.6.0, PRD |

### Stories and notes

| ID | Behavior | Source |
| --- | --- | --- |
| stories.block-seen | Story seen-receipt blocking. Implemented as part of `privacy.ghost-mode` (assessed above) | v0, v1.1.4, PRD |
| stories.keep-unseen-visual | Keep stories visually unseen | v1.1.4 |
| stories.keep-seen-local | Keep stories marked seen locally | v1.2.2 |
| stories.manual-seen | Manual mark-as-seen with allow-list | v1.1.4 |
| stories.no-auto-advance | No story auto-advance | v1.1.4, PRD |
| stories.advance-after-seen | Move to the next story after marking seen or liking | v1.1.5.1 |
| stories.advance-after-reply | Auto-advance after a reply | v1.2.0 |
| stories.mute-toggle | Story mute toggle | v1.1.5.1 |
| stories.view-mentions | View story mentions and a mentions button | v1.2.0, v1.3.0 |
| stories.mention-hold-menu | Hold a mention to open profile or picture, or copy username, link, name or ID | v1.6.0 |
| stories.hide-suggested | Hide suggested stories | v1.2.0 |
| stories.hide-midcards | Hide story midcards | v1.3.0 |
| stories.poll-answers-early | See poll/slider/quiz answers early | v1.2.2 |
| stories.viewers-answers | See viewers' poll/quiz/slider answers | v1.6.0 |
| stories.legacy-quiz | Legacy Quiz sticker | v1.2.2 |
| stories.reveal-bypass | Bypass the Reveal sticker blur | v1.3.0 |
| stories.video-photo-sticker | Video in the photo sticker | v1.3.0 |
| stories.sticker-colors | Custom colors for music, lyric and other stickers | v1.3.0, v1.3.2 |
| stories.viewers-tools | Filter, sort, pin and search story viewers | v1.3.2, v1.3.3, PRD |
| stories.own-archive | Archive of every story you post, thumbnails-only mode | v1.3.3, v1.5.1, PRD |
| stories.refresh-tray-only | Refresh only the stories tray | v1.3.3 |
| stories.draggable-buttons | Draggable story buttons | v1.3.3, PRD |
| stories.stats | Story stats, views chart and audience list | v1.4.0, PRD |
| stories.playback | Story playback speed, seek and pause | v1.4.0, PRD |
| stories.pip | PiP in stories | v1.5.0 |
| stories.backgrounds | Solid or gradient story backgrounds | v1.4.5, PRD |
| stories.split-long-videos | Split long story videos | v1.5.1 |
| stories.hide-comments | Hide story comments | v1.6.0, PRD |
| stories.hold-jump-person | Hold previous/next to jump between people | v1.6.0, PRD |
| stories.meta-glasses-tools | Meta glasses editing tools | v1.6.0 |
| stories.swipe-down-close | Swipe down to close the viewer | v1.2.2 |
| live.anonymous | Watch lives anonymously | v1.2.2 |
| live.toggle-comments | Toggle live comments | v1.2.2 |
| notes.hide-tray | Hide the Notes tray | v0 |
| notes.themes | Note themes, including custom ones | v0, v1.3.0 |
| notes.copy | Copy notes and download their media | v1.2.0 |
| instants.disable-creation | Turn off Instant creation | v0 |
| instants.send-from-album | Send Instants from the album, including gallery videos | v1.3.0, v1.3.3 |
| instants.action-button | Instants action button | v1.3.0 |
| instants.allow-screenshots | Screenshots allowed on Instants | v1.3.0 |
| instants.auto-save | Auto-save every Instant you view | v1.3.2 |
| instants.download-video | Video Instant downloads | v1.3.3 |
| instants.keep-unseen | Keep Instants unseen | v1.4.5 |
| instants.exact-capture | Exact photo capture with video preview before sending | v1.6.0 |
| instants.exclude-manual-seen | Exclude people from manual seen | v1.6.0 |

### Messages

| ID | Behavior | Source |
| --- | --- | --- |
| dm.keep-deleted | Keep deleted messages, unsend log grouped by chat | v0, v1.3.0, v1.3.2 |
| dm.log-exclusions | Exclude chats from the log | v1.3.2 |
| dm.background-unsend | Catch unsends in the background | v1.3.2 |
| dm.keep-own-unsends | Keep messages you unsend yourself | v1.3.3 |
| dm.manual-seen | Mark messages seen manually | v0 |
| dm.mark-seen-local | Mark chats seen locally only | v1.3.3 |
| dm.read-receipt-modes | Read receipt modes. Toggle mode implemented as part of `privacy.ghost-mode` (partial support); button mode not started | v1.1.5.1, PRD |
| dm.auto-seen-triggers | Auto-seen while typing, on story like, on interaction, on reply or reaction | v1.1.5.1, v1.2.0 |
| dm.seen-button-menus | Long-press menus on DM and story seen buttons; hold the eye button to mark seen | v1.1.5.1, v1.4.0 |
| dm.hide-seen-buttons | Hide the seen buttons | v1.3.2 |
| dm.no-typing | No typing status. Implemented as part of `privacy.ghost-mode` (assessed above) | v0, PRD |
| dm.unlimited-replays | Unlimited replays of direct stories | v0 |
| dm.view-once-limits | Remove view-once limits | v0 |
| dm.no-screenshot-detection | No screenshot detection | v0 |
| dm.disappearing-media | Download and mark disappearing DM media, overlay controls | v1.1.5.1, v1.2.2 |
| dm.catch-disappearing-closed | Catch disappearing DM media while Instagram is closed | v1.4.0 |
| dm.keep-disappearing | Keep disappearing messages | v1.6.0 |
| dm.screenshot-disappearing | Screenshots on disappearing media | v1.6.0 |
| dm.auto-save-people | Auto-save from chosen people, view-once included | v1.6.0 |
| dm.voice-send | Send audio as a voice message with trimming; upload audio from the gallery | v1.1.5.1, v1.3.0 |
| dm.voice-download | Download DM voice notes with options | v1.1.5.1, v1.3.0, PRD |
| dm.unsent-indicator | Unsent-message indicator and pill | v1.1.5.1 |
| dm.full-last-active | Full last-active dates | v1.2.0 |
| dm.send-files | Send files (experimental) | v1.2.0 |
| dm.backgrounds | Per-chat backgrounds, bubble tint, video/GIF backgrounds, background editor | v1.3.0, v1.3.2, v1.3.3, v1.6.0, PRD |
| dm.silence-calls | Silence calls without declining | v1.3.0 |
| dm.hide-call-buttons | Hide call buttons | v1.2.0, PRD |
| dm.read-notification | Notify when someone reads your message | v1.3.2 |
| dm.blocked-composer-bypass | Bypass the blocked-composer banner | v1.3.2 |
| dm.favorite-gifs | Pinned favorite GIFs, copy GIF link | v1.3.2, v1.3.3, PRD |
| dm.activity-log | Activity log of reads and online status, activity status timing | v1.3.3, v1.6.0 |
| dm.active-status-dot | Toggle active status from the inbox dot; temporarily go offline | v1.3.3, v1.6.0 |
| dm.hide-reels-in-chats | Hide reels in chats | v1.4.0 |
| dm.bulk-unsend | Bulk unsend | v1.6.0 |
| dm.notifications-per-chat | Notification controls per chat | v1.6.0, PRD |
| dm.hide-story-rings | Hide story rings in the inbox | v1.6.0 |
| dm.hide-friends-map | Hide the friends map | v0 |
| dm.call-recording | Call recording and bulk actions | v1.3.3, v1.4.0 |
| share.pin-recipients | Pin recipients in the share sheet | v1.3.0, PRD |
| share.hide-send-to-group | Hide the "send to group" row, optional confirm | v1.3.0 |
| share.hide-hidden-chats | Hide hidden chats from the share sheet | v1.5.0 |
| msg.messages-only | Messages-only mode, switch without restart, reworked page | v1.2.0, v1.4.0, v1.5.0, PRD |
| msg.messages-only-schedules | Messages-only schedules | v1.5.0, PRD |
| msg.hide-tabbar | Hide the tab bar in Messages-only mode | v1.2.2 |

### Profiles, analyzer and watchlist

| ID | Behavior | Source |
| --- | --- | --- |
| profile.copy-info | Copy username, name, bio; "copy all info" with customizable sections | v1.1.5.1, v1.3.0, PRD |
| profile.follow-indicator | Follow indicator | v1.2.0 |
| profile.photo-zoom | Full-screen profile photo zoom | v1.2.0 |
| profile.all-pictures | Browse every profile picture an account has used | v1.4.5 |
| profile.full-counts | Full follower and post counts | v1.3.0, PRD |
| profile.grid-overlays | Views, likes and date overlays on grid cards | v1.3.0, PRD |
| profile.follower-lists | Filter, sort and search follower lists | v1.3.0, v1.3.2, PRD |
| profile.visit-history | Visited-profiles tracker, private history with notes | v1.3.0, v1.4.5, PRD |
| profile.follow-requests-log | On-device log of follow requests | v1.3.2, PRD |
| profile.bulk-approve | Bulk approval of follow requests | v1.5.0, PRD |
| profile.declined-warning | Warn when following someone who declined you before | v1.5.0 |
| profile.hide-highlights | Hide the highlights row | v1.3.2 |
| profile.clone | Profile cloning | v1.5.0 |
| profile.local-spoofs | Local-only fake stats, username, picture, post/view counts, bio, daily growth | v1.2.2, v1.4.0, v1.4.5, v1.5.0, v1.5.1, PRD |
| analyzer.scan | Follower/following scans with batch actions, background scans | v1.2.2, v1.3.2, PRD |
| analyzer.snapshots | Analyzer snapshots and rollback of a bad scan | v1.3.0, v1.6.0, PRD |
| analyzer.follow-actions | Follow/unfollow and batch unfollow in the Analyzer | v1.3.0 |
| analyzer.remove-nonfollowers | Bulk removal of non-followers | v1.3.2, PRD |
| analyzer.growth | Growth page | v1.6.0, PRD |
| watchlist.alerts | Watchlist alerts when a profile changes, including bio, pronouns, contact | v1.4.5, v1.5.0, PRD |
| watchlist.hd-save | HD saving in Watchlist | v1.5.0 |
| watchlist.notes | Watchlist notes with song and clip time | v1.6.0 |

### Navigation, appearance and interface

| ID | Behavior | Source |
| --- | --- | --- |
| nav.tab-order | Tab reordering, custom tab order, custom tabs | v0, v1.3.2, v1.5.0, PRD |
| nav.tab-swipe | Tab swipe behavior | v0 |
| nav.hide-tabs | Hide Feed, Explore, Reels, Create and Messages tabs | v0, v1.2.0, PRD |
| nav.launch-tab | Choose the launch tab | v1.2.0 |
| nav.home-shortcut | Home shortcut button | v1.3.0 |
| nav.hold-tab-shortcut | Hold a tab to open an extension screen | v1.4.0 |
| nav.block-camera-swipe | Block the right swipe that opens the camera | v1.4.0 |
| theme.oled | OLED dark with Full OLED (assessed above) | v1.2.2, v1.3.0, PRD |
| theme.light-dark | Light and Dark choices of the theme picker. Browser equivalent: Instagram Web's own Switch appearance setting; InstaHost adds nothing | v1.3.0, PRD |
| theme.force | Force the chosen theme regardless of Instagram's setting. Feasibility unassessed: needs a live check of how Instagram Web applies its dark mode | v1.2.2, v1.3.0 |
| theme.oled-chat | OLED chat theme as its own switch. Partly covered by `theme.oled` where Messages uses the same variables (unverified live); not separately configurable | v1.2.2 |
| theme.keyboard | Keyboard theme picker and OLED keyboard. Unavailable on Instagram Web: the device keyboard is not part of the page | v1.2.2, v1.3.0 |
| theme.colors | Theme colors for the app, tabs and profiles; tab bar color and opacity; keyboard color | v1.6.0, PRD |
| theme.settings-pages | Themes on Instagram's settings pages | v1.6.0 |
| theme.fonts | Import and download fonts, custom fonts for post and reel text, emoji fonts | v1.4.0, v1.4.5, v1.5.0, v1.6.0, PRD |
| theme.icons | Custom tab icons, custom button icons, action-button icon pickers | v1.3.0, v1.3.3, v1.6.0, PRD |
| theme.live-previews | Live previews for story and chat buttons | v1.6.0, PRD |
| ui.post-reel-buttons | Reorderable and hideable Post/Reel buttons | v1.4.0, PRD |
| ui.context-actions | Context-aware action buttons with per-context default tap action | v1.2.0 |
| ui.notification-pill | Universal notification pill replacing toasts | v1.3.0 |
| ui.in-app-banners | In-app banners | v1.3.3 |
| ui.overlay-editor | Resize-capable overlay editor | v1.5.0, PRD |
| ui.custom-date-format | Custom date formats | v1.2.0 |
| ui.disable-haptics | Turn off haptics | v1.2.0 |
| ui.app-icons | Teen app icons, older app icons | v0, v1.3.0 |
| ui.old-logo | Restore the old Instagram logo | v1.4.0 |
| ui.native-color-picker | Native color picker | v0 |
| ui.liquid-glass | Liquid glass buttons, tab bar modes, force off, iOS 26 tab bar, progressive blur | v0, v1.3.0, v1.3.2, v1.5.1 |
| ui.plus-menu | Instagram Plus menu | v1.3.3 |
| ui.os-notification-mirror | Mirror toasts to system notifications | v1.3.2 |
| notif.history | Searchable notification history | v1.4.5, PRD |
| notif.custom-sounds | Custom notification sounds | v1.4.5 |

### Confirmations

| ID | Behavior | Source |
| --- | --- | --- |
| confirm.like | Confirm likes | v0, PRD |
| confirm.reel-like | Confirm reel likes | v0 |
| confirm.follow | Confirm follows | v0, PRD |
| confirm.unfollow | Confirm unfollows (upstream known issue on Instagram 446+) | v1.2.0, PRD |
| confirm.repost | Confirm reposts | v0, PRD |
| confirm.call | Confirm calls | v0, PRD |
| confirm.voice-message | Confirm voice messages | v0, PRD |
| confirm.follow-request-accept | Confirm follow-request accepts | v0 |
| confirm.shh-mode | Confirm shh mode | v0 |
| confirm.comment | Confirm comments | v0, PRD |
| confirm.dm-theme | Confirm DM theme changes | v0 |
| confirm.sticker-tap | Confirm sticker taps | v0 |
| confirm.story-like | Confirm story likes | v1.2.2 |
| confirm.emoji-reaction | Confirm emoji reactions and reactions before sending | v1.2.2, v1.4.0, PRD |
| confirm.instants | Confirm Instants reactions, captures and switches | v1.3.0 |
| confirm.note-like | Confirm note likes | v1.3.0 |

### Privacy and security

| ID | Behavior | Source |
| --- | --- | --- |
| privacy.block-lists | Per-chat and per-story block lists, exclusion by username, per-account lists | v1.1.5.1, v1.2.2, v1.3.0, PRD |
| privacy.app-lock | App-wide passcode lock; locks on stories archive, notifications and follow requests | v1.3.0, v1.6.0, PRD |
| privacy.hidden-chats | Hidden chats and their management | v1.3.0, v1.3.3, PRD |
| privacy.switcher-shroud | Shroud over the app-switcher snapshot | v1.3.0 |
| privacy.hide-ui-capture | Hide the UI during screenshots or recording | v1.2.2 |
| privacy.encrypt-saved | On-device encryption of saved content with hidden filenames | v1.6.0, PRD |
| privacy.fake-location | Fake location app-wide with presets | v1.2.0 |
| privacy.id-masking | Device, vendor and machine ID masking | v1.3.2, v1.3.3, v1.4.0 |

### Advanced, settings and maintenance

| ID | Behavior | Source |
| --- | --- | --- |
| core.kill-switch | Global extension kill switch (assessed above) | PRD |
| adv.per-option-kill-switch | Kill switch for every option | v1.3.2, PRD |
| adv.settings-backup | Settings export and import, merging backups, password-protected backups | v1.1.5.1, v1.3.2, v1.3.3, PRD |
| adv.setting-profiles | Setting profiles with account links (assessed above); colors and icons not started | v1.4.0, PRD |
| core.account-isolation | Per-account configuration and account detection (assessed above) | PRD |
| adv.typo-search | Typo-tolerant settings search | v1.5.0, PRD |
| adv.api-pacing | API pacing settings, fewer requests with rate-limit backoff, slow-down status page | v1.4.5, v1.5.0, v1.6.0, PRD |
| adv.cache-clear | Cache clearing, auto-clear interval, clear on launch | v0, v1.2.2, v1.4.0, PRD |
| adv.storage-page | Unified storage page | v1.6.0, PRD |
| adv.logs | File logging, crash logging, logs from other accounts | v1.3.2, v1.4.5, v1.5.1, PRD |
| adv.experimental | Experimental features menu, feature flags with bulk toggling, sorting and presets | v1.2.2, v1.5.1, v1.6.0, PRD |
| adv.mobileconfig | Browser for Instagram's internal settings with names, notes and overrides | v1.4.0, v1.4.5, v1.5.1 |
| adv.files-browser | Browser for Instagram's own files | v1.6.0 |
| adv.notification-check | Notification delivery check | v1.6.0 |
| adv.account-limit-bypass | Account limit bypass | v1.6.0 |
| adv.shortcuts | Shortcuts automation and copyable Shortcuts links from settings switches | v1.5.0, v1.6.0 |
| adv.update-checker | Built-in update checker, About page, release notes popup | v1.2.2, v1.4.0, PRD |
| adv.localization | Translation layer, languages, language switcher with import/export | v1.2.0, v1.2.2, v1.3.0, v1.5.0 |
| adv.instagram-language | Change Instagram's language | v1.3.3 |

### Not product behaviors

| Item | Source | Reason |
| --- | --- | --- |
| Built-in sideload patch | v1.1.4 | iOS distribution mechanism |
| Dylib build mode for Feather | v1.1.4 | iOS build mechanism |
| Support for specific Instagram iOS builds (450–456) | v1.5.0, v1.5.1, v1.6.0 | App version compatibility, not a behavior |
