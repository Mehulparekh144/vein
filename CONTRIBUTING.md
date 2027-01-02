# Contribute to Vein

Thank you for your help. Bug reports, ideas and code are welcome.

- **A bug or a crash:** select **Help → Report a Problem…** in Vein. You need no account. When you want an answer, open an [issue](https://github.com/Mehulparekh144/vein/issues): write what you did, what you saw, the version (Vein → About Vein) and the macOS version.
- **An idea:** open an [issue](https://github.com/Mehulparekh144/vein/issues).
- **A security problem:** do not open a public issue. [SECURITY.md](SECURITY.md) has the link for a private report.
- **A large change:** open an issue first, so that nobody does work that does not fit.
- **AI tools** are welcome. Understand and test what you send.

The [code of conduct](CODE_OF_CONDUCT.md) is for everybody here.

## Set up

You need a Mac with Apple silicon, macOS 15 or later, the command line tools of Xcode, [Node.js](https://nodejs.org) 22 or later and Blood 0.0.25. [README.md](README.md#install) has the commands. Then:

```bash
tools/bundle.sh             # builds a test copy in build/Vein.app. The first time it downloads Chromium (about 150 MB).
blood check && blood lint   # types and style
blood test                  # logic, some seconds
node tests/e2e.mjs          # drives the real app
```

[ARCHITECTURE.md](ARCHITECTURE.md) tells how the code works and which file has what. `blood guide` explains the language.

## Rules for the code

1. **Write the smallest change that does the whole job.** Use what is there: a helper, the `ui` package, macOS. Add no dependency.
2. **Put the code in its place.** Rules go to `src/core` and get a unit test. What you see goes to `src/ui`. Only `native/` talks to Chromium and macOS.
3. **Only `update` changes the state.** `draw` changes nothing.
4. **Do not make Vein wait.** The network, other programs and large files must not hold up a frame or a key. The answer comes later, as an event.
5. **Comment only the reason that the code cannot show.** Mark a limit that you accept: `shortcut: <the limit>, <when to change it>`.
6. **Texts are short and simple.** One command has one name in all places. Buttons say what they do.
7. **Follow [docs/DESIGN.md](docs/DESIGN.md)** for colors, sizes and motion. Each motion needs a version for "Reduce motion".
8. **Protect the user.** Vein sends nothing about the user to anybody. It does not hide what it is from sites. A new right for a page or an extension needs a question.

## Tests

They run in the background: the window is behind the desktop picture, with no focus and no mouse use. They use a new, empty folder, not your tabs.

| Command | What it checks |
|---|---|
| `blood test` | Logic: tabs, binds, ranking, files, contrast of the colors |
| `blood check`, `blood lint` | Types and style. Keep 0 findings. |
| `node tests/e2e.mjs` | Tabs, spaces, binds, session, crash of a page |
| `node tests/sidebar.mjs` | Drag with the mouse |
| `node tests/input.mjs` | Input that a page gets: mouse buttons, scroll, keys, input method, focus, popup window |
| `node tests/pages.mjs` | Find, zoom, downloads, questions, private pages, blocker |
| `node tests/panels.mjs` | Notices, questions, downloads list |
| `node tests/settings.mjs` | All parts of the settings |
| `node tests/start.mjs` | First start and private space |
| `node tests/shell.mjs` | Menus, window, links from other apps, About |
| `node tests/daily.mjs` | Defects that a daily user would find: full screen, close, quit, links, many tabs |
| `node tests/features.mjs` | Asks Chromium for each feature that a page or a plugin can use. Vein must still run. |
| `node tests/release.mjs` | The update inside Vein: a wrong file, a real change of the app, and macOS says no |
| `node tests/crx.mjs` | Files of the Chrome Web Store: signature, unpack, manifest. No window. |
| `node tests/update.mjs` | The update script with a false server. It builds Vein and runs `tests/e2e.mjs`. It leaves no test copy, so run `tools/bundle.sh` after it. |
| `node bench/speed.mjs` | Speed and memory, about one minute. |
| `node bench/compare.mjs` | No test: start, memory and size of Vein, Chrome and Brave, about 5 minutes. The browsers use empty profiles in a temporary folder. |
| `node tests/site.mjs` | Website and README: files, words and address rules. No window. |
| `node tools/showcase.mjs FOLDER` | No test: takes the pictures of the website and the README. Then make them WebP files in `site/img`. |

`SHOTS=prefix` takes pictures, `LOOK=1` uses the light look. `node tests/daily.mjs "extension tabs"` runs only the checks with this text in the name.
Only a test copy (`tools/bundle.sh` without a word after it) can run the tests. A release copy does not listen to the test driver.

- A change of behavior needs a test that fails without it. It drives the real app, and only the outside world is false (sites, the store, macOS questions).
- A test must not take the focus or the mouse, open a browser or ask macOS for something.
- Vein must not get slower. Run `node bench/speed.mjs` before and after a change of the start, the tabs or the command bar.

## Pull requests

1. **One concern, at most 300 changed lines.** Tests, lock files, generated files and pictures do not count. Split larger work into a stack: `[1/3] …`, `[2/3] …`. Each part builds and passes the tests alone.
2. **Summary:** what changes, as a small tree, diff or list.
3. **Flow:** one Mermaid flowchart that shows how the new code connects to the old code.
4. **Evidence:** how you know that it works. A change that people see needs a picture from before and one from after.
5. **Merge danger:** what can break, and if it is easy to take back.
6. Say what you did not test.
7. **A risky change needs a review before the merge.** Risky: `native/`, the scripts in `assets/`, `src/core/store.blood`, `reports/`, `tools/`, `.github/`, and each change of rights, extensions or data of the user.
   - The reviewer did not write the change: a person, or an AI agent in a new session that gets only the goal and the diff (in Claude Code: `/code-review`).
   - Fix each finding, or write why not. Put the result below "Evidence". GitHub does not check this rule.
   - All other changes need no review.

GitHub builds Vein for each pull request and runs `blood check`, `blood lint`, `blood test`, `site.mjs`, `crx.mjs`, `e2e.mjs`, `features.mjs` and `release.mjs`. The other tests work only on your Mac, so run the ones that fit your change. For a person from outside, the maintainer must start the tests with a button. A change gets into `main` only when the check `all` is green, see [docs/GUARDRAILS.md](docs/GUARDRAILS.md).

[Pull request 88](https://github.com/Mehulparekh144/vein/pull/88) is an example. Your code gets the [MIT license](LICENSE) of Vein.

## Traps

These bugs were hard to find. Do not bring them back.

- **Crash at start, about 1 in 50.** Chromium changes the memory allocator while it loads. Another thread that frees memory at that moment crashes. `vein_init` must load Chromium before the first window opens.
- **A dialog of Chromium can stop Vein.** There are two causes. Run `tests/features.mjs` after each update of Chromium, and add a probe for a new feature with a dialog.
  - Chromium looks for the window of Chrome that has the tab. Vein has none, and Chromium does not check for that. Turn the feature off in `QUIET` (`native/app.m`).
  - A dialog is still open when its page goes. CEF frees an object that the dialog uses a moment later. `close_dialogs` in `native/pages/page.m` closes it before.
- **Lost letters after a shortcut.** Shortcuts and typed text use two paths. `g_hold` in `native/app.m` holds keys until Blood has handled the shortcut. The page gets most shortcuts first, and `g_asked` holds keys until its answer. Chromium tells nothing when the page used the key, so this wait ends after 50 ms, or after 300 ms for a shortcut that opens a field (`Action.opens_field`). A page that is slower gets the letters.
- **A shortcut that runs in the wrong place.** A busy page can answer when the user is already in another tab, in the other page of a split view or in the command bar. `has_keyboard` in `native/pages/page.m` drops this answer.
- **A shortcut that does nothing.** Chromium drops the answer of a page that it hides, and it still hides a page up to 1 s after a command of the menu bar. An input method with a word in work can also take the key. `page_can_answer` in `native/app.m` checks both.
- **Lost letters in fast text (text expanders).** The Blood UI takes 64 events in one turn and loses text after that. `g_keys` limits the keys in one turn.
- **A test copy does not show what macOS does with a title bar.** Its clicks go directly to the view. Up to macOS 15, macOS makes the window larger after a double-click on its top. From macOS 26 on it does not, and `vein_bar` does it. Only a real mouse click in a visible window shows the difference.
- **Closed pages stayed alive.** Blood calls native functions without an autorelease pool. Each `vein_*` function that uses Objective-C objects needs `POOL;`.
- **A picture that never shows.** The Blood UI shows an uploaded picture in the next frame, and it draws no frame without an event. Call `r.invalidate` after an upload.
- **Site icons went away after some hours.** A window of the Blood UI holds 256 pictures, and after that `upload_image` gives none. Call `release_image` or `replace_image` for each old picture. See `App.drop_icon`.
- **A row takes the wheel.** In the Blood UI only the element below the mouse gets the wheel. Each `on_input` in the sidebar must end with `wheel(e)`.
- **A test must not ask macOS for the default browser.** The driver replaces that call. A test of a release build once opened the macOS question.
- **Rows that stay on the page.** A row in a panel with `fade_exit` also fades when it goes away. The list of the command bar has `transition: .Snap` for that.
- **An extension could read the files of the Mac.** Chromium gives this right to each extension that it loads from a folder. `install()` in `native/extensions/ext.m` takes it away after each load.
- **The keyboard goes to the page at each `App.sync`.** Many clicks need that. The command bar, the settings and an open extension popup keep the keyboard, and the find bar keeps it when a page or an extension closes another tab or opens one in the background. When the tab below an open popup or a sign-in goes away, Vein keeps the keyboard for a moment (`keys_rest`), and a dialog of a page waits. See `vein_show`, `App.sync` and `App.drain`.
- **The settings must close through `open_settings(.None)`.** `s.set = .None` leaves the recording of a shortcut on.
