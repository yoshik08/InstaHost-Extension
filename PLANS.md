# InstaHost: five-part plan to release

**Status 2026-12-09:** P1, P2 and P3 done; P4 done except the signed Firefox build (needs the owner's addons.mozilla.org account); P5 not started (needs a signed-in Instagram session). Details and counts in PROGRESS.md; results by layer in TESTING.md.

Written 2026-12-08 so work can resume after a break. Do the parts in order. Each part says what to read first, what to do, and what "done" means. Update PROGRESS.md, FEATURES.md, TESTING.md and COMPATIBILITY.md as you go (CLAUDE.md).

State when this was written: typecheck clean, 646 tests in 57 files passing, Chrome and Firefox packages build. Nothing is verified on live instagram.com. About 202 active inventory rows in FEATURES.md, about 120 implemented or partly implemented, about 80 not assessed. 120 rows were moved to "Dropped from the inventory" and must not be rebuilt without a reason.

Standing decisions:
- View-once and disappearing-media circumvention stays declined (COMPATIBILITY.md, "Disappearing and view-once media"). It changes only if the owner changes CLAUDE.md first.
- Song recognition is "show Instagram's credit", not audio fingerprinting (COMPATIBILITY.md, "Video controls").
- Chrome and Firefox are equal release targets. No telemetry, backend or remote code.

---

## P1: code for everything left over

Read first: PROGRESS.md, FEATURES.md (the inventory and "Dropped"), `src/features/catalog.ts`, ARCHITECTURE.md. Each new feature gets explicit settings, dependencies, capability detection, start and cleanup, a catalog entry, and a FEATURES.md entry (feasibility, implementation, verification: none until P2).

### 1a. Fixes made on 2026-12-08, awaiting live confirmation (do not rebuild, only confirm in P5)
- Repost count left behind when the Repost button is hidden (`countSiblingOf`, `src/instagram/media.ts`).
- Download and copy-link buttons landing between Share and Share's count (`findActionRow`).
- Reels auto-scroll jumping above the reels (`src/features/reel-autoscroll/index.ts`: scrolls the reel's own scroller, picks the next non-nested reel). Has no dedicated test for the scroller path yet: add one in P2.
- Seek bar not responding to mouse (events are now stopped at the bar's wrapper, not on the document).
- Save to Gallery errors (`src/core/gallery/save-media.ts`: redirects followed to media hosts only, generic content types resolved by extension, whole-file 206 accepted; failure reasons now logged content-free). If it still fails live, read the reason in the content-script console: "downloads: gallery save failed (reason)" or "got no answer (message)".
- Reel rail button spacing (`markRail`, `.ih-control[data-rail='column']`): judged by eye only. Compare with the owner's screenshots and adjust.

### 1b. Cheap extensions of what exists (do first)
`feed.hide-suggested-reels`, `feed.hide-social-context`, `filter.music-cards`, `filter.trending-cards`, `filter.suggested-cards`, `filter.surveys`, `filter.ai-posts`, `filter.suggested-chats`, `reels.hide-header`, `reels.hide-blend`, `reels.hide-friend-avatars`, `reels.pause-play`, `confirm.voice-message`, `confirm.emoji-reaction`, `nav.tab-order`, `nav.home-shortcut`, `theme.colors`, `theme.force`, `theme.icons`, `theme.live-previews` (PRD asks for live previews), `dl.hd`, `gallery.audio-download`, `comments.download-gif`.
Put the matching selectors in `src/instagram/selectors.ts` only. Mark any whose markup is unknown as "unassessed, needs live look" instead of guessing.

### 1c. Larger features (PRD scope, each needs design notes in ARCHITECTURE.md)
- Stories: `stories.own-archive` (only if your own story media is reachable; else record the limit), `stories.viewers-tools`, `stories.stats`, `stories.hide-comments`, `stories.keep-seen-local`, `stories.manual-seen`, `stories.advance-after-seen`, `stories.advance-after-reply`, `stories.hide-suggested`, `stories.hide-midcards`, `stories.backgrounds`, `live.anonymous`, `live.toggle-comments`, `notes.hide-tray`, `notes.copy`.
- Messages: `dm.manual-seen`, `dm.mark-seen-local`, `dm.auto-seen-triggers`, `dm.keep-own-unsends`, `dm.unsent-indicator`, `dm.favorite-gifs`, `dm.notifications-per-chat`, `dm.active-status-dot`, `dm.hide-reels-in-chats`, `dm.hide-story-rings`, `dm.hide-friends-map`, `dm.read-notification`, `share.pin-recipients`, `share.hide-send-to-group`, `share.hide-hidden-chats`, `privacy.block-lists`, `privacy.hidden-chats`.
- Profiles: `profile.follower-lists`, `profile.follow-requests-log`, `profile.declined-warning`, `profile.local-spoofs` (local appearance previews only, clearly labelled as local).
- Interface: `ui.post-reel-buttons`, `ui.context-actions`, `notif.history`, `adv.localization` (also PRD: keyboard shortcuts and experimental feature management; check the PRD "Advanced functionality" list for gaps).
- Feed: `feed.grid-layout`, `feed.reels-in-place`, `reels.playback-menu`, `reels.disable-scrolling`, `reels.carousel-bulk-download`, `reels.series-download`, `links.audio-page`, `gallery.local` leftovers.
- `search.hide-trending`, `search.hide-suggestions`, `comments.hide-sponsored`, `filter.shop-button`: classify after a live look (P5), then implement or move to "Dropped".

### 1d. Rules while coding
- Any row that proves unavailable or incompatible goes to COMPATIBILITY.md and then to "Dropped"; do not leave toggles that do nothing.
- Never mark a feature working on the strength of a rendered toggle (CLAUDE.md).
- Run `npm run typecheck` and the affected tests after each feature, the full suite after each group.

Done when: every active inventory row is implemented, partial with a COMPATIBILITY.md entry, or moved to "Dropped", and PROGRESS.md says so with counts.

---

## P2: tests that prove the features work

Read first: TESTING.md (coverage table, "Outstanding live checks"), `scripts/smoke-browsers.mjs`, `scripts/ui-audit.mjs`, `scripts/perf.mjs`.

1. Fixture tests for every P1 feature: its visible result, its disabled state, failure behavior, cleanup on feature off, account switch and kill switch, settings persistence, account separation (CLAUDE.md "Verification").
2. Add the missing tests from 2026-12-08: the auto-scroll scroller path (nested units; a container that scrolls; no container), the seek bar with real pointer event order (the wrapper must let the input see pointerdown first), the rail marking, Save to Gallery with a redirect, a generic content type and a whole-range 206.
3. Browser smoke steps (`npm run smoke`, Chrome and Firefox) for features that are fixture-tested only: Video controls, Downloads, Profile tools, Simplify, Reel limits, Story tools, Hidden words, Message templates, Chat backgrounds, Follower analysis, Reels auto-scroll, the song pill, and every new P1 feature. Record exact browser versions.
4. Extend `npm run ui-audit` to the new controls and screens (names, focus, contrast, target size, overflow).
5. Run `npm run perf` with every feature on; record the workload and result before saying anything about performance.
6. Keep fixture results, smoke results and live results in separate tables in TESTING.md.

Done when: every feature has a named test, the suite and both browser smokes pass, and TESTING.md lists commands and the known gaps.

---

## P3: fix what P2 found

1. Triage P2 failures into: code bug, wrong fixture, modeled selector or endpoint that may be wrong (park for P5), flaky test.
2. Fix code bugs with a regression test each. Fix flaky tests at the cause, not with retries.
3. Re-run typecheck, the full suite, both smokes and the UI audit after each batch.
4. Update FEATURES.md verification fields honestly; downgrade anything that no longer holds.
5. Update PROGRESS.md: what was fixed, what is parked for live.

Done when: P2's suite is green in both browsers, nothing is skipped silently, and the parked list is written down.

---

## P4: final testing of the whole extension, ready for the web stores

Read first: PRD.md ("Supported browsers", "Core release acceptance checks"), README.md, wxt.config.ts.

1. Clean install of the production packages (`npm run build`, `npm run package`) in a clean profile in Chrome stable and Firefox stable. Record versions.
2. Run PRD checks 1 to 8 on synthetic pages in both browsers and record pass or fail per check, per browser, in TESTING.md. Mark check 5 (real download), 8 (live comparison) and 2's restart persistence as pending live if not possible.
3. `npm run typecheck`, `npm test`, `npm run lint:firefox` (0 errors), `npm run ui-audit`, `npm run perf`.
4. Permissions review: each permission justified in ARCHITECTURE.md (`storage`, `downloads`, Instagram host, the two media CDN hosts). Remove any permission nothing uses. Confirm no telemetry, no remote code, no credentials or cookies stored or logged.
5. Store submission material: README install steps per browser, a short privacy statement (what is stored, where, that nothing leaves the device apart from requests to Instagram's own endpoints and media hosts), store descriptions and screenshots, icons at all sizes, version and changelog, Firefox data-collection declaration (already `none`), Firefox source-code zip for review (`instahost-0.1.0-sources.zip`) with build instructions.
6. Firefox: signed build via AMO (unlisted or listed) and the restart persistence check.
7. Release notes list every unverified area plainly.

Done when: PRD checks are recorded for both browsers, packages install from the build output, and the store checklist above is complete. Release readiness still needs P5 (PRD says missing live verification leaves checks pending, which blocks a claim of support).

---

## P5: testing on live Instagram

Read first: TESTING.md "Outstanding live checks" (the authoritative list), the "Remaining manual checks" in each FEATURES.md entry.

Needs a signed-in account in each browser; two accounts for ghost mode and PRD check 4. Do not paste account data, tokens or cookies anywhere.

1. Install the packages in Chrome and Firefox. Confirm popup and dashboard open with no console errors (Firefox Browser Console).
2. First look at markup. Compare live DOM with `tests/fixtures/instagram.ts` and update `src/instagram/selectors.ts` and the fixtures together: article structure, the Reels viewer item and its action rail, the feed action row and counts, nav bar, stories tray, search panel (trending or suggestions), comment lists (sponsored), the profile header.
3. Re-check the 2026-12-08 fixes: repost count hidden with its button, download and copy-link next to the right count, auto-scroll lands on the next reel (and never above the first), seek bar drags and skips, Save to Gallery works (note the logged reason if not), rail spacing looks even.
4. Network and endpoint checks: media-info and web_profile_info field names (including `clips_metadata` music fields for the song pill), friendships endpoints, story-seen, read-receipt and typing signals in `src/instagram/signals.ts`.
5. Ghost mode with a second account on another device: confirm what the other account sees. Until then the docs call it unverified.
6. PRD checks 3, 4, 7 and 8 on instagram.com in both browsers; check 5 with a real permitted download and a cancelled or failed one.
7. Fix what diverges (small fixes now, larger ones back to P1 to P3), update FEATURES.md verification to "live-verified" only for what was actually seen, and record browser versions.

Done when: TESTING.md has a live pass or fail for every PRD check in both browsers, every feature claimed as supported has a live verification note, and README and the store text match what was actually verified.
