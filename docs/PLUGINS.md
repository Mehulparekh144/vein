# Plugins

A plugin is an extension of your own that can show a card at the bottom of the sidebar. It is a folder with a `manifest.json`, as Chrome extensions have it (Manifest V3). So it can do all that an extension can do.

## Add a plugin

1. Select **Vein → Add Plugin…** and choose the folder.
2. Read what the plugin can do, then select **Add Plugin**.

Vein copies the folder. After you change your files, add the same folder again. The settings have a list of your plugins, where you turn them on or off and remove them. A plugin belongs to one profile. The private space has no plugins.

## Show a card

Open a port to Vein from any part of the plugin, and send the card. Send it again when something changes. The card goes when the port closes.

`manifest.json`:

```json
{
  "manifest_version": 3, "name": "Reading time", "version": "1",
  "content_scripts": [{ "matches": ["https://en.wikipedia.org/wiki/*"], "js": ["page.js"] }]
}
```

`page.js`:

```js
const VEIN = "hdfkocfkpnncbooajhgojbklmmocjice"; // the same on each Mac
const minutes = Math.ceil(document.body.innerText.split(/\s+/).length / 230);

function show() {
  const port = chrome.runtime.connect(VEIN);
  const read = () => scrollY / (document.documentElement.scrollHeight - innerHeight);
  const send = () => port.postMessage({
    title: document.title,
    detail: `${Math.round(minutes * (1 - read()))} min left`,
    progress: read(),
    buttons: [{ id: "top", symbol: "arrow.up", label: "Go to the start" }],
  });
  port.onMessage.addListener(({ id, value }) => {
    if (id === "top") scrollTo(0, 0);
    if (id === "progress") scrollTo(0, value * document.documentElement.scrollHeight);
  });
  // The port closes at once when Vein is not ready.
  port.onDisconnect.addListener(() => { removeEventListener("scroll", send); setTimeout(show, 1000); });
  addEventListener("scroll", send);
  send();
}
show();
```

| Part | What it is |
|---|---|
| `title`, `detail` | Two lines of text |
| `picture` | The address of a picture (`https:` or `data:`). Vein shows its middle as a square. Without it, the card has the icon of the site |
| `progress` | A number from 0 to 1, as a line that the user can move |
| `volume` | The same, as a small line beside a speaker |
| `buttons` | Four at most. `id` is your name for it, `symbol` is the name of an [SF Symbol](https://developer.apple.com/sf-symbols/), and VoiceOver reads `label` |
| `top` | `true` puts this card before the other cards of the plugin |

Vein answers on the port with `{ id }` for a button, `{ id: "mute" }` for the speaker, and `{ id: "progress", value }` or `{ id: "volume", value }` for a line. A click on the text shows the tab that the card is from.

The Media Player in [`assets/player`](../assets/player) is a plugin too, and a good example. Vein brings it, so it is in each profile and has no **Remove**.

## Limits

- One card for each plugin. With more than one open port, the newest card shows. When it closes, the one before it comes back.
- Only plugins have cards. An extension of the Chrome Web Store has none.
- Send a card only when something changed, and not more than about once each second.
