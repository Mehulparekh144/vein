# Handoff: Vein

Last updated: 2026-12-29

## State

The browser works: Blood UI, Chromium 158 pages, vertical tabs, groups, pins, spaces, command bar and custom binds.
All tests pass. Nothing is committed. There is no GitHub repository.

## How to run

```bash
export PATH="$HOME/.blood/bin:$PATH"
tools/bundle.sh             # builds build/Vein.app, downloads Chromium the first time
open build/Vein.app
tools/bundle.sh release     # the same, and macOS can use this copy for web links
tools/dmg.sh                # builds the release app and build/Vein.dmg. It opens no window.
```

Tests. They run in the background: no window in front, no focus change, no mouse use.

```bash
blood test                  # logic, 19 tests
node tests/e2e.mjs          # the real app against a local web server, about 26 s
node tests/shell.mjs        # menus, window, links from other apps, About
```

## Files

| File | Content |
|---|---|
| `model.blood` | Tabs, groups, pins, spaces, reopen |
| `binds.blood` | Binds file, `gh xyz`, shortcuts, 19 actions |
| `suggest.blood` | Command bar ranking, address detection, history |
| `store.blood` | Session, history and binds on disk |
| `app.blood` | App state, messages, Chromium events |
| `view.blood` | Sidebar and command bar |
| `main.blood` | Start and exit |
| `native/web.m` | Chromium through the CEF C API |
| `native/helper.c` | Chromium child process, with sandbox |
| `native/drive.m` | Test driver and background mode. Active only with `VEIN_TEST=1`. |
| `tools/` | Pinned Chromium download, app bundle |

User files: `~/.config/vein/binds` and `~/Library/Application Support/Vein/`.

## Mac app parts

`native/shell.m` has the menus, the window rules, links from other apps and the About panel.

- To add a menu item, add one row to `menus.blood`. The row starts an action by its name.
- `tools/icon.swift` draws the icon and the mark. `assets/` has the results.
- `package.blood` has the one version number.
- Only a release build claims web links. macOS remembers each copy of Vein that it has seen, so a test copy must not claim them.
- `tools/dmg.m` writes the window layout of the disk image itself. A Finder script would open windows.
- The app has an ad hoc signature and is not notarized. Another Mac blocks the first start until the user allows it.

## Decisions

- CEF, not a full Chromium build. This Mac has no Xcode and 91 GB free.
- `pkg/ui` for the sidebar and the command bar. No HTML UI, so no extra renderer process.
- Close on a pinned tab unloads the page and keeps the row.
- A session file that Vein cannot read becomes `session.json.bad`. Vein does not overwrite it.
- Tests use `VEIN_TEST=1`. The windows then stay behind the desktop picture.

## Bugs fixed. Do not bring them back.

- **Crash at start, about 1 in 50.** Chromium changes the memory allocator while it loads. Another thread that frees memory at that moment crashes. `vein_init` must load Chromium before the first window opens.
- **Lost letters after a shortcut.** Shortcuts and typed text use two paths. `g_hold` in `web.m` holds keys until Blood has handled the shortcut.
- **Lost letters in fast text (text expanders).** The Blood UI takes 64 events in one turn and loses text after that. `g_keys` limits the keys in one turn.
- **Closed pages stayed alive.** Blood calls native functions without an autorelease pool. Each `vein_*` function that uses Objective-C objects needs `POOL;`.

## Known issues

- The first start after a build takes about 2 s. Later starts take about 0.25 s.
- macOS can ask for Keychain access after a rebuild, because the ad hoc signature changes. Not tested. The first normal start showed no Keychain dialog.
- The log shows `process_requirement.cc ... -67030` at start. Not investigated. The app is signed ad hoc.
- `node.js` in the command bar opens as an address.
- Camera and microphone requests have no prompt.
- Chromium needs a new CEF version often, for security. Change the version and the SHA-1 in `tools/fetch-cef.sh`.
- Blood is pre-alpha. Its version is pinned to 0.0.25 in `package.blood`.

## Next steps

1. Use the app for a day. Write down what is missing.
2. Commit as the 7-PR stack in `docs/SPEC.md`. This needs the user's approval and a GitHub repository.
