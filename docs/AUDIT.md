# Code audit of 2026-12-29

Audited: the whole repo at `26d6507`. Findings 1 to 8 ("Must") are fixed in the pull requests `[fixes 1/5]` to `[fixes 4/5]`. Delete a row when its fix is merged.
How sure: **test** = a test in a test copy showed it. **read** = seen in the code, not run.

## Main findings

| # | Group | Finding | Place | Smallest fix | How sure |
|---|---|---|---|---|---|
| 9 | Should | A quit with an open extension popup does not end Chromium cleanly | `native/page.m:579-584`, `native/popup.m` | `popup_drop()` at the start of `drop_all` | test |
| 10 | Should | A page that breaks off is replaced by the error page | `native/fail.m:41-63` | Run the script only when `location.protocol === "chrome-error:"` | test |
| 11 | Should | "Delete Space" and a quit with a running download do not ask | `app.blood:400-414`, `main.blood:58` | `Web.sure(…)`, and `applicationShouldTerminate:` with `downloads_run(0)` | read |
| 12 | Should | `cmd+W` leaves the window in full screen; the full screen notice is cut | `native/page.m:382`, `app.blood:563`, `panels.blood:145` | Toggle `g_wide` back; shorten the site name at its start | test, read |
| 13 | Should | An opened tab stays in memory until the user closes it | `native/page.m` | `Web.drop` for the least used tabs above a number | test |
| 14 | Should | The sidebar builds all rows in each frame | `sidebar.blood:105, 247-280` | Build only the rows in view | test |
| 15 | Should | A half unpacked update replaces a good extension | `native/crx.m:141`, `native/ext.m:208` | Stop when `unzip` ends with an error | read |
| 16 | Should | "Ads are blocked" is false when the blocker is off for all sites | `live.blood:122-129, 175-179` | Make the text after `set_block`, from `s.b.blocks(host)` | read |
| 17 | Should | The bar reads some addresses wrong; a search address without `{q}` opens an empty page | `suggest.blood:111-132`, `binds.blood:159, 200` | See the report: four lines and one check | read |
| 18 | Should | No test for the camera question after a new page, and for a download that fails | `native/ask.m:44`, `native/download.m:67` | Two checks in `tests/pages.mjs` | read |
| 19 | Nice | Old site icon pictures are never freed | `app.blood:556`, `store.blood:107` | Keep the old id and call `replace_image` | read |
| 20 | Nice | Code that nobody needs, and copied test helpers | `native/drive.m`, `live.blood`, `tests/` | Delete it; one `tests/app.mjs` | read |

## Smaller findings

One reader found each of these in the code. Confirm it before the fix.

1. `app.blood:210`: after a failed save, a quit without a new change does not try again.
2. `model.blood:510`: "Delete Space" can make the list of closed tabs longer than 50.
3. `native/look.m:132`: icon files in `Icons/` stay for ever.
4. `native/ext.m:206`: an install in a second profile changes the files below the first profile until a restart.
5. `assets/helper/page.js:66`: "show" or "close" of an unknown tab looks like a success.
6. `assets/vein-tabs.js:60`: an error in the callback form does not set `chrome.runtime.lastError`.
7. `assets/vein-tabs.js:46-54`: an extension cannot find or focus a window that it opened, and gets no `windows.onRemoved`.
8. `extensions.blood:12-41`: the wrong space is "now" when the user is in another profile; a background tab becomes the active tab of a hidden space.
9. `native/crx.m:93-103`: `file:///*` gives an empty site name, `pageCapture` has no words, fewer sites look like new rights.
10. `native/serve.m:78`: the bridge checks the browser of the helper, not the address of its page.
11. `native/ext.m:22-129`: a job for the extension page has no time limit.
12. `native/serve.m:62`: the helper gets 60 tries for all profiles together, and the count never starts again.
13. `native/page.m:104`: `on_home` does not release its context.
14. `app.blood:355`: "Open Beside" for a tab of another space changes the space and makes no split.
15. `context.blood:155`: "Close All Tabs" can load sleeping tabs only to close them.
16. `sidebar.blood:135`: `http://127.0.0.1.evil.example` gets no warning sign.
17. `binds.blood:290, 312`, `menus.blood:49`: the menu and the settings can show different shortcuts; the bar lights up for a word that does not work.
18. `binds.blood:113`: an unknown key name (`enter`, `esc`, `f5`) gives no error.
19. `chrome.blood:70`: two Chrome profiles with one name become one at the import.
20. `tests/daily.mjs:855`: a killed run keeps all its test profiles; `tests/update.mjs` and `tools/icon.swift` leave folders.
21. `native/drive.m:476`: a test app stays alive when only node dies.
22. `tests/e2e.mjs:146`, `tests/shell.mjs:169`: the restart check can read the old file.
23. `tests/settings.mjs:86`, `tests/start.mjs:67`: steps without a check of the result.
24. `tests/pages.mjs:359`: the pattern also accepts a page without the explanation.
