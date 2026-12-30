<a href="site/index.html"><img src="site/img/social.jpg" alt="A better browser. Open source."></a>

<h1><img src="site/img/icon.png" width="44" align="top" alt=""> Vein</h1>

**A better browser for the Mac, and it is open source. Written in [Blood](https://blood-lang.org), on Chromium.**

**[Download Vein.dmg](https://github.com/Mehulparekh144/vein/releases/latest/download/Vein.dmg)** (107 MB, macOS 15 or later, Apple silicon)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="site/img/bar-dark.webp">
  <img src="site/img/bar-light.webp" alt="Vein with the command bar open. The text gh torvalds/linux opens github.com/torvalds/linux.">
</picture>

Vein has its tabs in a sidebar, as Arc did. One bar opens all: a tab, a page, a search or a word such as `gh`.

- **Faster to start** than Chrome and Brave, and the smallest on the disk. [The numbers](#compared-with-other-browsers).
- **No account.** Tabs, history and settings are files on your Mac. Vein collects nothing.
- **Each word and each shortcut can change,** in the settings or in one text file.

## Install

1. [Download Vein.dmg](https://github.com/Mehulparekh144/vein/releases/latest/download/Vein.dmg), open it and drag Vein to Applications.
2. Open Vein. macOS blocks the first start, because Vein has no signature from Apple yet.
3. Go to System Settings, Privacy & Security, and press "Open Anyway".

After an update, macOS asks for a key named "Vein Safe Storage". It protects your cookies. Press "Always Allow".

<details><summary>Or build it on your Mac</summary>

You need the command line tools of Xcode, [Node.js](https://nodejs.org) 22 or later and the Blood compiler.

```bash
xcode-select --install
curl -fsSL https://blood-lang.org/install.sh | sh
git clone https://github.com/Mehulparekh144/vein.git
cd vein
tools/update.sh
```

`tools/update.sh` downloads Chromium, builds Vein, tests it and puts it in `/Applications`. Run it again when the sidebar tells you that a newer Chromium is ready.

</details>

## What it does

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="site/img/work-dark.webp">
  <img src="site/img/work-light.webp" alt="A space with three groups of tabs and a project board.">
</picture>

| | |
|---|---|
| **Tabs** | Vertical, in groups with a name and a color. Pinned tabs become icons. `ctrl` `tab` goes through the last tabs. |
| **Spaces** | A separate sidebar with its own icon and color. A wheel gives any color, and you set the transparency and the grain. With a profile, it has its own cookies, sign-ins and history. |
| **Command bar** | Tabs, history, addresses, searches, actions and your own words. |
| **Sleeping tabs** | A tab without use for 4 hours gives its memory back. A click loads it again. |
| **Split view** | Two pages side by side. Drag a tab to a half of the page. |
| **Sound** | Small bars show which tab plays. One click mutes it. |
| **Media Player** | A card in the sidebar for the media that plays, with play, skip, place and volume. |
| **Web apps** | "Install as App…" gives a site its own icon and window. |
| **Extensions** | From the Chrome Web Store, in one menu. |
| **Plugins** | Your own extension from a folder. It can show a [card in the sidebar](docs/PLUGINS.md). |
| **Blocker** | Known ad and tracker hosts do not load. One click allows them for a site. |
| **Private space** | No history and no files on the disk. |
| **Google Chrome** | Import of bookmarks and history. Export of your tabs. |

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="site/img/split-dark.webp">
  <img src="site/img/split-light.webp" alt="Split view with a map and an article.">
</picture>

## Words

Press `cmd` `t`, type a word and a text, and press `return`.

| You type | Vein opens |
|---|---|
| `gh torvalds/linux` | the repository on GitHub |
| `ghs command bar` | a search on GitHub |
| `yt lofi` | a search on YouTube |
| `w sandbar` | a search on Wikipedia |
| `npm react`, `r macapps`, `maps lisbon` | npm, Reddit, Google Maps |

Your own words are lines in `~/.config/vein/binds`. `{}` is your text as a path, and `{q}` is your text as a search:

```
hn   https://hn.algolia.com/?q={q}
key cmd+shift+d   split-view
```

## Shortcuts

| Keys | Action | Keys | Action |
|---|---|---|---|
| `cmd` `t` | Command bar | `cmd` `s` | Show or hide the sidebar |
| `cmd` `l` | Edit the address | `cmd` `d` | Pin the tab |
| `ctrl` `tab` | Last tabs | `ctrl` `shift` `=` | Split view |
| `cmd` `alt` `↓` `↑` | Next and previous tab | `cmd` `alt` `g` | New group |
| `cmd` `alt` `→` `←` | Next and previous space | `cmd` `ctrl` `n` | New space |
| `cmd` `shift` `t` | Open the closed tab again | `cmd` `shift` `n` | New private space |
| `cmd` `f` | Find in the page | `cmd` `,` | Settings and all other shortcuts |

## Why it is fast

| Time | Step | Why |
|---|---|---|
| 10 ms | A different tab | The page of an open tab stays ready. Vein only puts it in front. |
| 15 ms | The command bar | It is compiled code, not a web page. |
| under 1 ms | Suggestions for one key | It looks through all tabs and 5,000 visits. |
| 196 ms | The window, with all tabs | Vein draws it first, and only then starts Chromium. |
| 252 ms | Chromium runs | A tab from yesterday sleeps until you open it. |
| 363 ms | The first text of the page | |

These are medians with 100 tabs in the sidebar. Mac with M4 and 16 GB, pages from the same Mac, 2026-12-29. The first start after an install takes about 2 seconds. `node bench/speed.mjs` measures your Mac.

### Compared with other browsers

The same page, an empty profile, one tab, 20 starts for each browser. `node bench/compare.mjs` measures it again.

| Browser | Start to the first text: median (range) | Memory | On the disk |
|---|---|---|---|
| **Vein 1.1.0** | **407 ms** (356 to 459) | 306 MB | **285 MB** |
| Chrome 159 | 417 ms (380 to 465) | 235 MB | 1,508 MB |
| Brave 159 | 415 ms (378 to 583) | **225 MB** | 620 MB |

Vein is the smallest. It had the fastest start in each of three measurements, but the times are close. It uses more memory. The script starts each browser with the command `open`, which adds time, so Vein has 407 ms here and 363 ms above. `tools/update.sh` also compresses the installed app, and then it needs 148 MB.

## Written in Blood

[Blood](https://blood-lang.org) is a young programming language. It compiles to native code and has no garbage collector. Its authors call it "early pre-alpha".

- About 4,400 lines of Blood are the sidebar, the command bar, the settings and the menus. The `ui` package of Blood draws them on the GPU.
- About 4,200 lines of Objective-C connect Blood with macOS and with Chromium.
- There is no HTML in the browser itself. So the window needs no web process of its own.

This sorts the tab switcher. It is all of the code for it:

```rust
/// The tabs of the space, the last used first.
pub fn Browser.by_use(b: Browser, recent: [u64]) -> Vec<u64> {
    let all = [t.id for t in b.tabs if t.space == b.space]
    let out = [id for id in recent if all.contains(id)]
    for list in [b.visible(), all.clone()] {
        for id in list { if !out.contains(id) { out.push(id) } }
    }
    move out
}
```

## What it cannot do yet

- Netflix and other sites with protected video.
- Video that exists only as H.264, and AAC sound. YouTube plays.
- Saved passwords, passkeys, and sync between two Macs.
- Update itself. The sidebar tells you when a newer Chromium is ready. Then download Vein again, or run `tools/update.sh`.

## Work on Vein

```bash
tools/bundle.sh          # builds a test copy in build/Vein.app
blood check && blood test
node tests/e2e.mjs       # drives the real app, behind all other windows
```

[CONTRIBUTING.md](CONTRIBUTING.md) has all tests, the rules for the code and the way to send a change.

| Document | Content |
|---|---|
| [ARCHITECTURE.md](ARCHITECTURE.md) | How the code works, and where to look |
| [docs/PRODUCT.md](docs/PRODUCT.md) | For whom Vein is, and why |
| [docs/DESIGN.md](docs/DESIGN.md) | Look and motion |
| [docs/SPEC.md](docs/SPEC.md) | Features, speed and limits |
| [docs/RESEARCH.md](docs/RESEARCH.md) | Sources and their critique |
| [docs/AUDIT.md](docs/AUDIT.md) | Known defects |
| [docs/PERFORMANCE.md](docs/PERFORMANCE.md) | How Vein can use less memory and disk |
| [site/](site/index.html) | The website. Open `site/index.html`; it needs no server. |

## License

[MIT](LICENSE). Two parts have their own license: the list of ad hosts in `assets/block.txt` (EasyList: GPL 3 or CC BY-SA 3.0) and the fonts in `site/fonts` ([Open Font License](site/fonts/OFL.txt)).
