<a href="https://getvein.pages.dev/"><img src="site/img/social.jpg" alt="Make it yours."></a>

<h1><img src="site/img/icon.png" width="44" align="top" alt=""> Vein</h1>

**Make it yours.** Vein is a free browser for Mac. You choose the colors, the words and the shortcuts.

**[Download Vein.dmg](https://github.com/Mehulparekh144/vein/releases/latest/download/Vein.dmg)** (106 MB, macOS 15 or later, Apple silicon)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="site/img/colors-dark.webp">
  <img src="site/img/colors-light.webp" alt="Vein in green. The settings are open, with a color wheel and sliders for transparency and grain.">
</picture>

- **Your colors.** Pick one for each space on a wheel. Then set the transparency and the grain.
- **Your words.** Press `cmd` `t`, type `yt lofi` or `maps lisbon`, and the page opens. Add your own for the sites that you use.
- **Your keys.** Each shortcut can change, in the settings or in one text file.
- **Your tabs at the side.** Groups and spaces are in a sidebar. Tabs, history and settings are files on your Mac, and there is no account.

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

`tools/update.sh` downloads Chromium, builds Vein, tests it and puts it in `/Applications`. Run it again when the sidebar tells you that a newer Chromium is ready. Only a Vein that you built looks for that. When you install a new version from the sidebar, you get the one from GitHub, which does not look for it.

</details>

## What it does

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="site/img/work-dark.webp">
  <img src="site/img/work-light.webp" alt="A space with three groups of tabs and a project board.">
</picture>

| | |
|---|---|
| **Tabs** | Vertical, in groups with a name and a color. Pinned tabs become icons and can go back to their pinned address. Give a tab your own name. `ctrl` `tab` goes through the last tabs. |
| **Spaces** | A separate sidebar with its own icon and color. You pick the color on a wheel, and you set the transparency and the grain. With a profile, it has its own cookies, sign-ins and history. |
| **Command bar** | Tabs, history, addresses, searches, actions and your own words. |
| **Sleeping tabs** | A tab without use for 4 hours goes to sleep. A click loads it again. |
| **Split view** | Two pages side by side. Drag a tab to a half of the page. |
| **Updates** | Vein gets a new version by itself. One click on the line in the sidebar installs it, and your tabs stay. |
| **Sound** | Small bars show which tab plays. One click mutes it. |
| **Media Player** | A card in the sidebar for the media that plays, with play, skip, place and volume. |
| **Web apps** | "Install as App…" gives a site its own icon and window. |
| **Extensions** | From the Chrome Web Store, in one menu. |
| **Plugins** | Your own extension from a folder. It can show a [card in the sidebar](docs/PLUGINS.md). |
| **Blocker** | It has a list of ad and tracker hosts that do not load. One click allows them for a site. |
| **Private space** | Vein does not save its tabs and its history. |
| **History** | `cmd` `y` shows the history of the profile. Search it, and remove pages. |
| **Permissions** | The settings show what sites may do. One click takes a permission back. |
| **Other browsers** | Import of bookmarks and history from Google Chrome, Arc, Brave, Edge, Vivaldi and Chromium. From Arc also spaces, folders and tabs. Export of your tabs. |

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="site/img/split-dark.webp">
  <img src="site/img/split-light.webp" alt="Split view with a map and an article.">
</picture>

## Words

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="site/img/bar-dark.webp">
  <img src="site/img/bar-light.webp" alt="Vein with the command bar open. The text gh torvalds/linux opens github.com/torvalds/linux.">
</picture>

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
| `cmd` `f` | Find in the page | `cmd` `y` | History |
| `cmd` `1` to `8` | Go to that tab | `cmd` `9` | Go to the last tab |
| `cmd` `,` | Settings and all other shortcuts | | |

## Written in Blood

Vein runs on Chromium, and its own parts are in [Blood](https://blood-lang.org). Blood is a young programming language. It compiles to native code and has no garbage collector. Its authors call it "early pre-alpha".

- Blood: the sidebar, the command bar, the settings and the menus. The `ui` package of Blood draws them on the GPU.
- Objective-C: the parts that connect Blood with macOS and with Chromium.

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

## Contribute

You can change more than the colors. Ideas, bug reports and code are welcome.

- **An idea or a bug:** open an [issue](https://github.com/Mehulparekh144/vein/issues).
- **Code or text:** read [CONTRIBUTING.md](CONTRIBUTING.md), then send a pull request. You do not need to know Blood: the website, the documents and the tests need no Blood.

```bash
tools/bundle.sh          # builds a test copy in build/Vein.app
blood check && blood test
node tests/e2e.mjs       # drives the real app, behind all other windows
```

| Document | Content |
|---|---|
| [ARCHITECTURE.md](ARCHITECTURE.md) | How the code works, and where to look |
| [docs/PRODUCT.md](docs/PRODUCT.md) | For whom Vein is, and why |
| [docs/DESIGN.md](docs/DESIGN.md) | Look and motion |
| [docs/SPEC.md](docs/SPEC.md) | Features, speed and limits |
| [docs/RESEARCH.md](docs/RESEARCH.md) | Sources and their critique |
| [docs/AUDIT.md](docs/AUDIT.md) | Known defects |
| [docs/GUARDRAILS.md](docs/GUARDRAILS.md) | What protects the repository, and how to change it |
| [docs/PERFORMANCE.md](docs/PERFORMANCE.md) | Notes about memory and disk |
| [site/](site/index.html) | The website. Open `site/index.html`; it needs no server. |

## License

[MIT](LICENSE). Two parts have their own license: the list of ad hosts in `assets/block.txt` (EasyList: GPL 3 or CC BY-SA 3.0) and the fonts in `site/fonts` ([Open Font License](site/fonts/OFL.txt)).
