---
version: 1
slug: "src-features-ghost-button-index-ts"
primary_target: "src/features/ghost-button/index.ts"
related_targets: ["src/entrypoints/popup/main.ts","src/entrypoints/options/main.ts"]
---

## Scope

InstaHost's own interface: the ghost button and its panel inside Instagram (primary), the toolbar popup and the settings dashboard. Mode: Operate.

## Audience and task

Privacy-minded Instagram users on desktop. The task: turn ghost mode on or off without leaving Instagram, see what it actually held back on this tab, and adjust which signals it holds. The popup and dashboard handle search, profiles and advanced settings.

## Constraints

- True black everywhere, Full OLED by default. No OLED switch in the in-page panel (user, 2026-12-07).
- The ghost button lives in Instagram's bottom-left on every page, behaving like one of Instagram's own buttons.
- Every claim about privacy is labelled unverified until checked with a second account.
- In-page UI uses the system font stack, like Instagram's own controls; it is rendered in a shadow root.

## Direction contract

THESIS: Proof beside every switch. InstaHost sits inside Instagram as one calm neutral scale on true black, and each privacy switch is paired with the number it actually held back. It refuses the dark-settings-panel default of filled grey cards and a neon accent, and refuses decorative glass.

OWN-WORLD: Pure black ground on every surface, menus included. One neutral scale: hairlines #2a2a2e, raised hairlines #3a3a40, secondary ink #8d8d96, primary ink #f4f4f6. One violet accent #8f89ff, used only for "on", the active ghost state and focus. Groups are hairline-bordered lists, never filled cards. System sans at two weights; tabular numerals for every count.

STORY: The visitor sees the ghost button in Instagram's bottom-left, presses it, and reads exactly what was held back on this tab. Options are one click away. Nothing promises invisibility.

FIRST VIEWPORT: On an Instagram page, the sidebar's bottom-left holds a 48px capsule at sidebar width: ghost icon, "Ghost mode", the held-back count at the right edge, and a chevron that opens a 340px panel beside the sidebar. The panel: title with master switch, one status line, three hairline rows (signal, held count, switch), and the unverified note. The capsule is the primary action.

FORM: Challenger digital-design-canon-monochrome-product-marketing, chosen by the user over the assigned Kurogo direction; seed:7bf562df5f338de3.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
