# Handoff: Vein

Last updated: 2027-01-02

## State

Vein is a finished macOS browser: Blood UI, Chromium pages (the version is in `tools/cef.pin`). All work is in the public GitHub repository `Mehulparekh144/vein` (MIT license), branch `main`, as small PRs with before and after pictures.

**1.2.0** is the release of this code. It goes out directly after the merge of the build `build/release-1.2.0` (issue 177): `gh release view v1.2.0` shows if it is out. New since 1.1.6:

- Vein asks before a profile change closes a page with typed text.
- A new foreground tab from a web app or another app brings the main window to the front.
- Fewer writes of `session.json` and `history.json`.
- The session file and the titles get no password of a link.
- `cmd+1` to `cmd+8` select a tab, `cmd+9` the last one.
- A pinned tab can go back to its pinned address. The user can rename a tab.
- Import from Arc, Brave, Edge, Vivaldi and Chromium. From Arc also spaces, folders, pinned tabs, open tabs and favorites.
- Settings → Permissions: see and take back permissions of sites.
- `cmd+y`: find and remove pages of the history. A double-click does not remove them.
- An import keeps the pages of Vein's own history.
- A dialog of a page waits while the user types in the popup of an extension or in a sign-in. A game gives the mouse back when Vein asks a question or a download ends.

Key decisions:

- A profile change asks all pages with typed text before the first page closes. So "Stay" keeps all text.
- Vein removes a password only from disk and titles. The tab in memory keeps it, so the page can sign in.
- A title alone saves after 5 seconds, because some pages change it all the time.
- Pinned tabs of Arc arrive as normal tabs, and folders as groups. A group cannot hold a group, so the folder name is "A / B". Favorites go to a space named "Arc".
- Permissions come from the preferences of Chromium, so Vein keeps no second list.
- "Remove Found Pages" needs two clicks, because nobody can undo it.

- **Sidebar:** vertical tabs, groups, pinned tabs as tiles (three in a row), spaces with name, icon and own colors (Settings → Colors: wheel, transparency, grain), drag, right-click menus.
- **Command bar (`⌘T`):** tabs, history, addresses, searches, quick words (`gh xyz`), commands.
- **Pages:** find, zoom, downloads, questions for camera and other rights, HTTP sign-in, error pages, full screen, picture in picture.
- **Input:** a page gets each shortcut before Vein, as in Chrome, but not the ones for tabs, spaces and the address bar (`Action.is_reserved`) and not one with only Option, and Vein runs it when the page does not use it.
- **Private space**, ad and tracker blocker with a counter, settings, start screen.
- **Tabs:** switcher (`ctrl+tab`), split view (`ctrl+shift+=`, or drag a tab to a half of the page), a color for each group.
- **Sleeping tabs:** a tab without use for 4 hours gives its memory back. A switch is in the settings. The rules are in `docs/PERFORMANCE.md`.
- **Profiles:** each space can have its own cookies, sign-ins and history. Right click on a space → Profile.
- **Extensions** of the Chrome Web Store: install, one menu in the address row, popups, new versions each day.
- **Plugins:** an extension of your own, from a folder. Vein copies the folder to `Extensions/<id>`. The path of the folder gives the id, so the same folder again brings the new files. A plugin can show a card in the sidebar, see `docs/PLUGINS.md`.
- **Media Player:** a plugin in `assets/player`, loaded at each start as the helper is. `page.js` runs in the page and finds the media, `card.js` makes the card. The helper starts with the first sound of a profile. The switch in the settings only hides the card.
- **Games that hold the mouse:** CEF refuses each request for it (Pointer Lock), so Vein holds the mouse itself: `native/pages/pointer.m` and `assets/pointer.js`. When CEF can do it one day, its answer comes first and this code does nothing.
- **Local development:** `native/pages/local.m` finds the servers of the user, waits for one that does not run, and accepts the certificates of this Mac.
- **Web apps:** "Install as App…" (File menu, tab menu, command bar) writes a small app to `~/Applications/Vein Apps`. `native/mac/install.m` makes it, `native/mac/webapp.m` opens it.
- **Other browsers:** import of bookmarks and history from Chrome, Arc, Brave, Edge, Vivaldi and Chromium. Export of the tabs as a bookmarks file.
- **Clear Browsing Data**, and updates: `native/mac/update.m` looks for a release each day (one minute after the start), checks the SHA-256 that GitHub gives, the signature and the version, and shows a line. A click changes the app and starts it again. The files wait in `~/Library/Application Support/Vein/Update`.
- **Reports:** Help → Report a Problem…, and one question after a crash. `native/mac/report.m` sends to the server in `reports/`, and that makes a public issue. See `docs/REPORTS.md`.
- **A page that stops Vein:** after two crashes in a row in the first minute with the same tab on the screen, the next start shows "Vein stopped on this page" in this tab and does not load it. `App.guard` and `App.calm` in `src/core/store.blood` count in `tries.json`.
- **Mac:** icon, menus, links from other apps, disk image.

`ARCHITECTURE.md` = how the code works: folders, main loop, pages, files, decisions. `README.md` and `site/` show the product to other people. Open `site/index.html` to see the website; it has no build and needs no server. They say "Make it yours" and make no claims: no numbers and no other browsers, see "Position" in `docs/PRODUCT.md`. `docs/PRODUCT.md` = for whom and why. `docs/DESIGN.md` = look and motion. `docs/SPEC.md` = features, speed, limits. `docs/RESEARCH.md` = sources and critique. `docs/AUDIT.md` = defects that a code audit found and that are still open. `docs/PERFORMANCE.md` = research on memory, disk and speed. 1.1.6: a double-click on the empty top of the window works on macOS 26, a page that stops Vein at two starts does not load again, and the card of the Media Player does not cover the active tab. 1.1.5: features of Chromium that need a window of Chrome no longer stop it, and it opens sites without HTTPS. 1.1.4 works with password managers that are extensions, and a deleted profile ends at once. 1.1.3 is the first one that updates itself, and pinned tabs are tiles. 1.1.2 has passkeys of a phone, reports from Vein, and games that hold the mouse. 1.1.1 has the new logo. 1.1.0 is the first one with the smaller app, the cache limit and the sleeping tabs.

## How to run

```bash
export PATH="$HOME/.blood/bin:$PATH"
tools/bundle.sh             # builds build/Vein.app, downloads Chromium the first time
open build/Vein.app
tools/bundle.sh release     # the same, and macOS can use this copy for web links
tools/dmg.sh                # builds the release app and build/Vein.dmg. It opens no window.
tools/update.sh             # newest stable Chromium, build, test, install in /Applications
tools/update.sh beta        # the same, and it takes a beta too
blood check && blood lint && blood test   # checks without a window
node tests/site.mjs         # website and README, no window
cp -Rc <main checkout>/vendor .           # a new worktree needs no new download of Chromium
```

`update.sh` also installs the code of this folder when there is no newer Chromium. The old app stays in `build/Vein.old`.

Quit a running Vein before a build in the same folder.

Tests, rules for changes and old bugs that must not come back: `CONTRIBUTING.md`. A risky change needs a review before the merge, see "Pull requests" there. What protects the GitHub repository: `docs/GUARDRAILS.md`. Nobody can push to `main`, only a pull request with the green check `all` gets in.

## Security: accepted limits

A review of the whole app was done on 2026-12-29 (pull requests 49 to 55), a second audit before 1.1.0 (`[sec 1/4]` to `[sec 4/4]`), and one of all changes before 1.1.2, 1.1.3 and 1.1.4. These points stay open on purpose:

- A program of the same user can change `/Applications/Vein.app`. Only a signature of an Apple developer stops that.
- CEF does not sign its builds. The hash comes from the same server as the build. After the first check, the build trusts `vendor/cef`.
- cmd+click sends cookies with `SameSite=Strict`, because CEF opens the page as if the user typed the address.
- A popup window has no tab, so its notice "fills the screen" is a native view in that window (`tell_full` in `native/pages/page.m`).
- A frame that its page put in a sandbox can hold the mouse after a click in it. CEF does not tell Vein about the sandbox. The notice names the site, and Escape gives the mouse back.
- A second bad session file replaces the first `.bad` file.
- An exception of the blocker for `site:port` works for all ports of the site.
- After a step back to an older Chromium, cookies can be lost.
- A private download that still runs stays in the list after the private space closes, until it ends.
- A device of the network that has a certificate gets a request when a page names it as the picture of its card.
- An extension with `activeTab` gets all sites. Chrome gives it one site at the moment of a click. The question before the install says that.

## Known issues

- **Extensions:** when an extension stops the job of its removal, it still runs until the restart. Then Vein deletes its files, and it goes from all profiles, because they share the files. When it stops Turn Off, it stays on, and Vein says so. When it is in more than one profile, and the user quits before the end of its removal, it stays in the list, and the user must remove it again. After a crash in the first seconds after such a removal or after Turn Off, it can run in that profile again, and the list does not show that. When the user adds the same extension again in another profile, it also starts in the first one, and the list does not show it there. "Add Plugin…" or an install in a new profile without a tab fails the first time ("The profile is not ready"), and the next try works. When `Chromium` is a link to another disk from before 1.1.4, add each extension again: its old files are beside the target of the link, and it gets no new versions.
- **Reports:** a report has no address for an answer. Everybody can send to the server, and only its limits stop a flood: 5 in a minute. Delete the server to stop all. The same crash from many people makes many issues.
- A page that hangs does not answer, so a shortcut like `cmd+F` or `cmd+R` does not run there; the menu bar and the shortcuts for tabs, spaces and the address bar still work.
- After a tab close, `cmd+s` can leave the keyboard on the window: Chromium still hides the new page, and AppKit takes the keyboard from a hidden view when `vein_buttons` hides a window button. Also in `main` before the shortcut work.
- `docs/AUDIT.md` lists the open defects. The first ones to fix: 10 (a page that breaks off), 11 (delete a space without a question).
- **No H.264 and no AAC.** The free CEF build has only VP9, AV1 and Opus. Some videos, for example on X and nytimes.com, do not play. YouTube plays. A CEF build with codecs needs Xcode, about 100 GB and many hours.
- **No Widevine.** Netflix and similar sites do not play.
- Vein saves no passwords, and it will not: people use the password manager that they trust, as an extension. `tests/daily.mjs` has a small one that fills a form from its popup, with a shortcut and from the right-click menu. No passkeys of this Mac, no sync. A passkey on a phone or tablet goes through Bluetooth, and macOS asks you first. The sign-in works with a real phone. **Bitwarden** 2026.11.3 was tested with a made-up account on a server of this Mac. It fills from its popup, with ⇧⌘L, from the right-click menu and from its menu in the field. This test had no window: the scripts of Vein were real, and the app side was a stand-in. In the app itself, only the install was tested. 1Password and iCloud Passwords were not tested, and no extension fills the sign-in window of a server (HTTP 401).
- **The guard against repeated crashes** takes the tab on the screen as the cause. It does not help when an extension crashes each start, or when the crash comes later than one minute after the start. A start that somebody ends with Force Quit counts as a crash. In a split view, both halves wait at each start until the user opens both or closes one.
- The sign-in prompt of Chromium itself (FedCM, for example "Sign in with Google" at the top of a page) is off. It needs a window of Chrome, and Chromium crashed without one. A page with its own sign-in button can still use that button; this is not tested on a real site. `navigator.install()` and `<install>` are off for the same reason. "Install as App…" of Vein does this job.
- Chromium asks before it opens a site without HTTPS. Vein shows this question as a full page. The newer form, a dialog (`HttpsFirstDialogUi`), is off: it needs a window of Chrome, so it never came.
- **Extensions:** only Manifest V3. No numbers on the button (badge), no moving or grouping of tabs, no pictures of a tab. A tab that did not load yet is unknown to extensions. The user cannot change the shortcuts of an extension, and a shortcut of Vein or of the menu bar comes first. An extension from before 1.1.4 can have no lines in the right-click menu until its next version, because many make them only at the install.
- **Open: the signs of a sound can be missing while a song plays.** A user saw it one time in YouTube Music on 2026-12-31 with 1.1.5: no moving bars, no card, and a click on a tab opened the new tab bar. It went away by itself. The work on it stopped on 2026-12-31, and no code changed.
  - **Explained, and fixed in 1.1.6** ([pull request 153](https://github.com/Mehulparekh144/vein/pull/153)): with a long tab list, the opened player card covered the tab that plays. So its bars were out of view. A Mac of GitHub shows this with 1.1.5 and not with 1.1.6.
  - **Not explained:** the missing card, and the click that opens the new tab bar. No test showed them.
  - **Tests that did not show the defect:** a covered window, the player switch, the real "Add Plugin…" file panel, a list of 30 tabs (macOS 26, real clicks), and about 640 random actions.
  - **Weak point in the code, not proven as the cause:** the bars and the start of the helper use one flag, `Page.playing`. `native/pages/sound.m` takes it away when macOS does not list a "Playing audio" request of Vein for about 3 seconds. Only the next start of a sound brings it back.
  - **To continue:** the probe is the branch `probe/panel` (`probe/run.py`, `probe/act.m`). A push to it starts it on GitHub. One random run ended early for a reason that is not known. [Run 53055266881](https://github.com/Mehulparekh144/vein/actions/runs/53055266881) repeated it 5 times (1.1.5 two times, 1.1.6 three times): Vein stayed open each time, and the 3 runs with 1.1.6 show no failure. One run with 1.1.5 shows the sign of a sound while the song is paused. GitHub marks the 5 jobs as failed, but all steps of the test ran. Delete the branch when this item is closed.
  - **When it happens again:** run `pmset -g assertions` and look for "Playing audio" of Vein.
- **Site icons:** the window keeps at most 192, and the oldest one without a tab goes first (issue 158). With tabs of more than about 250 different sites, the last ones show a letter.
- **Plugins:** one card for each plugin, and none in the private space. Vein copies the folder, so add it again after a change. A site that plays sound without a media element (a game) has no card in the Media Player.
- The check "full screen" of `tests/daily.mjs` failed 1 time in 10 runs: after `ctrl+tab`, the page still thought that it was in full screen. The cause is not known.
- `tests/start.mjs` fails when the Mac is locked ("no logo on the first screen"): macOS then draws no new picture in a window. Version 1.1.4 fails in the same way. Run it with the screen unlocked.
- **Games that hold the mouse:** the events of the mouse movement are made by Vein, so `isTrusted` is false. A game that checks this does not turn. No test holds the real mouse, because that would take it from the person at the Mac.
- **Own colors:** the test proves a contrast of 4.5:1 with the glass off. With high transparency on a picture, text can have less.
- **Web apps:** the window belongs to Vein in the Dock. No install button of a page (`beforeinstallprompt`), and a page cannot see that it runs as an app (`display-mode`). A moved Vein is found again by its identifier. To remove an app, move it to the Trash.
- The tests in the repository install no real extension of the store. They have their own store with files that they sign.
- The window tests ran on the code of 1.2.0 on 2027-01-02, and on the app of the image: all pass, except `sound of a tab` (next point). An update from 1.1.6 with made-up data lost nothing.
- The check `sound of a tab` in `tests/daily.mjs` sometimes fails, on old and new code. It needs 7 of 8 pictures with moved bars. On 2027-01-02 it failed each time on an unused Mac, with 1.1.6 too. A possible repair: wait for a still picture before the count, and compare over a longer time.
- The question before a profile change does not come after a reload or a Back, when Chromium put the typed text back into the form. Vein forgets at each load that the user typed (`on_start` in `native/pages/page.m`).
- A page in another tab that changes its title all the time resets the first click of "Remove Found Pages". The next click asks again.
- On a French keyboard, `cmd+1` to `cmd+9` do nothing, because these keys give other characters. The user can record other shortcuts.
- When the background part of an extension opens a tab, when a popup closes the tab on the screen, or when the user changes the tab with `cmd+1` to `cmd+9` while a popup is open, the page needs one click before it gets keys. A tab that the popup itself opens gets keys at once.
- A game gives the mouse back when a download ends or when the page asks for a right. One click returns it to the game.
- When the next page does not open, an open sign-in window stays until the user cancels it.
- The tests of the import use folders that they make, not the data of a real user. For Arc, they use only invented files. The format was checked against real Arc files on one Mac, see `docs/RESEARCH.md`.
- The Arc import takes no split view, space icon or color. It has no real data for a second profile of Arc.
- A removal in the history view changes only the history of Vein. The own history of Chromium stays.
- The history view draws the newest 200 matches. With a full history, the rows can be old while the view is open.
- Delete Space and `cmd+q` can still lose typed text.
- The question before a profile change does not see text from the Edit menu, dictation or dropped text.
- With DevTools open on a page, a profile change can wait forever.
- Permissions: a private site without an open page is not in the list. A profile that does not run shows no list.
- Reddit refused a new, empty test profile ("blocked by network security").
- A sleeping tab loads its page again: the scroll position and the back history are gone. A change that you make only with the mouse (a checkbox, a list) does not keep a tab awake.
- The blocker stops only whole hosts. Requests of service workers and WebSockets pass.
- The list of tabs does not scroll while you drag near its edge.
- `cmd+q` does not ask about changes in a form. `cmd+w` asks.
- The tab list does not stretch at its ends, because Vein keeps the scroll position itself. See `Scroll` in `src/ui/sidebar.blood`.
- A reopened tab has no back history. CEF has no function for it.
- F keys, keypad Enter and `+` cannot be recorded as shortcuts. The text file can have them.
- The first start after a build takes about 2 s. Later starts take about 0.25 s.
- `tests/features.mjs` can fail on GitHub at "dialog in a popup" with "no question of Chromium came". It did so on 2026-12-31 in a pull request that changed only this file. The app did not stop. The probable cause is the fixed wait of 0.5 seconds for the popup, not proven.
- The app has an ad hoc signature and is not notarized. Another Mac blocks the first start until the user allows it. After each update, macOS asks for Keychain access, because the signature is new. "Always Allow" ends it until the next update. "Allow" is good for one start only, so macOS asks again at the next start. An "Apple Development" certificate should end it (not tested, this Mac has none): sign in to Xcode with an Apple Account (free), make the certificate there, and `tools/bundle.sh` uses it for the installed copy.
- Vein 1.1.2 and older do not have the update inside Vein. Their users download the next version one time by hand.
- A new version waits in `Update/Vein`. A download works in `Update/New` and comes to its place with two renames, because the user can click at each moment. `Update/tried` holds a version that did not work: the user gets this one from the website, and Vein does not load it again each day. The next version gets a new try.
- The update trusts GitHub: the hash and the file come from the same account. A signature with a name would be a second proof. It needs the Apple Developer account.
- Chromium needs a new CEF version often, for security. Only a copy that `tools/bundle.sh install` made shows when there is one, so look at it before each release. `tools/update.sh` does all steps. Stable builds of CEF have only even numbers, so they can be weeks behind Chrome. After it, run `tests/features.mjs`: it finds features of Chromium that stop Vein.
- Blood is pre-alpha. Its version is pinned to 0.0.25 in `package.blood`.

Not tested, because it needs a person at the Mac: motion on a real screen, sign-in with a Google account, calls with a real camera, non-US keyboards, the macOS question for the default browser, the window of the disk image in Finder, a game that holds the real mouse.

## Next steps

Start with the first open item in "Known issues": the signs of a sound.

- Try the Arc import with real Arc data.
- `README.md` and `site/` now show the new features. Publish the site only after the release that has them.

0. The security audit before 1.1.4 is done, with pull requests 129 to 131 and 142: 0 critical, 0 high, 0 medium and 72 low findings. `[keep 1/3]` to `[keep 3/3]` fix the most useful low ones, and the others are open. The audit did not read these three. A second agent reviewed them. The report is not in this repository, on purpose: `~/security-audit-skill/vein/run-5/FINAL-REPORT.md`. The security audit before 1.2.0 (run 6) is done: 0 critical, 0 high, 6 medium and 66 low findings. It read `main` at `c27a181`, so not the later commits of 1.2.0. A second agent reviewed those. The report is `~/security-audit-skill/vein/run-6/FINAL-REPORT.md`. The next audit reads what changed: give it `run-6/report/baseline.json`. Use the copy of the skill in `run-6/skill`, because the normal one does not read `.blood` files.
1. Less work for the processor: change 4 in `docs/PERFORMANCE.md` (a slower main loop at rest, frozen pages).
2. Use the app for a day. Write down what is missing.
3. Ask about changes in a form at `cmd+q` and at Delete Space. `vein_close` asks for one tab, but it also takes the tab out of the session.
4. Decide on a CEF build with H.264 and AAC. It is the largest gap in daily use.
5. Extensions: install the ones that you use, and write down what does not work. The badge is the next part.
6. For other people: an Apple Developer signature and notarization. The download button opens the newest GitHub release. The website is online at `https://getvein.pages.dev/`. It is the project `getvein` of Cloudflare Pages. After a change of `site/`, run `npx wrangler pages deploy site --project-name getvein --branch main`. Cloudflare Web Analytics counts the visits (dash.cloudflare.com → Web Analytics). Vein and other browsers with a blocker are not in its numbers. For an address of your own: add it to the project at Cloudflare, change it in `site/index.html`, `site/sitemap.xml` and `README.md`, and change the host in Web Analytics. `tests/site.mjs` finds a place in `site/` that you forget.
7. A new release: `tools/dmg.sh`, then `gh release create vX.Y.Z build/Vein.dmg`. Keep the file name. Test the file first: after the release, GitHub lets nobody replace it or move its tag. When the sidebar changed, take new pictures with `tools/showcase.mjs`. Before it: run `tools/update.sh` for a newer Chromium, run the incremental security audit, set the version in `package.blood`, and put the size of the download in `README.md` and `site/index.html`.
8. Make `start`, `settings`, `panels`, `sidebar`, `shell` and `pages` work on the Macs of GitHub, and add them to `.github/workflows/check.yml`. They failed there on 2026-12-30. Causes seen: a screen with fewer pixels, a slower Mac.
