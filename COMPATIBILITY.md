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

### Accounts and settings profiles

Account detection and per-account settings: **direct support**, verified on synthetic pages only.

- **How the account is found.**
  - InstaHost reads the username from the profile link in Instagram's navigation bar: the desktop sidebar, or the bottom bar of a narrow window. It never reads cookies, tokens or network responses.
  - The bar is recognized by its Explore (`/explore/`) and Reels (`/reels/`) links, which are not localized, so detection works in every interface language.
  - If the bar links to more than one profile, or what looks like a bar contains page content, InstaHost treats the account as unknown rather than guessing.
- **Pages without a navigation bar.**
  - The login page and the full-screen story viewer opened directly from a link have no bar.
  - InstaHost waits 5 seconds, then uses the settings of the most recently seen account.
  - In that state features are told no account is confirmed and must not store per-account data.
  - Once the bar appears, features restart for the confirmed account.
- **Detection is sticky within a page.** Once a page has shown an account, losing the bar (for example when opening a story) keeps that account. Only a different username changes it.
- **Usernames are the key.**
  - Renaming your Instagram account makes InstaHost see a new account with its own default profile.
  - To keep your settings, link the new username to the old profile in the dashboard (**Profiles and accounts**), then **Forget** the old username.
- **What isolation means.**
  - Isolation separates InstaHost's settings and stored data between accounts in this browser profile. It does not change what other people can see on Instagram.
  - Usernames are stored locally in `storage.local`, so the popup and dashboard can show them. They are never logged in diagnostics.
- **Popup on a tab opened before installation.** The popup asks the Instagram tab's content script which account it shows. A tab opened before InstaHost was installed or updated has no content script, so the popup shows the most recently seen account until the tab is reloaded.
- **Live verification is pending** in both browsers. The navigation-bar fixture (`navBar()` in `tests/fixtures/instagram.ts`) has not been compared with live markup.

### Ghost mode

Ghost mode: **browser equivalent** for story views and typing, **partial support** for read receipts. **Unverified on live Instagram**, including whether other accounts see any difference.

- **How it works on the web.**
  - RyukGram hooks the iOS app. InstaHost cannot, so it stops the signals Instagram's web page sends, using a script in the page's own world. That script wraps `fetch`, `XMLHttpRequest`, `sendBeacon` and `WebSocket.send`.
  - Only the requests and frames named in `src/instagram/signals.ts` are affected. Those names come from open-source projects (see FEATURES.md) and Instagram can rename them at any time. A renamed signal is simply sent again. Ghost mode cannot detect that on its own, which is why the popup shows what was actually held back.
- **Read receipts are only partly covered.** One source reports that Instagram Web also confirms reads from a SharedWorker, a background script shared by Instagram tabs. Page scripts cannot reach it, and Manifest V3 offers no cross-browser way to filter its requests by name. Blocking the page's own read request may also leave chats looking unread in your own inbox.
- **Typing.** Typing frames are recognized by their field names. A frame carrying message text is never dropped, so a message that mentions those words is still sent.
- **Tabs opened before installing or updating InstaHost.** The page script is added only when a page loads. Such tabs keep sending every signal until reloaded, and the popup says so on them.
- **While the page loads.** Recognized signals wait until InstaHost knows the account's settings, normally a fraction of a second. On a page without Instagram's navigation bar, such as a story opened from a link, they can wait up to the 5-second account fallback. If no settings arrive within 15 seconds, they are sent, so a broken InstaHost cannot break Instagram.
- **What it does not hide.** Your active status, live viewing, likes, replies and reactions are separate signals, not covered yet. Instagram may also infer activity in other ways, for example from media requests or its own server-side records. Ghost mode changes what this browser sends; it is not a guarantee of what others can see.
- **Not offered:** RyukGram's button modes and manual mark-as-seen with an allow-list (`stories.manual-seen`, `dm.manual-seen`) are not implemented yet.

### OLED dark

OLED dark (RyukGram's theme picker): **partial support**.

- **Requires Instagram's own dark mode.**
  - InstaHost darkens Instagram's dark appearance further. It changes nothing while Instagram is light.
  - Turn on dark mode in Instagram with More → Switch appearance.
  - RyukGram's Light and Dark choices correspond to that Instagram setting.
- **No force option.**
  - RyukGram can force a theme regardless of Instagram's setting. InstaHost cannot yet: forcing would mean imitating Instagram's own dark-mode switch, which has not been examined on live Instagram. This is tracked as `theme.force`.
- **No keyboard theme.** The on-screen keyboard belongs to the device, not to the web page (`theme.keyboard`).
- **No separate chat switch.** Messages turn black only where they use the same color variables as the rest of Instagram. This is unverified live (`theme.oled-chat`).
- **Color variables are unverified.**
  - The variable names in `THEME_VARIABLES` (`src/instagram/selectors.ts`) come from a model of Instagram Web's stylesheet, not from live Instagram.
  - InstaHost changes only variables the page defines and whose value is already dark and opaque. A wrong guess therefore leaves a surface unchanged rather than breaking it.
  - If none match on a dark page, only the page background turns black, and the console shows one InstaHost warning.
- **Media is unaffected.** Photos, videos and profile pictures are never recolored.
- **InstaHost's own pages.** With "Use it in InstaHost too", the popup and dashboard turn pure black only when the device uses dark mode, regardless of Instagram's setting. They follow the profile they show: the popup follows the shown account's profile, and the dashboard follows the profile being edited.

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
