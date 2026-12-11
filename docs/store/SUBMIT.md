# Submitting InstaHost to the Chrome Web Store and addons.mozilla.org

Everything a script can do is done (see "Ready" below). The remaining steps need the owner: a developer account in each store, a payment for Chrome, and the live checks that only a signed-in browser can run. Form answers are in [listing.md](listing.md).

## Ready (2026-12-11, commit after `35277e4`)

| Item | Where | State |
| --- | --- | --- |
| Chrome package | `.output/instahost-0.1.0-chrome.zip` | built by `npm run package`; installs and passes the smoke test from the unpacked zip |
| Firefox package | `.output/instahost-0.1.0-firefox.zip` | built; `npm run lint:firefox` 0 errors, 1 known warning (Firefox for Android, not a target) |
| Firefox source archive | `.output/instahost-0.1.0-sources.zip` | rebuilt in an empty folder with `npm ci && npm run build:firefox`: all 31 files byte-identical to the package |
| Screenshots, 1280×800 | `docs/store/screenshots/1-…6-*.png` | regenerated from the current build with `npm run screenshots` (synthetic pages, no real account) |
| Chrome promo tiles | `docs/store/screenshots/promo-small-440x280.png` (required), `promo-marquee-1400x560.png` (optional) | made by the same script |
| Icon | `public/icon/128.png` (store icon), 16–96 in the package | |
| Privacy policy | https://github.com/yoshik08/InstaHost-Extension/blob/main/PRIVACY.md | public repository |
| Store text, permission justifications, data-use answers | [listing.md](listing.md) | |
| AMO metadata and reviewer notes | [amo-metadata.json](amo-metadata.json) | used by `npm run sign:firefox` |

## Gate: do these before submitting (CLAUDE.md, PRD.md "Core release acceptance checks")

PRD.md treats a failed or missing core check in either browser as a release blocker. As of 2026-12-11, after the live Firefox round (TESTING.md, "Live, Firefox, 2026-12-11"):

- **Done live in both browsers:** PRD 3, 5, 6 and 7. In Firefox also PRD 1, the effect half of PRD 2, focus rings and the narrow dashboard.
- **Firefox, restart persistence (PRD 2):** needs a signed build. Either submit an unlisted build first (`npm run sign:firefox -- --unlisted`; the public listing then starts at 0.1.1), or check it with the listed build once AMO approves it.
- **Chrome, PRD 1 and 2 live:** install the Chrome zip in a clean profile, change a setting by keyboard, restart Chrome.
- **PRD 4 (account switch):** needs a second Instagram account, in both browsers.
- **PRD 8 (extended browsing):** a live comparison with and without InstaHost, in both browsers.
- **Re-check in Chrome:** the post-page buttons and the welcome scroll fix from the Firefox round, and the chat bar fix (`35277e4`: restart Chrome straight into a chat; no buttons above the loading skeleton).

If you submit before these pass, keep the store description honest: TESTING.md is the record of what was verified, and listing.md's description names features that are fixture-tested but not all live-verified.

## Decide first: the name

Meta's brand guidelines ask third parties not to use "Insta" or "Gram" in product names, and both stores act on trademark complaints. The name "InstaHost" may draw a takedown or a rejection. Describing the extension as working *with* Instagram ("for Instagram Web") in the text is normal; the risk is the name itself. Renaming later costs the listing's installs and reviews, so decide before the first submission. Renaming touches `wxt.config.ts` (`name`), the zip name, PRIVACY.md, README.md, listing.md, the promo tiles and the in-product strings.

## Chrome Web Store

1. Register at https://chrome.google.com/webstore/devconsole (one-time US$5 fee, account verification, and a verified contact email).
2. **New item** → upload `.output/instahost-0.1.0-chrome.zip`.
3. **Store listing:** description, category, language (English), icon (`public/icon/128.png`), screenshots 1–6, small promo tile; homepage and support URLs from listing.md.
4. **Privacy practices:** single purpose, one justification per permission and host, "No" to remote code, data usage "none collected", the three certifications, the privacy policy URL. All in listing.md.
5. **Distribution:** public, all regions (or limit them).
6. **Submit for review.** Reviews with broad host access and a `downloads` permission usually take a few days. A rejection email names the policy; answer it in the dashboard.

## addons.mozilla.org

1. Sign in at https://addons.mozilla.org/developers/ with a Firefox account and accept the distribution agreement.
2. Either:
   - **Scripted:** Developer Hub → *Manage API Keys* → generate keys, then in this repository:
     ```
     npm run package
     set WEB_EXT_API_KEY=user:…      (PowerShell: $env:WEB_EXT_API_KEY="user:…")
     set WEB_EXT_API_SECRET=…
     npm run sign:firefox
     ```
     This uploads the package, the source archive and `amo-metadata.json` (summary, category, license, reviewer notes) to the listed channel. Then finish the listing in the Developer Hub: description from listing.md, screenshots, privacy policy.
   - **By hand:** *Submit a New Add-on* → *On this site* → upload `.output/instahost-0.1.0-firefox.zip` → "Yes" to source code, upload `.output/instahost-0.1.0-sources.zip` → paste the reviewer notes from `amo-metadata.json` → fill the listing from listing.md.
3. Compatibility: Firefox (desktop) only. Leave Firefox for Android unchecked: it is not a target, and the lint warning is about Android.
4. Data collection: the manifest declares `none`; AMO shows it on the listing.

## After approval

- README.md: replace "InstaHost is not in the extension stores yet" with the two store links; keep the build-from-source steps.
- CHANGELOG.md: date the 0.1.0 release.
- TESTING.md: record the store-installed build in each browser (PRD check 1 from the store, not only from the zip).
- For each later release: bump `version` in package.json, `npm run check`, `npm run lint:firefox`, `npm run smoke`, `npm run ui-audit`, `npm run screenshots` if the UI changed, then upload the new Chrome zip and run `npm run sign:firefox`.
