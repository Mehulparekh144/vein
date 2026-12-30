# Handoff: Vein

Last updated: 2026-12-29

## State

Vein is a finished macOS browser: Blood UI, Chromium pages (the version is in `tools/cef.pin`). All work is in the public GitHub repository `Mehulparekh144/vein` (MIT license), branch `main`, as small PRs with before and after pictures.

- **Sidebar:** vertical tabs, groups, pinned tiles, spaces with name, color and icon, drag, right-click menus.
- **Command bar (`⌘T`):** tabs, history, addresses, searches, quick words (`gh xyz`), commands.
- **Pages:** find, zoom, downloads, questions for camera and other rights, HTTP sign-in, error pages, full screen, picture in picture.
- **Private space**, ad and tracker blocker with a counter, settings, start screen.
- **Tabs:** switcher (`ctrl+tab`), split view (`ctrl+shift+=`, or drag a tab to a half of the page), a color for each group.
- **Profiles:** each space can have its own cookies, sign-ins and history. Right click on a space → Profile.
- **Extensions** of the Chrome Web Store: install, one menu in the address row, popups, new versions each day.
- **Local development:** `native/pages/local.m` finds the servers of the user, waits for one that does not run, and accepts the certificates of this Mac.
- **Web apps:** "Install as App…" (File menu, tab menu, command bar) writes a small app to `~/Applications/Vein Apps`. `native/mac/install.m` makes it, `native/mac/webapp.m` opens it.
- **Google Chrome:** import of bookmarks and history, export of the tabs as a bookmarks file.
- **Clear Browsing Data**, and a notice in the sidebar when a newer Chromium is ready.
- **Mac:** icon, menus, links from other apps, disk image.

`README.md` and `site/` show the product to other people. Open `site/index.html` to see the website; it has no build and needs no server. Their numbers come from `bench/speed.mjs` and `bench/compare.mjs`. `docs/PRODUCT.md` = for whom and why. `docs/DESIGN.md` = look and motion. `docs/SPEC.md` = features, speed, limits. `docs/RESEARCH.md` = sources and critique. `docs/AUDIT.md` = defects that a code audit found and that are still open.

## How to run

```bash
export PATH="$HOME/.blood/bin:$PATH"
tools/bundle.sh             # builds build/Vein.app, downloads Chromium the first time
open build/Vein.app
tools/bundle.sh release     # the same, and macOS can use this copy for web links
tools/dmg.sh                # builds the release app and build/Vein.dmg. It opens no window.
tools/update.sh             # newest stable Chromium, build, test, install in /Applications
tools/update.sh beta        # the same, and it takes a beta too
```

`update.sh` also installs the code of this folder when there is no newer Chromium. The old app stays in `build/Vein.old`.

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
| `node tests/crx.mjs` | Files of the Chrome Web Store: signature, unpack, manifest. No window. |
| `node tests/update.mjs` | The update script with a false server. No window. It leaves no test copy, so run `tools/bundle.sh` after it. |
| `node bench/speed.mjs` | Speed and memory, about one minute. |
| `node bench/compare.mjs` | No test: start, memory and size of Vein, Chrome and Brave, about 5 minutes. The browsers use empty profiles in a temporary folder. |
| `node tests/site.mjs` | Website and README: files, words and address rules. No window. |
| `node tools/showcase.mjs FOLDER` | No test: takes the pictures of the website and the README. Then make them WebP files in `site/img`. |

`SHOTS=prefix` takes pictures, `LOOK=1` uses the light look. `node tests/daily.mjs "extension tabs"` runs only the checks with this text in the name.
Only a test copy (`tools/bundle.sh` without a word after it) can run the tests. A release copy does not listen to the test driver.

## Files

| File | Content |
|---|---|
| `src/app/main.blood` | Start, main loop, exit |
| `src/app/app.blood` | App state, messages, Chromium events, calls to `native/` |
| `src/app/live.blood` | State of the open pages: loads, find, questions, downloads |
| `src/core/model.blood` | Tabs, groups, pins, spaces, private space, reopen |
| `src/core/binds.blood` | Quick words, shortcuts, the table of all commands |
| `src/core/suggest.blood` | Command bar ranking, address detection, history |
| `src/core/store.blood` | Session, history, binds and icons on disk |
| `src/ui/theme.blood` | Colors, type, icon buttons |
| `src/ui/view.blood`, `src/ui/sidebar.blood`, `src/ui/drag.blood` | Window, sidebar, drag |
| `src/ui/bar.blood`, `src/ui/page.blood`, `src/ui/panels.blood`, `src/ui/settings.blood`, `src/ui/start.blood` | Command bar, find bar and load line, floating cards, settings, window without a page |
| `src/ui/menus.blood`, `src/ui/context.blood` | Menu bar, right-click menus |
| `native/app.m`, `page.m` | Chromium through the CEF C API: start, keys, pages |
| `native/pages/block.m`, `ask.m`, `download.m`, `sheet.m`, `fail.m`, `tools.m` | Blocker, questions, downloads, sign-in, error pages, zoom and developer tools |
| `src/core/chrome.blood`, `native/mac/chrome.m` | Import from Google Chrome and export to it |
| `src/app/extensions.blood`, `native/extensions/serve.m`, `assets/helper/` | The answers for extensions that ask for tabs, and the events |
| `native/extensions/crx.m`, `ext.m`, `popup.m`, `assets/vein-tabs.js` | File check, install and new versions, popup, the tab functions inside each extension |
| `native/mac/look.m`, `shell.m`, `menu.m` | Glass and site icons, menu bar and window, right-click menus |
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
- A profile is a folder of Chromium (`Chromium/Vein-<id>`). Spaces of the same profile share cookies. The first profile, "Personal", has the data from before.
- A tab of Vein is not a tab for Chromium's extension functions, because it is not in a window of Chrome. So Vein puts `vein-tabs.js` in front of the code of each extension, and a small helper extension brings the questions to Blood. A space = a window.
- Extensions are folders in `Extensions/<id>`. Vein checks the signature of the store itself and shows what the extension can do. A new version that can do more asks again.
- Chromium removes an extension without a hidden question only when the extension removes itself. See `vein_extension`.
- Passwords and cookies of Google Chrome stay there. Vein does not read them.

## Security: accepted limits

A review of the whole app was done on 2026-12-29 (pull requests 49 to 55). These points stay open on purpose:

- A program of the same user can change `/Applications/Vein.app`. Only a signature of an Apple developer stops that.
- CEF does not sign its builds. The hash comes from the same server as the build. After the first check, the build trusts `vendor/cef`.
- cmd+click sends cookies with `SameSite=Strict`, because CEF opens the page as if the user typed the address.
- A popup window has no tab, so its notice "fills the screen" is a native view in that window (`tell_full` in `native/pages/page.m`).
- A second bad session file replaces the first `.bad` file.
- An exception of the blocker for `site:port` works for all ports of the site.
- After a step back to an older Chromium, cookies can be lost.
- A private download that still runs stays in the list after the private space closes.
- An extension with `activeTab` gets all sites. Chrome gives it one site at the moment of a click. The question before the install says that.

## Bugs fixed. Do not bring them back.

- **Crash at start, about 1 in 50.** Chromium changes the memory allocator while it loads. Another thread that frees memory at that moment crashes. `vein_init` must load Chromium before the first window opens.
- **Lost letters after a shortcut.** Shortcuts and typed text use two paths. `g_hold` in `app.m` holds keys until Blood has handled the shortcut.
- **Lost letters in fast text (text expanders).** The Blood UI takes 64 events in one turn and loses text after that. `g_keys` limits the keys in one turn.
- **Closed pages stayed alive.** Blood calls native functions without an autorelease pool. Each `vein_*` function that uses Objective-C objects needs `POOL;`.
- **A picture that never shows.** The Blood UI shows an uploaded picture in the next frame, and it draws no frame without an event. Call `r.invalidate` after an upload.
- **A row takes the wheel.** In the Blood UI only the element below the mouse gets the wheel. Each `on_input` in the sidebar must end with `wheel(e)`.
- **A test must not ask macOS for the default browser.** The driver replaces that call. A test of a release build once opened the macOS question.
- **Rows that stay on the page.** A row in a panel with `fade_exit` also fades when it goes away. The list of the command bar has `transition: .Snap` for that.

- **An extension could read the files of the Mac.** Chromium gives this right to each extension that it loads from a folder. `install()` in `ext.m` takes it away after each load.
- **The keyboard goes to the page at each `App.sync`.** Many clicks need that. The command bar, the settings and an open extension popup keep the keyboard. See `vein_show` and `App.sync`.
- **The settings must close through `open_settings(.None)`.** `s.set = .None` leaves the recording of a shortcut on.

## Known issues

- `docs/AUDIT.md` lists the open defects. The first ones to fix: 9 (quit with an open popup), 10 (a page that breaks off), 11 (delete a space without a question).
- With the find bar open, the page gets the keyboard when an extension closes a tab.
- **No H.264 and no AAC.** The free CEF build has only VP9, AV1 and Opus. Some videos, for example on X and nytimes.com, do not play. YouTube plays. A CEF build with codecs needs Xcode, about 100 GB and many hours.
- **No Widevine.** Netflix and similar sites do not play.
- No password manager, no passkeys, no sync. An extension of a password manager can fill passwords, but none was tested.
- **Extensions:** only Manifest V3. No numbers on the button (badge), no lines in the page menu, no shortcuts of an extension, no moving or grouping of tabs, no pictures of a tab. A tab that did not load yet is unknown to extensions.
- **Web apps:** the window belongs to Vein in the Dock. No install button of a page (`beforeinstallprompt`), and a page cannot see that it runs as an app (`display-mode`). A moved Vein is found again by its identifier. To remove an app, move it to the Trash.
- No real extension of the store was installed in a test. The test has its own store with files that it signs.
- The import from Google Chrome was tested with a folder that the test makes, not with the data of a real user.
- Reddit refused a new, empty test profile ("blocked by network security").
- The blocker stops only whole hosts. Requests of service workers and WebSockets pass.
- There is no page to take back a "yes" for camera, location and similar rights.
- The list of tabs does not scroll while you drag near its edge.
- `cmd+q` does not ask about changes in a form. `cmd+w` asks.
- The tab list does not stretch at its ends, because Vein keeps the scroll position itself. See `Scroll` in `src/ui/sidebar.blood`.
- A reopened tab has no back history. CEF has no function for it.
- F keys, keypad Enter and `+` cannot be recorded as shortcuts. The text file can have them.
- The first start after a build takes about 2 s. Later starts take about 0.25 s.
- The app has an ad hoc signature and is not notarized. Another Mac blocks the first start until the user allows it. After each update, macOS asks one time for Keychain access, because the signature is new. "Always Allow" ends it until the next update. An "Apple Development" certificate should end it (not tested, this Mac has none): sign in to Xcode with an Apple Account (free), make the certificate there, and `tools/bundle.sh` uses it for the installed copy.
- Chromium needs a new CEF version often, for security. Vein shows when there is one. `tools/update.sh` does all steps. Stable builds of CEF have only even numbers, so they can be weeks behind Chrome.
- Blood is pre-alpha. Its version is pinned to 0.0.25 in `package.blood`.

Not tested, because it needs a person at the Mac: motion on a real screen, sign-in with a Google account, calls with a real camera, non-US keyboards, the macOS question for the default browser, the window of the disk image in Finder.

## Next steps

0. The security audit is done: 0 critical, 0 high, and all 9 medium findings are fixed. About 34 low findings are open. The report is not in this repository, on purpose: `~/security-audit-skill/vein/run-1/FINAL-REPORT.md`.
1. Use the app for a day. Write down what is missing.
2. Ask about changes in a form at `cmd+q`. `vein_close` asks for one tab, but it also takes the tab out of the session.
3. Decide on a CEF build with H.264 and AAC. It is the largest gap in daily use.
4. Extensions: install the ones that you use, and write down what does not work. The badge and the lines in the page menu are the next parts.
5. For other people: a place for the website, an Apple Developer signature, notarization and an update method. The download button opens the newest GitHub release. When the website has a place, give `og:image` its whole address.
6. A new release: `tools/dmg.sh`, then `gh release create vX.Y.Z build/Vein.dmg`. Keep the file name.
