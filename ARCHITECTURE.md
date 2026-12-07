# InstaHost architecture

Major engineering decisions and their rationale. Update this file when a decision changes.

## Toolchain

| Decision | Rationale |
| --- | --- |
| TypeScript with strict mode | CLAUDE.md prefers TypeScript. Strict types catch selector and settings mistakes at build time. |
| WXT 0.21 as the build framework | It produces separate Manifest V3 packages for Chrome and Firefox from one source tree (`wxt build -b firefox --mv3`). It has typed storage with migrations (`wxt/utils/storage`) and a Vitest plugin with a fake `browser` API. |
| Vitest 5 with happy-dom | Fast DOM tests for content-script behavior against synthetic Instagram fixtures, sharing WXT's Vite configuration. |
| No React and no IndexedDB yet | The popup and dashboard are small and render from the feature catalog with plain DOM code. Neither existing code nor current requirements justify a UI framework. IndexedDB is deferred until a feature stores media or history (downloads, gallery, archives). Settings fit in `storage.local`. |
| Manifest V3 for both browsers | CLAUDE.md requirement. Firefox is built with `--mv3` explicitly. |

## Source layout

```
src/
  entrypoints/          WXT entrypoints: background, instagram.content (isolated world), ghost.content (page world), popup, options (dashboard)
  core/                 Runtime: scope, feature host, content runtime, settings, accounts, messages, search, diagnostics
    accounts/           Profiles and account links (pure rules) and the text the popup and dashboard show
  instagram/            Everything that knows about Instagram's DOM and URLs
    selectors.ts        The only place Instagram selectors and accessible labels live
    urls.ts             Pure permalink parsing and canonicalization
    dom-watcher.ts      One shared, batched MutationObserver
    navigation.ts       Client-side navigation detection without polling
    media.ts            Shared media-unit discovery and permalink resolution
    account.ts          Signed-in account detection from the navigation bar
    signals.ts          The only place Instagram's activity-signal request names and frame markers live (ghost mode)
  features/
    catalog.ts          Feature metadata and settings definitions (no DOM code; imported by popup/dashboard)
    runtime.ts          Feature modules for the content script
    <feature>/          One folder per feature
  ui/                   Shared design tokens, icons, the injected-control stylesheet and the extension-page theme
tests/                  Vitest suites and synthetic fixtures
public/icon/            Generated PNG icons (scripts/generate-icons.mjs)
```

## Feature contract

Every feature has two halves.

1. **Catalog entry** (`src/features/catalog.ts`): id, name, category, plain-language summary, master setting id, option settings with `requires` dependencies, search keywords, and a support summary per browser. The popup, dashboard and content script all read the same catalog.
2. **Runtime module** (`src/features/runtime.ts`): `id`, optional `detect()` capability check that returns a reason when unsupported, `start(ctx)`, optional `styles`, and optional `idle(env)`. The host calls `idle` whenever it applies state and the feature does not run (off, paused, unsupported, failed) and when InstaHost unloads. It does not call it when features stop for an account change. `idle` resets page-level state that outlives the feature's scope, such as ghost mode's page-world settings.

`start(ctx)` receives a `FeatureContext` with:

- `scope`: a `Scope` that owns every listener, observer subscription, timer and injected node the feature creates. Stopping a feature disposes its scope, so cleanup cannot be forgotten.
- `values`: the resolved settings snapshot
- `account`: the confirmed Instagram account (lower-case username), or `null` when the page has not shown one. Per-account data goes under `accountDataKey(account, name)` and is never written while this is `null`.
- `dom`: the shared DOM watcher
- `nav`: the navigation watcher
- `doc`, `win`, `log`

## Feature host and kill switch

`FeatureHost.apply(state)` computes the set of features that should run:

- **Global kill switch on** → none run.
- Otherwise a feature runs when its master setting and its dependency chain are on and `detect()` returns no reason.

The host stops features that should no longer run and starts new ones. It restarts a running feature when any of its settings changed or the account changed (the account is part of the snapshot it compares). Each `start` runs in a try/catch. A throwing feature has its scope disposed, is marked `failed` with a diagnostic entry, and does not affect Instagram or other features.

The content script applies state on load and on every `storage.onChanged` event, so the kill switch and settings take effect on open tabs without a reload. WXT's `ctx.onInvalidated` stops every feature when the extension is updated or unloaded. See "Content script lifecycle" for how the account decides which settings apply.

The kill switch lives in `local:global`, outside any settings profile, so a profile change can never silently re-enable InstaHost.

## Settings storage

| Key | Contents |
| --- | --- |
| `local:global` | `{ killSwitch: boolean }` (versioned, v1) |
| `local:directory` | `{ profiles: [{ id, name }], accounts: { <username>: { username, profileId, firstSeen, lastSeen } }, lastAccount }`. Profiles and account links in one key, so each change is a single atomic write. Read through `normalizeDirectory`, which drops malformed entries and always yields the `default` profile first. |
| `local:settings:<profileId>` | Map of setting id → value for one profile. Only values that differ from defaults are meaningful; unknown ids are ignored when resolving. `settings:default` predates profiles and needed no migration. |
| `local:acct:<username>:<name>` | Per-account data written by features (none yet). **Forget** in the dashboard removes every key with the account's prefix. |

Writes within one page are serialized through a promise queue to avoid lost updates. `watchState` listens to `storage.onChanged` for `global`, `directory` and `settings:*` only, so per-account data writes never reload settings. Its target (an account, or a profile id) is read on every load, so the content script, popup and dashboard can switch targets and call `refresh()`.

## Accounts and settings profiles

| Decision | Rationale |
| --- | --- |
| Profiles hold values; accounts link to profiles | Matches RyukGram's "setting profiles … with links to accounts" and lets several accounts share one profile when the user wants that. |
| The first account adopts `default`; later accounts get `acct-<username>` | Keeps every setting made before account detection existed, and isolates later accounts by default as CLAUDE.md requires. |
| Deterministic `acct-<username>` ids | Two tabs registering the same new account at once write the same id and link, so the race needs no background coordinator. |
| Username (lower case) as the account key | It is what the page shows. Reading the numeric id would mean reading cookies or Instagram's data, which InstaHost does not do. A rename appears as a new account (COMPATIBILITY.md). |
| No confirmed account → the most recently seen account's profile | Every tab of a browser profile shares Instagram's sign-in, so this is almost always right for settings. Features get `account: null` and store nothing per account, so history stays strictly isolated. |
| A confirmed account that is not registered → `default` profile | Only happens if registration failed; it is recorded as a content-free warning and not retried in a loop. |
| Detection from the navigation bar, found via `/explore/` and `/reels/` links | Hrefs are not localized. The smallest container holding both is the bar. Containers with `main`, `article` or a dialog are rejected, so post authors are never taken for the signed-in account. Selectors live in `ACCOUNT_SELECTORS`. |

### Content script lifecycle

`ContentRuntime` (`src/core/content-runtime.ts`) owns the feature host, the account watcher and the state watch.

1. On load it watches state. While the kill switch is off it starts the `AccountWatcher`, which re-checks after each DOM-watcher flush. While the last profile link it read is still connected with the same href, a check costs two attribute reads.
2. Features do not start until the account is known. When the watcher reports an account, the runtime registers it (`recordAccountSeen`, which writes only when something changed), then loads that account's profile and applies it.
3. If no account appears within 5 seconds, the runtime falls back to the most recently seen account's profile with `account: null`.
4. When a different account appears, `host.stopAll()` runs immediately, before the new account is registered and its settings are loaded, so nothing of the previous account keeps running.
5. A snapshot loaded for a previous account is ignored. A confirmed account missing from the directory (forgotten in the dashboard) is registered again while features keep running.
6. The kill switch stops the account watcher and its grace timer as well, so nothing observes the page while paused. Resuming detects the account again, including a switch made while paused.

### Messages

The popup asks the content script of the active Instagram tab for its status (`instahost:status`, `src/core/messages.ts`): the account it shows, and what ghost mode held back there. It uses `tabs.sendMessage`, which needs no extra permission. The content script answers synchronously with `sendResponse`, which works the same in Chrome and Firefox. Without an answer (no content script yet), the popup shows the most recently seen account.

## Ghost mode

| Decision | Rationale |
| --- | --- |
| A page-world content script (`world: 'MAIN'`, `document_start`) wraps `fetch`, `XMLHttpRequest`, `sendBeacon` and `WebSocket.send` | The signals are GraphQL requests identified by name in a header or the body, and realtime WebSocket frames. `declarativeNetRequest` sees neither bodies nor frames, and blocking `webRequest` is not available to MV3 extensions in Chrome. Running before Instagram's code means Instagram captures the wrappers. Supported in Chrome 111+ and Firefox 128+ (InstaHost requires 140). No permission is added. |
| Wrappers act only on recognized signals; everything else is forwarded synchronously and unchanged | Keeps the effect on Instagram minimal and makes a wrong identifier fail safe: it is simply sent. |
| Hold recognized signals while settings are unknown, release after 15 s | Prevents leaks while the page loads and the account is detected, or while features restart for another account. The release limit keeps a broken InstaHost from breaking Instagram. |
| Dropped requests get a synthetic 200 (`{"data":{},"status":"ok"}`); dropped XHRs complete as loaded | Instagram's code does not retry or wait forever. |
| Any exception in InstaHost's wrapper code forwards the original call | A failure in InstaHost never blocks Instagram. |
| Settings reach the page world through DOM events with JSON string details (`src/features/ghost-mode/protocol.ts`) | Page-world scripts have no extension APIs. Strings cross worlds unchanged in both browsers. The page can see and forge these events, which gives Instagram no power it lacks in its own page. |
| The isolated-world feature sends settings on start, `null` (unknown) on stop, and "off" from `idle` | Matches the three situations: running, switching accounts, and off, paused or unloading. |
| A ping event tells the popup whether the page-world script exists | Tabs opened before InstaHost was installed or updated have no page script. The popup asks the user to reload them instead of implying they are protected. |

## Instagram integration

- **Selectors**: `src/instagram/selectors.ts` holds every selector and accessible-label list. An Instagram layout change should be fixable there.
- **Shared DOM observation**: one `MutationObserver` (childList, subtree) on `document.body` while at least one subscriber exists. Mutations are batched: added elements are collected into a bounded set, collapsed to their top-most members and delivered after a short debounce. Subscribers process only added subtrees, never full-page rescans, except one initial scan at feature start. InstaHost's own nodes (`data-instahost`) are ignored, so injecting a control does not trigger work.
- **Navigation**: `popstate`, the Navigation API (`navigatesuccess`) when available, and a location comparison on each DOM-watcher flush. Instagram re-renders on every route change, so no timer polling is needed. Listeners exist only while subscribers do.
- **Media discovery**: `media.ts` finds media units (feed/post `article`s and Reels viewer items), their action rows, and resolves a unit's permalink. Reels-viewer items (a Like icon whose nearest ancestor holds a `<video>`) are recognized only on `/reels/` and `/reel/` routes, because other surfaces such as the Messages composer also carry a "Like" icon near videos. A unit's link is resolved at the moment of use, from the anchors currently inside it or from the page URL when the unit is the one centered in the viewport. This handles recycled DOM nodes.
- **Listeners removed during delivery**: the DOM and navigation watchers skip a listener that an earlier listener removed during the same delivery. An account change stops every feature from inside a DOM-watcher flush; without this check a stopped feature still received that batch and injected controls after its scope was disposed.
- **Event delegation**: injected controls carry `data-instahost-control`. One capture-phase listener per feature on `document` handles their clicks and keys and stops propagation, so Instagram's handlers never see InstaHost clicks.

## Contextual controls

Contextual controls are real `<button>` elements with an accessible name, a tooltip and a visible focus ring. They inherit Instagram's icon color through `currentColor`, so light and dark themes match. Styles are injected as one `<style data-instahost>` per running feature and removed when it stops. Results are announced through one polite live region per feature.

## Theming

- **OLED dark on Instagram** (`src/features/oled-theme/`) writes one stylesheet that sets Instagram's own color variables under `html[data-instahost-oled]` and under Instagram's dark-scope classes, with `!important`.
  - No element is restyled individually, so the cost does not grow with the page.
  - Before applying, it removes its attribute and reads Instagram's own values. A variable is changed only when the page defines it and its value is dark and opaque, written back in the variable's own format: an `r, g, b` triplet or a CSS color.
  - This value gate is what makes unverified variable names safe: a wrong name changes nothing.
  - Re-evaluation is triggered only by class or style changes on `<html>`/`<body>` (a targeted observer, not subtree), the system color-scheme query, and navigation.
- **InstaHost's own pages** follow the OLED option through a `data-ih-oled` attribute that switches the dark tokens in `tokens.css` to pure black. The attribute is set by `applyPageTheme` from the state the page shows. The tokens apply only under `prefers-color-scheme: dark`.

## Permissions

| Permission | Why |
| --- | --- |
| `storage` | Settings and the kill switch |
| host `https://www.instagram.com/*` | Content script, and reading the active tab's URL for the popup's "Copy clean link" quick action |

There are no `tabs`, `cookies`, `clipboardWrite` or `webRequest` permissions. `tabs.sendMessage` (the popup asking the content script for the account) and `tabs.create` (opening the dashboard at Profiles and accounts) need none. Clipboard writes happen inside user clicks. Firefox declares `data_collection_permissions: none`.

## Shared visual language

`src/ui/tokens.css` defines typography, spacing, radius, color and motion tokens shared by the popup and dashboard. The injected-control stylesheet uses the same values. Motion is limited to short opacity and color transitions and is disabled under `prefers-reduced-motion`.

## Testing strategy

| Layer | Tool | Why |
| --- | --- | --- |
| Pure logic (URLs, search, settings, ghost-mode recognition) | Vitest | Fast, deterministic, and runs in CI. |
| Content-script behavior | Vitest + happy-dom with synthetic fixtures (`tests/fixtures/instagram.ts`) | No authenticated Instagram access is available. Fixtures model the structures the selectors rely on (posts, reels, the navigation bar, Instagram-like color variables) and are reused by the smoke test. The content runtime is tested with the real settings store on WXT's fake browser storage. |
| Packaged build in real browsers | `scripts/smoke-browsers.mjs` with `puppeteer-core` and the locally installed Chrome and Firefox | Proves the built output installs and runs: content scripts on their real match pattern (both worlds), clipboard, kill switch, keyboard operation, accounts, OLED colors, ghost mode at the network layer, and restart persistence in Chrome. Requests to `https://www.instagram.com/` are answered from the fixtures and recorded, every other request is aborted, so Instagram is never contacted. |
| Live Instagram | Manual, signed-in | The only evidence that the fixtures match reality. Listed per feature in FEATURES.md and TESTING.md. |

`npm test` runs Vitest through `scripts/vitest.mjs`, which spells every path it hands Vitest with an upper-case Windows drive letter: the working directory, the Vitest CLI path and npm's path variables. A mixed spelling makes Vite load Vitest twice (see TESTING.md).
