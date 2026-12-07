# InstaHost compatibility

Browser and Instagram Web limitations, and the supported alternatives.

## Browsers

| Browser | Target | Build output | Tested version | Notes |
| --- | --- | --- | --- | --- |
| Chrome (desktop) | Manifest V3, service worker background | `.output/chrome-mv3/`, `.output/instahost-0.1.0-chrome.zip` | 156.0.8078.48 (smoke test, synthetic page) | Installs unpacked. |
| Firefox (desktop) | Manifest V3, background scripts, Firefox 140 or later | `.output/firefox-mv3/`, `.output/instahost-0.1.0-firefox.zip` | 161.0.1 (smoke test, synthetic page) | Firefox release builds need a signed add-on for permanent installation. |

### Firefox: minimum version and Android

`strict_min_version` is `140.0` because the manifest declares `data_collection_permissions` (no data collected).
`web-ext lint` warns that Firefox for Android only supports that key from version 142. InstaHost targets desktop Firefox only, so the warning is accepted and Android is not supported.

### Firefox: host permission

In Firefox MV3 the user can withhold or revoke the `https://www.instagram.com/*` host permission (about:addons → InstaHost → Permissions).
Without it, the content script does not run and the popup cannot read any tab's address. The popup then says "Allow InstaHost to run on instagram.com to use this on the current tab." and shows an "Allow on instagram.com" button that calls `permissions.request`.
Because the address of every tab is hidden in that state, the message appears on non-Instagram tabs too.

### Firefox: settings after a restart

Settings persistence across a browser restart is verified in Chrome only.
In Firefox the smoke test installs InstaHost as a temporary add-on, which Firefox removes, along with its storage, at shutdown. Verifying persistence needs a signed build (see TESTING.md).

## Instagram Web

### Account isolation (all features)

InstaHost does not detect the signed-in Instagram account yet. All accounts in a browser profile share the `default` settings profile.
Per-account settings and the cleanup on account change are planned (see PROGRESS.md). Copy clean link stores no history, so no per-account data exists today.
The dashboard states this under "About and privacy".

### links-copy-clean-link

Copy clean link for posts and reels: **browser equivalent**.

- **Native share sheet is unchanged.** RyukGram rewrites the link copied by Instagram's own "Copy link". InstaHost adds a separate "Copy clean link" button and a popup quick action.
  - Instagram's native "Copy link" still includes tracking parameters.
  - Whether it can be rewritten is tracked as `links.strip-tracking-native`.
  - The dashboard shows this limitation beside the feature.
- **Placement relies on English accessible labels.** The button is placed after the Share icon in the action row. The row is found through the Like and Share icons' accessible labels (`Like`, `Unlike`, `Share`, `Share Post`), which Instagram localizes.
  - With another interface language, feed posts and post pages get the button, with a visible "Copy clean link" label, in a small bar at the end of the post instead.
  - Reels-viewer items, which have no other stable anchor, get no button.
  - Add localized labels to `src/instagram/selectors.ts` to extend placement.
- **Reels viewer only on Reels routes.** Reels-viewer items are recognized only on `/reels/…` and `/reel/…`. Elsewhere, for example in Messages, where the composer heart is also labelled "Like", no reel buttons are added.
- **Reels viewer link source.** Reels-viewer items may not contain a link to themselves. In that case the button copies the page URL, but only when the reel is the one centered in the viewport, which is the one Instagram reflects in the URL. Otherwise it reports "Couldn't find this post's link" instead of copying a wrong link.
- **Carousel position is not kept.** All query parameters are removed, including `img_index`, so the link opens the first carousel item.
- **Stories are not covered.** Story links are tracked as `links.copy-story`.
- **Clipboard.**
  - Writing uses the async Clipboard API inside the click. If Instagram's permissions policy or the browser refuses it, a temporary text area with `execCommand('copy')` is used.
  - If both fail, the button shows an error state and announces "Couldn't copy the link".
  - The copied text is never logged.
  - Both browsers wrote the clean link to the clipboard in the smoke test.
- **Live verification is pending** in both browsers. The fixture markup is modeled on Instagram Web's structure and has not yet been compared with live markup.
