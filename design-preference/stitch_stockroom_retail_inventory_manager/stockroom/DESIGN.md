---
name: Stockroom
colors:
  surface: '#f9faf5'
  surface-dim: '#d9dad5'
  surface-bright: '#f9faf5'
  surface-container-lowest: '#ffffff'
  surface-container-low: '#f3f4ef'
  surface-container: '#edeee9'
  surface-container-high: '#e8e9e4'
  surface-container-highest: '#e2e3de'
  on-surface: '#1a1c19'
  on-surface-variant: '#414943'
  inverse-surface: '#2f312e'
  inverse-on-surface: '#f0f1ec'
  outline: '#717972'
  outline-variant: '#c0c9c1'
  surface-tint: '#35684d'
  primary: '#064028'
  on-primary: '#ffffff'
  primary-container: '#24583e'
  on-primary-container: '#96ccab'
  inverse-primary: '#9cd3b1'
  secondary: '#5d5f5c'
  on-secondary: '#ffffff'
  secondary-container: '#e2e3de'
  on-secondary-container: '#636562'
  tertiary: '#523000'
  on-tertiary: '#ffffff'
  tertiary-container: '#724400'
  on-tertiary-container: '#ffb050'
  error: '#ba1a1a'
  on-error: '#ffffff'
  error-container: '#ffdad6'
  on-error-container: '#93000a'
  primary-fixed: '#b7efcc'
  primary-fixed-dim: '#9cd3b1'
  on-primary-fixed: '#002112'
  on-primary-fixed-variant: '#1b5037'
  secondary-fixed: '#e2e3de'
  secondary-fixed-dim: '#c6c7c3'
  on-secondary-fixed: '#1a1c1a'
  on-secondary-fixed-variant: '#454744'
  tertiary-fixed: '#ffddbb'
  tertiary-fixed-dim: '#ffb867'
  on-tertiary-fixed: '#2b1700'
  on-tertiary-fixed-variant: '#673d00'
  background: '#f9faf5'
  on-background: '#1a1c19'
  surface-variant: '#e2e3de'
typography:
  headline-xl:
    fontFamily: Inter
    fontSize: 2rem
    fontWeight: '600'
    lineHeight: 2.5rem
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: Inter
    fontSize: 1.5rem
    fontWeight: '600'
    lineHeight: 2rem
    letterSpacing: -0.015em
  headline-md:
    fontFamily: Inter
    fontSize: 1.125rem
    fontWeight: '600'
    lineHeight: 1.5rem
    letterSpacing: -0.01em
  headline-sm:
    fontFamily: Inter
    fontSize: 0.875rem
    fontWeight: '600'
    lineHeight: 1.25rem
    letterSpacing: -0.005em
  body-lg:
    fontFamily: Inter
    fontSize: 1rem
    fontWeight: '400'
    lineHeight: 1.5rem
  body-md:
    fontFamily: Inter
    fontSize: 0.875rem
    fontWeight: '400'
    lineHeight: 1.25rem
  body-sm:
    fontFamily: Inter
    fontSize: 0.75rem
    fontWeight: '400'
    lineHeight: 1rem
  label-md:
    fontFamily: Inter
    fontSize: 0.8125rem
    fontWeight: '500'
    lineHeight: 1.125rem
  label-sm:
    fontFamily: Inter
    fontSize: 0.6875rem
    fontWeight: '500'
    lineHeight: 0.875rem
    letterSpacing: 0.02em
  tabular-md:
    fontFamily: Inter
    fontSize: 0.875rem
    fontWeight: '500'
    lineHeight: 1.25rem
  tabular-sm:
    fontFamily: Inter
    fontSize: 0.75rem
    fontWeight: '500'
    lineHeight: 1rem
rounded:
  sm: 0.125rem
  DEFAULT: 0.25rem
  md: 0.375rem
  lg: 0.5rem
  xl: 0.75rem
  full: 9999px
spacing:
  gutter: 1rem
  gutter-compact: 0.5rem
  margin: 1.5rem
  margin-mobile: 1rem
  space-xs: 0.25rem
  space-sm: 0.5rem
  space-md: 0.75rem
  space-lg: 1rem
  space-xl: 1.5rem
---

## Brand & Style

This design system establishes a high-density, utilitarian inventory workspace engineered for retail managers handling home décor, aromatic goods, and curated gifts. Balancing the structural discipline of Stripe with the crisp, keyboard-first velocity of Linear, it delivers an uncluttered and trustworthy operational interface.

The visual style relies on functional minimalism: warm neutral surfaces, hairline framing borders, and precise typographic hierarchy. Emotional resonance centers on calm control, predictability, and artisan consideration. High-volume data operations (stock balancing, SKU tagging, catalog auditing) feel immediate and tactile without visual noise or excessive ornament.

## Colors

The palette is anchored by natural light neutrals and deliberate forest green accents:

- **Canvas & Surfaces:** Primary application background uses `#FBFBFA`, shifting to `#F7F7F6` for recessed panels, toolbars, and inactive segments. Interactive cards, sheets, and active table rows render in `#FFFFFF`.
- **Borders & Dividers:** Subtle separation is governed by `#E9E9E7` for default structural borders and `#E2E2DF` for active states, hover outlines, and data grid column dividers.
- **Brand & Primary Actions:** `#24583E` commands focal attention for primary commit actions, selection indicators, and filtered states, supported by `#1E4632` (pressed) and `#2E6F4E` (hover). Light tint fills use `#EBF3EE` and `#D8E8DE` for tags, badges, and selected item highlights.
- **Typography & Neutral Scales:** Deep charcoal `#1C1D1B` ensures uncompromising legibility on primary text, `#454744` serves secondary metadata, and `#737571` anchors muted labels, shortcut icons, and placeholders.
- **Feedback & Semantics:** Out-of-stock and critical warnings utilize crimson `#D33B27` with `#FDECE9` container tints. Low-inventory alerts and draft states leverage amber `#C27803` backed by `#FDF4E7`.

## Typography

The type scale strictly enforces `Inter` across all structural, administrative, and inventory levels. Data clarity is maintained through explicit OpenType configurations:

- Enable `tnum` (tabular numerals) and `cv05` across all price displays, SKU counts, barcode outputs, and inventory metrics to prevent layout shifts during inline edits or streaming syncs.
- `headline-xl` and `headline-lg` are reserved for top-level operational dashboards and bulk view summaries.
- Data tables, ledger rows, and drawer fields rely entirely on `body-md` and `tabular-md` for balanced vertical density and tight baseline alignment.
- Uppercase styling is restrained strictly to `label-sm` when designating SKU status tags, batch IDs, and column header titles.

## Layout & Spacing

The workspace uses a full-viewport, fixed-chrome layout architecture. The desktop configuration features an 8-column to 12-column dynamic work canvas bound between an ergonomic, 240px collapsible utility sidebar on the left and contextual slide-over drawers on the right.

- **Grid & Margins:** Desktop views anchor with a consistent 24px (`margin`) outer cushion. Table-heavy workspaces employ compact gutters (`0.5rem`) to maximize visible information per viewport, while visual merchandise grid views expand to standard gutters (`1rem`).
- **Data Density Rhythm:** Vertical pacing inside tables is set to a strict 36px or 44px row height. Padding within cells relies on `space-sm` vertically and `space-md` horizontally.
- **Breakpoints:** 
  - Mobile (`< 768px`): Sidebar retracts into a gesture-accessible sheet; topbar reduces to primary search with actions collapsed into an overflow menu; margins adjust to `1rem`.
  - Tablet (`768px – 1024px`): Sidebar defaults to an iconized rail (56px width); tables enable horizontal touch scrolling with sticky identity columns.
  - Desktop (`> 1024px`): Full utility sidebar expanded, split-pane drawer inspection enabled without occluding table rows.

## Elevation & Depth

Visual separation prioritizes precise 1px hairline rules (`#E9E9E7`) over dramatic dropped shadows. Tonal contrast between `#FBFBFA` and `#FFFFFF` creates the primary structural boundary.

- **Level 0 (Base Canvas):** `#FBFBFA` background, non-elevated.
- **Level 1 (Inline Surfaces & Cards):** Flat `#FFFFFF` fill framed by a crisp 1px border (`#E9E9E7`). On interactive card hover, elevation subtly transitions with an ambient micro-shadow: `0 1px 3px rgba(28, 29, 27, 0.04), 0 1px 2px rgba(28, 29, 27, 0.02)`.
- **Level 2 (Dropdowns, Menus & Tooltips):** Pure white container, 1px border (`#E2E2DF`), elevated with `0 4px 12px rgba(28, 29, 27, 0.06), 0 1px 3px rgba(28, 29, 27, 0.04)`.
- **Level 3 (Slide-Over Sheets & Context Drawers):** Bound to the right screen edge with a continuous 1px left border and a soft ambient blur falloff: `-4px 0 24px rgba(28, 29, 27, 0.05)`.
- **Level 4 (Modals & Critical Overlays):** Centered `#FFFFFF` dialog accompanied by a translucent scrim (`rgba(28, 29, 27, 0.3)` with 2px backdrop blur) and cast shadow: `0 12px 32px rgba(28, 29, 27, 0.08), 0 2px 6px rgba(28, 29, 27, 0.04)`.

## Shapes

This design system adheres to soft, compact corner geometry (`roundedness: 1`), reinforcing precision and industrial efficiency:

- Standard controls (text inputs, buttons, segmented toggles, dropdown triggers) feature a uniform 4px (`0.25rem`) corner radius.
- Cards, table wrappers, and presentation containers use 8px (`0.5rem`, `rounded-lg`).
- Modals, flyout dialogs, and slide-over panel headers use 12px (`0.75rem`, `rounded-xl`).
- Status indicator pills and thumbnail badges remain the sole elements supporting fully rounded caps (9999px) to communicate quick status categorization.

## Components

### Buttons
- **Primary:** Solid `#24583E` background, `#FFFFFF` text, 4px radius. Hover: `#2E6F4E`. Pressed: `#1E4632`. Height: 32px (compact) or 36px (standard). Padding: 0 12px.
- **Secondary:** `#FFFFFF` background, 1px `#E9E9E7` border, `#1C1D1B` text. Hover: `#F7F7F6` with border `#E2E2DF`.
- **Ghost/Tertiary:** Transparent fill, `#454744` text. Hover: `#F7F7F6`, `#1C1D1B` text.
- **Destructive:** Light tint `#FDECE9`, `#D33B27` text. Hover: Solid `#D33B27`, `#FFFFFF` text.

### Inputs & Search Bars
- Standard single-line field uses `#FFFFFF` fill, 1px `#E9E9E7` perimeter, 4px radius, 32px height. Focus transitions border to `#24583E` paired with a 1px outline offset.
- Topbar global search incorporates a built-in keyboard hint block (`⌘K` or `Ctrl+K`) rendered in `#737571` using `label-sm` font.

### Data Tables
- Header row: `#F7F7F6` background, 32px height, 1px bottom border (`#E2E2DF`), `label-sm` uppercase text in `#737571`.
- Table cell: 36px or 44px height, hairline bottom divider (`#E9E9E7`). Numerical values aligned flush right with tabular numbers enabled. Hovering on a row applies `#FBFBFA`.

### Status Badges & Chips
- Compact dimensions: 20px height, 4px or pill radius, `label-sm` typography.
- In Stock: `#EBF3EE` background, `#24583E` text, subtle 1px border in `#D8E8DE`.
- Low Stock: `#FDF4E7` background, `#C27803` text.
- Out of Stock: `#FDECE9` background, `#D33B27` text.

### Checkboxes & Selection Controls
- 16px square with 3px border radius. Unselected: 1px `#E2E2DF` border on `#FFFFFF`. Selected: Solid `#24583E` fill with sharp white checkmark icon.

### KPI & Metric Cards
- Background: `#FFFFFF`, 8px radius, 1px border (`#E9E9E7`). 
- Internal layout: Top row holds micro-label (`label-sm`) and contextual trend icon; middle row displays primary aggregate value using `headline-lg` with tabular figures; bottom row houses subtext comparisons in `#737571`.

### Slide-Over Drawers
- Positioned flush right, standard desktop width: 440px or 560px.
- Header includes item SKU, title, inline status badge, and dismiss key shortcut (`Esc`). Body separates operational groups with subtle dividers (`#E9E9E7`).