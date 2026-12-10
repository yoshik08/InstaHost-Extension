---
name: InstaHost
description: "Part of Instagram: Instagram's dark palette on true black, Apple-clean layout, Attenly's faces."
colors:
  bg: "#000000"
  surface: "#0f0f0f"
  surface-raised: "#1c1c1e"
  elevated: "#262626"
  field: "#1c1c1e"
  border: "rgba(255, 255, 255, 0.09)"
  border-strong: "rgba(255, 255, 255, 0.16)"
  divider: "rgba(255, 255, 255, 0.07)"
  hover: "rgba(255, 255, 255, 0.06)"
  ink: "#f5f5f5"
  strong: "#ffffff"
  muted: "#a8a8a8"
  switch-off: "#3a3a3c"
  accent: "#0095f6"
  accent-fill: "#0074e0"
  accent-fill-hover: "#0a83f5"
  link: "#4cb5f9"
  focus: "#4cb5f9"
  in-page-elevated: "#262626"
  in-page-secondary: "#363636"
  success: "#58c322"
  danger: "#ff5c6c"
  danger-fill: "#ed4956"
  warn-text: "#ffc266"
typography:
  display:
    fontFamily: "Archivo, Geist, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "32px"
    fontWeight: 700
    lineHeight: 1.05
    letterSpacing: "-0.03em"
  section:
    fontFamily: "Archivo, Geist, -apple-system, sans-serif"
    fontSize: "24px"
    fontWeight: 650
    lineHeight: 1.15
    letterSpacing: "-0.02em"
  title:
    fontFamily: "Geist, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "16px"
    fontWeight: 600
    lineHeight: 1.3
  body:
    fontFamily: "Geist, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.45
  caption:
    fontFamily: "Geist, -apple-system, sans-serif"
    fontSize: "12px"
    fontWeight: 600
    lineHeight: 1.3
  in-page:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
    fontSize: "14px"
    fontWeight: 600
    lineHeight: 1
rounded:
  sm: "8px"
  md: "12px"
  lg: "16px"
  pill: "999px"
spacing:
  space-1: "4px"
  space-2: "8px"
  space-3: "12px"
  space-4: "16px"
  space-5: "24px"
  space-6: "32px"
  space-7: "48px"
---

# InstaHost design

North star: **part of Instagram.** Someone who lives in Instagram should not be able to tell where Instagram ends and InstaHost begins. The settings pages read like Instagram's own settings, drawn with Apple's restraint; the controls on instagram.com are drawn the way Instagram draws its own.

Replaces the neobrutalist world (2026-12-08) and the violet "one neutral scale" world before it (2026-12-07), on the owner's request of 2026-12-09: "remove the entirety of neobrutalism, a clean, rich, Apple-like UI, as if it were part of Instagram itself, in Attenly's font". Source of truth for tokens: `src/ui/tokens.css`.

## Two materials

1. **InstaHost's own pages** (popup, dashboard, Gallery, the lock screen). Attenly's faces, bundled in `public/fonts` under the SIL Open Font License and never fetched: **Geist** for all text, **Archivo** (variable, width axis) for page and section titles. True black ground (the owner prefers OLED black), near-black grouped surfaces with a hairline edge and 12px corners, Instagram's blue as the one accent.
2. **Controls placed on instagram.com** (`src/ui/inpage.ts`, `src/ui/control-styles.ts`, the ghost panel, menus, the confirmation box). Instagram's own font stack and Instagram's own materials, so they read as Instagram's:
   - buttons are Instagram's secondary button: 32px, 8px corners, a filled grey taken from the page's ink (`color-mix(currentColor 21%)`, so it follows light and dark mode), semibold 14px;
   - floating panels and menus are Instagram's dark menu: `#262626`, 16px corners, a soft drop (`0 4px 12px rgba(0,0,0,.25), 0 16px 40px rgba(0,0,0,.45)`), no hairline;
   - notes in the feed or a chat are a soft banner (`color-mix(currentColor 7%)`, 12px corners) with a secondary button;
   - controls in Instagram's action rows take Instagram's icon colour through `currentColor`;
   - the chat bar sits in the conversation's header, beside Instagram's own call and info buttons.

## Rules

- **True black.** Every page ground is `#000000`. Surfaces are near-black (`#0f0f0f`), raised fills `#1c1c1e`, Instagram's elevated grey `#262626` for menus and buttons.
- **One accent.** Instagram's blue `#0095f6` marks "on" (switch tracks), selection and focus. Filled buttons with white text use the deeper `#0074e0` so the text stays readable (4.6:1); links on black use `#4cb5f9`.
- **Hairlines, not borders.** Edges are 1px white at 7–16% alpha. No thick borders, no hard offset shadows, no square corners, no coloured tiles.
- **Instagram's navigation.** The dashboard's left navigation copies Instagram's: 44px rows, 22px icons, a soft wash on hover, bold label and heavier icon stroke for the current page. Group labels are small sentence-case captions.
- **Apple's restraint.** A large page title, generous space between sections (48px), grouped lists with hairline separators, disclosure rows with a chevron that turns.
- **iOS switches.** 44×26, a white thumb with a soft shadow, the blue track when on.
- **Type.** Geist 14px body, 16px semibold card titles, Archivo 24px section titles and 32–40px page titles, letter-spacing −0.02 to −0.03em on titles only. Antialiased text everywhere. Weights 400, 500, 600, 650/700 for titles.
- **Favourites** are a quiet round button with a drawn star, filled when on.
- **States.** Disabled actions are an outline, never faded. Focus is a 2px `#4cb5f9` ring. Motion is short (160–220ms), ease-out, and off under reduced motion.

## Don't

- Don't bring back the neobrutalist look (thick white borders, hard violet shadows, yellow fills, uppercase monospace labels) or the violet accent.
- Don't use a web font on instagram.com: injected controls use Instagram's own font stack.
- Don't fetch fonts or any other asset from the network.
- Don't put white text on `#0095f6` at body sizes; use `#0074e0`.
- Don't add a bar down one side of a box to mark selection; use a fill.
- Don't add decorative glass or blur.

## Evidence

- Live Instagram structure checked on 2026-12-09 in Chrome (TESTING.md, "Results by layer"): dark mode class `__fb-dark-mode`, background variable `0, 0, 0`, the chat header's button group, inbox rows without links.
- `npm run ui-audit` (contrast, target size, focus, overflow) passes with 0 errors in Chrome and Firefox on every surface; the smoke test checks the true black canvas, the absence of hard shadows and that Geist and Archivo load.
