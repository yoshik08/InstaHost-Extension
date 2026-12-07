# InstaHost

InstaHost is an open source browser extension that customizes Instagram Web in your existing signed-in session.
It has no account, backend, subscription, analytics, ads or remote code. It never asks for your Instagram password or reads your cookies.
Settings stay in your browser profile.

Status: early development (0.1.0). Every feature below works in Chrome and Firefox on test pages but has not yet been verified on live instagram.com. See [TESTING.md](TESTING.md).

## Features

| Feature | What it does |
| --- | --- |
| Global pause switch | Turns InstaHost off everywhere at once. Every InstaHost control disappears from open Instagram tabs immediately, and the toolbar icon shows `OFF`. |
| Settings per Instagram account | Each Instagram account you use in this browser gets its own settings profile, so a change made for one account does not affect another. Several accounts can share a profile. InstaHost reads the signed-in username from Instagram's navigation bar, never from your cookies. |
| Ghost mode | Off by default. Stops this browser from telling others that you viewed their story, read their messages or are typing; each can be turned off separately. The popup shows what was held back on the current tab. **Not yet verified on live Instagram**: check with a second account before relying on it, and see [COMPATIBILITY.md](COMPATIBILITY.md#ghost-mode) for what it cannot hide. Reload Instagram tabs that were open before you installed or updated InstaHost. |
| Copy clean link | Adds a link button after the Share icon of posts and reels. It copies `https://www.instagram.com/p/<code>/` or `/reel/<code>/` with tracking such as `igsh` and `utm_source` removed. Also available from the popup for the current tab. |
| OLED dark | Off by default. Turns Instagram's dark mode true black, with an option to make menus and dialogs black too, and an option (on by default) to show InstaHost's own popup and dashboard in black. Turn on Instagram's dark mode first (More → Switch appearance). |

The full feature inventory and the status of each feature are in [FEATURES.md](FEATURES.md). Known limitations are in [COMPATIBILITY.md](COMPATIBILITY.md).

## Build

Requirements: Node.js 22.12 or later on the 22 line, 24, or 26 and later (as required by WXT and Vitest), and npm.

```sh
npm ci
npm run package
```

`npm run package` builds both browsers and writes:

| Browser | Unpacked build | Package |
| --- | --- | --- |
| Chrome | `.output/chrome-mv3/` | `.output/instahost-0.1.0-chrome.zip` |
| Firefox (Manifest V3) | `.output/firefox-mv3/` | `.output/instahost-0.1.0-firefox.zip` |
| Firefox add-on review sources | | `.output/instahost-0.1.0-sources.zip` |

To build without zipping, run `npm run build`. For one browser, run `npm run build:chrome` or `npm run build:firefox`. The Firefox scripts always pass `--mv3`.

## Install in Chrome

1. Run `npm run package`, or extract `instahost-0.1.0-chrome.zip` into a folder.
2. Open `chrome://extensions`.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and select the `.output/chrome-mv3` folder, or the folder you extracted the zip into.
5. Pin InstaHost from the puzzle-piece menu so its icon stays in the toolbar.

To update, rebuild and click the reload icon on the InstaHost card in `chrome://extensions`.

## Install in Firefox (desktop, version 140 or later)

**For testing (any Firefox, removed when Firefox closes):**

1. Run `npm run package`.
2. Open `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on…** and select `.output/firefox-mv3/manifest.json`, or `.output/instahost-0.1.0-firefox.zip`.

**To keep it installed:**

Firefox release builds only install signed add-ons permanently. Either:

- sign `instahost-0.1.0-firefox.zip` through addons.mozilla.org (an "unlisted" submission keeps it private), upload `instahost-0.1.0-sources.zip` when asked for sources, and open the signed `.xpi` in Firefox; or
- in Firefox Developer Edition or Nightly, set `xpinstall.signatures.required` to `false` in `about:config`, then use about:addons → gear menu → **Install Add-on From File…** and choose the zip.

**After installing:** open about:addons → InstaHost → **Permissions** and make sure access to `www.instagram.com` is allowed. Firefox lets you withhold it, and InstaHost cannot work on Instagram without it. The popup offers an **Allow on instagram.com** button when it is missing.

## Use

- **On instagram.com**:
  - A link button appears after the Share icon of each post, and in the action column of reels in the Reels tab.
  - Click it, or focus it with Tab and press Enter, to copy the clean link. The icon briefly turns into a check mark.
  - Screen readers hear "Clean link copied".
- **Toolbar popup**:
  - **Run InstaHost on Instagram** pauses or resumes everything.
  - **Instagram account** shows the account of the Instagram tab you are on, or the account seen most recently. **Settings profile** chooses which profile that account uses.
  - **Copy clean link** copies the current tab's post or reel link, and shows the link first.
  - **Ghost mode** turns ghost mode on or off for the shown account's profile. On an Instagram tab it shows how many story views, read receipts and typing signals were held back there.
  - **Find a setting** searches all settings and tolerates typos.
  - **Open dashboard** opens the settings dashboard.
- **Dashboard** (also via the extension's Options):
  - Press `/` to search, and Escape to clear.
  - Each feature shows what it does, how well it is supported in each browser, and its options. Options that depend on another setting say so.
  - Under Copy clean link, **Try a link** shows the clean version of any link you paste. Under OLED dark, a preview shows the difference and follows its options.
  - **Editing settings for** at the top chooses which settings profile the switches change.
  - **Profiles and accounts** lists the Instagram accounts InstaHost has seen and the profile each uses. It also creates, renames and deletes profiles. **Forget** removes an account and anything InstaHost kept for it.

## Develop

| Task | Command |
| --- | --- |
| Run in a development browser with live reload | `npm run dev` (Chrome) or `npm run dev:firefox` |
| Type check | `npm run typecheck` |
| Tests | `npm test` (use this rather than `npx vitest`; see TESTING.md) |
| Lint the Firefox build | `npm run lint:firefox` |
| Smoke test the packages in the installed Chrome and Firefox | `npm run smoke` |
| Type check, test and package | `npm run check` |

Read [ARCHITECTURE.md](ARCHITECTURE.md) before adding a feature. [PROGRESS.md](PROGRESS.md) names the next task.

## Privacy

- Permissions: `storage`, plus access to `https://www.instagram.com/*` only.
- No network requests are made by InstaHost. Ghost mode only holds back some of the requests Instagram's own page makes; it never sends any.
- No telemetry.
- Stored in this browser profile only: your settings, settings profiles, and the usernames of the Instagram accounts you used here, with when each was last seen. Nothing else is kept today.
- Per-account settings only separate InstaHost's own settings. They do not change what other people can see on Instagram.
- The Firefox manifest declares that no data is collected.
