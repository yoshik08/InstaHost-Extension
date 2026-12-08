# InstaHost progress

## Last verified state (2026-12-07, version 0.1.0, on top of `516591a`)

- Type check: pass
- Unit and fixture tests: 616/616 pass in 54 files (2026-12-08). Packages built; `web-ext lint` 0 errors (1 known warning). Smoke: Chrome 81/81, Firefox 78/78 + 1 not verifiable, with steps for every feature, Reel limits included. The new steps caught and fixed two real bugs: a stylesheet-order bug in Story tools and a hidden dialog layer in Follower analysis; UI audit 0 issues, after fixing a narrow-dashboard overflow caused by a long URL in a description.
- Chrome and Firefox MV3 builds and packages: built
- `web-ext lint`: 0 errors
- Installed-browser smoke test on synthetic pages:
  - Chrome 156.0.8078.48: 51/51 pass
  - Firefox 161.0.1: 48 pass, 1 not verifiable

- Synthetic performance with every feature on (2026-12-08): median round within a few ms of defaults; nodes, listeners and every feature's registered cleanups unchanged from 20 to 80 rounds; one unbounded set fixed in Video speed (TESTING.md).
- Synthetic performance (`npm run perf`, new 2026-12-08, Chrome): active InstaHost adds about 5 ms script and about 16 ms median per round of 28 new posts and reels plus 3 navigations. Listeners, DOM nodes and heap do not grow with use (TESTING.md, "Performance (synthetic)").
- UI audit (`npm run ui-audit`, new): 0 issues in Chrome and Firefox on the popup, the dashboard (wide and narrow) and the in-page controls. Firefox focus styles and its narrow layout are not observable in the harness, and are listed as manual checks.

Details are in [TESTING.md](TESTING.md). Nothing has been verified on live instagram.com yet.

## Completed

- **Stray numbers, third attempt (2026-12-08):** the repost count and Share's count are now also found by position (`countByPosition`, `src/instagram/media.ts`), under or beside the button and before the next action icon, so the fix no longer depends on how Instagram nests the markup. Used when the document-order walk finds nothing. Fixture-tested with mocked layout (`tests/count-position.test.ts`, 656 tests pass); still unconfirmed on live Instagram, and no real markup was captured (no browser tool was available).
- **Live feedback round (2026-12-08, first real Chrome test of the new build):**
  - Save to Gallery confirmed working live: a reel saved and appeared in the Gallery.
  - Still wrong live after the first fix: the repost count stayed behind and Share's count sat after Download. `countSiblingOf` now walks forward in document order instead of assuming the nesting, and the placement uses it. Not yet seen working live (the page may also have needed a reload).
  - Auto-scroll now acts only on `/reels` pages whatever the setting says (`advance` re-checks the route).
  - Downloads default to a folder per author (`InstaHost/<username>/…`, audio too), and Save to Gallery files each save into a collection named for the author, created on first use (`ensureCollection`, never reusing a protected collection).
  - Dashboard recolored to AMOLED black with deep indigo panels, bright borders, violet hard shadows and yellow accents; the UI audit caught six yellow fills with light text and they were fixed (audit now has 0 errors). Gallery restyled to match (sidebar panel, 4:5 cards, hard shadows). Popup keeps the shared dark tokens.
  - 652 tests pass, typecheck clean, packages rebuilt.
- **Song on a reel (2026-12-08, owner request):** `reels.music-info`, an opt-in "Show the song on a reel" option in Video controls. It shows the credit Instagram gives the reel (song, or original audio) and copies it on click, from the media answer the reel date already uses. Fixture-tested (17 new tests, 642 total, typecheck clean); no smoke step and no live check yet. It cannot identify uncredited audio (COMPATIBILITY.md). The owner's request to skip "seen" for view-once media was declined under CLAUDE.md's disappearing-media rule.
- **UI pass (2026-12-08):** reorganized the popup around search, grouped dashboard navigation and collapsed feature details, and made Gallery selection and empty states easier to use. The Ghost button stays compact above Instagram’s More control across sidebar widths.
- **Ghost placement follow-up (2026-12-08):** signed-in screenshots showed the button shifting vertically. The button now keeps its position when the More row changes height or is briefly replaced. Both browser audits passed the expanded regression check. Signed-in verification is pending.
- **Settings redesign (2026-12-08):** applied the neobrutalist dashboard design across navigation, presets, settings and account forms, history charts, backup, and the App lock screen.
- **Shell:**
  - feature host with scopes, capability detection, failure isolation, an idle hook, always-on features, and live state for in-page controls;
  - per-account settings profiles;
  - shared DOM and navigation watchers;
  - centralized selectors (`src/instagram/selectors.ts`) and signal names (`src/instagram/signals.ts`);
  - global kill switch.
- **Design:**
  - PRODUCT.md written, then the impeccable direction round. The user chose "One neutral scale" on true black (Full OLED).
  - DESIGN.md and `.impeccable/design.json` refreshed after the last fixes. Both reflect the copy-link fallback's semibold label and the removal of the unused accent token.
  - The impeccable finish review ran four passes:
    - The first eight fixes all scored resolved.
    - The new features got their own review. Confirmation focus on Cancel, button type, speed-button visibility at 1× and Clean feed copy scored resolved. The speed button's selector scored partial and was narrowed to the mute toggle afterwards.
    - The synthetic browser smoke test now checks that the speed button aligns with the mute toggle and clears the reel caption and audio credit. The live-page check remains open.
- **Features, all fixture-tested and smoke-tested in both browsers on synthetic pages:**

  | Feature | Inventory rows covered |
  | --- | --- |
  | Copy clean link | `links.copy-clean-link` |
  | Account isolation and settings profiles | `core.account-isolation`, `adv.setting-profiles` (colors and icons excepted) |
  | Ghost mode | `stories.block-seen`, `dm.no-typing`, `dm.read-receipt-modes` (toggle, partial) |
  | Ghost button on Instagram | `privacy.ghost-button` |
  | OLED dark, always on, Full OLED | `theme.oled` |
  | Clean feed | `filter.ads` (feed), `feed.hide-suggested-posts`, `filter.suggested-accounts`, `filter.meta-ai` (buttons), `filter.threads-button`, `feed.hide-threads-posts` (links) |
  | Fewer distractions | `feed.hide-counts` (except comment counts), `feed.disable-autoplay` (feed videos), `feed.hide-stories-tray`, `explore.hide-grid` |
  | Video speed | `reels.playback-speed`, `reels.remember-speed`, story speed |
  | Confirm actions | `confirm.like`, `confirm.reel-like`, `confirm.story-like`, `confirm.follow`, `confirm.unfollow`, `confirm.comment` |

- **Features, fixture-tested only (no smoke steps yet), added 2026-12-07:**

  | Feature | Inventory rows covered |
  | --- | --- |
  | Video controls | `reels.persistent-scrubber`, `stories.playback` (seek), `stories.pip`, `reels.hold-controls-pip` (PiP part), `media.always-mute`, `reels.no-auto-unmute` |
  | Downloads | `dl.posts`, `dl.reels`, `dl.buttons` (feed, reels), `dl.manager`, `dl.retry`, `dl.background`, parts of `dl.hd`, `dl.hud`, `dl.progress`, `dl.duplicate-check` |
  | Profile tools | `profile.copy-info`, `profile.full-counts`, `profile.visit-history` (no notes), `dl.profile-picture` (profile page) |
  | Simplify Instagram | `nav.hide-tabs` (Reels, Explore, Create), `dm.hide-call-buttons`, `msg.messages-only`, `msg.hide-tabbar` (partial) |
  | Reel limits | `reels.limit-count`, `reels.limit-time`, `reels.limit-weekday` (weekend split), `reels.usage-dashboard`, `reels.limit-exemptions` (exemptions) |
  | Backup and restore | `adv.settings-backup` (encrypted, merging) |
  | Story tools | `links.copy-story`, `dl.stories` |
  | Hidden words and accounts | `filter.hidden-words`, `filter.hidden-accounts` (posts and reels) |
  | Confirm actions (additions) | `confirm.repost`, `confirm.call`, `confirm.follow-request-accept` |
  | Message templates | `dm.templates` |
  | Chat backgrounds | `dm.backgrounds` (presets, partial) |
  | InstaHost in Instagram's menu | the PROGRESS task "InstaHost entry inside Instagram's own More menu" |
  | Follower analysis | `analyzer.scan` (own account, on request), `analyzer.snapshots`, `analyzer.growth` (partial), also shown in the dashboard |
  | Reels auto-scroll | `reels.auto-scroll`, `reels.auto-scroll-skip-sponsored` |
  | Fewer distractions (additions) | `feed.hide-feed`, `profile.hide-highlights` |
  | Ghost mode (addition) | `search.no-recent` ("Don't save my searches") |
  | Downloads (additions) | `dl.audio-only` (audio button on reels), `dm.voice-download` (direct files only), `dl.filename-prefix` (naming patterns), `dl.save-all-tagged` |
  | Simplify (addition) | `feed.hide-repost-button` |
  | Story tools (addition) | `stories.no-auto-advance` (video stories, partial) |
  | Video controls (addition) | `reels.author-date` |
  | Clean feed (additions) | `media.skip-sensitive-covers`, `filter.lives` (both opt-in) |
  | Quick access | CLAUDE.md's presets, favorites (dashboard and popup) and recently changed settings |
  | Not offered | CLAUDE.md's "Explain unavailable controls": search answers and a dashboard section |
  | Hidden words and accounts (addition) | `filter.stories` (accounts in the tray and viewer), `filter.reels` |
  | Private profile notes (2026-12-08) | PRD "Profile notes", `watchlist.notes` (text): written in the dashboard, shown on profiles in a closed shadow root |
  | Direct outside links (2026-12-08) | `links.strip-tracking-opened` (PRD External link handling): skip l.instagram.com, remove tracking tags; plus `queryWithin` fixes for elements added on their own |
  | Gallery photo editor (2026-12-08) | `gallery.free-crop` (photos), `gallery.limits`: crop and rotate, saved as a copy |
  | Instagram font (2026-12-08) | `theme.fonts` (partial): five installed font stacks for Instagram's text |
  | Focus schedules (2026-12-08) | `msg.messages-only-schedules`: Messages-only mode on a schedule |
  | Like thresholds (2026-12-08) | `filter.engagement-thresholds`, `feed.engagement-filters`, part of `reels.engagement-filters`, in Hidden words and accounts |
  | Troubleshooting report (2026-12-08) | `adv.logs` as a browser equivalent: a content-free report from open Instagram tabs, copied or saved on request |
  | App lock (2026-12-08) | `privacy.app-lock`: passcode lock over Instagram tabs and InstaHost's pages, unlocked only in InstaHost (smoke-tested in both browsers) |
  | Gallery (2026-12-08) | `gallery.local`, `gallery.import`, `gallery.multi-select`, `gallery.locked-folders`, `gallery.audio-categories`: a Gallery page with collections, tags, search, viewer, ZIP export and passcode-encrypted collections, in IndexedDB per account (smoke-tested in both browsers' IndexedDB) |
  | Full-size photos (2026-12-08) | `media.viewer-zoom`: a button opens the post photo (or carousel slide) in full size, with zoom, no request |
  | Profile picture viewer (2026-12-08) | `profile.photo-zoom`: "View profile picture" in Profile tools, with zoom and keyboard; the viewer is reusable for `media.viewer-zoom` |
  | Open from the popup (2026-12-08) | `links.clipboard-open` as a browser equivalent: paste a link or type @username in the popup's search |
  | Watchlist (2026-12-08) | `watchlist.alerts`: name, bio, links, pronouns, privacy and picture changes; paced checks; in-page notice; dashboard card (smoke-tested in both browsers) |
  | Start page (2026-12-08) | `nav.launch-tab`: opens Instagram on a chosen page on fresh visits only (smoke-tested in both browsers) |
  | Exact dates (2026-12-08) | `ui.custom-date-format`: four date formats via `<time datetime>`, Instagram's text untouched (smoke-tested in both browsers) |
  | Follower growth (2026-12-08) | `analyzer.growth`: Followers and Following charts with change since the last scan and a table, in Your history (UI-audited in both browsers) |
  | Profile and story additions | `profile.follow-indicator`, `stories.view-mentions`, `links.profile-copy-url`, `dl.highlight-covers`, `dl.save-all-profile`, `profile.grid-overlays` |

- **Inventory classification (2026-12-08):** about 70 rows newly classified, each with its reason in FEATURES.md and a summary in COMPATIBILITY.md:
  - unavailable on Instagram Web (gestures, iOS integration, app internals, capture detection);
  - incompatible (unsend logs, replay limits, password-locked reels, reveal and poll bypasses, blocked-composer and account-limit bypasses, call recording);
  - native on the web (copying captions and comments, the story mute button, language, updates);
  - implemented by the core (typo search, per-option switches, request pacing, storage page).

- **Settings core:** choice settings (a number from a fixed list, shown as a select) were added for Reel limits.
- **Shared pieces added with them:** the video control strip (`src/instagram/video-strip.ts`), Instagram's JSON endpoints with cache and 429 backoff (`src/instagram/media-api.ts`), the background download manager (`src/core/downloads/`), an in-page menu (`src/ui/page-menu.ts`), and the dashboard's "Your history" section. The `downloads` permission was added; the reasons are in ARCHITECTURE.md, "Downloads".

- Inventory classification: view-once and disappearing-media circumvention rows are marked incompatible with security and privacy (CLAUDE.md), with reasons in COMPATIBILITY.md.
- Inssist audited (FEATURES.md, "Other references").
- Fixed the "Vitest sometimes runs no tests" problem, caused by a lower-case drive letter in the Vitest CLI path.

- UI and functionality test pass before the next phase (2026-12-07):
  - new `scripts/ui-audit.mjs` checking accessible names, focus visibility, focus not obscured, contrast, target size, overflow and typo-tolerant search, with screenshots for review;
  - fixed the popup's undersized link button, controls hidden under the dashboard's sticky bar, and the narrow nav's cramped counts;
  - full suite, packages, lint and smoke re-run green afterwards.

## Coverage, honestly

Counted from FEATURES.md's inventory table on 2026-12-08, after the cleanup below. These are rough counts by each row's wording:
- 202 active inventory rows (322 before the cleanup);
- about 120 implemented or partly implemented, browser equivalents included (no implemented row was dropped);
- about 80 not yet assessed or not started. Most need a live look at Instagram's markup.

**Cleanup (2026-12-08, on the owner's request):** 120 rows moved to "Dropped from the inventory" at the end of FEATURES.md, with their IDs and text kept so COMPATIBILITY.md and code references still resolve:
- 70 were already classified as never to build (unavailable on Instagram Web, incompatible with security and privacy, native to Instagram Web, or not offered), among them all iOS-only rows, Instants and the view-once and unsend-log rows;
- 50 were cut as low value, duplicate or unrealistic, each with a reason (bulk account actions, story-creation stickers, cosmetic gimmicks, low-stakes confirmations, touch-only gestures, and rows that need an endpoint that does not exist).

PRD scope items were kept. Restore a row to its section if a live look shows it is worth building.

Several implemented rows are partial. None is verified on live Instagram.

## Live feedback

- 2026-12-07, Chrome, signed in, first live use:
  - **Reported:** the ghost button was "completely glitched out" on Instagram's icon rail (a wide pill with a cut-off label, sitting off the rail), and the screen flickered.
  - **Fixed, not yet confirmed live:**
    - the button measures the rail's visible width, treats anything under 160px as the rail, ignores the rail's hover expansion, and waits for resizing to settle;
    - OLED dark no longer re-evaluates (which briefly drops its colors) on every inline style change Instagram makes.
  - **Next:** the user re-checks. If it persists, capture the rail's geometry with the console snippet given in the session (no account data) and fix `measure.ts` and the fixtures from it.

## Blockers

- No authenticated Instagram session in this environment, so every live check is pending. Selectors, labels and request names are modeled, not captured.
- Firefox persistence across a restart needs a signed build or Developer Edition.
- Three RyukGram release pages (v1.3.2, v1.4.5, v1.6.0) could not be fetched on 2026-12-07; bullets from them are unchecked.

## Next actionable tasks, in order

**The five-part plan is in [PLANS.md](PLANS.md): P1 code for everything left, P2 tests, P3 fixes from P2, P4 full pre-store testing, P5 live Instagram testing. Start at P1.**

Fixes made 2026-12-08 from the owner's screenshots, fixture-tested only, awaiting a live look (details in PLANS.md, P1 section 1a): repost count left behind, download buttons placed between Share and its count, auto-scroll jumping above the reels, seek bar ignoring the mouse, Save to Gallery errors, uneven rail spacing. 646 tests pass, typecheck clean. The Share-count and repost-count fixes have tests; the auto-scroll scroller path, seek-bar pointer order and rail spacing do not yet.

Older list:

1. **Personal story archive** (`stories.own-archive`, PRD Stories), if a live look shows your own story media is reachable. Otherwise record the limitation.
2. **Save to Gallery from Instagram:** the download menu and account Gallery import are implemented. Verify a real Instagram media link with a signed-in account.
3. **Story auto-advance:** confirm live how the web viewer advances. Video stories are held (partial); photo stories need a live look.
4. **Live-look items:** the Shop button and friends' avatars on Reels; confirmations for voice messages and reactions; hidden words in comments.

Not assessed, waiting for a live look: `search.hide-trending`, `search.hide-suggestions` and `comments.hide-sponsored`. It is not yet known whether Instagram Web shows any of them (COMPATIBILITY.md, "Fewer distractions").

Whoever has a signed-in session should first run TESTING.md's "Outstanding live checks". Ghost mode with a second account matters most.

- Numbers glitch, real cause (from a saved reels page): Instagram prints each count in its own `div[role="button"]` next to the icon, and the count finder treated that role as another action and gave up. Fixed in `countSiblingOf`; fixture test `tests/real-rail.test.ts`. Fixture-verified only; the live check is still to do.

- Reels rail spacing: every slot in the rail (native and InstaHost) is now a fixed 60px, and the empty slot left by a hidden Repost is removed. This came from the real rail markup in a saved page. It is fixture-verified only (659 tests pass, typecheck clean). The live check still to do is to look at the rail with Repost hidden on a real reel.
