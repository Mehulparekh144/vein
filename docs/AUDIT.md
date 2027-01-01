# Code audit of 2026-12-29

Audited: the whole repo at `26d6507`. Findings 1 to 8 ("Must") are fixed in the pull requests `[fixes 1/5]` to `[fixes 4/5]`. Delete a row when its fix is merged.
How sure: **test** = a test in a test copy showed it. **read** = seen in the code, not run.

## Main findings

| # | Group | Finding | Place | Smallest fix | How sure |
|---|---|---|---|---|---|
| 10 | Should | A page that breaks off is replaced by the error page | `native/pages/fail.m:41-63` | Run the script only when `location.protocol === "chrome-error:"` | test |
| 11 | Should | "Delete Space" and a quit with a running download do not ask | `src/app/app.blood:400-414`, `src/app/main.blood:58` | `Web.sure(…)`, and `applicationShouldTerminate:` with `downloads_run(0)` | read |
| 12 | Should | `cmd+W` leaves the window in full screen | `native/pages/page.m:382` | Toggle `g_wide` back | test |
| 14 | Should | The sidebar builds all rows in each frame | `src/ui/sidebar.blood:105, 247-280` | Build only the rows in view | test |
| 15 | Should | A half unpacked update replaces a good extension | `native/extensions/crx.m:141`, `native/extensions/ext.m:208` | Stop when `unzip` ends with an error | read |
| 16 | Should | "Ads are blocked" is false when the blocker is off for all sites | `src/app/live.blood:122-129, 175-179` | Make the text after `set_block`, from `s.b.blocks(host)` | read |
| 17 | Should | The bar reads some addresses wrong; a search address without `{q}` opens an empty page | `src/core/suggest.blood:111-132`, `src/core/binds.blood:159, 200` | See the report: four lines and one check | read |
| 18 | Should | No test for the camera question after a new page, and for a download that fails | `native/pages/ask.m:44`, `native/pages/download.m:67` | Two checks in `tests/pages.mjs` | read |
| 20 | Nice | Code that nobody needs, and copied test helpers | `native/drive.m`, `src/app/live.blood`, `tests/` | Delete it; one `tests/app.mjs` | read |

## Smaller findings

One reader found each of these in the code. Confirm it before the fix.

1. `src/app/app.blood:210`: after a failed save, a quit without a new change does not try again.
2. `src/core/model.blood:510`: "Delete Space" can make the list of closed tabs longer than 50.
3. `native/mac/look.m:132`: icon files in `Icons/` stay for ever.
4. `native/extensions/ext.m:206`: an install in a second profile changes the files below the first profile until a restart.
5. `assets/helper/page.js:66`: "show" or "close" of an unknown tab looks like a success.
6. `assets/vein-tabs.js:60`: an error in the callback form does not set `chrome.runtime.lastError`.
7. `assets/vein-tabs.js:46-54`: an extension cannot find or focus a window that it opened, and gets no `windows.onRemoved`.
8. `src/app/extensions.blood:12-41`: the wrong space is "now" when the user is in another profile; a background tab becomes the active tab of a hidden space.
9. `native/extensions/crx.m:93-103`: `file:///*` gives an empty site name, fewer sites look like new rights.
11. `native/extensions/serve.m:62`: the helper gets 60 tries for all profiles together, and the count never starts again.
12. `native/pages/page.m:104`: `on_home` does not release its context.
13. `src/app/app.blood:355`: "Open Beside" for a tab of another space changes the space and makes no split.
14. `src/ui/context.blood:155`: "Close All Tabs" can load sleeping tabs only to close them.
15. `src/core/binds.blood:290, 312`, `src/ui/menus.blood:49`: the menu and the settings can show different shortcuts; the bar lights up for a word that does not work.
16. `src/core/binds.blood:113`: an unknown key name (`enter`, `esc`, `f5`) gives no error.
17. `src/core/chrome.blood:70`: two Chrome profiles with one name become one at the import.
18. `tests/daily.mjs:855`: a killed run keeps all its test profiles; `tests/update.mjs` and `tools/icon.swift` leave folders.
19. `native/drive.m:476`: a test app stays alive when only node dies.
20. `tests/e2e.mjs:146`, `tests/shell.mjs:169`: the restart check can read the old file.
21. `tests/settings.mjs:86`, `tests/start.mjs:67`: steps without a check of the result.
22. `tests/pages.mjs:359`: the pattern also accepts a page without the explanation.

## Input of pages

A page must get input as in Chrome. `tests/input.mjs` asserts what works. `blood:N` = line N of `mac/shell_mac.m` in the Blood package.

**How sure:** `test` = seen in a test copy. `read` = found in the code. A SUSPECTED row needs a person at the Mac.

| Verdict | The page does not get | Place | Smallest fix | Fix in | How sure |
|---|---|---|---|---|---|
| GAP | `keydown` for a shortcut of an extension. The shortcuts of Vein go to the page first, but not the ones for tabs, spaces and the address bar. | `native/app.m`, `ext_command` | Give the page the key first, as for the shortcuts of Vein | Vein | read |
| GAP | Nothing goes wrong in the page, but a middle click outside an extension popup does not close it | `native/extensions/popup.m:82` | Add `NSEventTypeOtherMouseDown` | Vein | read |
| GAP | Two-finger swipe for back and forward. There is no code for it. | `native/app.m`, `nextEventMatchingMask:` | Track a horizontal scroll that the page does not use (`trackSwipeEventWithOptions:`), then go back or forward | Vein | read |
| GAP | While a game holds the mouse: a press and a scroll, when the pointer was outside the page | `native/pages/pointer.m:24` | Move the pointer into the page at the start of the hold | Vein | read |
| SUSPECTED | `keydown` before the menu bar for `cmd+K`, `cmd+C/V/X/A/Z`. Seen with a direct call of `performKeyEquivalent:` on the window. A test copy has no key window, so AppKit skips this step there. **Person:** on a page that calls `preventDefault` on `cmd+A`, press `cmd+A`. No text must be selected. | `blood:3360` → `native/app.m`, `nextEventMatchingMask:` | None expected | — | test |
| SUSPECTED | Back and forward with mouse buttons 4 and 5. The page gets `mousedown` 3 and 4. **Person:** press them on a page with a history. | `native/pages/page.m` (no code) | Go back or forward at the release, when the page does not stop it | Vein | read |
| SUSPECTED | Pinch, smart zoom, force click, quick look. The Blood loop passes them on. **Person:** do each one on a page with text. | `blood:3468` | Unknown | — | read |
| SUSPECTED | The cursor of the page. Blood resets its cursor when the pointer goes onto the page, and that can replace the cursor that the page just set. **Person:** go fast from a sidebar row to a text field of the page. The cursor must be the text cursor. | `blood:3191`, `blood:4255` | Do not reset the cursor rects when the pointer is over a hosted view | Blood | read |
| SUSPECTED | It can get a `mouseup` with button 2 that it must not get. Vein posts one after each of its menus. **Person:** open a menu of the sidebar with a left click, pick a row with the pointer over the page, and log `mouseup`. | `native/mac/shell.m:53` | Post it only when a right press opened the menu | Vein | read |
| SUSPECTED | A lone modifier key in a popup window or in the window of a web app. The Blood loop passes it to AppKit. A test copy is not active, so the driver does the last step of AppKit, and no test checks that step. **Person:** log `keydown` in such a window and press Shift. | `blood:3132` → `native/app.m`, `sendEvent:` | None expected | — | read |
| SUSPECTED | The other way round: the page can get `cmd+Q`, `cmd+H`, `cmd+M`, `cmd+ctrl+F` and `cmd+shift+W` before the menu bar, and stop them with `preventDefault`. Chrome does not let a page stop `cmd+Q` or `cmd+shift+W`. In a popup window and in the window of a web app, the page can also stop `cmd+W`. This is old. **Person:** on a page that does this, press each one. | `blood:3360` → `native/app.m`, `nextEventMatchingMask:` | Take these before the page | Vein | read |
