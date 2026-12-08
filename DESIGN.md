---
name: InstaHost
description: "Neobrutalist settings and OLED controls for Instagram Web."
colors:
  accent: "#8f89ff"
  accent-line: "rgba(143, 137, 255, 0.55)"
  focus: "#b3afff"
  on-accent: "#000000"
  black: "#000000"
  hover: "#121214"
  hairline: "#2a2a2e"
  hairline-strong: "#3a3a40"
  muted: "#8d8d96"
  ink: "#f4f4f6"
  white: "#ffffff"
  on-video: "rgba(38, 38, 38, 0.8)"
  on-video-set: "rgba(0, 0, 0, 0.85)"
  warn-bg: "#1a1408"
  warn-text: "#f2c88f"
  success: "#5fd39a"
  danger: "#ff8a7f"
typography:
  proof:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "40px"
    fontWeight: 600
    lineHeight: 1
    letterSpacing: "-0.03em"
    fontFeature: "tnum"
  panel-title:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "22px"
    fontWeight: 600
    lineHeight: 1.35
    letterSpacing: "-0.02em"
  headline:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "20px"
    fontWeight: 600
    lineHeight: 1.45
  title:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "16px"
    fontWeight: 600
    lineHeight: 1.45
  in-page:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.35
  in-page-action:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "14px"
    fontWeight: 600
    lineHeight: 1
  body:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "13px"
    fontWeight: 600
    lineHeight: 1
  description:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.45
  caption:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.45
  status:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "12px"
    fontWeight: 600
    lineHeight: 1.45
  count:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "13px"
    fontWeight: 600
    fontFeature: "tnum"
  on-video:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "12px"
    fontWeight: 600
    lineHeight: "28px"
    fontFeature: "tnum"
  mono:
    fontFamily: "ui-monospace, 'SFMono-Regular', 'Cascadia Mono', Consolas, monospace"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.45
rounded:
  sm: "6px"
  md: "10px"
  lg: "14px"
  dock: "12px"
  panel: "16px"
  pill: "999px"
spacing:
  space-1: "4px"
  space-2: "8px"
  space-3: "12px"
  space-4: "16px"
  space-5: "24px"
  space-6: "32px"
components:
  button:
    backgroundColor: "{colors.black}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: "0 16px"
    height: "36px"
  button-hover:
    backgroundColor: "{colors.hover}"
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.black}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: "0 16px"
    height: "36px"
  button-primary-hover:
    backgroundColor: "{colors.white}"
  button-primary-disabled:
    backgroundColor: "{colors.black}"
    textColor: "{colors.muted}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: "0 16px"
    height: "36px"
  button-danger:
    backgroundColor: "{colors.danger}"
    textColor: "{colors.black}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: "0 16px"
    height: "36px"
  button-quiet-danger:
    backgroundColor: "{colors.black}"
    textColor: "{colors.danger}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: "0 16px"
    height: "36px"
  link-button:
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    padding: "0"
  switch-off:
    backgroundColor: "{colors.hairline}"
    rounded: "{rounded.pill}"
    width: "40px"
    height: "24px"
  switch-on:
    backgroundColor: "{colors.accent}"
    rounded: "{rounded.pill}"
    width: "40px"
    height: "24px"
  switch-thumb-off:
    backgroundColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    size: "18px"
  switch-thumb-on:
    backgroundColor: "{colors.on-accent}"
    rounded: "{rounded.pill}"
    size: "18px"
  always-on-label:
    textColor: "{colors.muted}"
    typography: "{typography.label}"
  setting-row:
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    padding: "12px 0"
  settings-group:
    backgroundColor: "{colors.black}"
    rounded: "{rounded.lg}"
    padding: "24px"
  input:
    backgroundColor: "{colors.black}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "0 12px"
    height: "36px"
  select:
    backgroundColor: "{colors.black}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "0 32px 0 12px"
    height: "36px"
  search-field:
    backgroundColor: "{colors.black}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "0 12px 0 36px"
    height: "38px"
  badge:
    backgroundColor: "{colors.black}"
    textColor: "{colors.muted}"
    typography: "{typography.status}"
    rounded: "{rounded.pill}"
    padding: "0 8px"
    height: "22px"
  badge-marker:
    backgroundColor: "{colors.black}"
    textColor: "{colors.ink}"
    typography: "{typography.status}"
    rounded: "{rounded.pill}"
    padding: "0 8px"
    height: "22px"
  nav-link:
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: "8px 12px"
  nav-link-hover:
    backgroundColor: "{colors.hover}"
  ghost-dock:
    backgroundColor: "{colors.black}"
    textColor: "{colors.ink}"
    typography: "{typography.in-page}"
    rounded: "{rounded.dock}"
    width: "48px"
    height: "51px"
  ghost-panel:
    backgroundColor: "{colors.black}"
    textColor: "{colors.ink}"
    typography: "{typography.in-page}"
    rounded: "{rounded.panel}"
    padding: "20px"
    width: "340px"
  ghost-proof-total:
    textColor: "{colors.ink}"
    typography: "{typography.proof}"
  signal-row:
    textColor: "{colors.ink}"
    typography: "{typography.in-page}"
    padding: "0 14px"
    height: "52px"
  confirm-box:
    backgroundColor: "{colors.black}"
    textColor: "{colors.ink}"
    typography: "{typography.in-page}"
    rounded: "{rounded.lg}"
    padding: "14px"
  confirm-action:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.black}"
    typography: "{typography.in-page-action}"
    rounded: "{rounded.md}"
    padding: "0 14px"
    height: "34px"
  confirm-action-hover:
    backgroundColor: "{colors.white}"
  confirm-cancel:
    backgroundColor: "{colors.black}"
    textColor: "{colors.ink}"
    typography: "{typography.in-page-action}"
    rounded: "{rounded.md}"
    padding: "0 14px"
    height: "34px"
  confirm-cancel-hover:
    backgroundColor: "{colors.hover}"
  copy-link-control:
    textColor: "currentColor"
    rounded: "{rounded.md}"
    padding: "8px"
    size: "40px"
  video-speed:
    backgroundColor: "{colors.on-video}"
    textColor: "{colors.white}"
    typography: "{typography.on-video}"
    rounded: "{rounded.pill}"
    padding: "0 8px"
    height: "28px"
  video-speed-set:
    backgroundColor: "{colors.on-video-set}"
---

# Design System: InstaHost

## Settings dashboard

The dashboard pairs a warm paper canvas (`#f8f3e7`) with ink outlines (`#211b24`), lavender (`#d8c5ff`), yellow (`#ffe366`), and mint (`#d5efc5`). Cards use square corners, two-pixel borders, and hard offset shadows. Heavy headings establish the hierarchy, with monospace labels for the section index, keyboard hint, and compatibility text.

The ink utility bar holds search and the Instagram pause switch. A lavender masthead brings the active settings profile beside the page title. The section index becomes a labeled picker at narrow widths. Presets, favorites, history, account forms, and the unlock screen use the same dashboard controls, palette, and focus treatment.

`src/entrypoints/options/dashboard.css` holds the dashboard tokens and styles. The following sections document the shared OLED styles for the popup, Gallery, and in-page controls.

## Overview

**Creative North Star: "Proof Beside Every Switch"**

InstaHost’s Ghost panel, confirmation box, popup, and Gallery use a neutral scale on true black. The Ghost panel leads with the number it held back on this tab. Each privacy switch has its own count in tabular numerals.

Black is the ground on the OLED surfaces, including their menus and panels. Hairlines separate rows and outline groups. Violet marks the active state, with a lighter violet focus ring. In-page controls use the platform’s system sans and take on the visual treatment of Instagram’s own media controls where appropriate.

**Key Characteristics:**
- True black (#000000) on OLED surfaces.
- Hairline depth: #2a2a2e for structure, #3a3a40 for hover and raised edges.
- One accent, one meaning: violet marks "on", the active ghost state and focus.
- The main action is an Ink slab with black text; everything else is outlined or bare.
- System sans at regular and semibold only; tabular numerals for every count.
- Groups are hairline-bordered lists, never filled cards.
- Motion is short and decelerating (140 to 200ms on one curve) and switches off under reduced motion.

## Colors

One neutral scale on pure black, one violet signal, three state colors that appear only when they mean something, and Instagram's own on-video material for controls placed on its media.

### Primary
- **Signal Violet** (#8f89ff): the one accent. It fills the track of a switch that is on, colors the ghost icon while ghost mode is on, and, at 55% (Signal Violet Line), draws the ghost capsule's outline and inner divider while ghost mode is active. 7.2:1 on black.
- **Focus Lilac** (#b3afff): the focus ring and nothing else: a 2px solid outline at 2px offset on every surface, including the in-page shadow roots, the copy-link control and the speed button.
- **On-Accent Black** (#000000): whatever sits on violet: the thumb of every switch that is on, the dashboard skip link's text, and text inside the browser's selection highlight (which uses Signal Violet).

### Neutral
- **True Black** (#000000): the ground of every InstaHost surface: page, popup, dashboard, setting groups, inputs, the ghost capsule and its panel, the confirmation box. The tokens for background, surface and raised surface all resolve to it on purpose. It is also the label color on Ink-filled main actions.
- **Pointer Wash** (#121214): the only near-black fill, and only under the pointer: hovered buttons, dashboard nav links, the two halves of the ghost capsule, the confirmation box's Cancel.
- **Hairline** (#2a2a2e): every structural line (row dividers, group outlines, input and button borders, the capsule's divider, the panel and confirmation outlines, a disabled main action's outline) and the track of a switch that is off.
- **Raised Hairline** (#3a3a40): the hover edge of buttons and of the confirmation box's Cancel; the link button's underline; scrollbar thumbs.
- **Muted Ink** (#8d8d96): secondary text: setting descriptions, status lines (the kill switch's "Active on Instagram" included), popup section headings, badges, the "Always on" label, the unverified notice, placeholders, a disabled main action's label, drawn chevrons at rest. 6.4:1 on black.
- **Ink** (#f4f4f6): primary text and icons, the thumb of every switch that is off, held counts, the link button, and the fill of the main action (black text on it).
- **Pure White** (#ffffff): two jobs only: the hover fill of an Ink main action, and the label of the speed button, matching the white of Instagram's on-video controls.

### Instagram Material
- **On-video Pill** (rgba(38, 38, 38, 0.8)): the speed button's ground, borrowed from Instagram's own translucent on-video controls so it sits beside the audio button as one of them.
- **On-video Pill, Set** (rgba(0, 0, 0, 0.85)): the deeper ground once a speed other than 1x is chosen.

### State
- **Paused Amber** (#f2c88f) on **Amber Ground** (#1a1408): warnings only: the dashboard's "paused" banner and the kill switch's status while paused, dependency notes under a setting, delete confirmations, an invalid link in the preview, and the ghost capsule's "!" when the tab needs a reload. The amber ground is the one tinted fill allowed at rest, and only behind a warning.
- **Active Green** (#5fd39a): a result that worked: the cleaned link in the dashboard's preview. Nothing else is green; running state is muted ink.
- **Danger Coral** (#ff8a7f): destructive actions and errors: the filled confirm-delete button (black text on coral), the text of the quiet Delete button, error lines.

### Named Rules
**The True Black Rule.** Every InstaHost surface rests on #000000, menus, panels and the confirmation box included. Nothing is grey at rest: #121214 exists only under the pointer, and the amber ground only behind a warning.

**The One Signal Rule.** Violet means "on". It fills on switches, marks the active ghost state, and (as Focus Lilac) rings the focused control; the text-selection highlight and the skip link, which exists only while focused, are the inherited exceptions. If something is violet and is neither on nor focused, it is wrong.

**The Native Material Rule.** A control InstaHost places onto Instagram's own content wears Instagram's material, not InstaHost's: in an action row it takes Instagram's icon color through currentColor and dims on hover; on a video it is Instagram's translucent dark pill with white text. These are the only non-black grounds InstaHost draws at rest, and only on Instagram's content.

*Drift on record, not part of the system:* the extension icon tile is still the retired violet #4b44d6 (`scripts/generate-icons.mjs`); it is a brand asset and changes only with the brand.

## Typography

**Display Font:** none; the system has no display face.
**Body Font:** system-ui (with -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif)
**Label/Mono Font:** ui-monospace (with SFMono-Regular, Cascadia Mono, Consolas, monospace), for cleaned URLs, the link preview field and key hints only.

**Character:** the platform's own sans, so InstaHost reads as part of the browser and of Instagram rather than a guest with its own voice. Hierarchy comes from size, one step of weight and the move from muted to ink; never from case. The only tracking is the slight tightening of the two largest sizes in the ghost panel (the proof total and the panel title).

### Hierarchy
- **Proof** (600, 40px, 1, -0.03em, tabular numerals): the held-back total at the head of the ghost panel, followed by "held back on this tab" in 14px Muted Ink; the largest type InstaHost draws.
- **Panel Title** (600, 22px, 1.35, -0.02em): "Ghost mode" at the head of the in-page panel.
- **Headline** (600, 20px, 1.45): dashboard category headings (Links and sharing, Privacy, Appearance).
- **Title** (600, 16px, 1.45): dashboard feature titles, the brand name, the account handle in the popup.
- **In-page Body** (400, 15px, 1.35): the base of the Ghost panel and confirmation box. Signal names stay regular and the confirmation question is semibold.
- **In-page Action** (600, 14px, 1): the confirmation box's Cancel and action buttons.
- **Body** (400, 14px, 1.45): popup and dashboard text, the panel's status line and the proof label; setting labels, the kill switch label and the dashboard's "Options" disclosure at 600.
- **Label** (600, 13px, line-height 1 in buttons): button text, the link button, popup section headings (in muted ink), field labels, the "Always on" label.
- **Description** (400, 13px, 1.45, muted): the plain-language explanation under each setting and the compatibility line under its badges.
- **Caption** (400, 12px, 1.45): context lines, the unverified notice, search status and Gallery file counts.
- **Status** (600, 12px): badges, kill-switch and account status lines, dependency notes.
- **Count** (600, 13px, tabular numerals): the held total in the capsule; 15px in the panel's rows, 11px in the compact capsule.
- **On-video** (600, 12px, 28px line, tabular numerals): the speed button's label ("1×", "1.25×").
- **Mono** (400, 12px): cleaned URLs in the popup, the preview field (13px), the dashboard's "/" key hint (600).

### Named Rules
**The Two Weights Rule.** Use regular (400) and semibold (600). Emphasis comes from weight and ink color. The Ghost button uses a violet icon and outline to indicate that the mode is on.

**The Tabular Proof Rule.** Every count sets `font-variant-numeric: tabular-nums`, so a number never shifts as it changes: the proof total, the capsule and row counts, the dashboard nav counts, the speed label.

**The Sentence Case Rule.** No uppercase labels and no letter-spaced eyebrows. A popup section heading is sentence case, 13px semibold muted ink, carried by weight.

*Minor drift on record:* the in-page shadow-root stacks (ghost button, confirmation box, speed button) list Helvetica where the pages and the copy-link control list Helvetica Neue; both are fallbacks behind system-ui.

## Layout

- **In-page:** the 48px Ghost button aligns to the More icon. On the standard sidebar, its bottom is 88px from the viewport edge, with room for More’s clickable area to grow. Once placed, it keeps its spot while the sidebar changes size or replaces the More row. A native control entering that spot can move it to the next clear space. The options panel stays in place through the sidebar transition.
- **Contextual in-page controls:** the confirmation box is anchored to the control that was pressed: centered on it, 8px above when there is room and 8px below otherwise, never closer than 8px to the window edge. The speed button sits in the video's bottom-right, 8px to the left of Instagram's audio control and level with its bottom edge (48px from the right and 12px from the bottom when no audio control is found). The copy-link control takes a slot in the post's own action row.
- **Popup:** a single 340px column. A header (brand, kill switch) and stacked sections, each padded 16px and separated by full-width hairlines; sections are never boxed. Inside Quick actions a hairline inset within the section's padding separates the copy-link action from the ghost mode row. A full-width footer button closes the column.
- **Dashboard:** the sticky top bar holds the brand, search and pause switch. Grouped section links sit beside the content. At 900px and below, a section picker replaces the sidebar and search moves to its own row. Scroll clearance follows the measured top bar height. Feature cards show their main controls with Options and Compatibility disclosures below.
- **Rhythm:** 4, 8, 12, 16, 24, 32px. Setting rows pad 12px vertically; dashboard groups pad 24px; popup sections 16px. The in-page UI keeps its own finer steps: 14px row gutters and confirmation padding, 20px panel padding, 14px from the panel title to the proof row, 10px between the total and its label, 8px from the proof to the status line, 12px between the question and the confirmation buttons.
- **Rows:** label and explanation on the left, control on the right, aligned to the top of the label.

## Elevation & Depth

Flat, and drawn with lines. Every surface is black; separation comes from 1px Hairline rules between rows, around groups and around floating objects, stepping to Raised Hairline on hover. In-page objects draw their outlines as inset box-shadows (`inset 0 0 0 1px`) so an outline never moves layout. Only the two objects that float over Instagram's content carry a true shadow, a black drop that is invisible against black and separates them from Instagram's darker-grey grounds. Switch thumbs are flat; nothing else has a shadow.

### Shadow Vocabulary
- **Floating panel drop** (`box-shadow: inset 0 0 0 1px #2a2a2e, 0 16px 48px rgba(0, 0, 0, 0.8)`): the ghost panel.
- **Confirmation drop** (`box-shadow: inset 0 0 0 1px #2a2a2e, 0 16px 40px rgba(0, 0, 0, 0.8)`): the confirmation box, which opens over posts and stories.

### Named Rules
**The Hairline Depth Rule.** Depth is a line, not a fill. To separate two things, draw #2a2a2e between them; to lift one on hover, step its line to #3a3a40. Never lift a surface by lightening it.

## Shapes

Softly rounded rectangles with hairline edges; full pills only for switches, badges and the speed button.

- **Small (6px):** text inputs, selects, dashboard nav links, the brand mark, the skip link.
- **Medium (10px):** buttons (the confirmation box's included), the search field, the preview box and the dashboard's delete confirmation, the injected copy-link control.
- **Large (14px):** dashboard setting groups, the profile bar, search results, the in-page confirmation box.
- **In-page (12px and 16px):** the Ghost button, signals list and switch track use 12px corners. The floating panel uses 16px corners.
- **Pill (999px):** switch tracks, badges, and the speed button (14px on its 28px height); the switch thumb is a circle.
- **Icons:** drawn SVG on a 24px grid, 2px strokes, round caps and joins, no fills, colored by currentColor; 24px for the ghost and the copy-link control, 18px inside buttons, search and the capsule chevron, 16px for the dashboard's info mark, the disclosure chevron and the select chevron. Selects and disclosures use these drawn chevrons, never the operating system's.

## Components

### Buttons
Quiet and outlined; one Ink slab per context for the main action.
- **Shape:** gently rounded (10px), 36px minimum height, 16px side padding, 8px gap to an 18px icon.
- **Default:** True Black with a Hairline border and Ink label (Label type).
- **Hover / Focus:** border steps to Raised Hairline and the fill to Pointer Wash over 140ms; focus adds the 2px Focus Lilac ring at 2px offset.
- **Primary (the main action):** Ink fill and border with a black label; hover turns the fill Pure White. Used for Copy clean link in the popup, Resume InstaHost in the paused banner, and Save and Create in profiles.
- **Primary, disabled:** a quiet outline, never a faded slab: Hairline border, no fill, Muted Ink label, full opacity, not-allowed cursor (Copy clean link when no post is open).
- **Danger (confirming):** Danger Coral fill with black text; hover brightens by 8%. Used only for the final destructive confirmation.
- **Quiet danger (asking):** the default button with Danger Coral text; hover turns the border coral.
- **Disabled (other buttons):** 50% opacity, not-allowed cursor.
- **Link button:** Ink, 13px semibold, underlined in Raised Hairline at a 3px offset; the underline turns Ink on hover ("Manage profiles and accounts").

### Switches
One switch, drawn the same on every surface.
- **Shape:** 40 by 24px pill, 18px circular thumb inset 3px, 16px travel; no shadow.
- **Off / On:** off is a Hairline track with an Ink thumb; on is a Signal Violet track with a black thumb.
- **Motion:** the track color changes over 140ms; the thumb slides over 140ms in the popup and dashboard and 180ms in the ghost panel, on the shared curve.
- **Disabled or blocked:** 40% opacity in-page, 45% in the popup and dashboard.
- **Semantics:** a button with `role="switch"` and `aria-checked`, labelled by its row's label.
- **No switch:** a feature that cannot be turned off on its own (OLED dark) shows the words "Always on" in 13px semibold Muted Ink where the switch would sit; it never draws a locked switch.

### Setting Rows
The working unit of every surface: a list, not a tile.
- **Structure:** rows stack with no box of their own; every row after the first carries a Hairline top border; 12px vertical padding (8px in popup search results).
- **Left:** label (600, Ink), optional context line (Caption, muted), description (Description type), dependency note (Status type, Paused Amber). **Right:** the switch, aligned to the label.
- **Blocked:** when a dependency is off, the label drops to Muted Ink.
- **Dashboard feature groups** add, under the description: a row of badges, a compatibility line (16px info mark and 13px Muted Ink text) for any limitation, and an "Options (n)" disclosure behind a Hairline whose 16px muted chevron turns 90 degrees when open.

### Cards / Containers
- **Corner Style:** 14px for dashboard groups and the confirmation box; 12px for the in-page signals list; 16px for the floating panel.
- **Background:** True Black, always. A group is never filled.
- **Shadow Strategy:** none, except the two floating in-page objects (see Elevation & Depth).
- **Border:** 1px Hairline.
- **Internal Padding:** 24px (dashboard group), 20px (ghost panel), 14px (confirmation box), 16px (preview box), 12px by 16px (profile bar).

### Inputs / Fields
- **Style:** True Black, 1px Hairline border, 6px radius, 36px minimum height, 12px side padding, 13px regular Ink. Field labels sit above at 13px semibold with a 4px gap.
- **Select:** the input style with the native arrow removed and a 16px drawn chevron in Muted Ink 10px from the right edge (32px right padding); options list black on Ink.
- **Search:** 38px tall, 10px radius, an 18px muted search icon 10px from the left and 36px of left padding; Muted Ink placeholder. The dashboard search shows a "/" key hint in a 4px-radius hairline box set in mono.
- **Hover / Focus:** hover turns a text input's or select's border Muted Ink (the search field keeps its Hairline); focus is the global 2px Focus Lilac ring.

### Badges
- **Style:** 22px pill, 8px side padding, Status type, True Black with a Hairline border, Muted Ink text. No badge is tinted.
- **Use:** feasibility ("Browser equivalent", "Partly supported") and per-browser verification ("Chrome: tested on sample pages, live check pending") beside each dashboard feature. The "Editing" marker in the profile list is the same pill with Ink text.

### Navigation
- **Dashboard category nav:** a 220px column, sticky 88px from the top; links are 14px regular Ink on black with 8 by 12px padding and 6px radius, Pointer Wash on hover, and a muted 12px tabular count at the right edge.
- **Top bar:** sticky, True Black, a Hairline along its bottom. The brand reads "InstaHost" at 600 with "settings" at 400 in Muted Ink.
- **Skip link:** hidden above the page until focused, then shown as a violet chip with black text; it exists only in the focus state.

### Kill Switch
- A label (600) over a Status line, with a switch at the right. The status reads "Active on Instagram" in Muted Ink while InstaHost runs and turns Paused Amber while paused. It heads the popup and sits at the right of the dashboard's top bar.

### Ghost Capsule (signature)
The Ghost button measures 48 by 51px in True Black with 12px corners and a Hairline outline.

- The 26px top target toggles Ghost mode. The 24px lower target opens its options. An inset divider separates them, and each target uses Pointer Wash on hover.
- While Ghost mode is on, the icon, outline and divider turn violet. The count appears in the top-right corner and displays up to 99+. The panel shows the exact number.
- An amber exclamation mark indicates that the tab needs a reload.

### Ghost Panel (signature)
Proof beside every switch.
- **Frame:** 340px wide, 20px padding, 16px radius, True Black with the floating panel drop. It rises 6px and fades in over 180ms.
- **Head:** the Panel Title with the master switch at the right.
- **Proof row:** while ghost mode is on and the page hook is loaded, the held-back total for this tab in Proof type, with "held back on this tab" in 14px Muted Ink, baseline-aligned 10px after it, 14px below the title.
- **Status line:** 14px Muted Ink with pretty wrapping (`text-wrap: pretty`), 8px below and 16px above the list; it is a live region and also carries the reload instruction when needed.
- **Signals list:** one 12px-radius hairline-outlined list. Each row is at least 52px tall with 14px gutters: signal name (regular), count, switch. A signal that is on while ghost mode is on shows its count, zero included, at 15px semibold Ink in tabular numerals followed by " held" at 13px regular Muted Ink; otherwise the count is blank. Row switches are disabled while ghost mode is off.
- **Notice:** 12px Muted Ink, 14px below the list: the claim is not yet verified on Instagram.

### Confirmation Box (signature)
A question beside the button that was pressed.
- **Frame:** 220 to 280px wide, 14px padding, 12px gap, 14px radius, True Black with the confirmation drop. It rises 4px and fades in over 160ms.
- **Question:** 15px semibold Ink, naming the action it confirms ("Like this post?", "Unfollow this account?").
- **Actions:** right-aligned, 8px apart, 34px tall, 14px side padding, 10px radius, In-page Action type. Cancel is an inset Hairline outline on black with an Ink label, stepping to Raised Hairline and Pointer Wash on hover. The action is an Ink fill with a black label naming the verb (Like, Follow, Unfollow, Post), turning Pure White on hover.
- **Behavior:** focus starts on Cancel, so a repeated Enter or Space cannot perform the action the box exists to stop; Escape cancels and returns focus to the pressed control; a click elsewhere or a scroll leaves the action undone. It is an `alertdialog` labelled by its question.

### Copy-link Control (injected into Instagram's rows)
- **Style:** a 40px square, 8px padding, 10px radius, no background and no border. It takes Instagram's own icon color through currentColor, and hovers by dimming to 60% opacity over 140ms on the shared curve, the way Instagram's own icons do.
- **States:** a link icon at rest, a check after copying, an error icon on failure; 24px icons.
- **Focus:** the 2px Focus Lilac ring at 2px offset.
- **Labelled fallback:** where the icon slot is not found, the same control with a 6px gap and the text "Copy clean link" sits in a right-aligned bar at the end of the post (text at 600).

### Video Speed Button (injected onto Instagram's media)
Instagram's own on-video pill, beside its audio control.
- **Style:** 28px tall, at least 28px wide, 8px side padding, a full pill on the On-video Pill ground with a Pure White label in On-video type.
- **Visibility:** at 1x it is hidden until the video is hovered (shown at 90% opacity) or the button takes focus (full opacity, Focus Lilac ring); hovering the button itself brings it to full opacity. Once a speed other than 1x is chosen it stays shown at 90% on the deeper Set ground. It fades over 140ms.
- **Behavior:** each click steps through 1x, 1.25x, 1.5x, 2x and 0.5x; its clicks never reach Instagram's play and pause handlers.

### Hidden Content (Clean feed)
Clean feed draws nothing. A sponsored or suggested post, a suggested-accounts block, a Meta AI prompt or a Threads link it hides is removed from layout (`display: none`), and the feed closes up around it.

**The As-If-Nothing-Happened Rule.** Hidden content leaves no trace: no placeholder, no "hidden by InstaHost" stub, no collapsed bar, no count. Turning the feature off brings every item back in place.

### Motion
- **Duration:** 140ms for color, border, outline and opacity changes, the page switch thumb, the copy-link dim, the speed button's fade and the disclosure chevron; 160ms for the confirmation box's rise; 180ms for the panel rise and the in-page thumb slide; 200ms for the capsule chevron turn.
- **Easing:** cubic-bezier(0.16, 1, 0.3, 1), a quick decelerating ease-out, on every transition: `--ih-ease` in the popup and dashboard, the same curve inlined in every shadow root and injected stylesheet.
- **Reduced motion:** under `prefers-reduced-motion: reduce` the shared duration drops to 0ms and every in-page animation and transition is removed.

## Do's and Don'ts

### Do:
- **Do** rest every InstaHost surface on #000000, including menus, panels, inputs, setting groups and the confirmation box.
- **Do** separate with a 1px #2a2a2e hairline and step it to #3a3a40 on hover; draw in-page outlines as `inset 0 0 0 1px` box-shadows.
- **Do** reserve #8f89ff for switches that are on and the active ghost state, and #b3afff for the 2px focus ring at 2px offset.
- **Do** put the number beside the switch: a control that holds something back shows how many it held on this tab, in tabular numerals.
- **Do** give each context one main action as an Ink (#f4f4f6) slab with black text, and turn it into a hairline outline with Muted Ink text when it is unavailable.
- **Do** set type in the system stack at 400 and 600; carry hierarchy with size, weight and the step from #8d8d96 to #f4f4f6.
- **Do** dress controls placed on Instagram's content in Instagram's material: currentColor and a hover dim in its action rows, its translucent dark pill (rgba(38, 38, 38, 0.8)) with white text on its videos.
- **Do** draw an off in-page control without an outline at regular weight, and let "on" add the violet line and the semibold step.
- **Do** start focus on Cancel in any confirmation, and name the action on the confirming button.
- **Do** draw icons and chevrons as SVG on a 24px grid with 2px round strokes, including the chevrons of selects and disclosures.
- **Do** keep transitions between 140 and 200ms on cubic-bezier(0.16, 1, 0.3, 1), and turn them off under `prefers-reduced-motion`.

### Don't:
- **Don't** fill an InstaHost surface, card or group with grey; #121214 is a hover wash, never a resting background.
- **Don't** use violet for links, badges, brand tiles or action-button fills; violet means on.
- **Don't** fade a disabled main action to half opacity; it becomes an outline.
- **Don't** use uppercase or letter-spaced eyebrow labels; headings are sentence case.
- **Don't** add a third font weight.
- **Don't** lift a surface with a shadow; the ghost panel and the confirmation box, which float over Instagram's content, are the only exceptions, and their drop is black.
- **Don't** draw a locked or greyed switch for a feature that cannot be turned off; say "Always on".
- **Don't** leave a placeholder where hidden content was.
- **Don't** add decorative glass or backdrop blur.
- **Don't** give in-page UI a web font or a brand color; it sits among Instagram's controls in the system font and the shared neutral scale.
- **Don't** bring back the retired light theme or the dark violet palette (#4b44d6).
