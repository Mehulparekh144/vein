# Architecture of Vein

Vein is one Mac app with two halves.

- **Blood** has all rules, all state and all of the browser UI.
- **Objective-C** in `native/` connects Blood to Chromium (through [CEF](https://github.com/chromiumembedded/cef)) and to macOS.

The two halves talk through one narrow line: function calls go down, events come up. No part of the UI is a web page.

```mermaid
%%{init: {"flowchart": {"wrappingWidth": 320}}}%%
flowchart TB
    subgraph app["The app process"]
        direction TB
        ui["<b>Draw the window</b><br/>src/ui"]
        state["<b>Keep the state</b><br/>one App value, changed only by update()<br/>src/app"]
        rules["<b>Apply the rules</b><br/>tabs, quick words, ranking, files<br/>src/core"]
        native["<b>Connect to Chromium and macOS</b><br/>native"]
        ui -->|"Msg: click, key, drag"| state
        state -->|"the state of the next frame"| ui
        state <--> rules
        state ==>|"calls: vein_show(), vein_go() …"| native
        native ==>|"events: a queue and one byte in a pipe"| state
    end
    files[("<b>Files of the user</b><br/>session, history, icons, quick words")]
    subgraph chromium["The processes of Chromium"]
        direction LR
        page["<b>Pages</b><br/>one or more for each site"]
        gpu["<b>GPU</b>"]
        net["<b>Network</b>"]
        disk["<b>Storage</b>"]
    end
    rules --> files
    native <-->|"CEF"| chromium
```

## Folders

| Folder | Content | It may use |
|---|---|---|
| `src/core/` | Rules and files. Tests need no window. | almost nothing above it (see below) |
| `src/ui/` | What you see: sidebar, command bar, panels, settings, menus, colors | `core`, and the state in `app` |
| `src/app/` | Start, state, messages, events of Chromium | all |
| `native/` | `app.m` starts Chromium and has the event queue. `vein.h` names all that the native files share. | CEF, macOS |
| `native/pages/` | One page: open, close, blocker, questions, downloads, error pages, sound | |
| `native/extensions/` | Chrome extensions | |
| `native/mac/` | Mac parts: menu bar, glass, web apps, updates, import from other browsers | |
| `assets/` | Files that go into the app: icons, block list, helper extension | |
| `tests/`, `bench/` | Tests that drive the real app, and measurements | |
| `tools/` | Build, disk image, update, block list, pictures for the website | |
| `site/`, `docs/` | Website and documents | |

All `.blood` files share the namespace `vein`. A folder is only a place, so no file needs an import for another one.
`core` has three exceptions: `model.blood` takes the number of colors and the icon for a name from `ui`, and `store.blood` and `chrome.blood` have the functions of `App` that read and write files.

### Where to look

| You want to change | File |
|---|---|
| Start, main loop, exit | `src/app/main.blood` |
| What a message or a command does | `src/app/app.blood` |
| Loads, find, questions, downloads of the open pages | `src/app/live.blood` |
| Tabs, groups, pins, spaces, profiles, reopen | `src/core/model.blood` |
| Quick words, shortcuts, the table of all commands | `src/core/binds.blood` |
| Ranking in the command bar, address or search, history | `src/core/suggest.blood` |
| Session and history on disk, icons | `src/core/store.blood` |
| Import from other browsers, export of tabs | `src/core/chrome.blood`, `native/mac/chrome.m`, `arc.m` |
| History view | `src/ui/history.blood` |
| Permissions of sites in the settings | `src/ui/rights.blood`, `native/pages/rights.m` |
| Window, sidebar, the line beside the tabs, drag | `src/ui/view.blood`, `sidebar.blood`, `line.blood`, `drag.blood` |
| Command bar, find bar and load line, floating cards | `src/ui/bar.blood`, `page.blood`, `panels.blood` |
| Settings, tab switcher, window without a page | `src/ui/settings.blood`, `switch.blood`, `start.blood` |
| Menu bar, right-click menus | `src/ui/menus.blood`, `context.blood`, `native/mac/shell.m` |
| Colors, type, icon buttons | `src/ui/theme.blood` |
| Keys, event queue, start of Chromium | `native/app.m` |
| Open, show and close a page, split view, full screen, popups | `native/pages/page.m` |
| Blocker, rights, sign-in and dialogs, error pages | `native/pages/block.m`, `ask.m`, `sheet.m`, `fail.m` |
| The mouse of a game (Pointer Lock) | `native/pages/pointer.m`, `assets/pointer.js` |
| Servers on this Mac | `native/pages/local.m` |
| Extensions: file check, install, popup, tabs for them | `native/extensions/crx.m`, `ext.m`, `popup.m`, `serve.m` |
| Cards of the plugins in the sidebar | `assets/helper/page.js`, `src/ui/card.blood` |
| The Media Player | `assets/player` |
| Web apps | `native/mac/install.m`, `webapp.m` |
| Report of a crash or a problem | `native/mac/report.m`, `reports/worker.mjs` (the server) |
| The driver of the tests | `native/drive.m` |

## Start

1. `vein_init` loads Chromium. This must be before the first window (see [Traps](CONTRIBUTING.md#traps)).
2. Blood reads the session, the history and the quick words, and opens the window.
3. The window is on the screen. Only then `vein_start` starts Chromium, so the start feels fast.
4. `App.sync` shows the active tab. All other tabs stay without a page until you open them.

## One turn of the loop

The Blood UI owns the main loop. Chromium runs inside it: CEF asks for work with `on_schedule`, and `pump` does it on the main queue.

1. Something happens: a click in the UI (`Msg`), or an event of Chromium. For an event, `push` puts it in a queue and writes one byte to a pipe. The byte wakes the loop.
2. `update(App, Msg)` changes the state. For the message `.Web`, `App.drain` takes all events with `vein_poll` and gives each one to `App.web`.
3. `draw(App, View)` makes the next frame from the state. It changes nothing.
4. The loop tells the native side where the glass is, and loads new icons.

Rules that follow from this:

- State is in `App`, and only `update` changes it. The parts with rules (`Browser`, `Binds`, `suggest`) know nothing of Chromium.
- A native function returns at once. An answer that needs time comes later as an event.
- All native code runs on the main thread. Two callbacks of the network thread are the exception: the blocker (`on_request`, with a lock) and the sign-in (`on_sign_in`, which moves to the main thread).

### Add a call or an event

- **Call:** one line in `extern service Web` (`src/app/app.blood`) and the function `vein_*` in a native file. The first line of the function is `POOL;` when it uses objects.
- **Event:** one name `EV_*` with a comment in `native/vein.h`, a `push(...)`, and one arm in `App.web` or `Live.event`.
- **Command:** one row in `actions()`, one arm in `App.run()`, one icon in `Action.icon()`, one row in `menus()`. The command bar, the menus and the settings then have it. A test compares the names.

## Tabs and pages

A **tab** is a row in `Browser`. A **page** is a browser of CEF with its process. They have different lives:

| Moment | Tab | Page |
|---|---|---|
| Vein starts | comes from `session.json` | only the active one exists |
| Vein crashed at the last two starts with this tab | stays | a page of Vein: "Vein stopped on this page". `App.guard` counts, `vein_hold` shows it |
| You open the tab the first time | | `vein_show` makes it |
| You go to another tab | stays | stays in memory, hidden |
| You do not use a tab for 4 hours | stays, its icon gets lighter | `Live.tired` picks it, `vein_rest` closes it when nothing gets lost, and `EV_SLEPT` tells Blood |
| You close a tab | goes to the list for reopen | `vein_close` asks the page first, and `EV_GONE` ends it |
| You close a pinned tab | stays as a tile | closes |
| A page opens a page | `EV_OPEN` makes a tab | the page waits, and `vein_adopt` gives it to the tab |

`Browser.home` tells where a page keeps its data: `0` = the first profile, `1` = nowhere (private space), other numbers = the profile with this id. A profile is a CEF request context with a folder of its own. Spaces with the same profile share cookies.

## Change of the profile

A tab that moves to another space, or a space that gets another profile, loads its pages again. So the change waits in `App.change`.

1. `App.settle` asks the pages one by one, and pages with typed text first (`vein_typed`).
2. `vein_leave` shows "Leave this page?" for typed text. Else the page closes, and its `beforeunload` can ask.
3. `EV_LEAVE` brings the answer. "Stay" ends the change. When no page is left to ask, the change applies.

## Native functions for the newer parts

| Function | File | Job |
|---|---|---|
| `vein_leave`, `vein_typed` | `native/pages/page.m` | Ask a page to go, and tell if the user typed in it |
| `leave_ask` | `native/pages/sheet.m` | The question "Leave this page?" |
| `vein_rights`, `vein_revoke`, `vein_runs` | `native/pages/rights.m` | List and take back permissions, tell if a profile runs |
| `running_home` | `native/pages/page.m` | The context of a profile, without a start of it |
| `vein_when` | `native/mac/look.m` | The day or time of a visit, in the words of macOS |
| `vein_import` | `native/mac/chrome.m` | Read the other browsers and write a file for `App.take_chrome` |
| `arc_spaces` | `native/mac/arc.m` | Read the spaces and favorites of Arc |
| `main_front` | `native/mac/shell.m` | Bring the main window to the front |

## Blocker

`assets/block.txt` has about 100,000 hosts in byte order. The file is mapped into memory, and `listed` finds a host with a binary search. So the start reads nothing, and a request costs a few comparisons. The list comes from EasyList through `tools/blocklist.sh`.

## Extensions

A tab of Vein is not in a window of Chrome, so the functions of Chromium for tabs do not see it. Vein fills this gap:

1. `crx.m` checks the signature of the Chrome Web Store and unpacks the file.
2. `ext.m` asks the user, puts `assets/vein-tabs.js` in front of the code of the extension, and lets Chromium load the folder.
3. An extension calls `chrome.tabs`. The script sends the question to the helper extension (`assets/helper`), and `serve.m` brings it to Blood as `EV_SERVE`.
4. `src/app/extensions.blood` answers from the state. For an extension, a space is a window.

## Files of the user

| Place | Content |
|---|---|
| `~/.config/vein/binds` | Quick words and shortcuts, as text |
| `~/Library/Application Support/Vein/session.json` | Spaces, groups, tabs, profiles, settings |
| `…/history.json`, `window.json` | Visited pages, place of the window |
| `…/tries.json` | How many times Vein started with the same tab and crashed. It goes one minute after the start. |
| `…/Chromium/`, `Chromium/Vein-<id>` | Cookies, cache and site data of the profiles |
| `…/Icons/`, `Extensions/<id>` | Site icons, unpacked extensions |
| `…/lock` | The running copy of Vein holds it. A second copy removes no files |
| `~/Applications/Vein Apps/` | Web apps |

`App.touch` marks a change, and `App.save` writes the files one second later. It writes `history.json` only when `past_dirty` is set. A new title alone waits 5 seconds. A failed write tries again. `Browser.saved` and the titles drop the user name and password of a link (`without_user`, and `clean_title` for text). A file that Vein cannot read becomes `<name>.bad`. Vein does not write over it.

## Build

`tools/fetch-cef.sh` downloads the build of CEF in `tools/cef.pin` and checks its hash. `tools/bundle.sh` compiles the program and the helper, and puts the app together:

| Command | Copy | Differences |
|---|---|---|
| `tools/bundle.sh` | for tests | listens to the test driver and to arguments. Does not claim web links. |
| `tools/bundle.sh install` | for this Mac | can open web links, and knows the folder of the source, so "Update Vein" can also get a newer Chromium |
| `tools/bundle.sh release` | for other people | can open web links. `tools/dmg.sh` makes the disk image from it. |

## Decisions

- **CEF, not a full Chromium build.** A Chromium build needs Xcode, about 100 GB and many hours. CEF is a download of the same engine.
- **`pkg/ui` of Blood for the UI.** No HTML, so no process for the UI.
- **No other program can control Vein.** Arguments of the command line work only in a test copy.
- **A session file that breaks is kept**, because tabs are data of the user.
- **The blocker is on for all sites.** One click on the counter lets ads load on a site.
- **Vein does not change its user agent** and does not go around checks of sites.
- **One name for each command** in the menus, the settings and the command bar.
- **Extensions are folders.** Vein checks the signature itself and shows what the extension can do. A new version that can do more asks again.
- **Chromium removes an extension without a hidden question only when the extension removes itself.** See `vein_extension`.
- **Passwords and cookies of other browsers stay there.** Vein does not read them.
- **Only a release or installed copy claims web links.** macOS remembers each copy of Vein that it has seen.

Accepted limits of the security are in [HANDOFF.md](HANDOFF.md#security-accepted-limits). Research on speed, memory and disk is in [docs/PERFORMANCE.md](docs/PERFORMANCE.md).
