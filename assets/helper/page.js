// This page never shows. There is one for each profile, and it is the link between the extensions and Vein. An extension asks here, and native/serve.m answers with `heard`.
let turn = 0;
const waits = new Map();
globalThis.heard = (n, x) => { waits.get(n)?.(x); waits.delete(n); };
const ask = (wish) => new Promise((done) => { waits.set(++turn, done); console.debug(`vein ${turn} ${JSON.stringify(wish)}`); });

/// The tabs of the profile with the ids of Chromium. Vein knows a page by its DevTools target, and only the debugger functions give both.
async function tabs(wish) {
  const x = await ask(wish), pages = new Map((await chrome.debugger.getTargets()).map((t) => [t.id, t]));
  const list = x.tabs.map((t) => ({ ...t, id: pages.get(t.target)?.tabId })).filter((t) => t.id);
  return { now: x.now, made: list.find((t) => t.tab === x.made)?.id, list };
}
/// What an extension gets. It asks Chromium for the address and the title, because it needs a permission for them.
const short = ({ id, window, index, active, pinned }) => ({ id, window, index, active, pinned });

async function serve(m, from) {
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
