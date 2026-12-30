// This part makes a card from what page.js tells, because a page cannot talk to Vein. It is a plugin as any other one, see docs/PLUGINS.md.
let port;
document.addEventListener("vein-media", ({ detail }) => {
  const x = JSON.parse(detail);
  if (!x) { port?.disconnect(); port = undefined; return; }
  if (!port) {
    const own = (port = chrome.runtime.connect("hdfkocfkpnncbooajhgojbklmmocjice"));
    own.onMessage.addListener((m) => document.dispatchEvent(new CustomEvent("vein-media-do", { detail: JSON.stringify(m) })));
    // Vein answers from the first sound on. The next message tries again.
    own.onDisconnect.addListener(() => { if (port === own) port = undefined; });
  }
  port.postMessage({
    top: x.top, title: x.title || location.hostname, detail: x.artist || location.hostname.replace(/^www\./, ""), picture: x.picture, progress: x.progress, volume: x.volume,
    buttons: [
      x.back ? { id: "back", symbol: "backward.end.fill", label: "Previous" } : { id: "back", symbol: "gobackward.10", label: "Back 10 seconds" },
      x.playing ? { id: "play", symbol: "pause.fill", label: "Pause" } : { id: "play", symbol: "play.fill", label: "Play" },
      x.next ? { id: "next", symbol: "forward.end.fill", label: "Next" } : { id: "next", symbol: "goforward.10", label: "Forward 10 seconds" },
    ],
  });
});
