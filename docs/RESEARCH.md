# Vein: Product research

Date: 2026-12-29. Input for the build plan of tonight.

Evidence labels:
- **[P]** primary source: the vendor, Apple, the CEF project, source code.
- **[U]** a real user statement. **[W]** weak source: a comparison site or an anecdote.
- **[H]** a header in `vendor/cef/include/capi/`, which is the CEF version that Vein uses.
- **[J]** my judgment. **Not verified** means that I found no proof.

## 0. Do this first: three engine risks

UI work cannot fix these. Test them on real sites before the design work starts. I did not start Vein, so none of them is confirmed in Vein.

1. **YouTube can stop after about 45 seconds.** CEF closed the report as WontFix. A user tested the exact build that Vein uses (`158.0.7+g8900448`, macOS, Alloy style) on 2026-12-10. All 9 CEF runs failed (versions 145 and 158). All 3 Chrome runs passed. A new user agent and a build with more codecs did not help. Some videos are not affected. [P, U] [CEF #4182](https://github.com/chromiumembedded/cef/issues/4182#issuecomment-7584911686)
2. **H.264 and AAC media probably do not play.** The audio decoder list in the vendored binary has `vorbis,libopus,flac,mp3` and no `aac`. Default CEF builds have these codecs off, because of patent licenses. [P] [CEF #3559](https://github.com/chromiumembedded/cef/issues/3559). Sites that send only MP4 video fail. Which sites: not verified.
3. **Google sign-in can refuse Vein.** Google wrote that it blocks sign-in from embedded frameworks and names CEF. It also forbids a false user agent. [P] [Google](https://developers.googleblog.com/en/guidance-to-developers-affected-by-our-effort-to-block-less-secure-browsers-and-applications/). The text is from 2020. The behavior today: not verified.

Do not try to defeat the YouTube or Google checks. Give the user a fast way out: "Open in another browser".

## 1. Is Arc shutting down?

**Yes. It is already closed. Arc stopped on 2026-12-22, one week ago.**

| Date | Event | Source |
|---|---|---|
| 2025-05 | The company stops new features for Arc | [Letter to Arc members](https://browsercompany.substack.com/p/letter-to-arc-members-2025) [P] |
| 2026-10-22 | Shutdown announced. No new accounts. | [TechCrunch](https://techcrunch.com/2026/10/22/arc-browser-sunsets-december-22-as-the-browser-company-doubles-down-on-dia/) |
| 2026-12-22 | Arc for macOS and Windows stops. Accounts closed. | [arc.net](https://arc.net/) [P] |

- arc.net says: "Arc is no longer available." It sends users to Dia.
- The reason given: browser security needs constant work, and that work grows. (TechCrunch, quote from the company)
- The Arc help center says that the app opens to a signed-out screen with a data export. I saw this only in a search summary, because the page refused my fetch. [Arc FAQ](https://resources.arc.net/hc/en-us/articles/44413577819159-Arc-Sunset-Frequently-Asked-Questions)

**The market changed in the same year:**
- Chrome has vertical tabs since [2026-04-07](https://blog.google/products-and-platforms/products/chrome/new-chrome-productivity-features/). [P]
- Safari has vertical tabs since macOS 27.3, released on [2026-12-14](https://9to5mac.com/2026/12/14/apple-releases-macos-27-3-golden-gate-heres-everything-new/).
- One directory lists [157 browsers for people who leave Arc](https://byearc.com/). [W]

Result: a vertical sidebar is not a difference any more. Speed, finish, keyboard use and word binds can be one. [J]

## 2. What users love and hate

Method: I read the two newest Hacker News threads and searched three older ones. Together they have 1,371 comments. I also read the most-voted Zen issues. Reddit refused automated access, so it is not in this research.

Comments that mention a topic (a word search, so the numbers are rough):

| Topic | Comments | Topic | Comments |
|---|---|---|---|
| Spaces, profiles | 118 | Vertical tabs, sidebar | 64 |
| AI, often negative | 113 | Speed, memory, battery | 53 |
| Design, finish, animation | 101 | Import, migration | 34 |
| Extensions | 79 | Split view | 33 |
| Trust, business model | 73 | Ad block | 30 |

| Browser | Users love | Users hate |
|---|---|---|
| Arc | [Pins, folders, split tabs, command bar, hidden sidebar](https://news.ycombinator.com/item?id=50198810). [Pinned tabs that replace bookmarks](https://news.ycombinator.com/item?id=50202097). | [Not fast or light](https://news.ycombinator.com/item?id=50198164). [Small jank in the sidebar](https://news.ycombinator.com/item?id=50507805). [Forced account](https://news.ycombinator.com/item?id=50211686). |
| Zen | [Arc's UX without AI](https://news.ycombinator.com/item?id=50198848). [Pins that unload](https://news.ycombinator.com/item?id=50531884). | [Bugs, crashes, slow](https://news.ycombinator.com/item?id=50198316). [Too slow on an M1 Max](https://news.ycombinator.com/item?id=44954982). [The UI changes after updates](https://news.ycombinator.com/item?id=44952343). |
| Dia | [Good UX when the AI is off](https://news.ycombinator.com/item?id=50198096). | [Price up to $100 a month](https://news.ycombinator.com/item?id=50199291). [No Peek, link routing or nested folders](https://news.ycombinator.com/item?id=50199454). [Weaker than Arc spaces](https://news.ycombinator.com/item?id=50203566). |

**Top 10 needs, in order.** The order is my judgment from counts, votes and how much each failure hurts.

1. **Sites work**: sign-in, video, calls. Security keys are the second most-voted Zen issue ([139 votes](https://github.com/zen-browser/desktop/issues/437)). One user left Zen because [call audio sharing failed](https://news.ycombinator.com/item?id=50198146).
2. **Speed without jank, low memory.** [Zen performance issue](https://github.com/zen-browser/desktop/issues/8932). A user praised a small rival for [4 times less memory](https://news.ycombinator.com/item?id=50529040).
3. **Tabs never get lost.** Session restore and window sync is the most-voted Zen issue ([166 votes](https://github.com/zen-browser/desktop/issues/7079)).
4. **Pinned tabs apart from temporary tabs.** [One user calls it a revelation](https://news.ycombinator.com/item?id=50202097). Vein has the pins but no automatic cleanup.
5. **Spaces, with separate sign-ins.** [Zen #500](https://github.com/zen-browser/desktop/issues/500).
6. **Ad block and extensions.** Password managers are the main extension need. [Zen #6315](https://github.com/zen-browser/desktop/issues/6315).
7. **A finished, calm UI.** [Small UI details keep people on Arc](https://news.ycombinator.com/item?id=44952154). [A stable tool each day](https://news.ycombinator.com/item?id=50202689).
8. **Trust**: no account, no tracking, regular security updates. [Users ask for structure behind the product](https://news.ycombinator.com/item?id=50529170).
9. **Easy move from the old browser.** [Import from Arc](https://news.ycombinator.com/item?id=50198032).
10. **Fast paths with few mouse moves**: [keyboard first](https://news.ycombinator.com/item?id=50198870), [small link window](https://news.ycombinator.com/item?id=50206128), [link preview and routing](https://news.ycombinator.com/item?id=50199454).

**A strong counter-signal from Arc itself:** only 5.52% of daily users used more than one space often. 4.17% used Live Folders. 0.4% used the calendar preview. The company calls this cost a "novelty tax". [P] [Letter](https://browsercompany.substack.com/p/letter-to-arc-members-2025)

## 3. Table stakes for daily use

Alloy style is fixed for Vein: CEF always uses it when the host gives a parent view. [H] `internal/cef_types_mac.h`. So Chrome's own prompts, bubbles and extension UI are not available.

| Feature | Decision | Reason |
|---|---|---|
| Site icons | Tonight | `on_favicon_urlchange` and `download_image` exist. [H] Letters look unfinished. |
| Find in page | Tonight | `find`, `stop_finding` and a result handler exist. [H] `cmd+g` is "new group" now. macOS users expect "find next", so move it. |
| Load progress | Tonight | `on_loading_progress_change` exists. [H] |
| Back, forward, reload buttons | Tonight | The state arrives already in `on_loading`, but Vein drops it. |
| Zoom | Tonight | `zoom` and `can_zoom` exist. [H] |
| Permission prompts | Tonight | Alloy refuses camera and microphone and ignores other requests by default. [H] The app also needs [usage texts in Info.plist](https://developer.apple.com/documentation/bundleresources/information-property-list/nscamerausagedescription), and `bundle.sh` has none. |
| Tab context menu | Tonight | A native `NSMenu`. Low cost. The page menu exists by default. |
| Menu bar | Tonight | `native/*.m` creates no `NSMenu`. HIG expects App, Edit, View and Window menus. [HIG](https://developer.apple.com/design/human-interface-guidelines/the-menu-bar) Check first what the Blood host adds. |
| Light and dark mode | Tonight | Vein is dark only. HIG asks for both. [HIG](https://developer.apple.com/design/human-interface-guidelines/color) |
| Tab drag | Tonight | Reorder, and drag to pin. Leave multi-window drag for later. |
| Downloads list | Tonight | The handler exists. Add `on_download_updated`, progress and "Show in Finder". |
| Open in another browser | Tonight | The way out for the three risks in section 0. |
| Default browser | Tonight, last | Needs `http` and `https` in Info.plist and [one system call](https://developer.apple.com/documentation/appkit/nsworkspace/setdefaultapplication(at:toopenurlswithscheme:completion:)). macOS can ask the user. Not verified with an ad hoc signature. |
| History | Exists in part | The command bar searches it. A full page can wait. |
| Mute a tab | Tonight if time | `set_audio_muted` exists. [H] |
| Audio indicator | Later | Trap: the CEF audio handler mutes the page while it listens. [H] It needs a script in the page. |
| Private window | Later | Possible with a request context that has no cache path. It needs its own window state. |
| Ad block | Later, small version | A host list in the request handler can stop many trackers. It cannot hide ad boxes or stop YouTube ads. A full engine is [adblock-rust](https://github.com/brave/adblock-rust), which has no documented C interface. |
| Split view | Later | Two pages, focus, resize and restore. Too large for tonight with good quality. |
| Bookmarks import | Later | Pins replace bookmarks. The file formats need care. |
| Picture in picture | Test only | Site buttons worked in CEF in [2023](https://github.com/chromiumembedded/cef/issues/3482). Not verified for this build. |
| DRM video | Test only | `SPEC.md` says that CEF has no Widevine. CEF [downloads it at run time](https://github.com/chromiumembedded/cef/issues/3149), and it works after a restart. [Version 158 needs it to build](https://github.com/chromiumembedded/cef/issues/4415). The missing codecs can still stop Netflix: not verified. |
| Form autofill | Test only | A bug blocked it with an external message pump, which Vein uses. [Fixed for M158](https://github.com/chromiumembedded/cef/issues/4332). Not verified in this build. |
| Password autofill | Not possible tonight | I found no Alloy interface for it. No official statement found: not verified. |
| Passkeys | Not possible | Needs an [Apple entitlement](https://developer.apple.com/documentation/bundleresources/entitlements/com.apple.developer.web-browser.public-key-credential) with a review. Local Touch ID also fails in this exact build: [CEF #4407](https://github.com/chromiumembedded/cef/issues/4407). |
| Extensions | Not possible in Alloy | CEF removed its extension interface. [CEF #3450](https://github.com/chromiumembedded/cef/issues/3450). Chrome style in a host view is [still open](https://github.com/chromiumembedded/cef/issues/3294). |

## 4. What makes a macOS app feel beautiful

| Rule | Value | Source |
|---|---|---|
| Body text | 13 pt, line 16 pt. Never below 10 pt. | [HIG Typography](https://developer.apple.com/design/human-interface-guidelines/typography) |
| Other sizes | 11/14 secondary, 15/20 and 17/22 titles, 22/26 large | Same |
| Weight | Regular, Medium, Semibold, Bold. No light weights. | Same |
| Click target | 28 x 28 pt normal, 20 x 20 pt minimum | [HIG Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility) |
| Contrast | 4.5:1 up to 17 pt, 3:1 from 18 pt or bold | Same |
| Nested corners | Inner radius = outer radius - padding | [WWDC25 356](https://developer.apple.com/videos/play/wwdc2025/356/) |
| Control shape | Mini to medium: rounded rectangle. Large: capsule. | Same |
| Glass place | Navigation and controls only, not content. Do not put glass on glass. | [HIG Materials](https://developer.apple.com/design/human-interface-guidelines/materials), [WWDC25 310](https://developer.apple.com/videos/play/wwdc2025/310/) |
| Modal glass | Add a dimming layer when the task interrupts | WWDC25 356 |
| Sidebar depth | Max two levels. No important action at the bottom edge. | [HIG Sidebars](https://developer.apple.com/design/human-interface-guidelines/sidebars) |
| Toolbar | Max three groups. Each action is also in the menu bar. | [HIG Toolbars](https://developer.apple.com/design/human-interface-guidelines/toolbars) |
| Context menu | About three groups. Hide actions that do not apply. No shortcuts in it. | [HIG Context menus](https://developer.apple.com/design/human-interface-guidelines/context-menus) |
| Color | Use it for meaning. Never color alone. Give light, dark and high-contrast values. | [HIG Color](https://developer.apple.com/design/human-interface-guidelines/color) |
| Reduce Motion | Replace movement with fades. No bounce, no zoom, no animated blur. | HIG Accessibility |
| Reduce Transparency | Use opaque backgrounds | [AppKit](https://developer.apple.com/documentation/appkit/nsworkspace/accessibilitydisplayshouldreducetransparency) |

Apple gives no number for the sidebar row height or the window radius. Measure the window radius on this Mac. My values [J]:
- Spacing on a 4 pt grid: 8 pt sidebar inset, 32 pt rows, 2 pt row gap, 16 pt icons, 8 pt icon gap.
- Row radius 8 pt. Page card radius = window radius - 8 pt margin (it is 10 pt now). Command bar 16 pt with 8 pt padding, so its rows get 8 pt.
- Selected row: fill at 14 to 16%. Hover: 6 to 8%. Pressed: 10 to 12%. One tint for each space, only on the active item and the progress line.

Measured in the current code: white text at 45% opacity has a contrast of 4.1 to 4.2 on the dark background. This **fails** 4.5:1. At 50% it is 4.7 or more. Use 55% or more. The `×` button also looks smaller than 28 pt.

## 5. Microanimations that matter

Apple says: be brief, let people interrupt, and avoid added motion on frequent actions. [HIG Motion](https://developer.apple.com/design/human-interface-guidelines/motion). Springs keep their speed when interrupted. Bounce 0 is the general choice, and above 0.4 is too much. [WWDC23 10158](https://developer.apple.com/videos/play/wwdc2023/10158/). Most UI motion fits in 100 to 400 ms, and an exit is shorter than an entry. [NN/g](https://www.nngroup.com/articles/animation-duration/)

| Moment | Suggested motion | Basis |
|---|---|---|
| Hover in, hover out | 0 ms in, 100 ms out | [J] |
| Press | Scale 0.97, 80 ms | [J] |
| Tab open | Height and fade, spring 200 ms, bounce 0 | [J]. Zen uses [80 to 150 ms](https://github.com/zen-browser/desktop/blob/dev/src/zen/tabs/zen-tabs/vertical-tabs.css) for tab transitions. |
| Tab close | Fade 80 ms, rows close the gap in 160 ms | [J] |
| Reorder and drag | The row follows the pointer with no delay. Others move with a 200 ms spring. | Zen has one [200 ms](https://github.com/zen-browser/desktop/blob/dev/src/zen/drag-and-drop/ZenDragAndDrop.js) drag animation |
| Drop | Spring 250 ms, bounce 0.15 | [J]. 0.15 is the base bounce of Apple's [snappy](https://developer.apple.com/documentation/swiftui/animation/snappy(duration:extrabounce:)) |
| Pin | The row moves to the pinned area in one 250 ms spring | [J] |
| Space switch | Slide 24 pt with a fade, tint blend, 250 ms, bounce 0 | [Zen default: 250 ms](https://github.com/zen-browser/desktop/blob/dev/prefs/zen/workspaces.yaml), bounce 0 |
| Group fold | Height 220 ms, arrow turns 90° | [Zen: 240 ms](https://github.com/zen-browser/desktop/blob/dev/src/zen/folders/ZenFolders.mjs) |
| Command bar opens | Text field ready at once. Panel scale 0.98 to 1 and fade, 120 ms. | [J]. The motion must not delay typing. |
| Command bar closes | Fade 80 ms | [J] |
| Load progress | 2 pt line. Eases to the real value, fades in 200 ms at the end. Show it only after 150 ms. | [J] |
| Sidebar hide | Spring 250 ms. Move the page once, not on each frame. | [J] |

The Blood UI already has springs with duration and bounce, interruption, shared elements and a reduced-motion mode (`blood show --docs motion.Spring`, `ui.MotionPref`). Use them. Do not write a motion engine.

## 6. Critique of this research

**Weak evidence**
- Hacker News users are developers. They complain more than the average user and they dislike AI more.
- The comment counts come from a word search. "Design" and "space" match unrelated text. One comment can count for many topics.
- Zen votes come from people who use GitHub. Issues with more age have more votes.
- The YouTube matrix is one person's test. The CEF maintainer reproduced the symptom in version 149, not in 158.
- Several Arc help pages and Reddit refused access. I read no user statement from there.
- The duration values are mostly judgment. Zen's values show practice, not proof that users prefer them.

**Bias**
- Survivorship: I read people who loved Arc enough to write. People who tried Arc and left early say little. Arc's own numbers show that few used its special features.
- Vendor bias: Arc's letter explains a decision that the company wanted to defend. Dia release notes are marketing.
- Confirmation: this project already chose a sidebar and spaces, so I noticed praise for them more easily.

**Sounds good, but hurts speed or simplicity**
- Live glass over web pages: it samples a moving page on each frame. Use glass on the command bar only, and measure it.
- Split view, link preview, live folders, themes for each space, AI: each adds states to test. Cut all of them tonight.
- Animation on `cmd+t`, tab switch or typing: these are frequent actions. A tab switch must be instant.
- Automatic tab cleanup: users love it and [some dislike it](https://news.ycombinator.com/item?id=50198804). It can lose work. Later, off by default.

**A question for the owner, not for tonight:** CEF is the largest product risk. It limits video, passkeys and extensions. A [WebKit browser for Arc users](https://news.ycombinator.com/item?id=50496787) reports a much smaller size and Chrome extension support. A custom CEF build adds codecs, but the YouTube test says that codecs do not fix YouTube. Compare the engines after one day of real use.

## 7. Ranked build list

Size: S below 100 lines, M 100 to 300, L above 300. Sizes are estimates [J].

| # | Feature | User value | Size | Risk |
|---|---|---|---|---|
| 1 | Real-site test: YouTube 90 s, Google sign-in, MP4 video, a call | Shows if Vein can be a daily browser | S | It can fail with no fix |
| 2 | Open in another browser | A way out when a site fails | S | Low |
| 3 | Design base: light and dark, sizes, contrast, vector icons | The finished look | M | Medium: touches all views |
| 4 | Site icons with a disk cache | Find a tab at a glance | M | Low |
| 5 | Navigation row, address and load progress | Basic control | S | Low |
| 6 | Permission prompts and usage texts | Calls and location work | M | Medium: security, ask for each site |
| 7 | Menu bar and tab context menu | Expected on macOS | M | Shortcut conflicts |
| 8 | Find in page (`cmd+f`, `cmd+g`) and zoom | Daily need | M | Low |
| 9 | Motion set from section 5, with Reduce Motion | The premium feel | M | Medium: jank |
| 10 | Tab drag to reorder and pin | Direct control | M | Medium: hit tests |
| 11 | Downloads list with progress | Files are not lost | M | Low |
| 12 | Default browser and links from other apps | Real daily use | S | Not verified with ad hoc signature |
| 13 | Mute tab | Quiet a page | S | Low |
| 14 | Later: tracker block by host list | Less noise, faster pages | M | Can break sites |
| 15 | Later: private window, separate sign-in for each space | Work and home apart | L | Data mix-up |
| 16 | Later: import, split view, link preview | Easier move, power use | L | Scope |

Stop line for tonight: items 1 to 9 at full quality are better than 16 items at half quality.

## Arc data

For the reader that imports spaces, folders, tabs and history. The Arc app was not started.

Source marks:
- **[Mac]** seen in Arc files on a Mac.
- **[F]** Firefox: [Arc parser](https://github.com/mozilla-firefox/firefox/blob/6b4e2e59c19c560044e27e6b558019cc48126a40/browser/components/migration/ArcMigrationUtils.sys.mjs), [migrator](https://github.com/mozilla-firefox/firefox/blob/6b4e2e59c19c560044e27e6b558019cc48126a40/browser/components/migration/ChromeProfileMigrator.sys.mjs) and [test data](https://github.com/mozilla-firefox/firefox/blob/6b4e2e59c19c560044e27e6b558019cc48126a40/browser/components/migration/tests/unit/test_Arc_spaces.js). The best public source.
- **[Z]** [Zen importer](https://github.com/zen-browser/desktop/blob/92cef25e3f5617df0cbec2c9d063d387f9b4ba7b/src/zen/migration/ZenMigrationUtils.sys.mjs). Almost the same parser as [F], so the two are not independent.
- **[N]** [Nook importer](https://github.com/nook-browser/Nook/blob/861b0dfeccdd27bbe922fcd62cd2f18e28337dbb/Nook/Managers/ImportManager/Arc.swift).
- **[C]** Cra: [notes on Arc's format](https://github.com/crabrowser/cra/blob/c756cc3f86aaa1d213ac96c50b21390534d0ad26/docs/arc-reverse-engineering.md) and [importer](https://github.com/crabrowser/cra/blob/c756cc3f86aaa1d213ac96c50b21390534d0ad26/Sources/Cra/Services/Import/Importers.swift). Its authors read a real file with 21 split views.
- **[A]** [arcaeologist parser](https://github.com/plainspace/arcaeologist/blob/e0988674716e2f5b54c583fbe0bfd5d4caf0a1c3/src/parser.js).
- **[?]** unknown.

### Paths

All in `~/Library/Application Support/Arc/`. The folder can stay after the user removes the app. [Mac] So look for the file, not for the app.

| Path | Content | Source |
|---|---|---|
| `StorableSidebar.json` | Spaces, folders, tabs, favorites. It is **not** in `User Data/`. | [Mac] [F] [Z] [N] |
| `StorableSidebar.<time>.json` | Older copies. Do not read them. | [Mac] |
| `User Data/Local State` | `profile.info_cache.<folder>.name` is the profile name | [Mac] [C] |
| `User Data/<folder>/History` | History of one profile. `<folder>` is `Default`, `Profile 1` and so on. | [Mac] [F] |
| `User Data/<folder>/Bookmarks` | **Not there**, and no `AccountBookmarks`. Arc has no normal bookmarks. If the file is there, ignore it, as Firefox does. | [Mac] [F] |
| `SidebarItemsFaviconCache/<md5>` | Site icon of a tab, PNG, no file extension. The name is the MD5 of the item `id`, in lower-case hex. | [Mac] [C] |
| `StorableArchiveItems.json` | Tabs that Arc archived: `items` is `[id, entry, …]`. An entry has `archivedAt`, `reason`, `source` and `sidebarItem` (an item as below). Optional. | [Mac] [N] [C] |
| `StorableLinkRouting.json` | Rules that open a site in a given space. Optional. | [Mac] [N] |

### Lists with keys

Arc writes a Swift dictionary as one flat list: `[key, value, key, value]`. Walk each list in steps of two. [Mac] [F] [Z] [C]

| List | Key | Value |
|---|---|---|
| `sidebar.containers` | `{"global":{}}` or `{"littleBrowser":{"_0":"…"}}` | A sidebar object |
| `spaces`, `items` | id string | Object with the same `id` |
| `containerIDs` | `"pinned"` or `"unpinned"` | Item id |
| `newContainerIDs` | `{"pinned":{}}` or `{"unpinned":{"_0":{"shared":{}}}}` | The same item ids |
| `topAppsContainerIDs` | A profile object | Item id |
| `itemWidthFactors` | Item id of a pane | Number |

- The order of the keys changes from file to file: `unpinned` can be before `pinned`. [Mac]
- The lists mix strings and objects. A decoder that wants one type for each list fails.

### Top level

- **Take the sidebar object that comes after `{"global":{}}`.** Do not take the first object that has `spaces`. [F] [Z]
  - A `littleBrowser` object is a Little Arc window. It also has `spaces` and `items`, and it can come first. [F] [Z] Cra saw a file with a wrong first object too. [C]
  - Only the `global` pair is in the [Mac] files.
- The sidebar object has `spaces`, `items` and `topAppsContainerIDs`. [Mac]
- Some ids are not UUIDs. The default space and its two sections have fixed names that start with `thebrowser.company.`. Treat an id as an opaque string. [Mac]
- `sidebarSyncState` and `firebaseSyncState` are for sync. Do not read them.
  - `sidebarSyncState` has the same items, but each one is in `{"value": …}`. It does not always match the real list. [Mac]
  - Nook reads favorites from it when the real list has none: `sidebarSyncState.container.value.topAppsContainerIDs`. [N] Not seen in the [Mac] files.

### Space

| Need | Where | Source |
|---|---|---|
| Order | Order in `spaces` | [Mac] [F] |
| Name | `title`. The key can be absent. | [Mac] [F] [Z] |
| Default space | `id` is `thebrowser.company.defaultPersonalSpaceID`. Zen names it "Personal" when it has no title. | [Mac] [Z] |
| Main profile | `profile` is `{"default":true}`. Some files have `{"default":{}}`. Test that the key is there, not its value. | [Mac] both, [F] |
| Other profile | `{"custom":{"_0":{"directoryBasename":"Profile 1","machineID":"…"}}}` | [F] [N] [C] [A], not [Mac] |
| Pinned and open | `containerIDs`. `newContainerIDs` has the same ids. Use it only if `containerIDs` is absent. | [Mac] [N] |
| Icon | `customInfo.iconType`. It can be absent. | [Mac] |
| Icon, one of | `{"icon":"star"}` (a name from Arc's own set of 56) | [Mac], [list of names](https://github.com/crabrowser/cra/blob/c756cc3f86aaa1d213ac96c50b21390534d0ad26/Packages/CraCore/Sources/CraCore/ArcSpaceIcon.swift) |
| | `{"emoji_v2":"🚀","emoji":128640}` (text, and the old form as a number) | [Z] [N] [C], not [Mac] |
| Color | `customInfo.windowTheme.primaryColorPalette.midTone`: `red`, `green`, `blue` as numbers. `customInfo` can be `{}`: then there is no color. | [Mac] [N] |

- Colors are extended sRGB. `midTone` is usually in 0 to 1, but other colors of the same palette were not. Limit each value to 0 to 1. [Mac] [N]
- The id after `pinned` or `unpinned` is an item. It has `data.itemContainer.containerType.spaceItems._0` = the space id, and `parentID` null. Its `childrenIds` are the top rows, in order. [Mac]
- `unpinned` holds the open tabs (Arc: "Today"). It is often empty, because Arc archives them. [Mac]

### Items

Each item has `id`, `parentID`, `childrenIds`, `title`, `createdAt`, `isUnread`, `originatingDevice` and `data`. `data` has one key, which is the kind. [Mac]

- Use `childrenIds` for the tree and the order. The order in `items` is random. [Mac]
- An item can be in `items` but in no `childrenIds`. Skip it. [Mac]
- `createdAt`, `timeLastActiveAt` and `archivedAt` are seconds from 2001-01-01 UTC. Add 978307200 for Unix time. [Mac], [A]

| `data` key | Meaning | Source |
|---|---|---|
| `tab` | A tab. It has no children. | [Mac] |
| `list` | A folder. The name is the item `title`. A folder can be in a folder. An icon can be in `list.customInfo.iconType`. | [Mac] [F] [C] |
| `list` with `automaticLiveFolderData` | A live folder (GitHub). Its tabs have `liveItemID`. Import it as a normal folder. | [C], not [Mac] |
| `splitView` | Two or more tabs side by side | [F] [Z] [N] [C], not [Mac] |
| `itemContainer` | Root of a space section or of the favorites. Not a row. | [Mac] |
| `tabGroup` | Cra reads its children like a split. | [C], not [Mac] |
| `easel`, `arcDocument` | Arc's own documents, not web pages. Skip the item, but read its children if it has some. | [C] [N], not [Mac] |

**Tab: title and address.**
- Address: `data.tab.savedURL`. [Mac] [F] Nook uses `data.tab.currentURL` if `savedURL` is empty. [N]
- Title: the item `title` if it is not null and not empty, else `data.tab.savedTitle`. [Mac] [F]
- Other keys of `tab` (`referrerID`, `savedMuteStatus`, `activeTabBeforeCreationID`) can be absent. [Mac]
- Schemes: Firefox and Zen take only `http`, `https`, `file` and `ftp`. [F] [Z]

### Split view

Not seen in the [Mac] files. All of this comes from [C], and the first point also from [F], [Z] and [N].

- It is an item like a folder. Its `childrenIds` are the panes: left to right, or top to bottom.
- `data.splitView` has `layoutOrientation` (`horizontal` = side by side, `vertical` = one above the other), `itemWidthFactors`, `focusItemID`, `timeLastActiveAt` and `customInfo`.
- A split that the user never resized has only one factor: `[first pane, 0.5]`. After a resize, all panes have one, and the sum is 1. Give the panes without a factor equal parts of the rest.
- A split can have one pane or none. Then import the one tab, or nothing.
- Cra's 21 splits were all directly in a space section, with two panes, horizontal. A split in a folder is possible [?].
- Firefox, Zen and Nook keep the tabs and drop the split.

### Favorites (top tiles)

- A favorite is a tile at the top of the sidebar. It belongs to a profile, not to a space. All spaces of that profile show it. [C] [F]
- `topAppsContainerIDs` has one pair for each profile. The profile has the same forms as in a space. [Mac] for one profile, [F] [N] [A] for more.
- The id is an `itemContainer` item with `containerType.topApps._0` = the same profile. Its children are the tiles. [Mac]
- A favorites list can belong to a profile that no space uses. [A]
- Firefox makes a flat list if there is a folder in the favorites. [F]

### Profiles

1. Read the names from `User Data/Local State`: `profile.info_cache` is an object with the folder names as keys. [Mac]
2. The main profile of the sidebar file is the folder `Default`. [F] [Z] [C]
3. Another profile is the folder in `directoryBasename`. Check the folder name before you use it in a path: no `/`, no `.` at the start.
4. That folder can be absent, because spaces sync between Macs and `machineID` names the Mac. [?] Then import the space without history.
5. A profile can have no space and an empty history. [Mac] Do not make an empty profile for it.

### History

- `User Data/<folder>/History` is a normal Chromium SQLite file, not encrypted. [Mac]
- Table `urls`: `url`, `title`, `visit_count`, `typed_count`, `last_visit_time`, `hidden`. Table `visits`: `url` (= `urls.id`), `visit_time`, `transition`. [Mac]
- Times are microseconds from 1601-01-01 UTC. Subtract 11644473600000000 for Unix microseconds. [Mac] This is not the 2001 clock of the sidebar file.
- History does not know spaces. It belongs to a profile. [Mac]
- Copy `History`, `History-journal` and `History-wal` (if they are there) to a new folder, then open the copy. Arc locks the file while it runs.
- `visits()` and `profiles()` in `native/mac/chrome.m` already do this for Chrome. Their query and keys work on the Arc files with no change. Only the folder is different. [Mac]

### Example (invented)

Only the keys that a reader needs. Real ids are mostly UUIDs. It has a Little Arc window first, a second profile, a nested folder and a split.

```json
{"version": 1, "sidebar": {"containers": [
  {"littleBrowser": {"_0": "little-1"}},
  {"spaces": ["space-9", {"id": "space-9", "profile": {"default": true}, "containerIDs": ["unpinned", "open-9", "pinned", "pin-9"]}],
   "topAppsContainerIDs": [], "items": []},
  {"global": {}},
  {
    "spaces": [
      "space-1", {"id": "space-1", "title": "Example Work", "profile": {"default": true},
                  "containerIDs": ["unpinned", "open-1", "pinned", "pin-1"]},
      "space-2", {"id": "space-2", "title": "Example Home",
                  "profile": {"custom": {"_0": {"directoryBasename": "Profile 1", "machineID": "mac-1"}}},
                  "containerIDs": ["pinned", "pin-2", "unpinned", "open-2"]}
    ],
    "topAppsContainerIDs": [{"default": {}}, "top-1"],
    "items": [
      "top-1", {"id": "top-1", "parentID": null, "childrenIds": ["tab-1"], "title": null,
                "data": {"itemContainer": {"containerType": {"topApps": {"_0": {"default": {}}}}}}},
      "tab-1", {"id": "tab-1", "parentID": "top-1", "childrenIds": [], "title": null,
                "data": {"tab": {"savedTitle": "Fake Mail", "savedURL": "https://example.com/mail"}}},
      "pin-1", {"id": "pin-1", "parentID": null, "childrenIds": ["folder-1", "split-1"], "title": null,
                "data": {"itemContainer": {"containerType": {"spaceItems": {"_0": "space-1"}}}}},
      "folder-1", {"id": "folder-1", "parentID": "pin-1", "childrenIds": ["tab-2", "folder-2"], "title": "Sample Folder",
                   "data": {"list": {}}},
      "tab-2", {"id": "tab-2", "parentID": "folder-1", "childrenIds": [], "title": "My Name For It",
                "data": {"tab": {"savedTitle": "Fake Page", "savedURL": "https://example.com/page"}}},
      "folder-2", {"id": "folder-2", "parentID": "folder-1", "childrenIds": ["tab-5"], "title": "Inner Folder",
                   "data": {"list": {"customInfo": {"iconType": {"icon": "star"}}}}},
      "tab-5", {"id": "tab-5", "parentID": "folder-2", "childrenIds": [], "title": null,
                "data": {"tab": {"savedTitle": "Inner Page", "savedURL": "https://example.com/inner"}}},
      "split-1", {"id": "split-1", "parentID": "pin-1", "childrenIds": ["tab-3", "tab-4"], "title": null,
                  "data": {"splitView": {"layoutOrientation": "horizontal", "itemWidthFactors": ["tab-3", 0.5]}}},
      "tab-3", {"id": "tab-3", "parentID": "split-1", "childrenIds": [], "title": null,
                "data": {"tab": {"savedTitle": "Left", "savedURL": "https://example.com/left"}}},
      "tab-4", {"id": "tab-4", "parentID": "split-1", "childrenIds": [], "title": null,
                "data": {"tab": {"savedTitle": "Right", "savedURL": "https://example.com/right"}}},
      "open-1", {"id": "open-1", "parentID": null, "childrenIds": ["tab-6"], "title": null,
                 "data": {"itemContainer": {"containerType": {"spaceItems": {"_0": "space-1"}}}}},
      "tab-6", {"id": "tab-6", "parentID": "open-1", "childrenIds": [], "title": null,
                "data": {"tab": {"savedTitle": "Open Page", "savedURL": "https://example.com/open"}}},
      "pin-2", {"id": "pin-2", "parentID": null, "childrenIds": [], "title": null,
                "data": {"itemContainer": {"containerType": {"spaceItems": {"_0": "space-2"}}}}},
      "open-2", {"id": "open-2", "parentID": null, "childrenIds": [], "title": null,
                 "data": {"itemContainer": {"containerType": {"spaceItems": {"_0": "space-2"}}}}}
    ]
  }
]}}
```

A correct reader gives: space "Example Work" (folder with a tab and an inner folder, one split, one open tab), space "Example Home" (empty, `Profile 1`), and one favorite for `Default`. Nothing comes from `space-9`.

### Reader rules

- The file is input from outside. Check each type. Keep a visited set and a depth limit, so a loop in `childrenIds` cannot hang the reader. Firefox stops at 32 levels. [F] [N]
- Skip a pair or an item that is wrong, and read the rest. An id that is not in `items` is not an error. [F]
- Only read. Do not change the Arc folder.
- In Vein, a group cannot be in a group, and a split has exactly two tabs. So nested folders and splits with three panes need a decision in T-14.
- Arc could also write `Arc Data Export.md`, a list of all spaces and tabs. [C] The reader does not need it.

Unknown [?]: other values of `version`, and if the last Arc release changes or removes these files.

Verdict: confirmed on real data: file location, lists with keys, spaces, pinned and open sections, nested folders, favorites of the main profile, both forms of the default profile, ids that are not UUIDs, the 2001 clock, no `Bookmarks` file, profile names, history. Not confirmed on real data, public sources only: split view, spaces and favorites of a second profile, Little Arc windows, emoji icons, live folders, `tabGroup`.
