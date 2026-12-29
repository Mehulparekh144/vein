# Vein: Spec, version 2

Last updated: 2026-12-29. `PRODUCT.md` says for whom and why. `DESIGN.md` says how it looks and moves. `docs/RESEARCH.md` has the sources and the critique.

A finished, fast macOS browser. Blood holds the logic and the native UI. Chromium draws the pages. It needs macOS 15 and Apple silicon.

## 1. Decisions

| Topic | Decision | Why |
|---|---|---|
| Engine | CEF 158 (Chromium 158.0.8127.108), minimal build | A full Chromium build needs Xcode and about 100 GB of disk |
| Language | Blood 0.0.25, with Objective-C in `native/` | User request. CEF has a C API and AppKit needs Objective-C. |
| UI | Blood `pkg/ui` (GPU). No HTML in the browser UI | No extra process for the sidebar |

## 2. Features. Each one needs an automatic test or a picture.

| # | Feature | Behavior |
|---|---|---|
| 1 | Vertical tabs, groups, pins, spaces | From version 1. Pins are icon tiles. The raised surface flows to the active row. The list scrolls to a new active tab. |
| 2 | Look | Glass window in the color of the space. Light and dark follow macOS. Reduce Motion and Reduce Transparency work. |
| 3 | Site icons | Real icons, kept on disk. A site without an icon shows its first letter. |
| 4 | Command bar | Finds tabs, history, addresses, word binds and actions. Shows the shortcut of an action. Fast typing loses no letter. |
| 5 | Navigation | Back and forward are gray when they cannot work. Reload changes to stop. A load line shows the real progress. |
| 6 | Find and zoom | `cmd+f`, next, previous, count. `cmd+plus`, `cmd+minus`, `cmd+0`. |
| 7 | Menus | macOS menu bar with all actions. Right-click menus for the page, tabs, groups and spaces. Each command has one name in all places. |
| 8 | Drag | Move a tab in the list, into a group, or to the pins. |
| 9 | Spaces | Name, color and icon for each space. |
| 10 | Downloads | Progress, stop, open, show in Finder. |
| 11 | Permissions | Camera, microphone, location, notifications: one question for each site, the answer stays. |
| 12 | Sign-in and errors | A panel for HTTP sign-in. An error page with a clear reason and "Try again". |
| 13 | Private space | No history, no files on disk, separate cookies. |
| 14 | Sound | A speaker icon on the tab. One click mutes it. |
| 15 | Settings | Appearance, search engine, word binds and shortcuts, blocker. All in one panel, also as text files. |
| 16 | System | App icon, links from other apps, default browser question, "Open in another browser", DMG. |
| 17 | Blocker | Blocks known ad and tracker hosts. One click turns it off for a site. |
| 18 | First start | A short welcome with the three shortcuts that matter. |
| 19 | Full screen | A page can fill the screen. Escape, a tab switch and a closed tab all end it. |
| 20 | No lost data | A page with changes asks before its tab closes. Quit saves the session, also while a page asks a question or shows a popup. |
| 21 | Links | `cmd`+click and middle click open a tab in the background. A script can use the tab that it opens. A mail or call link asks before another app opens. |

## 3. Binds file

Path: `~/.config/vein/binds`. Vein writes the default file on the first start.

```
# word  address. {} = your text as a path. {q} = your text as a search value.
gh   https://github.com/{}
ghs  https://github.com/search?q={q}
key cmd+t command-bar
```

- `gh` alone opens the site root. User lines override the defaults with the same word or shortcut.
- A default that is not in the file comes back. `gh off` and `key cmd+s off` turn a default off. The word `?` cannot be off.
- The sidebar shows the line number of a bad line. Vein reads the file again when its window gets the focus.

## 4. Speed rules

1. A restored tab does not load until the user opens it.
2. The sidebar and the command bar are native. They use no renderer process.
3. An animation never delays typing or a tab switch.

Measured on 2026-12-29 with `node tests/speed.mjs`: M4, 16 GB, release build, 100 tabs in the sidebar, 5000 history rows, local pages.

| Metric | Target | Median (worst) |
|---|---|---|
| Start to window | < 300 ms | 196 (206) ms, 10 starts |
| Start to running Chromium | < 500 ms | 247 (257) ms |
| Start to first paint of the page | none | 329 (344) ms |
| First start after a build | < 500 ms | about 2 s on 2026-12-28. **Misses the target.** |
| `cmd+t` to the bar | < 16 ms | 15 (21) ms. **The worst case misses the target.** About 4 ms with one tab. |
| Switch to a loaded tab, to its first frame | none | 14 (27) ms |
| Switch to a different space, to the first frame | none | 13 (24) ms |
| Suggestions for one key press, 200 tabs, 5000 history rows | < 2 ms | 0.3 to 0.8 ms mean, 1.98 ms worst, on 2026-12-28 |
| Memory with 1, 10, 20 loaded tabs | none | 377, 783, 1117 MB |
| CPU at rest with 10 loaded tabs | none | 2.0 % of one core |

The test window is behind the desktop picture. The speed of the motion on a real screen is not measured.

## 5. Limits that Vein cannot remove

- **No H.264 or AAC.** The free CEF build has only VP9, AV1 and Opus. Sites that send only MP4 video do not play. YouTube plays. A custom CEF build would fix this.
- **No Widevine.** Netflix and similar sites do not play.
- No Chrome extensions, no passkeys, no sync. The app has no Apple Developer signature, so macOS shows a warning on a different Mac.
