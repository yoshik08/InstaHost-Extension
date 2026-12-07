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
  entrypoints/          WXT entrypoints: background, instagram.content, popup, options (dashboard)
  core/                 Platform-neutral runtime: scope, feature host, settings, search, diagnostics
  instagram/            Everything that knows about Instagram's DOM and URLs
    selectors.ts        The only place Instagram selectors and accessible labels live
    urls.ts             Pure permalink parsing and canonicalization
    dom-watcher.ts      One shared, batched MutationObserver
    navigation.ts       Client-side navigation detection without polling
    media.ts            Shared media-unit discovery and permalink resolution
  features/
    catalog.ts          Feature metadata and settings definitions (no DOM code; imported by popup/dashboard)
    runtime.ts          Feature modules for the content script
    <feature>/          One folder per feature
  ui/                   Shared design tokens, icons and the injected-control stylesheet
tests/                  Vitest suites and synthetic fixtures
public/icon/            Generated PNG icons (scripts/generate-icons.mjs)
```

## Feature contract

Every feature has two halves.

1. **Catalog entry** (`src/features/catalog.ts`): id, name, category, plain-language summary, master setting id, option settings with `requires` dependencies, search keywords, and a support summary per browser. The popup, dashboard and content script all read the same catalog.
2. **Runtime module** (`src/features/runtime.ts`): `id`, optional `detect()` capability check that returns a reason when unsupported, `start(ctx)`, and optional `styles`.

`start(ctx)` receives a `FeatureContext` with:

- `scope`: a `Scope` that owns every listener, observer subscription, timer and injected node the feature creates. Stopping a feature disposes its scope, so cleanup cannot be forgotten.
- `values`: the resolved settings snapshot
- `dom`: the shared DOM watcher
- `nav`: the navigation watcher
- `doc`, `win`, `log`

## Feature host and kill switch

`FeatureHost.apply(state)` computes the set of features that should run:

- **Global kill switch on** → none run.
- Otherwise a feature runs when its master setting and its dependency chain are on and `detect()` returns no reason.

The host stops features that should no longer run and starts new ones. It restarts a running feature when any of its settings changed. Each `start` runs in a try/catch. A throwing feature has its scope disposed, is marked `failed` with a diagnostic entry, and does not affect Instagram or other features.

The content script applies state on load and on every `storage.onChanged` event, so the kill switch and settings take effect on open tabs without a reload. WXT's `ctx.onInvalidated` stops every feature when the extension is updated or unloaded.

The kill switch lives in `local:global`, outside any settings profile, so a profile change can never silently re-enable InstaHost.

## Settings storage

| Key | Contents |
| --- | --- |
| `local:global` | `{ killSwitch: boolean }` (versioned, v1) |
| `local:settings:default` | Map of setting id → value for the `default` profile. Only values that differ from defaults are meaningful; unknown ids are ignored when resolving. |

The `default` profile id is a placeholder for the planned profile and per-account model. In that model profiles hold values and Instagram accounts link to a profile. Account detection is not implemented yet, so all accounts share the `default` profile today (see COMPATIBILITY.md).

Writes within one page are serialized through a promise queue to avoid lost updates.

## Instagram integration

- **Selectors**: `src/instagram/selectors.ts` holds every selector and accessible-label list. An Instagram layout change should be fixable there.
- **Shared DOM observation**: one `MutationObserver` (childList, subtree) on `document.body` while at least one subscriber exists. Mutations are batched: added elements are collected into a bounded set, collapsed to their top-most members and delivered after a short debounce. Subscribers process only added subtrees, never full-page rescans, except one initial scan at feature start. InstaHost's own nodes (`data-instahost`) are ignored, so injecting a control does not trigger work.
- **Navigation**: `popstate`, the Navigation API (`navigatesuccess`) when available, and a location comparison on each DOM-watcher flush. Instagram re-renders on every route change, so no timer polling is needed. Listeners exist only while subscribers do.
- **Media discovery**: `media.ts` finds media units (feed/post `article`s and Reels viewer items), their action rows, and resolves a unit's permalink. Reels-viewer items (a Like icon whose nearest ancestor holds a `<video>`) are recognized only on `/reels/` and `/reel/` routes, because other surfaces such as the Messages composer also carry a "Like" icon near videos. A unit's link is resolved at the moment of use, from the anchors currently inside it or from the page URL when the unit is the one centered in the viewport. This handles recycled DOM nodes.
- **Event delegation**: injected controls carry `data-instahost-control`. One capture-phase listener per feature on `document` handles their clicks and keys and stops propagation, so Instagram's handlers never see InstaHost clicks.

## Contextual controls

Contextual controls are real `<button>` elements with an accessible name, a tooltip and a visible focus ring. They inherit Instagram's icon color through `currentColor`, so light and dark themes match. Styles are injected as one `<style data-instahost>` per running feature and removed when it stops. Results are announced through one polite live region per feature.

## Permissions

| Permission | Why |
| --- | --- |
| `storage` | Settings and the kill switch |
| host `https://www.instagram.com/*` | Content script, and reading the active tab's URL for the popup's "Copy clean link" quick action |

There are no `tabs`, `cookies`, `clipboardWrite` or `webRequest` permissions. Clipboard writes happen inside user clicks. Firefox declares `data_collection_permissions: none`.

## Shared visual language

`src/ui/tokens.css` defines typography, spacing, radius, color and motion tokens shared by the popup and dashboard. The injected-control stylesheet uses the same values. Motion is limited to short opacity and color transitions and is disabled under `prefers-reduced-motion`.

## Testing strategy

| Layer | Tool | Why |
| --- | --- | --- |
| Pure logic (URLs, search, settings) | Vitest | Fast, deterministic, and runs in CI. |
| Content-script behavior | Vitest + happy-dom with synthetic fixtures (`tests/fixtures/instagram.ts`) | No authenticated Instagram access is available. Fixtures model the structures the selectors rely on and are reused by the smoke test. |
| Packaged build in real browsers | `scripts/smoke-browsers.mjs` with `puppeteer-core` and the locally installed Chrome and Firefox | Proves the built output installs and runs: content script on its real match pattern, clipboard, kill switch, keyboard operation, and restart persistence in Chrome. Requests to `https://www.instagram.com/` are answered from the fixtures and every other request is aborted, so Instagram is never contacted. |
| Live Instagram | Manual, signed-in | The only evidence that the fixtures match reality. Listed per feature in FEATURES.md and TESTING.md. |

`npm test` runs Vitest through `scripts/vitest.mjs`, which normalizes the Windows drive-letter case before Vitest starts (see TESTING.md).
