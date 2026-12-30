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

/// The user clicked the button of an extension that has no popup. An extension that does not wait for clicks shows its menu.
globalThis.clicked = async (id) => {
  if (!waiting[id]?.includes("onClicked")) return ask({ what: "menu", url: id });
  const x = await tabs({ what: "list" }), t = x.list.find((t) => t.active && t.window === x.now);
  if (t) send(id, [{ name: "onClicked", tab: short(t) }]);
};

async function serve(m, from) {
  if (m.what === "wait") {
    waiting[from] = [...new Set([...(waiting[from] ?? []), String(m.name)])];
    localStorage.waiting = JSON.stringify(waiting);
    stir();
    return { list: [] };
  }
  const find = async () => (await tabs({ what: "list" })).list.find((t) => t.id === m.tab)?.tab;
  if (m.what === "open") {
    const url = new URL(m.url || "about:blank", `chrome-extension://${from}/`);
    // An extension opens only sites and its own pages.
    if (!/^https?:$/.test(url.protocol) && url.href !== "about:blank" && url.host !== from) throw new Error(`Vein does not open ${url.protocol} pages`);
    return tabs({ what: "open", url: url.href, back: !!m.back });
  }
  if (m.what === "show" || m.what === "close") { const tab = await find(); return tabs(tab ? { what: m.what, tab } : { what: "list" }); }
  return tabs({ what: "list" });
}

chrome.runtime.onMessageExternal.addListener((m, from, reply) => {
  serve(m, from.id).then(({ now, made, list }) => reply({ now, made, list: list.map(short) }), (e) => reply({ error: e.message }));
  return true;
});
