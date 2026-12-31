// This page never shows. There is one for each profile, and it is the link between the extensions and Vein: `vein-tabs.js` in an extension asks here, and native/extensions/serve.m answers with `heard`.
let turn = 0;
const waits = new Map();
globalThis.heard = (n, x) => { waits.get(n)?.(x); waits.delete(n); };
const ask = (wish) => new Promise((done) => { waits.set(++turn, done); console.debug(`vein ${turn} ${JSON.stringify(wish)}`); });

/// The tabs of the profile with the ids of Chromium. Vein knows a page by its DevTools target, and only the debugger functions give both.
async function tabs(wish) {
  const x = await ask(wish), pages = new Map((await chrome.debugger.getTargets()).map((t) => [t.id, t]));
  const list = x.tabs.map((t) => ({ ...t, id: pages.get(t.target)?.tabId, title: pages.get(t.target)?.title })).filter((t) => t.id);
  return { now: x.now, made: list.find((t) => t.tab === x.made)?.id, list };
}
/// What an extension gets. It asks Chromium for the address and the title, because it needs a permission for them.
const short = ({ id, window, index, active, pinned }) => ({ id, window, index, active, pinned });

/// The events that each extension waits for. Its worker sleeps most of the time, so this stays after a restart.
/// shortcut: a removed extension stays in this list and its messages go nowhere, clean it when that costs time.
const waiting = JSON.parse(localStorage.waiting ?? "{}");
const send = (id, vein) => chrome.runtime.sendMessage(id, { vein }).catch(() => {});
let was, line = Promise.resolve();
/// Vein calls this when something changed in its tabs. `id`, `keys` and `status` = what changed in one page.
globalThis.stir = (...page) => { line = line.then(() => look(...page)).catch(console.error); };
async function look(id, keys, status) {
  if (!Object.keys(waiting).length) return;
  const x = await tabs({ what: "list" }), old = new Map(was?.list.map((t) => [t.id, t])), all = [];
  const say = (name, t, more) => all.push({ name, tab: short(t), ...more });
  for (const t of was ? x.list : []) {
    const o = old.get(t.id);
    old.delete(t.id);
    if (!o) say("onCreated", t);
    if (t.active && !o?.active) say("onActivated", t);
    const other = o ? ["title", "pinned"].filter((k) => o[k] !== t[k]) : [];
    if (other.length) say("onUpdated", t, { keys: other });
  }
  for (const t of old.values()) say("onRemoved", t);
  if (was && x.now !== was.now) say("onFocusChanged", { window: x.now });
  was = x;
  const t = x.list.find((t) => t.id === id);
  if (t) say("onUpdated", t, { keys, status });
  for (const [to, names] of Object.entries(waiting)) { const own = all.filter((e) => names.includes(e.name)); if (own.length) send(to, own); }
}
for (const [name, keys, status] of [["onCommitted", ["url"], "loading"], ["onCompleted", [], "complete"], ["onErrorOccurred", [], "complete"], ["onHistoryStateUpdated", ["url"]], ["onReferenceFragmentUpdated", ["url"]]])
  chrome.webNavigation[name].addListener((d) => { if (!d.frameId) stir(d.tabId, keys, status); });

/// The user clicked the button of an extension that has no popup, or pressed the shortcut of a `command`. An extension that does not wait for clicks shows its menu.
globalThis.clicked = async (id, command) => {
  const name = command ? "onCommand" : "onClicked";
  if (!waiting[id]?.includes(name)) return command || ask({ what: "menu", url: id });
  const x = await tabs({ what: "list" }), t = x.list.find((t) => t.active && t.window === x.now);
  if (t) send(id, [{ name, tab: short(t), command }]);
};

async function serve(m, from) {
  if (m.what === "wait") {
    // All extensions share the place for these names.
    if (!/^on(Created|Activated|Removed|Updated|FocusChanged|Clicked|Command)$/.test(m.name)) throw new Error("Vein does not know this event");
    waiting[from] = [...new Set([...(waiting[from] ?? []), String(m.name)])];
    localStorage.waiting = JSON.stringify(waiting);
    stir();
    return { list: [] };
  }
  const find = async () => (await tabs({ what: "list" })).list.find((t) => t.id === m.tab)?.tab;
  if (m.what === "open") {
    const url = new URL(m.url || "about:blank", `chrome-extension://${from}/`);
    // An extension opens only sites and its own pages.
    if (!/^https?:$/.test(url.protocol) && url.href !== "about:blank" && !url.href.startsWith(`chrome-extension://${from}/`)) throw new Error(`Vein does not open ${url.protocol} pages`);
    return tabs({ what: "open", url: url.href, back: !!m.back });
  }
  if (m.what === "show" || m.what === "close") { const tab = await find(); return tabs(tab ? { what: m.what, tab } : { what: "list" }); }
  return tabs({ what: "list" });
}

chrome.runtime.onMessageExternal.addListener((m, from, reply) => {
  serve(m, from.id).then(({ now, made, list }) => reply({ now, made, list: list.map(short) }), (e) => reply({ error: e.message }));
  return true;
});

/// The cards of the plugins, the newest one last. A plugin opens a port for a card, and the card shows as long as the port is open. `docs/PLUGINS.md` has the rules.
const cards = new Map(), sent = {}, SIZE = 72;
let newest = 0;
const number = () => (newest = Math.max(newest + 1, Date.now()));
const news = (x) => console.debug(`vein 0 ${JSON.stringify(x)}`);
// The cards of the page before this one are gone.
news({ id: "" });
/// Vein shows one card for each plugin: the newest one.
function show(id) {
  const [n, c] = [...cards].findLast(([, c]) => c.id === id && c.face) ?? [];
  news({ id, n, tab: c?.tab, face: c?.face, picture: c && sent[id] !== c.picture ? (sent[id] = c.picture) : undefined });
}
const words = (x) => String(x ?? "").slice(0, 200), part = (x) => (Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : undefined);
/// Reads a picture and cuts its middle out, with round corners. `own` = the site of the page.
/// The address can come from a page, so it must not lead to a file or to a device of this network. These have no `https:`.
// shortcut: a device with a certificate gets the request, ask Chromium for the address of the host when that matters.
async function pixels(url, own) {
  if (!/^(https|data):/.test(url) && !(/^http:/.test(url) && new URL(url).origin === own)) return "";
  const r = await fetch(url, { credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(10000) });
  const b = await createImageBitmap(await r.blob()), side = Math.min(b.width, b.height), c = new OffscreenCanvas(SIZE, SIZE).getContext("2d");
  c.imageSmoothingQuality = "high";
  c.roundRect(0, 0, SIZE, SIZE, 14);
  c.clip();
  c.drawImage(b, (b.width - side) / 2, (b.height - side) / 2, side, side, 0, 0, SIZE, SIZE);
  return new Uint8Array(c.getImageData(0, 0, SIZE, SIZE).data.buffer).toBase64();
}
chrome.runtime.onConnectExternal.addListener((port) => {
  const page = port.sender.tab?.id, c = { port, id: port.sender.id, picture: "" };
  let n = number();
  cards.set(n, c);
  const tab = page === undefined ? 0 : tabs({ what: "list" }).then((x) => x.list.find((t) => t.id === page)?.tab ?? 0);
  port.onMessage.addListener(async (x) => {
    c.tab = await tab;
    if (!cards.has(n)) return;
    if (x?.top) { cards.delete(n); cards.set((n = number()), c); }
    c.face = { title: words(x?.title), detail: words(x?.detail), progress: part(x?.progress), volume: part(x?.volume), buttons: [].concat(x?.buttons ?? []).slice(0, 4).map((b) => ({ id: words(b?.id), symbol: words(b?.symbol), label: words(b?.label) })) };
    show(c.id);
    if (c.url === x?.picture) return;
    const url = (c.url = x?.picture), picture = await pixels(url, port.sender.origin).catch(() => "");
    if (c.url !== url || !cards.has(n)) return;
    c.picture = picture;
    show(c.id);
  });
  port.onDisconnect.addListener(() => { cards.delete(n); show(c.id); });
});
globalThis.pressed = ({ n, id, value }) => cards.get(n)?.port.postMessage({ id, value });
