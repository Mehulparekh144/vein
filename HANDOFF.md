# Handoff: Vein

Last updated: 2026-12-29

## State

Vein is a finished macOS browser: Blood UI, Chromium 158 pages. All work is in the private GitHub repository `Mehulparekh144/vein`, branch `main`, as small PRs with before and after pictures.

- **Sidebar:** vertical tabs, groups, pinned tiles, spaces with name, color and icon, drag, right-click menus.
- **Command bar (`⌘T`):** tabs, history, addresses, searches, quick words (`gh xyz`), commands.
- **Pages:** find, zoom, downloads, questions for camera and other rights, HTTP sign-in, error pages, full screen, picture in picture.
- **Private space**, ad and tracker blocker with a counter, settings, start screen.
- **Mac:** icon, menus, links from other apps, disk image.

`PRODUCT.md` = for whom and why. `DESIGN.md` = look and motion. `docs/SPEC.md` = features, speed, limits. `docs/RESEARCH.md` = sources and critique.

## How to run

```bash
export PATH="$HOME/.blood/bin:$PATH"
tools/bundle.sh             # builds build/Vein.app, downloads Chromium the first time
open build/Vein.app
tools/bundle.sh release     # the same, and macOS can use this copy for web links
tools/dmg.sh                # builds the release app and build/Vein.dmg. It opens no window.
```

Quit a running Vein before a build in the same folder.

## Tests

They run in the background: the window is behind the desktop picture, with no focus and no mouse use.

| Command | What it checks |
|---|---|
| `blood test` | Logic: tabs, binds, ranking, files, contrast of the colors |
| `blood check`, `blood lint` | Types and style. Keep 0 findings. |
| `node tests/e2e.mjs` | Tabs, spaces, binds, session, crash of a page |
| `node tests/sidebar.mjs` | Drag with the mouse |
| `node tests/pages.mjs` | Find, zoom, downloads, questions, private pages, blocker |
| `node tests/panels.mjs` | Notices, questions, downloads list |
| `node tests/settings.mjs` | All parts of the settings |
| `node tests/start.mjs` | First start and private space |
| `node tests/shell.mjs` | Menus, window, links from other apps, About |
| `node tests/daily.mjs` | Defects that a daily user would find: full screen, close, quit, links, many tabs |
| `node tests/speed.mjs` | Speed and memory, about one minute. Use a release build. |

`SHOTS=prefix` takes pictures, `LOOK=1` uses the light look.

## Files

| File | Content |
|---|---|
| `main.blood` | Start, main loop, exit |
| `app.blood` | App state, messages, Chromium events, calls to `native/` |
| `live.blood` | State of the open pages: loads, find, questions, downloads |
| `model.blood` | Tabs, groups, pins, spaces, private space, reopen |
| `binds.blood` | Quick words, shortcuts, the table of all commands |
| `suggest.blood` | Command bar ranking, address detection, history |
| `store.blood` | Session, history, binds and icons on disk |
| `theme.blood` | Colors, type, icon buttons |
| `view.blood`, `sidebar.blood`, `drag.blood` | Window, sidebar, drag |
| `bar.blood`, `page.blood`, `panels.blood`, `settings.blood`, `start.blood` | Command bar, find bar and load line, floating cards, settings, window without a page |
| `menus.blood`, `context.blood` | Menu bar, right-click menus |
| `native/app.m`, `page.m` | Chromium through the CEF C API: start, keys, pages |
| `native/block.m`, `ask.m`, `download.m`, `sheet.m`, `fail.m`, `tools.m` | Blocker, questions, downloads, sign-in, error pages, zoom and developer tools |
| `native/look.m`, `shell.m`, `menu.m` | Glass and site icons, menu bar and window, right-click menus |
| `native/drive.m` | Test driver. Active only with `VEIN_TEST=1`. |
| `tools/` | Pinned Chromium download, app bundle, icon, disk image, block lists |

User files: `~/.config/vein/binds` and `~/Library/Application Support/Vein/`.

- To add a command: one row in `actions()`, one arm in `App.run()`, one icon in `Action.icon()`, one row in `menus()`.
- Only a release build claims web links. macOS remembers each copy of Vein that it has seen, so a test copy must not claim them.

## Decisions

- CEF, not a full Chromium build. This Mac has no Xcode and not enough free disk.
- `pkg/ui` for all of the browser UI. No HTML, so no extra renderer process.
- Close on a pinned tab unloads the page and keeps the tile.
- A session file that Vein cannot read becomes `session.json.bad`. Vein does not overwrite it.
- The blocker is on for all sites. One click on the counter lets ads load on a site.
- Vein does not change its user agent and does not go around checks of sites.
- One name for each command, in the menus, the settings and the command bar. A test compares them.

## Bugs fixed. Do not bring them back.

- **Crash at start, about 1 in 50.** Chromium changes the memory allocator while it loads. Another thread that frees memory at that moment crashes. `vein_init` must load Chromium before the first window opens.
- **Lost letters after a shortcut.** Shortcuts and typed text use two paths. `g_hold` in `app.m` holds keys until Blood has handled the shortcut.
- **Lost letters in fast text (text expanders).** The Blood UI takes 64 events in one turn and loses text after that. `g_keys` limits the keys in one turn.
- **Closed pages stayed alive.** Blood calls native functions without an autorelease pool. Each `vein_*` function that uses Objective-C objects needs `POOL;`.
- **A picture that never shows.** The Blood UI shows an uploaded picture in the next frame, and it draws no frame without an event. Call `r.invalidate` after an upload.
- **A row takes the wheel.** In the Blood UI only the element below the mouse gets the wheel. Each `on_input` in the sidebar must end with `wheel(e)`.
- **A test must not ask macOS for the default browser.** The driver replaces that call. A test of a release build once opened the macOS question.
- **Rows that stay on the page.** A row in a panel with `fade_exit` also fades when it goes away. The list of the command bar has `transition: .Snap` for that.

## Known issues

- **No H.264 and no AAC.** The free CEF build has only VP9, AV1 and Opus. Some videos, for example on X and nytimes.com, do not play. YouTube plays. A CEF build with codecs needs Xcode, about 100 GB and many hours.
- **No Widevine.** Netflix and similar sites do not play.
- No extensions, no password manager, no passkeys, no sync.
- Reddit refused a new, empty test profile ("blocked by network security").
- The blocker stops only whole hosts. Requests of service workers and WebSockets pass.
- There is no page to take back a "yes" for camera, location and similar rights.
- The list of tabs does not scroll while you drag near its edge.
- `cmd+q` does not ask about changes in a form. `cmd+w` asks.
- The tab list does not stretch at its ends, because Vein keeps the scroll position itself. See `Scroll` in `sidebar.blood`.
- A reopened tab has no back history. CEF has no function for it.
- F keys, keypad Enter and `+` cannot be recorded as shortcuts. The text file can have them.
- The first start after a build takes about 2 s. Later starts take about 0.25 s.
- The app has an ad hoc signature and is not notarized. Another Mac blocks the first start until the user allows it. After a rebuild, macOS can ask for Keychain access.
- Chromium needs a new CEF version often, for security. Change the version and the SHA-1 in `tools/fetch-cef.sh`.
- Blood is pre-alpha. Its version is pinned to 0.0.25 in `package.blood`.

Not tested, because it needs a person at the Mac: motion on a real screen, sign-in with a Google account, calls with a real camera, non-US keyboards, the macOS question for the default browser, the window of the disk image in Finder.

## Next steps

1. Use the app for a day. Write down what is missing.
2. Ask about changes in a form at `cmd+q`. `vein_close` asks for one tab, but it also takes the tab out of the session.
3. Decide on a CEF build with H.264 and AAC. It is the largest gap in daily use.
4. For other people: an Apple Developer signature, notarization and an update method.
