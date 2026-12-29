---
name: Vein
colors:
  crimson: { dark: "#F27C7E", light: "#C13A46" }
  amber: { dark: "#E48D34", light: "#A45E02" }
  moss: { dark: "#64BC69", light: "#098926" }
  teal: { dark: "#26BBBB", light: "#0A8282" }
  azure: { dark: "#48ACF9", light: "#0177BC" }
  indigo: { dark: "#909AFE", light: "#5E61D2" }
  orchid: { dark: "#D781CF", light: "#A644A0" }
  graphite: { dark: "#A0A5AC", light: "#6D727A" }
typography:
  field: { family: "SF Pro", size: 19, weight: regular }
  title: { family: "SF Pro", size: 17, weight: semibold }
  body: { family: "SF Pro", size: 13, weight: medium }
  small: { family: "SF Pro", size: 11, weight: medium }
rounded: { row: 9, tile: 12, page: 12, sheet: 20, bar: 22 }
spacing: { grid: 4, inset: 8, row: 34, rowGap: 2, icon: 16 }
---

# Vein design system

## Overview

A sheet of tinted glass with one card on it. The glass is the window: native macOS glass, tinted by the space. The card is the page. The sidebar has no edge and no box, because it is the glass itself.

The scene: a person at a desk, day or night, with 30 tabs. So both light and dark exist, they follow macOS, and the sidebar stays quieter than the page.

## Colors

- **One color for each space.** Eight colors, all at the same lightness (OKLCH L 0.72 dark, 0.55 light), so no space is louder than another.
- The color shows in four places only: the wash on the glass with a soft light from above, the icon of the space, the load line, and the text cursor.
- **Ink** is white on dark and near-black on light. Strengths: 94% main, 78% body, 62% secondary. Text never goes below 62%. A test checks 4.5:1 on all 16 washes.
- **Fills** are ink at 7% hover and 12% pressed. Fields and pinned tiles are ink at 8% on dark and white at 45% on light. The active tab is a raised surface: ink at 17% on dark, white at 90% with a soft shadow on light.
- The GPU mixes colors in linear light. Use `Look.fill` for a layer of ink and `Look.ink` for text, never a plain alpha.
- A white site icon gets a dark plate on light. A black one gets a white plate on dark.
- Red is for errors only. A space with the crimson color does not change that rule: errors also have an icon and text.

## Typography

SF Pro only, the system font. Body is 13 pt, as in every Mac sidebar. No capital-letter labels. Numbers that change use equal-width digits.

## Layout

- Sidebar 248 pt. Page card inset 8 pt on three sides.
- Rows 34 pt high, 2 pt apart. Icons 16 pt. All targets are 28 pt or more.
- The page card has a 12 pt radius: close to the window corner minus the inset.
- Order in the sidebar: window buttons and navigation, address, pinned tiles, space name, groups, tabs, new tab, footer with downloads and spaces.
- Pinned tabs are icon tiles, four in a row. A pinned tab is a place, so its icon is enough.

## Elevation and depth

Three levels: glass, card, floating panel. Only floating panels have a wide shadow. The command bar is native glass above the page. Never put glass on glass.

## Shapes

Continuous corners. Inner radius = outer radius - padding. The command bar has 22, its padding is 8, its rows have 14.

## Components

| Component | States |
|---|---|
| Tab row | rest, hover (close button fades in), active (raised), loading (ring replaces the icon), asleep (icon at 55%), dragged (lifts) |
| Pinned tile | rest, hover, active, loading, asleep |
| Icon button | 28 pt; rest 78% ink, hover fill, pressed fill, disabled 26% |
| Address | rest shows the site only; hover shows the copy button; click opens the full address in the command bar |
| Command bar | field 58, rows 44, the picked surface glides between rows, one right-hand hint on the picked row |
| Toast | one line, 2.5 s, one action at most |
| Empty window | the mark, three shortcuts |

Icons are SF Symbols at medium weight. Site icons are the real ones. A site without an icon gets its first letter on a soft tile.

## Motion

Springs with no bounce, except where a hand lets go. Every motion can be interrupted. Values are in `theme.blood`.

| Moment | Motion |
|---|---|
| Tab switch | The page changes in the same frame. The raised surface flows to the new row: its front edge leads (150 ms), its back edge follows (220 ms). |
| Tab opens or closes | The row fades, the rows below move with a 300 ms spring |
| Space switch | The list slides 28 pt in the direction of the space and fades. The wash blends. 280 ms |
| Group fold | The arrow turns, the rows fade and close |
| Command bar | Ready for typing in the first frame. It drops 8 pt and fades in. Exit is faster. |
| Load line | Follows the real progress, then fades |
| Sidebar | Slides in 280 ms, out in 230 ms. The page moves with it. A site lays out one time only: before the page grows, or after it became smaller. |
| Hidden sidebar | Slides above the page while the mouse is at the left window edge. The window buttons come and go with it. |

Reduce Motion: no movement, only fades. Reduce Transparency: a solid wash.

## Do and do not

- Do let the page be the brightest thing in the window.
- Do show a shortcut where a person looks for the action.
- Do not animate typing, scrolling or a tab switch.
- Do not add a border and a wide shadow to the same element.
- Do not use color without an icon, text or position that says the same.
