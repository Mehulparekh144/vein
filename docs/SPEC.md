# Vein: Spec

Status: v1 built and tested. Not committed. Last updated: 2026-12-28

## 1. Goal

A fast macOS browser. Blood holds the logic and the native UI. Chromium draws the pages.

## 2. Decisions

| Topic | Decision | Why |
|---|---|---|
| Engine | CEF 158 stable (Chromium 158.0.8127.108), minimal build | A full Chromium build needs Xcode and about 100 GB of disk. This Mac has no Xcode and 91 GB free. |
| Language | Blood 0.0.25, pinned | User request |
| Native bridge | `native/web.m`, compiled by the Blood `ffi` manifest | CEF has a C API. AppKit needs Objective-C. |
| UI | Blood `pkg/ui` (GPU). No HTML in the browser UI | No extra renderer process for the sidebar |
| Platform | macOS 15+, Apple Silicon | The machine in use |
| Name | `vein` | Working name. Easy to change now. |

## 3. Features in v1

| Feature | Behavior |
|---|---|
| Vertical tabs | Sidebar on the left. Order: pinned, groups, other tabs. |
| Pinned tabs | Stay in the sidebar. Close unloads the page but keeps the row. |
| Tab groups | Name, collapse, ungroup. A collapsed group still shows its active tab. |
| Spaces | Each space has its own tabs, groups, pins and active tab. |
| Command bar | `cmd+t` opens a Spotlight-style bar above the page. It finds tabs, history, addresses, word binds and actions by name. |
| Word binds | `gh xyz` opens `https://github.com/xyz`. |
| Shortcuts | Each shortcut is one line in the same file. There are 19 actions. `ungroup` and `delete-space` have no default shortcut. |
| Restore | Tabs come back after a restart. |

## 4. Binds file

Path: `~/.config/vein/binds`. Vein writes the default file on the first start.

```
# word  address. {} = your text as a path. {q} = your text as a search value.
gh   https://github.com/{}
ghs  https://github.com/search?q={q}
key cmd+t command-bar
```

- `gh` alone opens the site root.
- User lines override the defaults with the same word or shortcut.
- A bad line does not stop the browser. The sidebar shows the line number and the error.
- Vein reads the file again when its window gets the focus.

## 5. Speed rules

1. A restored tab does not load until the user opens it.
2. The sidebar and the command bar are native. They use no renderer process.

A warm blank page and tab sleep were in the first plan. They are not built. Add them only if a measurement shows a need.

Measured on 2026-12-28, M4, 16 GB, release build, app in the background:

| Metric | Target | Result |
|---|---|---|
| Start to window | - | 207 ms median, 290 ms worst (10 starts) |
| Start to running Chromium | < 500 ms | 251 ms median, 341 ms worst (10 starts) |
| First start after a build | < 500 ms | about 2 s. **Misses the target.** |
| `cmd+t` to bar in the window | < 16 ms | 7 ms median, 22 ms worst. 3 of 50 were over 16 ms. |
| Suggestions for one key press, 200 tabs, 5000 history rows | < 2 ms | 0.3 to 0.8 ms mean, 1.98 ms worst |

The bar time does not include the wait for the next screen refresh. Page speed was not compared with Chrome.

## 6. PR stack

Limit: 300 changed lines for each PR, without tests.

| PR | Scope | Lines |
|---|---|---|
| 1/7 | Tabs, groups, pins, spaces (`model.blood`, `package.blood`) | 236 |
| 2/7 | Binds file, word binds, shortcuts (`binds.blood`) | 173 |
| 3/7 | Command bar ranking, history, storage (`suggest.blood`, `store.blood`) | 211 |
| 4/7 | Chromium start, shortcuts, message pump, helper, bundle scripts (part of `web.m`) | about 290 |
| 5/7 | Pages, popups, downloads, errors (rest of `web.m`) | about 210 |
| 6/7 | App state and events (`app.blood`, `main.blood`) | 290 |
| 7/7 | Sidebar and command bar (`view.blood`), full app test | 142 |

`native/drive.m` and `tests/e2e.mjs` are test code. They do not count.

## 7. Not in v1

Extensions, sync, password manager, ad block, Windows, Linux, auto-update, notarization.

Also missing: site icons (letters instead), drag and drop of tabs, find in page, DevTools shortcut, default-browser support, camera and microphone prompts.

CEF does not include Widevine, so Netflix and similar sites do not play.
