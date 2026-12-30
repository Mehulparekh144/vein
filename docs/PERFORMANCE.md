# Less memory, less disk, more speed

Research from 2026-12-29. Nothing here is built yet. All numbers are from one Mac (M4, 16 GB, macOS 26) with the Chromium of Vein 1.0.0.

## Result

The disk space is almost only Chromium. The memory is Chromium too as soon as you have some tabs. So the large gains come from what Vein lets Chromium keep: files, pages and requests.

| # | Change | Gain (measured) | Cost for the user | Size of the work |
|---|---|---|---|---|
| 1 | Leave out files that Vein does not use, and compress the installed app | App on the disk: **350 → 148 MB**. Download: **157 → 105 MB** | none found | about 20 lines |
| 2 | Put tabs to sleep that you do not use | 8 heavy tabs: **1,020 → 308 MB** | the page loads again when you come back | about 120 lines |
| 3 | Limit the cache of each profile | after 400 MB of files: **402 → 95 MB** | a few more downloads | about 5 lines |
| 4 | Let the main loop rest, and freeze hidden pages | processor at rest: **about −33 %** (loop, 10 light pages), **−80 %** (8 heavy pages, frozen) | a hidden page stops its timers | about 60 lines |
| 5 | Build only the sidebar rows that you see | not measured, helps with hundreds of tabs | none | about 40 lines |

The blocker of Vein is already the largest saving: see "The blocker" below.

**Recommendation:** build 1 and 3 first, because nobody sees them. Then 2, which gives the most memory. Then 4.

## Where it goes today

### Disk: 350 MB

| Part | Size | Does Vein need it? |
|---|---|---|
| Program of Chromium | 239 MB | yes |
| 220 languages | 52 MB | only English (0.6 MB). Vein sets no other language, so Chromium never opens the rest. |
| `resources.pak` | 22 MB | yes |
| SwiftShader | 16 MB | no. It draws 3D pages on a Mac without a working graphics chip. The README of CEF calls it optional. |
| `icudtl.dat`: letters, dates and numbers of all languages | 11 MB | yes |
| Licenses, block list, icons, other files | 7 MB | yes |
| Code cache for Chromium's own pages | 4 MB | yes |
| Vein itself | 3 MB | yes |

### Memory

| State | Memory |
|---|---|
| Chromium without a page | 147 MB in 5 processes |
| One more light page | about 50 MB: 34 MB for its process, 16 MB for the graphics |
| Vein with 1, 10 and 20 light tabs | 376, 780 and 1,123 MB |
| 10 real sites in Chromium, with the block list | 1,960 to 2,029 MB in 22 processes |

**What the window of Vein needs.** Chromium with one light page needs about 200 MB, and Vein with one light page 344 to 393 MB. The difference is in the app process: 156 to 202 MB, not 57 MB. macOS tells for what:

| Part of the app process | Memory |
|---|---|
| Pictures of the window for the screen (`IOSurface`) | 65 MB |
| Other pictures for the graphics chip | 54 MB, and macOS can take 22 MB of them back |
| Memory of Chromium and Vein for everything else | about 80 MB |

A window of 1280 × 820 points has 2560 × 1640 pixels, so one full picture is 17 MB, and the graphics chip keeps some of them. 100 tabs in the sidebar do not need more than one tab. An idea to test: two pictures for the window in place of three saves about 17 MB, but motion can become less smooth.

Each hidden page also keeps its last picture: with ten pages, the graphics process grows from 55 to 180 MB. Sleeping tabs give this back too.

A tab that you did not open since the start has no page, so it costs almost nothing. But a tab that you open stays in memory until you close it (defect 13 in [AUDIT.md](AUDIT.md)).

### Speed

The window shows after 196 ms, and the first text of the page after 363 ms. A different tab needs 10 ms. This is good, so no change here is urgent. The first start after an install takes about 2 seconds, because macOS checks the signature of the 239 MB program. Later starts do not have this.

## The changes

### 1. A smaller app

| Version | On the disk | Download |
|---|---|---|
| Today | 350 MB | 157 MB |
| Without 219 languages and SwiftShader | 282 MB | 135 MB |
| … and LZMA for the disk image (`ULMO`) | 282 MB | **105 MB** |
| … and `ditto --hfsCompression` at the install | **148 MB** | |

- With the small version, pages, 3D pages, form texts, dates and `navigator.language` gave the same results. A Mac set to French also gets English texts from Vein today.
- macOS reads compressed files without help. The signature stays valid. A start took the same time, but the first one after the install was 55 ms slower.
- Electron did the same with the languages and went [from 47 to 9 MB](https://github.com/electron/electron/pull/52290).
- Where: `tools/bundle.sh`, `tools/dmg.sh`, `tools/update.sh`.
- Open: a person who drags Vein out of the disk image possibly gets the 282 MB. Not tested. A start after a restart of the Mac is also not tested.

### 2. Sleeping tabs

Chrome does this as [Memory Saver](https://developer.chrome.com/blog/memory-and-energy-saver-mode). Vein has the difficult half already: after a start, all tabs sleep, and `vein_drop` closes a page while its tab stays.

| Rule | Proposal |
|---|---|
| When | not used for 4 hours, or when macOS reports that memory is short. Then the oldest first. |
| Never | the active tab and its split, a page with sound, a call, a download, a dialog or text in a form, pinned tabs |
| What you see | the icon in the sidebar gets lighter. A click loads the page. |
| Setting | on, off, and sites that never sleep |

[Chrome has almost the same exceptions](https://support.google.com/chrome/answer/12929150).
The price: the scroll position, the back history and [text that you did not send](https://developer.chrome.com/docs/web-platform/page-lifecycle-api) go away. CEF cannot restore the back history. So Vein must find changed forms before this is safe.

To tell Chromium that memory is short, without closing pages, gave only 7 % (1,017 → 948 MB). It is not enough alone.

### 3. A limit for the cache

Chromium uses up to [1,280 MB for the cache of each profile](https://chromium.googlesource.com/chromium/src/+/main/net/disk_cache/cache_util.cc), and less when the disk is full. Vein sets no limit. With `--disk-cache-size` at 100 MB, a test with 400 MB of files kept 95 MB.

I recommend 250 MB for each profile. Ten real sites needed 47 MB. Before the merge, a test must show that the limit also works for a second profile. Data that sites save for themselves (service workers, 49 MB for the ten sites) has no such limit.

### 4. Rest when nothing happens

**The loop.** CEF tells Vein when it needs time, but Vein also looks each 33 ms. The number comes from [an example of CEF](https://third-party-mirror.googlesource.com/cef/+/2734786bf026d86c090e2c123aeed7ec69853838/src/tests/shared/browser/main_message_loop_external_pump.cc), which gives no reason for it.

| Longest wait | 1 light page: processor, wake-ups | 10 light pages: processor (2 runs) |
|---|---|---|
| 33 ms (today) | 1.83 %, 107 each second | 4.5 % and 3.2 % |
| 250 ms | | 2.6 % and 2.5 % |
| 1,000 ms | 0.96 %, 75 each second | 2.8 % and 1.0 % |

Pages loaded in 26 to 30 ms in all cases. The two runs are not equal, so the exact gain is not sure. I recommend 250 ms, and a test with video, scrolling and typing.

**Freeze.** Chromium can stop the timers of a hidden page. Eight heavy pages used 3.08 % of the processor at rest, and 0.60 % when frozen. Chrome does this [to pages that are hidden and silent for 5 minutes](https://developer.chrome.com/blog/freezing-on-energy-saver), but not to calls and pages that use a device. With real sites the result was not clear.

### 5. The sidebar

`sidebar.blood` builds a row for each tab in each frame, also for tabs outside of the view (defect 14 in [AUDIT.md](AUDIT.md)). With 100 tabs the speed is good. Measure with 500 tabs before you change it.

## The blocker

The same ten real sites, two runs each:

| | Without the block list | With the block list |
|---|---|---|
| Memory | 3,716 and 3,848 MB | **1,960 and 2,029 MB** |
| Processes | 55 to 56 | **22** |
| Mean time to load | 1,425 ms | **905 ms** |

Each ad often gets a process of its own, with about 28 MB. So a better block list also saves memory. The sites were wikipedia.org, github.com, bbc.com, theverge.com, stackoverflow.com, apple.com, developer.mozilla.org, news.ycombinator.com, youtube.com and arstechnica.com.

## What I do not recommend

| Idea | Result | Why not |
|---|---|---|
| Fewer page processes (`--renderer-process-limit=8`) | 2 to 7 % less memory | Small. Chromium [keeps sites apart for security](https://chromium.googlesource.com/chromium/src/+show/main/docs/process_model_and_site_isolation.md), so it goes over the limit. |
| Graphics in the main process | 30 MB less | A crash of the graphics would end Vein. |
| No spare page process | 25 MB less | It makes a new tab open faster. |
| No Google helper extensions | 28 MB less for 30 seconds | They end by themselves. |
| V8 without its fast compiler | less memory for scripts | Slow pages. [Most of the savings are in V8 already](https://v8.dev/blog/v8-lite). |
| A Chromium build of our own without unused parts | unknown | Needs Xcode, about 100 GB and many hours, again for each security update. It pays only together with H.264. |
| WebKit of macOS in place of Chromium | the app loses most of its size | No longer Chromium: other rendering, and the extension work of Vein starts again. |

## How this was measured

- A small program opened the pages with the same Chromium as Vein, without a window on the screen. It is not in the repository. The numbers of Vein itself come from `node bench/speed.mjs`.
- Memory is the "footprint" of all processes together, the same number as in Activity Monitor.
- The heavy pages came from a server on this Mac. Real sites change each day, so those numbers will not repeat exactly.
- Not measured: battery time, Macs with 8 GB, and one full day of use.
