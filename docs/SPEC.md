# Vein: Spec, version 2

Last updated: 2026-12-31. `docs/PRODUCT.md` says for whom and why. `docs/DESIGN.md` says how it looks and moves. `docs/RESEARCH.md` has the sources and the critique.

A finished, fast macOS browser. Blood holds the logic and the native UI. Chromium draws the pages. It needs macOS 15 and Apple silicon.

## 1. Decisions

| Topic | Decision | Why |
|---|---|---|
| Engine | CEF, minimal build. The version is in `tools/cef.pin` | A full Chromium build needs Xcode and about 100 GB of disk |
| Language | Blood 0.0.25, with Objective-C in `native/` | User request. CEF has a C API and AppKit needs Objective-C. |
| UI | Blood `pkg/ui` (GPU). No HTML in the browser UI | No extra process for the sidebar |

## 2. Features. Each one needs an automatic test or a picture.

| # | Feature | Behavior |
|---|---|---|
| 1 | Vertical tabs, groups, pins, spaces | From version 1. Pins are icons on tiles, three in a row. One line runs beside the tabs: groups are branches, and the thick part flows to the active tab. The list scrolls to a new active tab. |
| 2 | Look | Glass window in the color of the space. Light and dark follow macOS. Reduce Motion and Reduce Transparency work. |
| 3 | Site icons | Real icons, kept on disk. A site without an icon shows its first letter. |
| 4 | Command bar | Finds tabs, history, addresses, word binds and actions. Shows the shortcut of an action. Fast typing loses no letter. |
| 5 | Navigation | Back and forward are gray when they cannot work. Reload changes to stop. A load line shows the real progress. |
| 6 | Find and zoom | `cmd+f`, next, previous, count. `cmd+plus`, `cmd+minus`, `cmd+0`. |
| 7 | Menus | macOS menu bar with the main actions. Right-click menus for the page, tabs, groups and spaces. Each command has one name in all places. |
| 8 | Drag | Move a tab in the list, into a group, or to the pins. |
| 9 | Spaces | Name, color and icon for each space. The name is in the last row of the sidebar, with one dot for each space beside it. |
| 10 | Downloads | Progress, stop, open, show in Finder. |
| 11 | Permissions | Camera, microphone, location, notifications and more: a site must ask. Settings → Permissions lists the permissions that stay, and one click takes one back. |
| 12 | Sign-in and errors | A panel for HTTP sign-in. An error page with a clear reason and "Try again". |
| 13 | Private space | No history, no files on disk, separate cookies. |
| 14 | Sound | Moving bars on each tab that plays. One click mutes it, and a crossed-out speaker shows that. |
| 15 | Settings | Appearance, search engine, word binds and shortcuts, blocker, plugins, permissions, history. Word binds and shortcuts are also a text file. |
| 16 | System | App icon, links from other apps, default browser question, "Open in another browser", DMG. |
| 17 | Blocker | Blocks known ad and tracker hosts. One click turns it off for a site. |
| 18 | First start | A short welcome with the three shortcuts that matter. |
| 19 | Full screen | A page can fill the screen. Escape, a tab switch and a closed tab all end it. |
| 20 | No lost data | A page with changes asks before its tab closes. A change of the profile asks before it closes a page with typed text. Quit saves the session, also while a page asks a question or shows a popup. Delete Space and `cmd+q` do not ask. |
| 21 | Links | `cmd`+click and middle click open a tab in the background. A script can use the tab that it opens. A mail or call link asks before another app opens. A new foreground tab from a web app or another app brings the main window to the front. |
| 22 | Tab switcher | `ctrl+tab` goes through the tabs in the order of their last use. A panel shows them while the keys are down. |
| 23 | Split view | Two tabs side by side, with a line that moves. From the command bar, the menu of a tab, or a drag to a half of the page. |
| 24 | Group colors | A new group gets a color that no other group of the space has. |
| 25 | Quick word look | The command bar takes the icon and the colors of the site when the user types a quick word. |
| 26 | Profiles | A space can have its own cookies, sign-ins, site data and history. |
| 27 | Other browsers | Import of bookmarks and history from Google Chrome, Arc, Brave, Edge, Vivaldi and Chromium. From Arc also spaces, folders, pinned tabs, open tabs and favorites. Export of the tabs as a bookmarks file. Vein changes nothing in the data of the other browser. |
| 28 | Extensions | Install from the Chrome Web Store after a question that says what it can do. One button in the address row with a menu for all of them, and a popup for each one. Their shortcuts work, and their lines show in the right-click menu of a page. The usual functions and events for tabs. New versions each day. |
| 29 | Update | Vein looks for a new release each day, downloads it and checks it. Then the sidebar has a line. One click installs it and starts Vein again with the same tabs. When macOS does not allow the change, the line opens the website. A Vein that was built from source also tells when a newer Chromium is ready, and one command installs that. |
| 30 | Clear data | One command removes history, cookies, page data, permission answers and extensions. |
| 31 | Local development | The command bar shows the servers that run in the folders of the user. `:3000` opens a port. A page of a server that does not run opens when the server starts. A local server may make its own certificate. |
| 32 | Web apps | "Install as App…" makes an app of a site, with the name, icon and start page that the site gives. It opens in a window of its own and uses the cookies of its profile. A link that leaves the site opens as a tab. |
| 33 | Sleeping tabs | A tab without use for 4 hours closes its page and stays in the sidebar with a lighter icon. A click loads it again. A page that the user would miss stays awake. One switch turns it off. |
| 34 | Plugins | "Add Plugin…" takes a folder with an extension of your own, after the same question. It works in the profile on the screen. The settings turn it on or off and remove it. The private space has none. |
| 35 | Cards of plugins | A plugin can show one card at the bottom of the sidebar: a picture, two lines of text, a place line, a volume and buttons. The card goes with the page or the plugin that shows it. `PLUGINS.md` tells how. |
| 36 | Media Player | A plugin of Vein. When a page plays media with sound, a card shows its picture, name and artist, with previous, play, next, the place and the volume. A page without its own previous and next moves 10 seconds. The newest sound is on top. The card stays for 5 minutes after a pause. A click on the name shows the tab. The settings turn it off. |
| 37 | Colors | Settings → Colors: a wheel, the transparency of the glass and grain, for each space. "Reset" gives the look of a new space. |
| 38 | Reports | Help → Report a Problem… shows a field for the words of the user, the versions and the log of the last crash. Send gives them to the server of `REPORTS.md`, which makes a public issue. The question says that everybody can read it. The user needs no account. After a crash, the next start asks one time. A picture of the window is a choice. Nothing leaves the Mac before Send. When the server does not answer, the question comes again with the same words. |
| 39 | A page that stops Vein | When Vein crashes two times in a row in the first minute, with the same tab on the screen, the next start does not load this tab. It shows "Vein stopped on this page". The tab keeps its name and address. "Try Again" and `⌘R` load it. When Vein then crashes again, the next start shows the page at once. |
| 40 | Tabs by number | `cmd+1` to `cmd+8` select that tab of the space, in sidebar order. `cmd+9` selects the last tab. |
| 41 | Pinned address | A pinned tab keeps the address that it had at the pin. Its menu has "Go to Pinned Address" when the tab shows a different page. |
| 42 | Tab names | "Rename Tab…" in the menu of a tab. The name stays when the title changes, and after a restart. An empty name shows the page title. |
| 43 | History | `cmd+y` opens Settings → History for the profile on the screen. Search, open a page, remove one page, or remove all found pages with two clicks. The private space has none. |
| 44 | No passwords of links | The session file and the tab titles do not get the user name and password of a link. |

## 3. Binds file

Path: `~/.config/vein/binds`. Vein writes the default file on the first start. One comment line says that the shortcuts of an old Vein were changed. It stops a second change.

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
4. Vein writes the history file only when the history changed. A new title alone is saved after 5 seconds.

Measured on 2026-12-29 with `node bench/speed.mjs`: M4, 16 GB, 100 tabs in the sidebar, 5000 history rows, local pages.

| Metric | Target | Median (worst) |
|---|---|---|
| Start to window | < 300 ms | 196 (220) ms, 10 starts |
| Start to running Chromium | < 500 ms | 252 (282) ms |
| Start to first paint of the page | none | 363 (391) ms |
| First start after a build | < 500 ms | about 2 s on 2026-12-28. **Misses the target.** |
| `cmd+t` to the bar | < 16 ms | 15 (17) ms. **The worst case misses the target.** About 4 ms with one tab. |
| Switch to a loaded tab, to its first frame | none | 10 (18) ms |
| Switch to a different space, to the first frame | none | 10 (18) ms |
| Suggestions for one key press, 200 tabs, 5000 history rows | < 2 ms | 0.3 to 0.8 ms mean, 1.98 ms worst, on 2026-12-28 |
| Memory with 1, 10, 20 loaded tabs | none | 376, 780, 1123 MB |
| CPU at rest with 10 loaded tabs | none | 2.8 % of one core |

The test window is behind the desktop picture. The speed of the motion on a real screen is not measured.

## 5. Limits that Vein cannot remove

- **No H.264 or AAC.** The free CEF build has only VP9, AV1 and Opus. Sites that send only MP4 video do not play. YouTube plays. A custom CEF build would fix this.
- **No Widevine.** Netflix and similar sites do not play.
- No passkeys of this Mac (iCloud Keychain), no sync. Extensions have limits, see "Known issues" in `HANDOFF.md`. The app has no Apple Developer signature, so macOS shows a warning on a different Mac.
