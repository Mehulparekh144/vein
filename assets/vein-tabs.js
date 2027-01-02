// Vein puts this file in each extension, before the extension's own code. The tabs of Vein are not in a window of Chrome, so the functions for tabs and windows ask Vein. All others stay as Chromium has them.
(() => {
  const HELPER = "hdfkocfkpnncbooajhgojbklmmocjice", tabs = globalThis.chrome?.tabs, runtime = globalThis.chrome?.runtime;
  if (!tabs || tabs.vein) return;
  // Chromium takes the popup for a tab, so Vein marks its address. The name of the window stays when the popup opens another page.
  const POPUP = /^vein-popup\d+$/, views = chrome.extension?.getViews, mark = globalThis.top === globalThis && /#?(vein-popup\d+)$/.exec(location.href);
  if (mark) { globalThis.name = mark[1]; history.replaceState(null, "", location.href.slice(0, mark.index)); }
  if (views) Object.defineProperty(chrome.extension, "getViews", { value: (q) => (q?.type === "popup" ? views({}).filter((w) => POPUP.test(w.name)) : views(q).filter((w) => q?.type !== "tab" || !POPUP.test(w.name))), configurable: true, writable: true });

  const real = { get: tabs.get.bind(tabs), update: tabs.update.bind(tabs) }, sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  /// The page of Vein starts a moment after the first tab.
  async function ask(wish) {
    for (let i = 0; ; i++) {
      try {
        const x = await runtime.sendMessage(HELPER, wish);
        if (x.error) throw new Error(x.error);
        return x;
      } catch (e) { if (i > 20 || !/connection|Receiving end/i.test(e.message)) throw e; await sleep(250); }
    }
  }
  /// Chromium leaves out the address and the title when the extension may not see them.
  const full = async (x) => (await Promise.all(x.list.map(async ({ window, id, ...t }) => { const c = await real.get(id).catch(() => null); return c && { ...c, ...t, highlighted: t.active, selected: t.active, windowId: window, groupId: -1 }; }))).filter(Boolean);
  const frame = (x, id, all) => ({ id, focused: id === x.now, type: "normal", state: "normal", incognito: false, alwaysOnTop: false, left: 0, top: 0, width: 1280, height: 800, ...(all && { tabs: all.filter((t) => t.windowId === id) }) });
  const glob = (x) => x.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  const pattern = (p) => {
    const [, kind, host, path] = /^(\*|[a-z-]+):\/\/([^/]*)(\/.*)$/.exec(p) ?? [];
    if (!kind) return p === "<all_urls>" ? /^(https?|ftp|file):/ : /$^/;
    return new RegExp(`^${kind === "*" ? "https?" : kind}://${host === "*" ? "[^/]*" : host.startsWith("*.") ? "([^/]+\\.)?" + glob(host.slice(2)) : glob(host)}${/:\d+$/.test(host) ? "" : "(:\\d+)?"}${glob(path)}$`);
  };
  const fits = (q, t, now) => Object.entries(q).every(([k, v]) => v == null || (k === "url" ? [v].flat().some((p) => pattern(p).test((t.url ?? "").split("#")[0])) : k === "title" ? new RegExp(`^${glob(v)}$`).test(t.title ?? "")
    : k === "currentWindow" || k === "lastFocusedWindow" ? (t.windowId === now) === v : k === "windowId" ? t.windowId === (v === -2 ? now : v) : k === "windowType" ? v === "normal" : t[k] === v));
  const one = async (x, id) => (await full(x)).find((t) => t.id === id);

  // The name tells Vein that the popup asks. A worker has none.
  const make = async ({ url, active, selected } = {}) => { const back = (active ?? selected) === false, x = await ask({ what: "open", url, back, popup: back ? undefined : globalThis.name }); return (await one(x, x.made)) ?? { id: -1, index: -1, windowId: x.now, active: false, pinned: false, highlighted: false, incognito: false, url }; };
  const windows = async (o) => { const x = await ask({ what: "list" }), all = o?.populate && (await full(x)); return { now: frame(x, x.now, all), all: [...new Set([x.now, ...x.list.map((t) => t.window)])].map((id) => frame(x, id, all)) }; };
  const mine = {
    tabs: {
      query: async (q = {}) => { const x = await ask({ what: "list" }); return (await full(x)).filter((t) => fits(q, t, x.now)); },
      get: async (id) => { const t = await one(await ask({ what: "list" }), id); return t ?? real.get(id); },
      create: make,
      update: async (...a) => {
        const p = { ...a.at(-1) }, x = await ask({ what: "list" }), id = typeof a[0] === "number" ? a[0] : x.list.find((t) => t.active && t.window === x.now)?.id;
        const show = p.active ?? p.highlighted ?? p.selected;
        for (const k of ["active", "highlighted", "selected", "pinned"]) delete p[k];
        if (Object.keys(p).length) await real.update(id, p);
        return one(show ? await ask({ what: "show", tab: id, popup: globalThis.name }) : x, id);
      },
      remove: async (ids) => { for (const tab of [ids].flat()) await ask({ what: "close", tab }); },
    },
    windows: {
      getAll: async (o) => (await windows(o)).all,
      getCurrent: async (o) => (await windows(o)).now,
      getLastFocused: async (o) => (await windows(o)).now,
      get: async (id, o) => { const x = await windows(o), w = id === -2 ? x.now : x.all.find((w) => w.id === id); if (!w) throw new Error(`No window with id: ${id}.`); return w; },
      // A window of an extension is a tab. It has the number of the tab, so `remove` closes only this tab and not a space.
      create: async (o = {}) => { if (o.incognito) throw new Error("Vein cannot open a private window for an extension"); const t = await make({ url: [o.url].flat()[0], active: o.focused }); return { ...frame({}, t.id), focused: true, type: o.type ?? "normal", tabs: [t] }; },
      update: async (id) => ({ ...frame({}, id), focused: true }),
      remove: async (tab) => { await ask({ what: "close", tab }); },
    },
    // shortcut: Chromium needs a window of Chrome to ask for more permissions, so the answer is no, show a question of Vein when an extension must have one.
    permissions: { request: (p) => chrome.permissions.contains(p) },
    runtime: { openOptionsPage: async () => { const m = runtime.getManifest(); await make({ url: m.options_ui?.page ?? m.options_page }); } },
  };
  for (const [group, list] of Object.entries(mine)) for (const [name, f] of Object.entries(list)) {
    // Old code gives a function for the answer, and new code waits for it.
    const value = (...a) => { const done = typeof a.at(-1) === "function" ? a.pop() : null, x = f(...a); if (!done) return x; x.then((r) => done(r), (e) => { console.error(e); done(); }); };
    if (chrome[group]) Object.defineProperty(chrome[group], name, { value, configurable: true, writable: true });
  }

  // The lines in the right-click menu. Chromium checks and keeps them as before, and Vein gets a copy because it makes the menu.
  const menus = chrome.contextMenus;
  let copies = Promise.resolve();
  const made = [], copy = (op, id, item) => { copies = copies.then(() => ask({ what: "lines", op, id, item, made })).catch(console.error); };
  if (menus) {
    for (const op of ["create", "update", "remove", "removeAll"]) {
      const own = menus[op].bind(menus);
      const value = (...a) => {
        const done = typeof a.at(-1) === "function" ? a.pop() : null;
        while (a.length && a.at(-1) == null) a.pop();
        const tell = () => (op === "create" ? copy(op, id, a[0]) : copy(op, ...a));
        if (!done && op !== "create") return own(...a).then(tell);
        const id = own(...a, () => { if (!runtime.lastError) tell(); done?.(); });
        if (op === "create") made.push(id);
        return id;
      };
      Object.defineProperty(menus, op, { value, configurable: true, writable: true });
    }
    // Chromium forgets the lines of the old version. A worker can make new ones before this event.
    runtime.onInstalled.addListener(({ reason }) => { if (reason === "install" || reason === "update") copy("keep"); });
  }

  // The events. The helper page sends them, and that also starts a worker that sleeps.
  const events = {
    tabs: {
      onCreated: (t) => [t], onActivated: (t) => [{ tabId: t.id, windowId: t.windowId }], onRemoved: (t) => [t.id, { windowId: t.windowId, isWindowClosing: false }],
      onUpdated: (t, { keys, status }) => [t.id, { ...(status && { status }), ...Object.fromEntries(keys.filter((k) => t[k] !== undefined).map((k) => [k, t[k]])) }, { ...t, ...(status && { status }) }],
    },
    windows: { onFocusChanged: (t) => [t.windowId] }, action: { onClicked: (t) => [t] }, commands: { onCommand: (t, { command }) => [command, t] }, contextMenus: { onClicked: (t, { info }) => [info, t] },
  }, all = {};
  for (const [group, list] of Object.entries(events)) for (const [key, args] of Object.entries(list)) {
    // Two events have the name `onClicked`.
    const own = new Set(), name = group === "contextMenus" ? "onPicked" : key;
    all[name] = (t, e) => { for (const f of own) try { f(...args(t, e)); } catch (x) { console.error(x); } };
    const value = { addListener: (f) => { if (!own.size) ask({ what: "wait", name }).catch(() => {}); own.add(f); }, removeListener: (f) => { own.delete(f); }, hasListener: (f) => own.has(f), hasListeners: () => own.size > 0 };
    if (chrome[group]) Object.defineProperty(chrome[group], key, { value, configurable: true });
  }
  let line = Promise.resolve();
  runtime.onMessageExternal.addListener((m, from) => {
    if (from.id === HELPER) for (const e of m.vein) line = line.then(async () => { const [t] = e.tab.id ? await full({ list: [e.tab] }) : []; all[e.name]?.({ ...t, id: e.tab.id, windowId: e.tab.window }, e); });
  });
  Object.defineProperty(tabs, "vein", { value: true });
})();
