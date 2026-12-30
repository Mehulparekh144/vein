// This part runs in the page. It finds what plays there, tells card.js about it, and does what the user asks for in the card.
(() => {
  const known = new WeakSet(), acts = new Map(); // `acts` = what the page itself does for "next track" and the like
  let now, inside, timer, told = 0;
  const tell = (x) => document.dispatchEvent(new CustomEvent("vein-media", { detail: JSON.stringify(x) }));
  function say(top) {
    const d = navigator.mediaSession?.metadata;
    told = Date.now();
    tell({ top, title: d?.title || document.title, artist: d?.artist, picture: d?.artwork?.at(-1)?.src || now.poster, playing: !now.paused, volume: now.muted ? 0 : now.volume,
      progress: Number.isFinite(now.duration) ? now.currentTime / now.duration : undefined, back: acts.has("previoustrack"), next: acts.has("nexttrack") });
  }
  // A short sound is only a signal, a video without sound needs no player, and a call is no media.
  const counts = (m) => !(m.srcObject instanceof MediaStream) && !m.paused && !m.muted && m.volume > 0 && m.duration >= 5 && m.webkitAudioDecodedByteCount > 0;
  const stop = () => { now = undefined; tell(null); };

  function watch(m) {
    if (!(m instanceof HTMLMediaElement) || known.has(m)) return;
    known.add(m);
    const on = (names, f) => names.split(" ").forEach((n) => m.addEventListener(n, f));
    on("playing timeupdate", ({ type }) => {
      if (m === now) { if (type === "playing") { clearTimeout(timer); say(true); } else if (Date.now() - told > 900) say(); return; }
      if (!counts(m)) return;
      clearTimeout(timer);
      now = m;
      inside = m.isConnected;
      say(true);
    });
    on("seeked volumechange", () => m === now && say());
    // The card stays for a pause, but not when the media is over or the page took it away.
    on("pause emptied", () => {
      if (m !== now) return;
      say();
      clearTimeout(timer);
      timer = setTimeout(stop, m.ended || !m.currentSrc || (inside && !m.isConnected) ? 1e4 : 3e5);
    });
  }

  // The page can also play media that is not in it. So this sees each call, and does it as before.
  const see = (proto, name, f) => { if (proto?.[name]) proto[name] = new Proxy(proto[name], { apply(call, self, a) { f(self, a); return Reflect.apply(call, self, a); } }); };
  see(HTMLMediaElement.prototype, "play", watch);
  see(globalThis.MediaSession?.prototype, "setActionHandler", (_, [name, f]) => (typeof f === "function" ? acts.set(name, f) : acts.delete(name)));
  document.addEventListener("play", (e) => watch(e.target), true);

  document.addEventListener("vein-media-do", ({ detail }) => {
    if (!now) return;
    const { id, value } = JSON.parse(detail), act = (action, other, more) => (acts.get(action) ?? other)({ action, ...more });
    if (id === "play") now.paused ? act("play", () => now.play().catch(() => {})) : act("pause", () => now.pause());
    if (id === "back") act("previoustrack", () => (now.currentTime -= 10));
    if (id === "next") act("nexttrack", () => (now.currentTime += 10));
    if (id === "progress") act("seekto", (x) => (now.currentTime = x.seekTime), { seekTime: value * now.duration });
    if (id === "volume") { now.muted = false; now.volume = value; }
    if (id === "mute") {
      const off = now.muted || !now.volume;
      now.muted = !off;
      if (!now.volume) now.volume = 0.5;
    }
  });
})();
