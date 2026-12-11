# Store listing material (1.0.0)

Text to paste into the Chrome Web Store and addons.mozilla.org forms. Keep it in step with README.md, PRIVACY.md and what TESTING.md shows as verified. Before submitting, re-read "Before you submit" at the end.

## Name

InstaHost

## Short description (Chrome, at most 132 characters; also the manifest description)

Customize Instagram Web in your own session. Open source, local only, no account or backend.

## Summary (Firefox, at most 250 characters)

Customize Instagram Web in your own browser: a cleaner feed, ghost mode for story views and read receipts, downloads to a local Gallery, video controls and focus tools. Open source, local only, no account, analytics or backend.

## Description (both stores)

InstaHost changes how Instagram Web looks and behaves in your own browser. Everything runs on your computer: there is no InstaHost account, server, subscription or analytics, and it never asks for your Instagram password.

What you can do:
- A cleaner feed. Hide sponsored and suggested posts and reels, suggested accounts and Meta AI prompts. Fold posts that mention words or come from accounts you choose.
- Ghost mode. Stop this browser from sending story views, read receipts and typing signals, and choose who still sees them. Mark a story or chat as seen when you decide to.
- Downloads and a local Gallery. Save photos, videos, carousels, stories and reel audio you can already see, to your downloads folder or to a Gallery kept in your browser, with collections, search and passcode-protected folders.
- Video controls. Speed, a seek bar, picture in picture, keyboard shortcuts and the song credit on reels.
- Focus tools. Reel time limits, Messages-only mode, an Explore and Home feed you can hide, fewer counts.
- Profiles and messages. Exact counts, follower analysis of your own account, a watchlist, private notes, message templates, hidden chats and chat backgrounds.
- Your look. True-black OLED dark, an accent color, another font, exact dates.

Every feature has its own switch, explained in plain language, and one pause switch turns everything off at once. Each Instagram account you use gets its own settings.

Honest limits: InstaHost only changes what this browser shows and sends. Hiding something is not a privacy guarantee for your account, and Ghost mode cannot control what Instagram records in other ways. InstaHost does not replay view-once media or keep messages others unsend.

InstaHost is not affiliated with, endorsed by or connected to Instagram or Meta.

Open source under the MIT license: https://github.com/yoshik08/InstaHost-Extension

## Category

- Chrome: Social & Communication
- Firefox: Social & Communication

## Single purpose (Chrome)

Customize the Instagram website in the user's own browser session: filter and simplify what it shows, hold back activity signals, add controls for media, and save permitted media locally.

## Permission justifications (Chrome)

| Permission | Justification |
| --- | --- |
| `storage` | Saves the user's settings, per-account history they turn on, and the local Gallery index in the browser. |
| `downloads` | Saves the photo, video or audio the user chooses with the Download button to their downloads folder, with progress and retry. |
| Host `https://www.instagram.com/*` | Runs InstaHost's features on Instagram's website and reads the media a user chooses to download, with their own session. |
| Hosts `https://*.cdninstagram.com/*`, `https://*.fbcdn.net/*` | Fetches the media file the user chose to save to their local Gallery from Instagram's media servers. |

Remote code: **No.** All code is in the package.

## Data usage (Chrome form; Firefox: data collection "none")

- Collected or transmitted: **none**. InstaHost does not collect personally identifiable information, health, financial, authentication, personal communications, location, web history, user activity or website content for anyone. Data the user chooses to keep (settings, history, Gallery) stays in their browser.
- Certifications: not sold to third parties; not used or transferred for purposes unrelated to the single purpose; not used for creditworthiness or lending.

## Privacy policy

Link to PRIVACY.md in the repository, for example https://github.com/yoshik08/InstaHost-Extension/blob/main/PRIVACY.md

## Screenshots

`docs/store/screenshots/` (1280×800 PNG, made from synthetic pages by `npm run screenshots` after `npm run build`; no real account or person appears). Upload `1-` to `6-` in order.

Chrome promo tiles, from the same script: `promo-small-440x280.png` (required) and `promo-marquee-1400x560.png` (optional).

## URLs

- Homepage: https://github.com/yoshik08/InstaHost-Extension
- Support: https://github.com/yoshik08/InstaHost-Extension/issues

## Firefox reviewer notes

- Source: `instahost-1.0.0-sources.zip`, built with Node.js 26.13.0 and npm 11.20.0 on Windows 11: `npm ci`, then `npm run build:firefox`. The output is `.output/firefox-mv3/`. WXT 0.21 bundles the TypeScript with Vite; there is no minification beyond Vite's defaults and no remote code.
- `content_scripts` with `world: "MAIN"` (ghost mode) wraps fetch, XMLHttpRequest, sendBeacon and WebSocket.send on www.instagram.com, to hold back the story-seen, read-receipt and typing signals listed in `src/instagram/signals.ts`. It forwards everything else unchanged.

## Before you submit

Step-by-step for both stores, what is ready and what still gates a release: [SUBMIT.md](SUBMIT.md).

- TESTING.md must show the live checks for every feature named in the description, or the description must drop the feature or mark it as not yet verified. As of 2026-12-11, Chrome has live passes for PRD checks 3, 5, 6 and 7 and several features; Firefox has none (SUBMIT.md, "Gate").
- Run `npm run typecheck`, `npm test`, `npm run package`, `npm run lint:firefox`, `npm run smoke`, `npm run ui-audit` on the commit you submit.
