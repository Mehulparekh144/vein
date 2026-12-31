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
- **A color of the user** is a place on a wheel: the angle is the color, and the way from the middle is its strength. Vein gives it the same lightness as its own colors, so text stays readable. A color that a screen cannot show loses some strength.
- **Transparency** is 0 to 65%. The start is 30% on dark and 38% on light. More than 65% is hard to read on a picture.
- **Grain** is 0 to 100%, and 0 at the start. The points are one pixel of the screen. They are on the glass, below the text and the page.
- The color shows in few places: the wash on the glass with a soft light from above, the line beside the tabs, the dots of the spaces, the load line, the text cursor, and the one choice or button that is on. Without a page, the wash fills the whole window.
- **Ink** is white on dark and near-black on light. Strengths: 94% main, 78% body, 66% secondary. Text never goes below 66%. Small text on a fill has 78%. A test checks 4.5:1 on all 16 washes and on 432 colors of the wheel, at the place with the most light, and 3:1 for the line of each group color on each wash.
- **Fills** are ink at 7% hover and 12% pressed. The address is a field: 8% fill, 12% below the mouse, and a border of 10%. A pinned tab is a tile: 9% fill, 13% below the mouse, 16% and a border of 1.5 pt in the color of the space when it is active. The active tab has no surface: the line is thick beside it and its name is heavier.
- The GPU mixes colors in linear light. Use `Look.fill` for a layer of ink and `Look.ink` for text, never a plain alpha.
- A white site icon gets a dark plate on light. A black one gets a white plate on dark.
- Something went wrong = `Look.warn` (`#FFB340` dark, `#B25000` light), with a triangle and text. Never the color of a space, because a space can be red or green. All other notices have an icon in ink.

## Typography

SF Pro only, the system font. Body is 13 pt, as in every Mac sidebar. No capital-letter labels. Numbers that change use equal-width digits.

## Layout

- Sidebar 248 pt. Page card inset 8 pt on three sides.
- Rows 34 pt high, 2 pt apart. Icons 16 pt. All targets are 28 pt or more, only a dot of a space is 20 pt wide.
- The corner of the page card has the same center as the window corner: 26 pt minus the inset of 8 pt = 18 pt on macOS 26, 12 pt before it.
- The name of the space starts at 16 pt. The address and the pinned tiles start at 8 pt. Text in the settings starts at 28 pt.
- The line is 10 pt from the left end of the rows. A row starts 4 pt after the line, or after the branch of its group. Text starts 8 pt after that, or after the icon.
- Order in the sidebar: window buttons and navigation, address with the extensions button, pinned tabs, groups, tabs, new tab, cards of plugins. The last row, 36 pt, has the name of the space, the downloads when there are some, a dot for each space and the plus.
- Pinned tabs are tiles of 73 × 36 pt, three in a row, with 6 pt between them. A pinned tab is a place, so its icon is enough.

## The line

One line runs down beside the tabs, in the color of the space. It is the sign of Vein: a vein with branches.

- An open group is a branch: the line swings out 14 pt with two round arcs, runs beside the tabs of the group in the color of the group, and comes back.
- A closed group is a ring on the line, with the number of its tabs at the end of its row.
- The active tab is the thick part, 6 pt. The other half of a split view is 3 pt. All else is 1.5 pt.
- The line ends in the plus of "New Tab". A space without tabs has only the plus.
- With the sidebar hidden, there is no line.
- The branch, the ring and the thick part say the same as the colors, so nobody needs the colors.

## Elevation and depth

Three levels: glass, card, floating panel. Only floating panels have a wide shadow. All of them are native Liquid Glass above the page, with a native shadow: Blood draws a wide shadow with a step at the corners. The command bar, the settings, questions, notices, downloads and the find bar use it. When macOS has less transparency, they are solid. Never put glass on glass.

## Shapes

Continuous corners in the window. Floating panels have round corners, because the glass has them. Inner radius = outer radius - padding. The command bar has 22, its padding is 8, its rows have 14.

## Components

| Component | States |
|---|---|
| Name of the space | at the bottom, 13 pt medium as a tab; the name of a profile is below it in 11 pt; with the mouse on a dot it shows the name of that space at 66%; a right click opens the menu of the space |
| Color wheel | a drag moves the knob, 22 pt, and the window follows at once; a click on one of the eight colors lets the knob glide there |
| Dot of a space | 7 pt in the color of the space, 9 pt below the mouse; the dot of this space is its icon. The target is 20 x 28 pt. With more than five spaces the dots are smaller and closer |
| Tab row | rest, hover (close button fades in), active (the thick part of the line, a heavier name), loading (ring replaces the icon), asleep (icon at 55%), dragged (lifts), playing (three bars after the site icon), muted (a crossed-out speaker in the same place). A click on the sign turns the sound off or on |
| Pinned tab | rest, hover, active (a stronger fill, and a border in the color of the space), loading, asleep, playing and muted (the same sign beside the icon) |
| Icon button | 28 pt; rest 78% ink, hover fill, pressed fill, disabled 34% |
| Text button | 28 pt, radius 8; 32 pt, radius 9 next to a field; round in a notice |
| Address | a field of 34 pt, radius 10, with a magnifier when it is empty; it shows the site only, in full when it fits; a sign comes only when the page is not secure; hover shows the copy button; click opens the full address in the command bar |
| Command bar | field 58, rows 44, the picked surface glides between rows, one right-hand hint on the picked row |
| Extensions button | a puzzle piece at the end of the address row, 28 pt; only when the profile has extensions. A click opens a menu below it: one line with the icon and name for each extension (gray when off), "Manage" with options, on or off and remove for each one, and "Get Extensions…" |
| Extension popup | below the address row, radius 12, the size of its page, on glass with a native shadow |
| Card of a plugin | on a fill of 6%, radius 12, padding 6; a picture of 36 pt, a name (13 pt semibold) and one line (11 pt); below it a line in the color of the space for the place, then buttons of 28 pt and the volume in ink. A click on the text shows its tab |
| Tab switcher | cards on one glass panel in the order of last use; the picked card is raised |
| Split view | two page cards with a gap of 8 pt; the active one has a line in the color of the space |
| Tab group | open: a branch of the line; closed: a ring and the number of its tabs. Both have the color of the group |
| Ad counter | a shield and a number in the address row; a click opens a menu that tells what it blocked and lets ads load on this site; the shield is crossed out when they can; next to a long name the shield waits for the mouse |
| Web app window | a native window with a title bar and no sidebar; the title shows the address too when the page is not a part of the app; questions come as sheets |
| Notice | one line, 2 s, or 6 s with its one action |
| Question of a page | top left of the page; the site, what it wants, "Don’t Allow" and "Allow" |
| Downloads | a button beside the dots opens the list above it; a ring on the button shows the progress of all files |
| Settings | 720 x 582 glass panel, five parts at the left: General, Colors, Quick Words, Shortcuts, Plugins. Colors has a wheel of 160 pt, the eight colors, and two lines with a knob of 16 pt. It has no shade behind it, so the user sees the window change. The Media Player is the first row, with a line of help. A plugin has one row: icon, name, a button to remove it, and a switch |
| Window without a page | the logo and three rows; the first time with one line of help for each row; a private space says what it keeps |

The logo is five bands in reds that make one swing, like sheets of paper on dark plum. A picture of 32 px or less has three wider bands without shadows. On the start screen the bands are white, on a tile in the color of the space. `tools/icon.swift` draws all the files.

Icons are SF Symbols at medium weight. Site icons are the real ones. A site without an icon gets its first letter on a soft tile.

## Motion

Springs with no bounce, except where a hand lets go. Every motion can be interrupted. Values are in `src/ui/theme.blood`.

| Moment | Motion |
|---|---|
| Tab switch | The page changes in the same frame. The thick part flows along the line, also through a branch: its front end leads (150 ms), its back end follows (220 ms). With a key it is there at once. |
| Tab opens or closes | A new row fades in, and a closed one goes at once. The rows below and the line move with one 300 ms spring, so they stay together |
| New active tab outside the visible list | The list glides to it (280 ms), with one more row above or below it. The wheel moves the list at once. |
| Space switch | The name and the list slide 28 pt from the side of the space and fade in, 280 ms. The old ones go at once, and the wash blends. The dot grows into the icon of the space from 60% of its size, 250 ms |
| Mouse on a dot | The dot grows, and the name fades to the name of that space, 150 ms. From dot to dot the name changes at once |
| Group fold | The branch goes back into the line and becomes a ring, or grows out of it. The rows go at once, and the list closes the gap with the line |
| Command bar, settings | Complete and ready for typing in the first frame. Only the shade behind fades in. All of it fades out. The picked surface glides between rows. |
| Quick word | The search icon turns into the icon of the site (0.3 s), a thin line in its colors runs under the field (0.4 s), and the whole bar takes a little of the color. It all runs back when the word goes. |
| Extension popup | Fades in after its page has a size (120 ms). It goes at once. |
| Tab with sound | Three bars flow from height to height, each in its own order and at its own speed (a round takes 1.8 to 2.6 s), so a bar never stops. They end with the sound. Core Animation moves them, so Vein draws no frame for them. Below the mouse they turn into a speaker. |
| Card of a plugin | Rises from the lower edge and fades in, 280 ms, while the list makes room. It goes faster than it comes. A new text and a new picture fade in. The symbol of a button shrinks to 70% and fades while the new one grows, 200 ms. A line gets thicker below the mouse, 150 ms, and goes with the hand at once |
| Load line | Follows the real progress, then fades |
| Sidebar | Slides in 280 ms, out in 230 ms. The page moves with it. A site lays out one time only: before the page grows, or after it became smaller. |
| Hidden sidebar | Slides above the page while the mouse is at the left window edge. The window buttons come and go with it. |

Reduce Motion: no movement, only fades. Reduce Transparency: a solid wash.

## Website

`site/` is one short, quiet page. It says one thing: make it yours. The visitor changes the color of the page in the first view, so the page proves it.

- **Color:** one flat color and a warm white. It starts in blood red. The slider changes only the angle of the color, so the text has a contrast of 5 or more on each color. `tests/site.mjs` checks that.
- **Type:** Anybody, wide, for the headlines. Mona Sans for text. The files are in `site/fonts` with new names, as their license asks.
- **Pictures:** three windows in one strip: colors, command bar, split view. Each one has a different color. `tools/showcase.mjs` takes them again after a change of the UI.
- **Two things to try:** the slider for the color, and the command bar with the words and the rules of the app. After the first new color, the headline says "Now it's yours."
- **Motion:** each movement shows a fact. The start comes in as one wave, one time. The strip swipes. The slider moves a little and comes back, so the visitor sees what it does. Headlines rise once.
  - Only `transform`, `opacity` and `clip-path` move. Curves: `--out` to come in, `--in-out` to move across.
  - A person can stop each movement: a new press or a key wins at once.
  - With reduced motion there are only fades.
- **Not there:** shadows, gradients, cards, motion that follows the scroll, a picture for each feature. Each new part must replace an old one.

## Do and do not

- Do let the page be the brightest thing in the window.
- Do show a shortcut where a person looks for the action.
- Do not animate typing, scrolling or a tab switch.
- Do not add a border and a wide shadow to the same element. Exception: on dark, a floating panel has a 0.5 pt light edge, because a shadow does not show there.
- Do not animate what a person starts with a key and does many times a day: the next tab, the command bar, the settings.
- Do not use color without an icon, text or position that says the same.
