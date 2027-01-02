// Integration test of defects that a daily user found or would find. Each check starts the real Vein.app in the background.
// Run: node tests/daily.mjs [part of a check name]
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { crx } from "./crx.mjs";

const APP = process.env.APP ?? new URL("../build/Vein.app/Contents/MacOS/Vein", import.meta.url).pathname;
const page = {
  "/full": `<div id="d" style="position:fixed;inset:0">video</div><input id="i"><script>keys = []; onkeydown = (e) => keys.push(e.key)</script>`,
  "/type": `<input id="i" autofocus>`,
  "/fill": `<script>fill = async () => { for (let i = 0; i < 40; i++) await (await fetch("/big/" + i)).arrayBuffer(); return 1; }</script>`,
  "/links": `<a href="/next" style="position:fixed;inset:0">link</a><form action="/post" method="post" target="_blank"><input name="a" value="1"></form><script>onmessage = (e) => (got = e.data)</script>`,
  "/child": `<script>opener?.postMessage("hello", "*")</script>`,
  "/mail": `<a href="mailto:a@b.c" style="position:fixed;inset:0">mail</a>`,
  "/call": `<a href="facetime://a@b.c" style="position:fixed;inset:0">call</a>`,
  "/store/item": `<script>globalThis.chrome ??= {}; chrome.webstorePrivate = {}; add = (id) => chrome.webstorePrivate.beginInstallWithManifest3({ id }).then((x) => (answer = "answer:" + x))</script>`,
  "/pwa2": `<link rel="manifest" href="/pwa2.webmanifest">`,
  "/pwa": `<link rel="manifest" href="/pwa.webmanifest">`,
  "/tone": `<script>start = () => { c = new AudioContext(); const o = c.createOscillator(), g = c.createGain(); g.gain.value = 0.001; o.connect(g).connect(c.destination); o.start(); return c.resume(); }</script>`,
  // A minute of a tone that nobody hears. "/song" is a music site with its own functions, "/talk" has none.
  "/talk": `<script>
    const wave = (s) => { const n = s * 8000, d = new DataView(new ArrayBuffer(44 + n * 2)), b = (at, x) => [...x].forEach((c, i) => d.setUint8(at + i, c.charCodeAt())); b(0, "RIFF"); d.setUint32(4, 36 + n * 2, true); b(8, "WAVEfmt ");
      d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true); d.setUint32(24, 8000, true); d.setUint32(28, 16000, true); d.setUint16(32, 2, true); d.setUint16(34, 16, true); b(36, "data"); d.setUint32(40, n * 2, true);
      for (let i = 0; i < n; i++) d.setInt16(44 + i * 2, 40 * Math.sin(i / 3), true); return URL.createObjectURL(new Blob([d], { type: "audio/wav" })); };
    did = []; play = (s = 60, muted) => { a = new Audio(wave(s)); a.muted = !!muted; return a.play().then(() => 1); }</script>`,
  "/framed": `<iframe src="/sign-in?frame" style="position: fixed; inset: 0; width: 100%; height: 100%; border: 0"></iframe>`,
  "/sign-in": `<form><input id="user"><input id="word" type="password"></form><script>heard = 0; oninput = () => heard++</script>`,
  "/form": `<input id="i" autofocus><script>onbeforeunload = (e) => e.preventDefault()</script>`,
};
/// An extension that uses most parts of Chromium that an extension can use.
const probe = {
  "manifest.json": `{ "manifest_version": 3, "name": "__MSG_name__", "version": "1.0", "default_locale": "en", /* a comment */
    "permissions": ["storage", "history", "scripting"], "host_permissions": ["http://127.0.0.1/*"], "action": { "default_popup": "popup.html" }, "options_page": "options.html",
    "update_url": "https://clients2.google.com/service/update2/crx", "icons": { "16": "icon.png", "128": "icon.png" },
    "background": { "service_worker": "sw.js" }, "content_scripts": [{ "matches": ["http://127.0.0.1/*"], "js": ["page.js"] }] }`,
  "_locales/en/messages.json": `{ "Name": { "message": "Probe" } }`, "_metadata/verified_contents.json": "[]",
  "sw.js": `chrome.runtime.onMessage.addListener((m, from, reply) => {
    if (m.open) return void chrome.tabs.create({ url: m.open });
    if (m !== "active") return reply("worker " + m);
    chrome.tabs.query({ active: true, currentWindow: true }, (t) => reply(t[0].url));
    return true;
  })`,
  "page.js": `chrome.runtime.sendMessage("heard").then((x) => (document.documentElement.dataset.probe = x))`,
  "popup.html": `<style>body { margin: 0; width: 260px; height: 140px; background: #fff; font: 15px system-ui; display: grid; place-items: center }</style><p>Popup of Probe`, "options.html": "<title>options</title>", "icon.png": readFileSync(new URL("../site/img/icon.png", import.meta.url)),
};
/// It fills a sign-in form as the known password managers do: from its popup, with a shortcut, from the right-click menu, and only in the tab on the screen.
const keeper = {
  "manifest.json": JSON.stringify({ manifest_version: 3, name: "Keeper", version: "1", permissions: ["tabs", "contextMenus"], optional_permissions: ["privacy"], host_permissions: ["http://*/*"], action: { default_popup: "popup.html" }, icons: { 128: "icon.png" }, background: { service_worker: "sw.js" },
    content_scripts: [{ matches: ["http://*/*"], js: ["page.js"], all_frames: true }], commands: { _execute_action: { suggested_key: { default: "Ctrl+Shift+Y" } }, fill: { suggested_key: { default: "Ctrl+Shift+L" }, description: "Fill" }, all: { suggested_key: { default: "Ctrl+A" }, description: "A key of the menu bar" } } }),
  "sw.js": `importScripts("fill.js"); chrome.commands.onCommand.addListener((name, tab) => fill(name + " " + new URL(tab.url).pathname));
    chrome.contextMenus.onClicked.addListener((info, tab) => fill([info.menuItemId, info.checked ?? info.editable, info.selectionText ?? new URL(tab.url).pathname].join(" ") + (info.frameId ? " in a frame" : "")));
    // This one comes before the event of the install.
    chrome.contextMenus.create({ id: "early", title: "Early", contexts: ["all"], documentUrlPatterns: ["http://127.0.0.1:*/type*"] }, () => chrome.runtime.lastError);
    chrome.runtime.onInstalled.addListener(async () => {
      for (const x of [{ id: "all", title: "Passwords", contexts: ["all"] }, { id: "old", title: "Old", contexts: ["all"] }, { id: "in-old", parentId: "old", title: "In old" }, { id: "fill", parentId: "all", title: "?", contexts: ["editable"], targetUrlPatterns: ["https://a.test/*"] }, { id: "here", parentId: "all", title: "Only here", contexts: ["all"], documentUrlPatterns: ["*://127.0.0.1/sign-in*"] }, { id: "link", parentId: "all", title: "For a link", contexts: ["link"] },
        { id: "away", title: "On another site", contexts: ["all"], documentUrlPatterns: ["https://*.a.test/*"] }, { id: "keep", type: "checkbox", title: "Keep & use “%s”", contexts: ["selection"] }]) chrome.contextMenus.create(x, null);
      await chrome.contextMenus.update("fill", { title: "Fill ann" }); await chrome.contextMenus.remove("old");
    });`,
  "fill.js": `const fill = async (name) => { const [t] = await chrome.tabs.query({ active: true, currentWindow: true }); return chrome.tabs.sendMessage(t.id, { name, word: "test word" }); };`,
  "page.js": `chrome.runtime.onMessage.addListener((m, from, reply) => { for (const [id, x] of [["user", m.name], ["word", m.word]]) { const i = document.getElementById(id); i.value = x; i.dispatchEvent(new Event("input", { bubbles: true })); } reply("filled"); });`,
  "popup.html": `<style>body { margin: 0; width: 260px; height: 140px; background: #fff; font: 15px system-ui; display: grid; place-items: center }</style><button id="b">Fill ann</button><script src="fill.js"></script><script src="popup.js"></script>`,
  "popup.js": `b.onclick = () => fill("ann").then(close)`, "icon.png": probe["icon.png"],
};
const shop = {}, arts = new Set();
let hits = 0;
/// The address and the cookies of each request.
const seen = [];
let held; // the store waits with a new version
const web = createServer(async (q, r) => {
  const path = q.url.split("?")[0];
  seen.push(`${q.url} ${q.headers.cookie ?? ""}`);
  if (path === "/store/crx") {
    const [, id, version] = /^id=([a-p]{32})(?:&v=([\d.]+))?&uc$/.exec(new URL(q.url, "http://x").searchParams.get("x")), file = shop[version ? `${id} ${version}` : id];
    if (version && held) { held.asked(); await held.go; }
    return file ? r.end(file) : r.writeHead(204).end();
  }
  if (path === "/slow") return;
  if (path === "/vault") return r.writeHead(401, { "www-authenticate": 'Basic realm="Vault"' }).end();
  if (path.startsWith("/big/")) return r.writeHead(200, { "cache-control": "max-age=9999" }).end(Buffer.alloc(8 << 20, path));
  if (path === "/pwa.webmanifest") return r.end(JSON.stringify({ name: "Test/App", start_url: "pwa/start?from=app", scope: "/pwa", icons: [{ src: "small.png", sizes: "16x16" }, { src: "/pwa.png", sizes: "512x512" }, { src: "wide.png", sizes: "1024x1024", purpose: "maskable" }] }));
  if (path === "/pwa2.webmanifest") return r.end(JSON.stringify({ name: "Test App", start_url: "/pwa2", scope: `http://${q.headers.host}` }));
  if (path === "/hit") hits++;
  if (path === "/art.png") arts.add(q.headers.host.split(":")[0]);
  if (path === "/pwa.png" || path === "/art.png") return r.end(probe["icon.png"]);
  if (path === "/file") return r.writeHead(200, { "content-disposition": `attachment; filename="${"n".repeat(300)}.txt"` }).end("data");
  r.setHeader("content-type", "text/html");
  let body = "";
  for await (const part of q) body += part;
  r.end(`<!doctype html><title>T ${path}</title>${page[path] ?? `<p>${path} ${body}`}`);
}).listen(0, "127.0.0.1");
await new Promise((r) => web.once("listening", r));
/// The page that links the extensions and Vein.
const LINK = "hdfkocfkpnncbooajhgojbklmmocjice";
/// The button of the extensions in the address row.
const MENU = "click 223 67";
const site = `http://127.0.0.1:${web.address().port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, f, ms = 10000) {
  const end = Date.now() + ms;
  for (;;) {
    let v;
    try { v = await f(); } catch { v = false; }
    if (v) return v;
    if (Date.now() > end) throw new Error(`timeout: ${what}\n${apps.at(-1).out.slice(-1500)}`);
    await sleep(30);
  }
}

/// A home where the folder of Chromium is a link to another place, `far`.
function linked() {
  const home = mkdtempSync(join(tmpdir(), "vein-daily-")), far = join(mkdtempSync(join(tmpdir(), "vein-far-")), "Chromium"), data = join(home, "Library/Application Support/Vein");
  for (const p of [data, far]) mkdirSync(p, { recursive: true });
  symlinkSync(far, join(data, "Chromium"));
  return { home, far, data };
}

const apps = [];
async function start(home = mkdtempSync(join(tmpdir(), "vein-daily-")), ready = true, more = {}) {
  const port = 20000 + Math.floor(Math.random() * 20000);
  const p = spawn(APP, ["--use-mock-keychain", "--disable-backgrounding-occluded-windows", `--remote-debugging-port=${port}`], { env: { ...process.env, VEIN_TEST: "1", VEIN_HOME: home, VEIN_TEST_STORE: `${site}/store/`, ...more } });
  const app = {
    p, home, out: "", err: "",
    done: new Promise((r) => p.on("exit", (code, signal) => r(code ?? signal))),
    /// Sends one command and returns what the app printed for it.
    async send(cmd) {
      const from = app.out.length;
      p.stdin.write(cmd + "\n");
      await until(cmd, () => app.out.slice(from).includes(`ok ${cmd}\n`));
      await sleep(60);
      return app.out.slice(from);
    },
    async open(path) {
      const from = app.out.length;
      for (const c of ["key cmd+t", `text ${site}${path}`, "key return"]) await app.send(c);
      const id = (await until(`page ${path}`, () => app.out.slice(from).match(new RegExp(`^event 1 (\\d+) 0 T ${path.split("?")[0]}$`, "m"))))[1];
      // A click before the first picture of the page goes nowhere.
      await app.js(path, "new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))");
      return id;
    },
    pages: async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).filter((t) => t.type === "page"),
    paths: async () => (await app.pages()).map((t) => t.url.replace(site, "")).sort(),
    /// Runs JavaScript in the page with this path, as if the user clicked there.
    async js(path, expression) {
      const t = await until(path, async () => (await app.pages()).find((t) => t.url === site + path || t.url === path));
      const ws = new WebSocket(t.webSocketDebuggerUrl);
      // The page can close between the two calls.
      await new Promise((r, no) => { ws.onopen = r; ws.onerror = () => no(new Error(`${path} is gone`)); });
      ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression, userGesture: true, awaitPromise: true, returnByValue: true } }));
      const d = await new Promise((r, no) => { ws.onmessage = (m) => r(JSON.parse(m.data)); ws.onclose = () => no(new Error(`${path} is gone`)); setTimeout(no, 20000, new Error(`no answer: ${path}`)).unref(); });
      ws.close();
      return d.result.result.value;
    },
    /// A click with the command key. `click` of the driver reaches only the main window.
    async cmdClick(path, x, y) {
      const ws = new WebSocket((await app.pages()).find((t) => t.url === site + path).webSocketDebuggerUrl);
      await new Promise((r) => (ws.onopen = r));
      for (const [id, type] of ["mousePressed", "mouseReleased"].entries()) {
        ws.send(JSON.stringify({ id, method: "Input.dispatchMouseEvent", params: { type, x, y, button: "left", clickCount: 1, modifiers: 4 } }));
        await new Promise((r) => (ws.onmessage = r));
      }
      ws.close();
    },
    /// Where the page is in the window, as "x y w h". The window has 1280 x 820 points.
    async place() { return (await app.send("views")).match(/^views \{\{(.*?), (.*?)\}, \{(.*?), (.*?)\}\}/m).slice(1).join(" "); },
    /// Waits until the text of the sheet on the window fits. No sheet = no text.
    sheet: (re) => until(`sheet ${re}`, async () => re.test((await app.send("sheet")).match(/^sheet(.*)$/m)[1])),
    state: () => JSON.parse(readFileSync(join(home, "Library/Application Support/Vein/session.json"), "utf8")),
    async quit() {
      p.stdin.write("quit\n");
      assert.equal(await Promise.race([app.done, sleep(8000)]), 0);
      assert.doesNotMatch(app.err, /did not close|vein helper/);
      assert.doesNotMatch(app.out, /^ACTIVE/m, "the test took the focus");
    },
  };
  p.stdout.on("data", (d) => (app.out += d));
  p.stderr.on("data", (d) => (app.err += d));
  apps.push(app);
  if (ready) await until("start", () => /^ready/m.test(app.out), 20000);
  return app;
}

/// Vein with the space "Home" on the screen and, with a name, a second space and profile. `pick` takes a line of the menu of the space, and `profiles` reads this menu.
async function changes(other) {
  const app = await start();
  if (other) for (const c of ["menu Spaces/New Profile…", `text ${other}`, "key return", "key cmd+alt+left"]) await app.send(c);
  const pick = async (item) => { await app.send(`choose ${item}`); return app.send("rclick 60 794"); };
  return {
    app, pick,
    profiles: async () => [...(await pick("-")).matchAll(/^item Profile\/(?!-|New|Rename|Delete)(.*?)\|\|(.*)$/gm)].map((m) => `${m[1]} ${m[2]}`),
    /// Answers the question about the page with this path.
    leave: async (path, button) => {
      await app.sheet(new RegExp(`Leave this page\\?.*“T ${path}”`));
      // The mouse moves at the same moment: the same question must not come again.
      app.p.stdin.write(`button ${button}\nmove 100 600\nmove 100 601\n`);
      if (button === "Stay") { await app.send("move 100 602"); await app.sheet(/^$/); }
    },
  };
}

/// Vein with the extension "Probe". `small` = the address of its popup, `open` opens it, and `shows` tells if it is there.
async function popups() {
  const app = await start(), good = crx(probe), small = `chrome-extension://${good.id}/popup.html`;
  shop[good.id] = good.file;
  await app.open("/store/item");
  await app.js("/store/item", `add("${good.id}"); 1`);
  await app.sheet(/Add “Probe”/);
  await app.send("button Add Extension");
  await until("the extension", () => app.state().extensions[0]);
  const shows = async () => (await app.paths()).includes(small) && /glass 1/.test(await app.send("views"));
  return { app, small, shows, open: async () => { await app.send("choose Probe"); await app.send(MENU); await until("the popup", shows); } };
}

const SMALL = "248 8 1024 804", FULL = "0 0 1280 820";
const checks = {
  async "full screen"() {
    const app = await start();
    const enter = (path) => app.js(path, `d.requestFullscreen().then(() => 1)`);
    const left = (path) => until("page out of full screen", async () => (await app.place()) === SMALL && !(await app.js(path, "!!document.fullscreenElement")));
    await app.open("/type");
    await app.open("/full");
    await enter("/full");
    assert.equal(await app.place(), FULL);
    // Vein tells which site fills the screen.
    assert.match(app.out, /^event 45 \d+ 0 $/m);

    // Escape always leaves, and the page does not see the key. The next Escape is for the page.
    await app.send("key escape");
    await left("/full");
    await app.send("key escape");
    await until("Escape in the page", async () => (await app.js("/full", "keys.join()")) === "Escape");

    // Another tab must not cover the sidebar.
    await enter("/full");
    await app.send("key ctrl+tab");
    await left("/full");
    await app.send("key ctrl+tab");

    // The user leaves with the green button. The page must know it.
    await enter("/full");
    await app.send("fullscreen");
    await left("/full");
    assert.deepEqual(app.out.match(/^full screen .*/gm), ["full screen 1 main", "full screen 0 main", "full screen 1 main", "full screen 0 main", "full screen 1 main", "full screen 0 main"]);
    assert.match(await app.send("views"), /keyboard RenderWidget/);
    // The corners of the page and of the window have the same center. Older windows have a small corner.
    const [, page, outer] = app.out.match(/corner (\d+) in (\d+)/).map(Number);
    assert.ok(page === outer - 8 || outer < 20, `the page has ${page}, the window ${outer}`);

    // A window that the user made full screen stays so after a video.
    await app.send("fullscreen");
    await enter("/full");
    await app.send("key escape");
    await left("/full");
    assert.equal(app.out.match(/^full screen .*/gm).at(-1), "full screen 1 main");
    await app.send("fullscreen");

    // A video in a popup makes only the popup larger.
    await app.js("/type", `window.open("/full?2", "x", "width=300,height=300") && 1`);
    await until("popup", async () => (await app.paths()).includes("/full?2"));
    await enter("/full?2");
    assert.equal(await app.place(), SMALL);
    assert.equal(app.out.match(/^full screen .*/gm).at(-1), "full screen 1 popup");
    // The window has no tab, so the notice is in the window itself. It goes with the full screen.
    assert.match(await app.send("windows"), /^window .* \| 127\.0\.0\.1 fills the screen\. Press Escape to leave\.$/m);
    if (process.env.SHOTS) await app.send(`panel ${process.env.SHOTS}-full.png`);
    await app.js("/full?2", "window.close(), 1").catch(() => {});
    await until("popup closed", async () => !(await app.paths()).includes("/full?2"));

    // The next tab gets the keyboard when a page in full screen closes.
    await enter("/full");
    assert.equal(await app.place(), FULL);
    await app.send("key cmd+w");
    await until("closed", async () => (await app.paths()).join() === "/type");
    assert.equal(await app.place(), SMALL);
    await app.send("text abc");
    await until("text in the page", async () => (await app.js("/type", "i.value")) === "abc");
    await app.quit();
  },

  async "changes in a form"() {
    const app = await start();
    await app.open("/type");
    await app.open("/form");
    // Chromium asks only about a page that the user worked in.
    const change = () => app.js("/form", `i.select(), document.execCommand("insertText", false, "text"), i.value`);
    assert.equal(await change(), "text");
    await app.send("key cmd+w");
    await app.sheet(/Leave this page\?/);
    await app.send("key escape");
    await app.sheet(/^$/);
    assert.equal(await app.js("/form", "i.value"), "text", "the user stays");
    await app.send("key cmd+w");
    await app.sheet(/Leave this page\?/);
    await app.send("key return");
    await until("form closed", async () => (await app.paths()).join() === "/type");
    await until("form saved as closed", () => app.state().tabs.length === 1 && app.state().closed.length === 1);
    await app.send("text abc");
    await until("text in the next tab", async () => (await app.js("/type", "i.value")) === "abc");

    // A page that hangs cannot answer.
    await app.open("/form?2");
    await app.js("/form?2", `i.focus(), setTimeout(() => { for (;;); }), 1`);
    await app.send("key cmd+w");
    await until("hung page closed", async () => (await app.paths()).join() === "/type", 5000);

    // A pinned tab keeps its row, and the next tab shows.
    await app.open("/form?3");
    await app.js("/form?3", `i.select(), document.execCommand("insertText", false, "text")`);
    await app.send("menu Window/Pin or Unpin Tab");
    await app.send("key cmd+w");
    await app.sheet(/Leave this page\?/);
    await app.send("key return");
    await until("pinned page closed", async () => (await app.paths()).join() === "/type");
    await until("pinned row", () => app.state().tabs.length === 2 && app.state().tabs.find((t) => t.id === app.state().spaces[0].active).url.endsWith("/type"));
    await app.quit();
  },

  async "quit with a popup"() {
    const app = await start();
    await app.open("/type");
    await app.js("/type", `document.cookie = "who=me; max-age=9999"; window.open("/form", "x", "width=300,height=300") && 1`);
    await until("popup", async () => (await app.paths()).includes("/form"));
    await app.js("/form", `i.select(), document.execCommand("insertText", false, "text")`);
    await app.quit();
    const next = await start(app.home);
    await next.open("/type?2");
    assert.equal(await next.js("/type?2", "document.cookie"), "who=me", "the cookies are on the disk");
    await next.quit();
  },

  async "quit while a page asks"() {
    const app = await start();
    await app.open("/type");
    app.js("/type", `confirm("one") || confirm("two")`).catch(() => {});
    await app.sheet(/one/);
    await app.quit();
    const next = await start(app.home);
    await next.open("/form");
    await next.js("/form", `i.select(), document.execCommand("insertText", false, "text")`);
    await next.send("key cmd+w");
    await next.sheet(/Leave this page\?/);
    await next.quit();
  },

  async "links to a new tab"() {
    const app = await start();
    await app.open("/links");
    await app.send("click 700 400 cmd");
    await app.send("mclick 700 400");
    await until("two new tabs", () => app.state().tabs.length === 3);
    assert.deepEqual(app.state().tabs.map((t) => t.url), ["/links", "/next", "/next"].map((p) => site + p));
    assert.deepEqual(await app.paths(), ["/links"], "a tab in the background loads later");
    await app.quit();
  },

  async "tabs that a script opens"() {
    const app = await start();
    const links = await app.open("/links");
    const active = () => app.state().spaces[0].active;
    assert.equal(await app.js("/links", `!!(w = window.open("/child"))`), true);
    await until("the message from the new tab", async () => (await app.js("/links", "got")) === "hello");
    await until("the new tab shows", () => app.state().tabs.length === 2 && active() !== +links && app.state().tabs[1].title === "T /child");
    assert.equal(await app.js("/child", "document.visibilityState + document.hasFocus()"), "visibletrue");
    await app.js("/links", "w.close()");
    await until("the script closed it", () => app.state().tabs.length === 1 && active() === +links);

    // A page can write the text of its new tab, change its address, or close it at once.
    await app.js("/links", `w = window.open(), w.document.write("<title>T bill</title>bill"), w.document.close()`);
    await until("written tab", () => app.state().tabs[1]?.title === "T bill");
    await app.send("key cmd+w");
    await app.js("/links", `w = window.open("", "_blank"), w.location = "/child", 1`);
    await until("later address", () => app.state().tabs[1]?.url === site + "/child" && app.state().tabs[1].title === "T /child");
    await app.send("key cmd+w");
    await app.js("/links", `window.open("/slow"), 1`);
    // Nothing came from the site, so the tab does not show its address.
    await until("slow page", () => app.state().tabs[1]?.url === "about:blank");
    await app.send("key cmd+w");
    await app.js("/links", `window.open("/child").close()`);
    await app.js("/links", `document.forms[0].submit()`);
    await until("posted", async () => (await app.js("/post", "document.body.innerText")) === "/post a=1");
    await until("one more tab", () => app.state().tabs.map((t) => t.url.replace(site, "")).join() === "/links,/post");

    // The new tab stays when the first one closes.
    await app.send("key ctrl+tab");
    await app.send("key cmd+w");
    await until("the first tab closed", async () => (await app.paths()).join() === "/post");
    await app.quit();
  },

  async "a long address"() {
    const app = await start();
    await app.open("/type");
    const long = `${site}/type#${"x".repeat(30000)}`;
    await app.js("/type", `location.hash = "x".repeat(30000), 1`);
    await until("long address", () => app.state().tabs[0].url === long);
    await app.quit();
  },

  async "a hidden tab"() {
    const app = await start();
    await app.open("/full");
    await app.open("/type");
    // It cannot fill the screen.
    await app.js("/full", "d.requestFullscreen().catch(() => {}), 1");
    await sleep(500);
    assert.equal(await app.place(), SMALL);
    await until("not in full screen", async () => !(await app.js("/full", "!!document.fullscreenElement")));
    // Its new tab does not take the user, and the text, out of the private space.
    await app.send("menu File/New Private Space");
    await app.open("/type?private");
    await app.js("/full", `window.open("/child") && 1`);
    await until("the new tab", async () => (await app.paths()).includes("/child"));
    await app.send("text abc");
    await until("text in the private page", async () => (await app.js("/type?private", "i.value")) === "abc");
    // A window of a page neither, while the command bar has the text.
    await app.js("/full", `(w = window.open("/links", "x", "width=300,height=300")) && 1`);
    await until("the window", async () => (await app.paths()).includes("/links"));
    await app.send("front"); await app.send("key cmd+t"); await app.send(`text ${site}/hush`);
    await app.js("/links", `window.open("/next") && 1`);
    await until("the new tab", () => app.state().tabs.some((t) => t.url.endsWith("/next")));
    await app.send("key return"); await until("the private page", async () => (await app.paths()).includes("/hush"));
    await sleep(1500);
    assert.equal(app.state().tabs.some((t) => t.url.endsWith("/hush")), false);
    await app.quit();
  },

  async "links to other apps"() {
    const app = await start();
    for (const path of ["/mail", "/call"]) {
      await app.open(path);
      await app.send("click 700 400");
      await app.sheet(/^ \| Open this link in .*\?.* \| 127\.0\.0\.1 asks for this\. (mailto:|facetime:\/\/)a@b\.c/);
      await app.send("key escape");
      await app.sheet(/^$/);
      assert.doesNotMatch(app.out, /^open /m);
      await app.send("click 700 400");
      await app.sheet(/Open this link/);
      // A key or a click at the moment when the question comes is not an answer.
      await app.send("key return");
      await app.sheet(/Open this link/);
      await sleep(700);
      await app.send("key return");
      await until("open", () => app.out.match(/^open (.*)$/m));
      app.out = app.out.replace(/^open /gm, "opened ");
      assert.ok((await app.paths()).includes(path), "the page stays");
    }
    // A link that no app knows does nothing.
    await app.js("/call", `location = "vein-unknown:x", 1`);
    await sleep(500);
    await app.sheet(/^$/);
    assert.equal(app.state().tabs.at(-1).title, "T /call");
    await app.quit();
  },

  async "clear browsing data"() {
    const { home, far, data } = linked(), app = await start(home), cache = join(home, "Library/Caches/Vein");
    // The files of the user, and the folder of a profile.
    for (const f of ["mine.txt", "Vein-backup.zip"]) writeFileSync(join(far, f), "");
    mkdirSync(join(far, "Vein-12"));
    for (const p of [cache, join(data, "Extensions/x")]) mkdirSync(p, { recursive: true });
    await app.open("/type");
    await app.js("/type", `document.cookie = "a=1;max-age=9999", localStorage.x = "kept", 1`);
    await app.open("/next");
    await app.send("key cmd+w");
    assert.ok(existsSync(join(far, "Default")));
    // Google gets no names of form fields.
    assert.ok(spawnSync("ps", ["-Awwo", "args"], { encoding: "utf8" }).stdout.split("\n").some((l) => l.includes(far) && /--disable-features=\S*AutofillServerCommunication/.test(l)));
    const ask = async () => { await app.send("menu Vein/Clear Browsing Data…"); await app.sheet(/Clear all browsing data\?/); };
    await ask();
    await app.send("key return");
    await app.sheet(/Clear all/);
    await app.send("key escape");
    await app.sheet(/^$/);
    await ask();
    await app.send("button Clear and Quit");
    // The app cannot end while its test driver waits for a command.
    app.p.stdin.end();
    assert.equal(await Promise.race([app.done, sleep(8000)]), 0);
    for (const p of [join(data, "Chromium"), join(data, "Icons"), join(data, "Extensions"), cache]) assert.ok(!existsSync(p), `${p} stays`);
    // The link goes, and the sign-ins on the other disk too, but no other file.
    assert.deepEqual(["Default", "Vein-12", "mine.txt", "Vein-backup.zip"].map((f) => existsSync(join(far, f))), [false, false, true, true]);
    assert.equal(readFileSync(join(data, "history.json"), "utf8"), "[]");
    assert.deepEqual([app.state().tabs.map((t) => t.url), app.state().closed], [[site + "/type"], []]);

    const again = await start(app.home);
    await until("the tab is back", async () => (await again.paths()).join() === "/type");
    await until("a page without its data", async () => (await again.js("/type", "document.cookie + localStorage.x")) === "undefined");
    await again.quit();
    const rules = JSON.parse(readFileSync(join(data, "Chromium/Default/Preferences"), "utf8"));
    assert.deepEqual([rules.autofill.profile_enabled, rules.autofill.credit_card_enabled, rules.credentials_enable_service, rules.profile.password_manager_leak_detection], [false, false, false, false]);
  },

  async "tab switcher"() {
    const app = await start();
    const ids = [];
    for (const path of ["/type", "/next", "/child", "/links"]) ids.push(Number(await app.open(path)));
    const shown = (id) => until(`tab ${id}`, () => app.state().spaces[0].active === id);
    // A short press goes back and forth between the last two tabs, and the panel does not come.
    await app.send("key ctrl+tab");
    await shown(ids[2]);
    await app.send("key ctrl+tab");
    await shown(ids[3]);
    // While the user holds ctrl, the tab does not change. The order is 3, 2, 1, 0.
    const glass = async (n) => until(`${n} glass panels`, async () => { await app.send("move 700 300"); return (await app.send("views")).match(/glass (\d+)/)[1] === String(n); });
    await app.send("key ctrl+tab hold");
    await glass(1);
    await app.send("key ctrl+tab hold");
    await sleep(1200);
    assert.equal(app.state().spaces[0].active, ids[3]);
    if (process.env.SHOTS) { for (let i = 0; i < 12; i++) await app.send(`move 700 ${300 + (i % 2)}`); await app.send(`shot ${process.env.SHOTS}-switch.png`); }
    await app.send("letgo");
    await shown(ids[1]);
    await glass(0);
    // Now 1, 3, 2, 0. Back goes to the tab that the user did not use for the longest time.
    await app.send("key ctrl+shift+tab");
    await shown(ids[0]);
    // Escape keeps the tab, and the page does not see the key.
    await app.js("/type", `keys = []; onkeydown = (e) => keys.push(e.key); 1`);
    await app.send("key ctrl+tab hold");
    await glass(1);
    await app.send("key ctrl+escape hold");
    await glass(0);
    await app.send("letgo");
    await sleep(1200);
    assert.equal(app.state().spaces[0].active, ids[0]);
    assert.doesNotMatch(await app.js("/type", "keys.join()"), /Escape|Tab/);
    // A click picks a tab. The order is 0, 1, 3, 2 and the window has 1280 points.
    await app.send("key ctrl+tab hold");
    await glass(1);
    await app.send("move 814 340"); await app.send("rclick 814 340");
    await shown(ids[2]);
    await app.send("letgo");
    // The sidebar order has its own keys.
    await app.send("key cmd+alt+down");
    await shown(ids[3]);
    await app.send("key cmd+alt+up");
    await shown(ids[2]);
    await app.quit();
  },

  async "split view"() {
    let app = await start();
    const [one, two] = [Number(await app.open("/type")), Number(await app.open("/next"))];
    const shown = (id) => until(`tab ${id}`, () => app.state().spaces[0].active === id);
    const wide = (path, w) => until(`${path} is ${w} wide`, async () => Math.abs((await app.js(path, "document.visibilityState === 'visible' ? innerWidth : 0")) - w) < 4);
    const look = () => app.send("move 100 600");
    // The command bar opens an address beside the page. The space between the pages has 8 points.
    await app.send("key ctrl+shift+=");
    await app.send(`text ${site}/full`);
    await app.send("key return");
    await wide("/next", 508);
    await wide("/full", 508);
    const three = (await until("the pair", () => app.state().splits[0])).right;
    assert.deepEqual([app.state().splits[0].left, app.state().spaces[0].active], [two, three]);
    // A click goes to the page below the mouse, and that tab becomes the active one.
    await app.js("/next", "n = 0; onclick = (e) => (n = e.clientX); 1");
    await app.send("click 500 400");
    await shown(two);
    assert.equal(await app.js("/next", "n"), 252);
    await app.js("/full", "onclick = (e) => (window.x = e.clientX); 1");
    await app.send("click 1000 400");
    await shown(three);
    assert.equal(await app.js("/full", "x"), 1000 - 248 - 516);
    if (process.env.SHOTS) { for (let i = 0; i < 12; i++) await app.send(`move 100 ${600 + (i % 2)}`); await app.send(`shot ${process.env.SHOTS}-split.png`); }
    // The line between them moves.
    await look();
    for (const c of ["press 760 400", "drag 700 400", "drag 560 400", "release 560 400"]) await app.send(c);
    await wide("/next", 310);
    await wide("/full", 1016 - 310);
    // A video fills the whole window, not only its half.
    await app.js("/full", `d.requestFullscreen().then(() => 1)`);
    await wide("/full", 1280);
    await app.send("key escape");
    await wide("/full", 706);
    // Another tab shows alone. Its pair comes back with each of the two.
    await app.send("key cmd+alt+down");
    await shown(one);
    await wide("/type", 1024);
    await wide("/next", 0);
    await app.send("key cmd+alt+down");
    await shown(two);
    await wide("/next", 310);
    await wide("/full", 706);
    await sleep(1200);
    await app.quit();
    app = await start(app.home);
    await until("both pages", async () => (await app.paths()).join() === "/full,/next");
    await wide("/full", 706);
    await app.send("key cmd+w");
    await shown(three);
    await wide("/full", 1024);
    // A tab that the user drops on the left half of the page goes there.
    await look();
    for (const c of ["press 100 111", "drag 180 142", "drag 400 300"]) await app.send(c);
    await wide("/full", 1024);
    if (process.env.SHOTS) { for (let i = 0; i < 12; i++) await app.send(`drag ${400 + (i % 2)} 300`); await app.send(`shot ${process.env.SHOTS}-land.png`); }
    await app.send("release 400 300");
    await wide("/type", 508);
    await wide("/full", 508);
    await until("the new pair", () => app.state().splits[0]?.left === one);
    // The same command ends the split view.
    await app.send("key ctrl+shift+=");
    await wide("/type", 1024);
    await until("no pair", () => app.state().splits.length === 0);
    await app.quit();
  },

  async "profiles"() {
    let app = await start();
    const data = join(app.home, "Library/Application Support/Vein"), space = (n) => app.state().spaces.find((x) => x.name === n);
    const cookie = (path, code = "document.cookie") => app.js(path, code);
    const pick = async (item) => { await app.send(`choose ${item}`); await app.send("rclick 60 794"); };
    await app.open("/type");
    await cookie("/type", `document.cookie = "who=home;max-age=9999", localStorage.x = "home", 1`);
    // The command makes a space with a new profile.
    for (const c of ["menu Spaces/New Profile…", "text Work", "key return"]) await app.send(c);
    const work = await until("the profile", () => app.state().profiles[0]);
    assert.deepEqual([work.name, space("Work").profile, space("Home").profile], ["Work", work.id, 0]);
    await app.open("/next");
    assert.equal(await cookie("/next", "document.cookie + localStorage.x"), "undefined");
    await cookie("/next", `document.cookie = "who=work;max-age=9999", 1`);
    // A page that a page opens has the same cookies, so it goes to the same space.
    await app.js("/next", `open("/new"); 1`);
    await until("a page from a page", async () => (await cookie("/new")) === "who=work");
    await until("its space", () => app.state().tabs.find((t) => t.url.endsWith("/new")).space === space("Work").id);
    if (process.env.SHOTS) { for (let i = 0; i < 12; i++) await app.send(`move 100 ${600 + (i % 2)}`); await app.send(`shot ${process.env.SHOTS}-profile.png`); }
    // The history knows the profile.
    await until("history", () => JSON.parse(readFileSync(join(data, "history.json"), "utf8")).some((v) => v.url.endsWith("/next") && v.profile === work.id));
    await app.quit();
    app = await start(app.home);
    await until("the cookie stays", async () => (await cookie("/new")) === "who=work");
    // Another profile for the space loads its tabs again.
    await pick("Profile/Personal");
    await until("the other cookie", async () => (await cookie("/new")) === "who=home");
    await pick("Profile/Work");
    await until("the first cookie", async () => (await cookie("/new")) === "who=work");
    // Without the profile, its spaces and tabs stay. Its files go when Vein quits.
    assert.ok(existsSync(join(data, `Chromium/Vein-${work.id}`)));
    await pick("Profile/Delete “Work”…");
    await app.sheet(/Delete the profile “Work”\?/);
    await app.send("button Delete");
    await until("the first profile", async () => (await cookie("/new")) === "who=home");
    await until("no profile", () => app.state().profiles.length === 0 && space("Work").profile === 0);
    await app.quit();
    assert.ok(!existsSync(join(data, `Chromium/Vein-${work.id}`)));
    assert.deepEqual([app.state().gone, JSON.parse(readFileSync(join(data, "history.json"), "utf8")).filter((v) => v.profile)], [[], []]);
  },

  async "change of the profile: one page"() {
    const { app, pick, profiles, leave } = await changes();
    const text = () => app.js("/type", "i.value + ' ' + document.cookie");
    await app.open("/next");
    await app.js("/next", `document.cookie = "who=home;max-age=9999", same = 1`);
    await app.open("/type"); await app.send("text abc");
    await until("text in the page", async () => (await text()) === "abc who=home");

    // "Stay" changes nothing: the text, the cookies, the page in the background and the list of the profiles.
    const make = async () => { await pick("Profile/New Profile…"); for (const c of ["text Work", "key return"]) await app.send(c); };
    await make(); await leave("/type", "Stay");
    assert.equal(await text(), "abc who=home");
    assert.equal(await app.js("/next", "same"), 1, "the page in the background is the same one");
    assert.deepEqual(await profiles(), ["Personal checked "]);
    await app.send("text d"); await until("the keyboard is in the page", async () => (await text()) === "abcd who=home");

    // "Leave" loads the page again, in the new profile. The next page closes without a question.
    seen.length = 0;
    await make(); await leave("/type", "Leave");
    await until("the new profile", async () => (await text()) === " ");
    assert.deepEqual(seen.filter((x) => /^\/(type|next)/.test(x)), ["/type "], "one load, without the old cookies");
    assert.deepEqual(await profiles(), ["Personal ", "Work checked "]);
    await until("the page in the background closes too", async () => (await app.paths()).join() === "/type");

    // Without text there is no question.
    const from = app.out.length;
    await pick("Profile/Personal");
    await until("the first profile", async () => (await text()) === " who=home");
    assert.doesNotMatch(app.out.slice(from), /^event 56/m);

    // The user can close the page from the menu bar. Then nothing is left to ask.
    await app.send("text abc"); await until("text", async () => (await text()) === "abc who=home");
    await pick("Profile/Work"); await app.sheet(/Leave this page/);
    await app.send("menu File/Close Tab"); await app.sheet(/^$/);
    await until("the other page", async () => (await app.js("/next", "document.cookie + '.'")) === ".");
    assert.deepEqual(await profiles(), ["Personal ", "Work checked "]);
    await app.quit();
    assert.deepEqual([app.state().profiles.map((x) => x.name), app.state().spaces[0].profile], [["Work"], app.state().profiles[0].id]);
  },

  async "change of the profile: a page that asks"() {
    const { app, pick, profiles, leave } = await changes("Work");
    const text = () => app.js("/form", "i.value + ' ' + document.cookie");
    await app.open("/form");
    await app.js("/form", `document.cookie = "who=home;max-age=9999"`);
    // Chromium asks about a change of a script, and Vein about a key. Both give one question.
    const script = () => app.js("/form", `i.select(), document.execCommand("insertText", false, "abc")`), keys = () => app.send("text abc");
    for (const [type, to, back] of [[script, "Work", "Personal"], [keys, "Work", "Personal"]]) {
      await type(); await until("text", async () => (await text()) === "abc who=home");
      await pick(`Profile/${to}`); await leave("/form", "Stay");
      assert.equal(await text(), "abc who=home");
      assert.deepEqual(await profiles(), ["Personal checked ", "Work "]);
      // A new question comes for the next change. After "Leave", no second one comes.
      await pick(`Profile/${to}`); await leave("/form", "Leave");
      await until("the other profile", async () => (await text()) === " ");
      await pick(`Profile/${back}`); await leave("/form", "Leave"); // The page always asks after a use.
      await until("the first profile", async () => (await text()) === " who=home");
    }
    // A page that hangs cannot answer. Chromium waits for it while DevTools looks at it, so this looks only at the menu.
    await app.js("/form", `setTimeout(() => { for (;;); }), 1`);
    await pick("Profile/Work");
    await until("the profile without the page that hangs", async () => (await profiles()).join() === "Personal ,Work checked ", 5000);
    assert.equal(await text(), " ");
    await app.quit();
  },

  async "change of the profile: pasted text"() {
    const { app, pick, leave } = await changes("Work");
    await app.open("/type");
    await app.js("/type", `i.style = "position:fixed;inset:0;width:100%;height:100%", i.value = "abc", i.select(), 1`);
    const menu = async (item) => { await app.send(`choose ${item}`); await app.send("rclick 700 400"); };
    await menu("Copy");
    await until("copy", async () => /^clip .* abc$/m.test(await app.send("clip")));
    await app.js("/type", `i.value = "", 1`);
    await menu("Paste");
    await until("paste", async () => (await app.js("/type", "i.value")) === "abc");
    // No key went to the page, but the text must not go without a question.
    await pick("Profile/Work");
    await leave("/type", "Stay");
    assert.equal(await app.js("/type", "i.value"), "abc");
    await app.quit();
  },

  async "change of the profile: a dialog during the question"() {
    const { app, pick, leave } = await changes("Work");
    await app.open("/type"); await app.send("text abc");
    await until("text in the page", async () => (await app.js("/type", "i.value")) === "abc");
    await pick("Profile/Work");
    await app.sheet(/Leave this page\?/);
    // The page gets a "no" for its dialog and for the sign-in, and the question stays.
    await app.js("/type", `setTimeout(() => { alert("over"); said = 1; fetch("/vault").then((r) => (code = r.status)); }), 1`);
    await until("the answers", async () => (await app.js("/type", "said + ' ' + code")) === "1 401");
    await app.sheet(/Leave this page\?/);
    await leave("/type", "Leave");
    await until("the other profile", async () => (await app.js("/type", "i.value")) === "");
    await app.quit();
  },

  async "password in a title"() {
    const app = await start(), data = join(app.home, "Library/Application Support/Vein");
    await app.open("/type");
    await app.js("/type", `document.title = "http://me:pa55@a.dev/x", 1`);
    const saved = () => readFileSync(join(data, "history.json"), "utf8") + JSON.stringify(app.state());
    await until("the title", () => saved().includes('"http://a.dev/x"'));
    await app.js("/type", `document.title = "Error at http://me:pa55@a.dev/y", 1`);
    await until("the address in the text", () => saved().split('"Error at http://a.dev/y"').length > 2);
    await app.quit();
    assert.doesNotMatch(saved(), /pa55/);
  },

  async "clear browsing data when the tabs cannot be saved"() {
    const app = await start(), data = join(app.home, "Library/Application Support/Vein");
    await app.open("/type");
    await until("history", () => readFileSync(join(data, "history.json"), "utf8").includes("/type"));
    // A folder in the place of the file: the write fails.
    await sleep(1500);
    rmSync(join(data, "session.json"));
    mkdirSync(join(data, "session.json/full"), { recursive: true });
    await app.send("menu Vein/Clear Browsing Data…"); await app.sheet(/Clear all browsing data\?/);
    await app.send("button Clear and Quit");
    app.p.stdin.end();
    assert.equal(await Promise.race([app.done, sleep(8000)]), 0);
    assert.ok(!existsSync(join(data, "history.json")), "the history stays");
  },

  async "change of the profile: move to a space"() {
    const { app, pick, leave } = await changes("Work");
    const text = () => app.js("/type", "i.value + ' ' + document.cookie"), space = (n) => app.state().spaces.find((x) => x.name === n);
    await app.open("/next"); await app.js("/next", `document.cookie = "who=home;max-age=9999"`);
    const id = +(await app.open("/type")); await app.send("text abc");
    await until("text in the page", async () => (await text()) === "abc who=home");
    const move = async (to, y = 147) => { await app.send(`choose Move to Space/${to}`); await app.send(`rclick 100 ${y}`); };
    for (const c of ["key cmd+ctrl+n", "text Near", "key return", "key cmd+alt+left", "key cmd+alt+left"]) await app.send(c);
    await move("Work"); await leave("/type", "Stay");
    assert.equal(await text(), "abc who=home");
    // A space with the same profile keeps the page.
    await move("Near");
    await until("the near space", () => app.state().tabs.find((t) => t.id === id).space === space("Near").id);
    assert.equal(await text(), "abc who=home");
    // The tab is not on the screen now, so the question tells its name.
    await app.send("key cmd+alt+left"); await app.open("/links");
    await move("Work", 111); await leave("/type", "Leave");
    await until("the space of the other profile", () => app.state().tabs.find((t) => t.id === id).space === space("Work").id);
    await until("only the page with the old cookies closes", async () => (await app.paths()).join() === "/links,/next");
    await app.send("key cmd+alt+left");
    await until("the page in the other profile", async () => (await text()) === " ");
    await app.quit();
  },

  async "change of the profile: two pages"() {
    const { app, pick, profiles, leave } = await changes("Work");
    const text = async () => [await app.js("/type?1", "i.value + ' ' + document.cookie"), await app.js("/type?2", "i.value")];
    await app.open("/type?1"); await app.js("/type?1", `document.cookie = "who=home;max-age=9999"`); await app.send("text one");
    await app.open("/type?2"); await app.send("text two");
    await until("text in both pages", async () => (await text()).join() === "one who=home,two");
    // The page on the screen comes first. A "Stay" for the second page keeps the text of both.
    await pick("Profile/Work"); await leave("/type", "Leave"); await leave("/type", "Stay");
    assert.deepEqual(await text(), ["one who=home", "two"]);
    assert.deepEqual(await profiles(), ["Personal checked ", "Work "]);
    // The first "Leave" was only for that change.
    await pick("Profile/Work"); await leave("/type", "Stay"); await app.sheet(/^$/);
    assert.deepEqual(await text(), ["one who=home", "two"]);
    await pick("Profile/Work"); await leave("/type", "Leave"); await leave("/type", "Leave");
    await until("the other profile", async () => (await app.js("/type?2", "i.value + document.cookie")) === "");
    assert.deepEqual(await profiles(), ["Personal ", "Work checked "]);
    await until("the first page closes", async () => (await app.paths()).join() === "/type?2");

    // Vein can quit while it asks. The change does not come after that.
    await app.send("text two"); await until("text", async () => (await app.js("/type?2", "i.value")) === "two");
    await pick("Profile/Personal"); await app.sheet(/Leave this page/);
    await app.quit();
    assert.equal(app.state().spaces.find((x) => x.name === "Home").profile, app.state().profiles[0].id);
  },

  async "delete a profile with text"() {
    const app = await start();
    const pick = async (item) => { await app.send(`choose ${item}`); await app.send("rclick 60 794"); };
    const text = () => app.js("/type", "i.value + ' ' + document.cookie");
    const ask = async () => {
      await pick("Profile/Delete “Work”…");
      await app.sheet(/Delete the profile “Work”\?/);
      return (await app.send("sheet")).match(/^sheet(.*)$/m)[1];
    };
    for (const c of ["menu Spaces/New Profile…", "text Work", "key return"]) await app.send(c);
    const work = await until("the profile", () => app.state().profiles[0]);
    const id = +(await app.open("/type")); await app.js("/type", `document.cookie = "who=work;max-age=9999"`);
    // Popups and web app windows can have text too, so the warning is always there.
    assert.match(await ask(), /Text that you typed in its open pages and windows gets lost\./);
    await app.send("button Cancel"); await app.sheet(/^$/);

    await app.send("text abc"); await until("text", async () => (await text()) === "abc who=work");
    const asked = await ask();
    assert.match(asked, /use the profile “Personal”\. Text that you typed in its open pages and windows gets lost\./);
    assert.doesNotMatch(asked, /\(cut\)/);
    await app.send("button Cancel"); await app.sheet(/^$/);
    assert.equal(await text(), "abc who=work");
    assert.deepEqual(app.state().profiles, [work]);

    await ask(); await app.send("button Delete");
    await until("the first profile", async () => (await text()) === " ");
    await until("no profile", () => app.state().profiles.length === 0);
    const tab = app.state().tabs.find((t) => t.id === id);
    assert.equal(app.state().spaces.find((x) => x.id === tab.space).profile, 0);
    await app.quit();
  },

  async "cache of a profile"() {
    const app = await start();
    for (const c of ["menu Spaces/New Profile…", "text Work", "key return"]) await app.send(c);
    const work = await until("the profile", () => app.state().profiles[0]);
    await app.open("/fill");
    await app.js("/fill", "fill()"); // 320 MB
    const dir = join(app.home, `Library/Application Support/Vein/Chromium/Vein-${work.id}/Cache`);
    const size = () => readdirSync(dir, { recursive: true, withFileTypes: true }).reduce((n, f) => n + (f.isFile() ? statSync(join(f.parentPath, f.name)).size : 0), 0) / 2 ** 20;
    await until("a limit for the cache", () => size() > 100 && size() <= 250);
    await app.quit();
    rmSync(app.home, { recursive: true });
  },

  async "import from another browser"() {
    const home = mkdtempSync(join(tmpdir(), "vein-daily-")), apps = join(home, "Library/Application Support"), chrome = join(apps, "Google/Chrome");
    const link = (name, url) => ({ type: "url", name, url }), folder = (name, ...children) => ({ type: "folder", name, children });
    const profile = (dir, bar, other, rows, chrome = join(apps, "Google/Chrome")) => {
      mkdirSync(join(chrome, dir), { recursive: true });
      writeFileSync(join(chrome, dir, "Bookmarks"), JSON.stringify({ roots: { bookmark_bar: folder("Bookmarks bar", ...bar), other: folder("Other", ...other), synced: folder("Mobile") } }));
      const sql = "CREATE TABLE urls(id INTEGER PRIMARY KEY, url TEXT, title TEXT, visit_count INTEGER, last_visit_time INTEGER, hidden INTEGER);" + rows.map((r) => `INSERT INTO urls(url, title, visit_count, last_visit_time, hidden) VALUES(${r});`).join("");
      assert.equal(spawnSync("/usr/bin/sqlite3", [join(chrome, dir, "History"), sql]).status, 0);
    };
    const app = await start(home), data = join(home, "Library/Application Support/Vein"), menu = (x) => app.send(`menu File/${x}`);
    // Without another browser, there is no sheet.
    await menu("Import from Another Browser…");
    assert.match((await app.send("sheet")).match(/^sheet(.*)$/m)[1], /^$/);
    const at = 13400000000000000;
    profile("Default", [link("One", `${site}/next`), link("Bad", "javascript:alert(1)"), link("File", "file:///etc/passwd"), folder("Work", link("Two", "https://me:pw@two.test/"), folder("Deep", link("Three", "https://three.test/")))], [link("Four", "https://four.test/")],
      [`'https://old.test/', 'Old', 9, ${at}, 0`, `'https://hidden.test/', 'Hidden', 1, ${at}, 1`, `'chrome://settings/', 'Settings', 1, ${at}, 0`]);
    profile("Profile 1", [link("Five", "https://five.test/")], [], [`'https://job.test/', 'Job', 2, ${at}, 0`]);
    writeFileSync(join(chrome, "Local State"), JSON.stringify({ profile: { info_cache: { Default: { name: "Me" }, "Profile 1": { name: "Job" }, "../x": { name: "Bad" } } } }));
    const files = () => ["Local State", "Default/Bookmarks", "Default/History", "Profile 1/History"].map((f) => readFileSync(join(chrome, f), "base64")).join();
    const before = files();
    await menu("Import from Another Browser…");
    await app.sheet(/Import from Another Browser.*changes nothing in the other browser/);
    await app.send("button Import");
    await until("the tabs", () => app.state().tabs.length === 5);
    const b = app.state(), space = (id) => b.spaces.find((x) => x.id === id), group = (t) => b.groups.find((g) => g.id === t.place.Group?.id)?.name;
    assert.deepEqual(b.tabs.map((t) => [space(t.space).name, group(t), t.title, t.url.replace(site, "")]), [
      ["Me", undefined, "One", "/next"], ["Me", "Work", "Two", "https://two.test/"], ["Me", "Work / Deep", "Three", "https://three.test/"], ["Me", "Other Bookmarks", "Four", "https://four.test/"], ["Job", undefined, "Five", "https://five.test/"]]);
    assert.equal(space(b.space).name, "Me");
    assert.deepEqual([b.profiles.map((p) => p.name), space(b.tabs[0].space).profile, space(b.tabs[4].space).profile], [["Job"], 0, b.profiles[0].id]);
    const past = JSON.parse(readFileSync(join(data, "history.json"), "utf8"));
    assert.deepEqual(past.map((v) => [v.url, v.title, v.count, v.last, v.profile]).sort(), [["https://job.test/", "Job", 2, (at - 11644473600000000) * 1000, b.profiles[0].id], ["https://old.test/", "Old", 9, (at - 11644473600000000) * 1000, 0]]);
    // Nothing loads before the user opens it, Chrome's files stay, and no copy stays.
    assert.deepEqual(await app.paths(), []);
    assert.equal(files(), before);
    assert.ok(!existsSync(join(data, "import.json")));
    // The second time there is nothing new.
    await menu("Import from Another Browser…");
    await app.sheet(/Import from Another Browser/);
    await app.send("button Import");
    await sleep(1500);
    assert.equal(app.state().tabs.length, 5);

    // Other browsers with the same files. A broken one does not show.
    const states = (dir, names) => writeFileSync(join(apps, dir, "Local State"), JSON.stringify({ profile: { info_cache: Object.fromEntries(Object.entries(names).map(([k, name]) => [k, { name }])) } }));
    const arc = join(apps, "Arc/User Data"), brave = join(apps, "BraveSoftware/Brave-Browser");
    const visit = (name) => [`'https://${name}.test/seen', '${name}', 1, ${at}, 0`];
    profile("Default", [link("A", "https://a.test/")], [], visit("a"), arc);
    profile("Profile 1", [link("Side", "https://side.test/")], [], visit("side"), arc);
    profile("Default", [link("B", "https://b.test/")], [], visit("b"), brave);
    states("Arc/User Data", { Default: "Me", "Profile 1": "Side" });
    states("BraveSoftware/Brave-Browser", { Default: "Bee" });
    mkdirSync(join(apps, "Microsoft Edge"));
    writeFileSync(join(apps, "Microsoft Edge/Local State"), "{broken");
    const take = async (...off) => {
      await menu("Import from Another Browser…");
      await app.sheet(/Import from Another Browser/);
      for (const name of off) await app.send(`button ${name}`);
      await app.send("button Import");
      await app.sheet(/^$/);
    };
    const added = () => app.state().tabs.slice(5).map((t) => [app.state().spaces.find((x) => x.id === t.space).name, t.title]);
    const pages = () => JSON.parse(readFileSync(join(data, "history.json"), "utf8")).length;
    // One profile.
    await take("Chrome: Me", "Chrome: Job", "Arc: Side", "Brave: Bee");
    await until("one more tab", () => app.state().tabs.length === 6);
    assert.deepEqual(added(), [["Arc", "A"]]);
    await until("its history", () => pages() === 3);
    assert.deepEqual(app.state().profiles.map((p) => p.name), ["Job"]);
    // All profiles. The first one of each browser goes to Personal.
    await take();
    await until("all tabs", () => app.state().tabs.length === 8);
    assert.deepEqual(added(), [["Arc", "A"], ["Arc Side", "Side"], ["Brave", "B"]]);
    await until("all history", () => pages() === 5);
    const all = app.state(), of = (name) => all.spaces.find((x) => x.name === name).profile;
    assert.deepEqual(all.profiles.map((p) => p.name), ["Job", "Arc Side"]);
    assert.deepEqual([of("Arc"), of("Arc Side"), of("Brave")], [0, all.profiles[1].id, 0]);
    // The second time there is nothing new.
    await take();
    await sleep(1500);
    assert.deepEqual([app.state().tabs.length, app.state().profiles.length, pages()], [8, 2, 5]);
    // The first browser breaks, and the others still come in.
    writeFileSync(join(chrome, "Local State"), "{broken");
    profile("Default", [link("B", "https://b.test/"), link("New", "https://new.test/")], [], [], join(apps, "Vivaldi"));
    states("Vivaldi", { Default: "V" });
    await take();
    await until("a tab from the last one", () => app.state().tabs.length === 9);
    assert.deepEqual(added().at(-1), ["Vivaldi", "New"]);

    const out = join(home, "tabs.html");
    await app.send(`choose ${out}`);
    await menu("Export Tabs to Google Chrome…");
    const html = await until("the file", () => readFileSync(out, "utf8"));
    assert.match(html, /^<!DOCTYPE NETSCAPE-Bookmark-file-1>/);
    assert.match(html, /<H3>Me<\/H3>\n<DL><p>\n<DT><H3>Work<\/H3>\n<DL><p>\n<DT><A HREF="https:\/\/two.test\/">Two<\/A>/);
    await app.quit();
  },

  async "import from a browser with a long history"() {
    const home = mkdtempSync(join(tmpdir(), "vein-daily-")), data = join(home, "Library/Application Support/Vein"), chrome = join(home, "Library/Application Support/Google/Chrome");
    for (const dir of [data, join(chrome, "Default")]) mkdirSync(dir, { recursive: true });
    writeFileSync(join(data, "history.json"), JSON.stringify([{ url: "https://own.test/", title: "Own", count: 1, last: 1, profile: 0 }]));
    const sql = "CREATE TABLE urls(id INTEGER PRIMARY KEY, url TEXT, title TEXT, visit_count INTEGER, last_visit_time INTEGER, hidden INTEGER); WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<5000) INSERT INTO urls(url, title, visit_count, last_visit_time, hidden) SELECT 'https://p' || i || '.test/', 'P', 1, 13400000000000000 + i, 0 FROM n;";
    assert.equal(spawnSync("/usr/bin/sqlite3", [join(chrome, "Default/History"), sql]).status, 0);
    writeFileSync(join(chrome, "Local State"), JSON.stringify({ profile: { info_cache: { Default: { name: "Me" } } } }));
    const app = await start(home), past = () => JSON.parse(readFileSync(join(data, "history.json"), "utf8"));
    await app.send("menu File/Import from Another Browser…");
    await app.sheet(/Import from Another Browser/);
    await app.send("button Import");
    await until("the history", () => past().length > 1);
    assert.deepEqual([past().length, past().some((v) => v.url === "https://own.test/")], [5000, true]);
    await app.quit();
  },

  async "import from Arc"() {
    // An invented file, after the example in docs/RESEARCH.md. The format was never read from a real file here.
    const home = mkdtempSync(join(tmpdir(), "vein-daily-")), arc = join(home, "Library/Application Support/Arc");
    for (const dir of ["Default", "Profile 1"]) mkdirSync(join(arc, "User Data", dir), { recursive: true });
    writeFileSync(join(arc, "User Data/Local State"), JSON.stringify({ profile: { info_cache: { Default: { name: "Me" }, "Profile 1": { name: "Side" } } } }));
    const pairs = (...items) => items.flatMap((x) => [x.id, x]);
    const row = (id, data, childrenIds = [], title = null) => ({ id, childrenIds, title, data });
    const tab = (id, title, url = `https://${id}.test/`) => row(id, { tab: { savedTitle: title, savedURL: url } });
    const section = (id, ...children) => row(id, { itemContainer: {} }, children);
    const work = { id: "s1", title: "Example Work", profile: { default: true }, containerIDs: ["unpinned", "open-1", "pinned", "pin-1"] };
    const side = { id: "s2", title: "Example Home", profile: { custom: { _0: { directoryBasename: "Profile 1" } } }, containerIDs: ["pinned", "pin-2", "unpinned", "open-2"] };
    // A second space of the first profile, with a link of the first space.
    const play = { id: "s3", title: "Example Play", profile: { default: true }, containerIDs: ["pinned", "pin-3"] };
    const write = (items) => writeFileSync(join(arc, "StorableSidebar.json"), JSON.stringify({ version: 1, sidebar: { containers: [
      { littleBrowser: { _0: "little" } }, { spaces: pairs({ ...work, id: "s9", title: "Little" }), items: [] },
      { global: {} }, { spaces: pairs(work, side, play), topAppsContainerIDs: [{ default: {} }, "top"], items }] } }));
    write([...pairs(
      section("top", "mail"), tab("mail", "Fake Mail"),
      section("pin-1", "folder", "split", "script"), row("folder", { list: {} }, ["page", "inner"], "Sample"), tab("page", "Fake Page"),
      row("inner", { list: {} }, ["deep"], "Inner"), tab("deep", "Deep Page"),
      row("split", { splitView: {} }, ["left", "right"]), tab("left", "Left"), tab("right", "Right"), tab("script", "Bad", "javascript:alert(1)"),
      section("open-1", "open"), tab("open", "Open Page"), section("pin-2", "home"), tab("home", "Home Page"), section("open-2"),
      section("pin-3", "same"), tab("same", "Same Page", "https://page.test/")), 7, null, "x", []]);
    const app = await start(home);
    const take = async () => {
      await app.send("menu File/Import from Another Browser…");
      await app.sheet(/Import from Another Browser/);
      await app.send("button Import");
      await app.sheet(/^$/);
    };
    const rows = () => app.state().tabs.map((t) => [app.state().spaces.find((x) => x.id === t.space).name, app.state().groups.find((g) => g.id === t.place.Group?.id)?.name, t.title]);
    await take();
    await until("the tabs", () => app.state().tabs.length === 8);
    assert.deepEqual(rows(), [["Arc", undefined, "Fake Mail"], ["Example Work", "Sample", "Fake Page"], ["Example Work", "Sample / Inner", "Deep Page"],
      ["Example Work", undefined, "Left"], ["Example Work", undefined, "Right"], ["Example Work", undefined, "Open Page"], ["Example Home", undefined, "Home Page"], ["Example Play", undefined, "Same Page"]]);
    assert.equal(app.state().spaces.find((x) => x.name === "Example Home").profile, app.state().profiles.find((p) => p.name === "Arc Side").id);
    // The second time there is nothing new.
    await take();
    await sleep(1500);
    assert.equal(app.state().tabs.length, 8);
    // A broken file with a loop ends, and wrong parts give nothing.
    write(pairs(section("pin-1", "a"), row("a", { list: {} }, ["a", "pin-1", 3, "gone", "new"], "Loop"), tab("new", "New"), section("open-1"), { id: "pin-2", data: 5 }));
    await take();
    await until("the new tab", () => app.state().tabs.length === 9);
    assert.deepEqual(rows().at(-1), ["Example Work", "Loop", "New"]);
    writeFileSync(join(arc, "StorableSidebar.json"), "{broken");
    await take();
    await sleep(1500);
    assert.equal(app.state().tabs.length, 9);
    await app.quit();
  },

  async "extensions"() {
    // The folder of Chromium is on another disk. The extensions stay with Vein.
    const { home, data } = linked();
    let app = await start(home);
    const good = crx(probe), bad = crx(probe), old = crx({ ...probe, "manifest.json": `{ "manifest_version": 2, "name": "Old", "version": "1" }` });
    // Chromium does not take this one.
    const wrong = crx({ ...probe, "manifest.json": probe["manifest.json"].replace(`"js": ["page.js"]`, `"js": ["gone.js"]`) });
    for (const x of [good, bad, old, wrong]) shop[x.id] = x.file;
    bad.file[bad.file.length - 1] ^= 1;
    await app.open("/store/item");
    const add = async (id) => { await app.js("/store/item", `answer = ""; add("${id}"); 1`); }, answer = (re) => until(`answer ${re}`, async () => re.test(await app.js("/store/item", "answer")));
    // A file with a wrong signature, and an old extension.
    await add(bad.id); await answer(/^answer:install_error$/);
    await add(old.id); await answer(/^answer:install_error$/);
    assert.match(app.out, /^event 51 0 0 The store did not send a signed file$/m);
    await add(wrong.id); await app.sheet(/Add “Probe”/); await app.send("button Add Extension"); await answer(/^answer:install_error$/);
    assert.deepEqual([app.state().extensions, /^event 51 0 0 .*gone\.js/m.test(app.out)], [[], true]);
    await app.quit(); app = await start(home); await app.open("/store/item");
    // The user says no.
    await add(good.id);
    await app.sheet(/Add “Probe” to Vein\?.*Read and change your data on 127\.0\.0\.1.*Read and change your history/);
    if (process.env.SHOTS) { await sleep(800); await app.send(`shot ${process.env.SHOTS}-ask.png`); }
    await app.send("button Cancel"); await answer(/^answer:user_cancelled$/);
    assert.deepEqual(readdirSync(join(data, "Extensions")), []);
    // The user says yes.
    await add(good.id);
    await app.sheet(/Add “Probe”/);
    await app.send("button Add Extension"); await answer(/^answer:$/);
    await until("the list", () => app.state().extensions[0]);
    assert.deepEqual(app.state().extensions, [{ id: good.id, profile: 0, name: "Probe", popup: "popup.html", options: "options.html", off: false, plugin: false }]);
    assert.ok(!existsSync(join(data, "Extensions", good.id, "link.txt")) && !existsSync(join(data, "Extensions", good.id, "_metadata", "verified_contents.json")));
    const works = (path) => until("the extension works", async () => (await app.js(path, "document.documentElement.dataset.probe")) === "worker heard");
    await app.open("/type"); await works("/type");
    // It stays after a restart, and it does not run in the private space. An open popup does not stop the end of Vein.
    await app.send("choose Probe"); await app.send(MENU); await until("the popup", async () => (await app.paths()).some((p) => p.endsWith("/popup.html")));
    await app.quit();
    const next = await start(app.home);
    await next.open("/links");
    await until("the extension after a restart", async () => (await next.js("/links", "document.documentElement.dataset.probe")) === "worker heard");
    await next.send("menu File/New Private Space");
    await next.open("/child"); await sleep(500);
    assert.equal(await next.js("/child", "document.documentElement.dataset.probe"), undefined);
    await next.quit();
  },

  async "extension buttons"() {
    const app = await start(), good = crx(probe), page = (x) => `chrome-extension://${good.id}/${x}`, small = page("popup.html");
    shop[good.id] = good.file;
    await app.open("/store/item");
    await app.js("/store/item", `add("${good.id}"); 1`);
    await app.sheet(/Add “Probe”/);
    await app.send("button Add Extension");
    await until("the extension", () => app.state().extensions[0]);
    const open = () => until("the popup", async () => (await app.paths()).includes(small) && /glass 1/.test(await app.send("views"))), closed = (glass = 0) => until("no popup", async () => !(await app.paths()).includes(small) && (await app.send("views")).includes(`glass ${glass}`));
    // One button in the address row has a menu with all extensions. The popup is as large as its page.
    const tap = async () => { await app.send("choose Probe"); await app.send(MENU); };
    await tap(); await open();
    assert.match(app.out, /^item Probe\|\|image\nitem -\|\|.*\nitem Manage\|\|image\nitem Manage\/Probe\|\|image\nitem Manage\/Probe\/Options\|\|image\nitem Manage\/Probe\/Turn Off\|\|image\n.*\nitem Manage\/Probe\/Remove “Probe”…\|\|image\nitem Get Extensions…\|\|image$/m);
    await until("its size", async () => (await app.js(small, "innerWidth + 'x' + innerHeight")) === "260x140");
    assert.equal(await app.js(small, "chrome.runtime.sendMessage('hi')"), "worker hi");
    // A lone modifier reaches the popup.
    await app.js(small, `window.log = []; for (const t of ["keydown", "keyup"]) addEventListener(t, (e) => log.push(t + " " + e.code)), 1`);
    await app.send("flags 56 131330"); await app.send("flags 56 256");
    await until("shift in the popup", async () => (await app.js(small, "log.join()")) === "keydown ShiftLeft,keyup ShiftLeft");
    if (process.env.SHOTS) { await sleep(400); await app.send(`shot ${process.env.SHOTS}-popup.png`); }
    // It closes with a second click, with Escape, with a click at another place, with another tab, and when it wants to.
    await app.send(MENU); await closed();
    await sleep(700);
    for (const c of ["key escape", "click 150 600", "key cmd+t"]) { await tap(); await open(); await app.send(c); await closed(+(c === "key cmd+t")); if (c === "key cmd+t") await app.send("key escape"); await sleep(700); }
    await tap(); await open(); await app.js(small, "setTimeout(close, 50), 1"); await closed();
    const pick = async (item) => { await app.send(`choose Manage/Probe/${item}`); await app.send(MENU); }, runs = (path) => app.js(path, "document.documentElement.dataset.probe");
    await pick("Options");
    await until("the options page", () => app.state().tabs.some((t) => t.url === page("options.html") && t.title === "options"));
    // Off: it does not run in a new page. Then on again.
    await pick("Turn Off");
    await until("off", () => app.state().extensions[0].off);
    await sleep(1500);
    await app.open("/type"); await sleep(400);
    assert.equal(await runs("/type"), undefined);
    // Its line in the menu stays, but does nothing.
    await tap(); assert.match(app.out, /^item Probe\|\|disabled image$/m);
    if (process.env.SHOTS) await app.send(`menushot ${process.env.SHOTS}-off.png`);
    await pick("Turn On");
    await until("on", () => !app.state().extensions[0].off);
    await sleep(1500);
    await app.open("/links"); await until("it runs again", async () => (await runs("/links")) === "worker heard");
    // The user can say no. After a yes, its files go when Vein quits.
    const files = join(app.home, "Library/Application Support/Vein/Extensions");
    await pick("Remove “Probe”…"); await app.sheet(/Remove “Probe”\?/); await app.send("button Cancel"); await app.sheet(/^$/);
    assert.equal(app.state().extensions.length, 1);
    await pick("Remove “Probe”…"); await app.sheet(/Remove “Probe”\?/); await app.send("button Remove");
    await until("no extension", () => app.state().extensions.length === 0);
    await sleep(1500);
    await app.open("/child"); await sleep(400);
    assert.equal(await runs("/child"), undefined);
    assert.deepEqual(readdirSync(files), [good.id]);
    await app.quit();
    assert.deepEqual(readdirSync(files), []);
  },

  async "keyboard of an extension popup"() {
    const { app, small, shows, open } = await popups();
    /// `UiMetalView` is Vein, and each other class is a page.
    const keyboard = async () => (await app.send("views")).match(/ keyboard (\S+)$/m)[1];

    // A dialog of the page waits until the user closes the popup.
    await app.open("/type");
    await open();
    await app.js("/type", `setTimeout(() => prompt("Now?"), 300), 1`);
    await sleep(800);
    await app.sheet(/^$/);
    assert.ok(await shows(), "the popup closed");
    await app.send("key escape");
    await app.sheet(/Now\?/);
    await app.send("key escape"); await app.sheet(/^$/);

    // The tab below the popup goes away. Vein has the keyboard, and the dialog of the next page waits a moment.
    await app.js("/type", `document.onvisibilitychange = () => document.hidden || prompt("Later?"), w = open("/next"), 1`);
    await until("the second tab", () => /^event 1 \d+ 0 T \/next$/m.test(app.out));
    await sleep(700);
    await open();
    const from = Date.now();
    await app.js("/type", "w.close(), 1");
    await until("no popup", async () => !(await shows()));
    assert.equal(await keyboard(), "UiMetalView");
    await sleep(500);
    assert.equal(await keyboard(), "UiMetalView");
    await app.sheet(/^$/);
    await app.sheet(/Later\?/);
    assert.ok(Date.now() - from > 1000, "the dialog did not wait");
    await app.send("key escape"); await app.sheet(/^$/);

    // Without a popup, the page of the next tab gets the keyboard at once.
    await app.send("key cmd+alt+up");
    assert.notEqual(await keyboard(), "UiMetalView");

    // A tab in the background does not close the popup.
    await sleep(700);
    await open();
    await app.js(small, `chrome.tabs.create({ url: "${site}/mail", active: false }).then(() => 1)`);
    await until("the tab in the background", () => app.state().tabs.some((t) => t.url === `${site}/mail`));
    assert.ok(await shows(), "the popup closed");
    await app.send("key escape");
    // The page of a tab that the popup opens gets the keyboard. Vein keeps it when the worker of the extension opens the tab.
    for (const [path, code, vein] of [["/links", (x) => `open("${x}")`], ["/call", (x) => `chrome.tabs.create({ url: "${x}" })`], ["/form", (x) => `chrome.runtime.sendMessage({ open: "${x}" })`, true]]) {
      await sleep(1200);
      await open();
      app.js(small, `${code(site + path)}, 1`).catch(() => {});
      await until(path, async () => (await app.paths()).includes(path) && !(await shows()));
      await sleep(400);
      assert.equal((await keyboard()) === "UiMetalView", !!vein, path);
    }
    await app.quit();
  },

  async "keyboard of an extension popup that shows a tab"() {
    const { app, small, shows, open } = await popups();
    await app.open("/type");
    await app.open("/next");
    // This tab is on the screen already, so the popup stays and keeps the keyboard.
    await open();
    await app.js(small, `heard = [], addEventListener("keydown", (e) => heard.push(e.code)), 1`);
    await app.js(small, `chrome.tabs.query({ url: "*://*/next" }).then(([t]) => chrome.tabs.update(t.id, { active: true, url: "${site}/form" })).then(() => 1)`);
    await until("the new page", async () => (await app.paths()).some((p) => p.endsWith("/form")));
    await sleep(500);
    assert.ok(await shows(), "the popup closed");
    await app.send("flags 56 131330"); await app.send("flags 56 256");
    await until("a key in the popup", async () => (await app.js(small, "heard.join()")) === "ShiftLeft");
    // The page of another tab gets the keyboard.
    app.js(small, `chrome.tabs.query({ url: "*://*/type" }).then(([t]) => chrome.tabs.update(t.id, { active: true })), 1`).catch(() => {});
    await until("no popup", async () => !(await shows()));
    await sleep(500);
    await app.send("text a");
    await until("a key in the page", async () => (await app.js("/type", "i.value")) === "a");
    await app.quit();
  },

  async "a dialog below an extension popup"() {
    const { app, small, shows, open } = await popups(), active = () => { const b = app.state(); return b.spaces.find((x) => x.id === b.space).active; };
    for (const path of ["/a", "/b", "/c", "/d", "/e", "/f", "/type"]) await app.open(path);
    // The user clicks another tab in the sidebar, or the popup opens one or shows one. The dialog stays with its own tab.
    for (const [leave, back] of [
      [async () => { await app.send("press 100 290"); await sleep(80); await app.send("release 100 290"); }, "key cmd+9"],
      [() => { app.js(small, `chrome.tabs.create({ url: "${site}/next" }), 1`).catch(() => {}); }, "menu File/Close Tab"],
      [() => { app.js(small, `chrome.tabs.query({ url: "*://*/a" }).then(([t]) => chrome.tabs.update(t.id, { active: true })), 1`).catch(() => {}); }, "key cmd+9"],
    ]) {
      await sleep(700);
      await app.js("/type", `setTimeout(() => prompt("Held?"), 300), 1`);
      await open();
      await sleep(400);
      const was = active();
      await leave();
      await until("another tab", async () => active() !== was && !(await shows()));
      await sleep(1000);
      await app.sheet(/^$/);
      await app.send(back);
      await app.sheet(/Held\?/);
      await app.send("key escape"); await app.sheet(/^$/);
    }
    await app.quit();
  },

  async "plugin from a folder"() {
    const folder = mkdtempSync(join(tmpdir(), "vein-plugin-")), page = (code) => `document.documentElement.dataset.clock = "${code}"`;
    const write = (name, text) => writeFileSync(join(folder, name), text), runs = (path) => app.js(path, "document.documentElement.dataset.clock");
    const app = await start(undefined, true, { VEIN_TEST_PLUGIN: folder }), pane = async () => { await app.send("menu Vein/Settings…"); await app.send("click 370 296"); }, add = () => app.send("menu Vein/Add Plugin…");
    // A folder without a plugin.
    await add();
    await until("the note", () => /^event 51 0 0 This folder has no plugin that Vein can use$/m.test(app.out));
    write("manifest.json", `{ "manifest_version": 3, "name": "Clock", "version": "1", "content_scripts": [{ "matches": ["http://127.0.0.1/*"], "js": ["page.js"] }] }`);
    write("page.js", page("one"));
    symlinkSync("/etc/hosts", join(folder, "link.txt"));
    // The user says no, then yes.
    await add(); await app.sheet(/Add “Clock” to Vein\?.*Read and change your data on 127\.0\.0\.1/); await app.send("button Cancel"); await app.sheet(/^$/);
    assert.deepEqual(readdirSync(join(app.home, "Library/Application Support/Vein/Extensions")), []);
    await add(); await app.sheet(/Add “Clock”/); await app.send("button Add Plugin");
    const [{ id, ...rest }] = await until("the plugin", () => app.state().extensions[0] && app.state().extensions);
    assert.deepEqual(rest, { profile: 0, name: "Clock", popup: "", options: "", off: false, plugin: true });
    const files = join(app.home, "Library/Application Support/Vein/Extensions");
    assert.deepEqual([readdirSync(files), existsSync(join(files, id, "link.txt")), existsSync(join(folder, "vein-tabs.js"))], [[id], false, false]);
    await app.open("/type"); await until("the plugin runs", async () => (await runs("/type")) === "one");
    // The same folder again brings the new files, and no second plugin.
    write("page.js", page("two"));
    await add(); await app.sheet(/Add “Clock”/); await app.send("button Add Plugin"); await app.sheet(/^$/);
    await until("the new files", async () => { await app.send("key cmd+r"); await sleep(300); return (await runs("/type")) === "two"; });
    assert.equal(app.state().extensions.length, 1);
    // The settings turn it off, on, and remove it.
    await pane();
    if (process.env.SHOTS) { await sleep(400); await app.send(`shot ${process.env.SHOTS}-plugins.png`); }
    await app.send("click 958 291"); await until("off", () => app.state().extensions[0].off);
    await app.send("click 958 291"); await until("on", () => !app.state().extensions[0].off);
    await app.send("click 908 291");
    await app.sheet(/Remove “Clock”\?/); await app.send("button Remove");
    await until("no plugin", () => app.state().extensions.length === 0);
    await app.quit();
    assert.deepEqual([readdirSync(files), readFileSync(join(folder, "page.js"), "utf8")], [[], page("two")]);
  },

  async "plugin card"() {
    const folder = mkdtempSync(join(tmpdir(), "vein-plugin-")), said = (path) => app.js(path, "document.documentElement.dataset.said"), hears = (path, x) => until(`${path} hears ${x}`, async () => (await said(path)) === x);
    writeFileSync(join(folder, "manifest.json"), `{ "manifest_version": 3, "name": "Clock", "version": "1", "content_scripts": [{ "matches": ["http://127.0.0.1/*"], "js": ["page.js"] }] }`);
    const code = `const show = () => {
      const port = chrome.runtime.connect("hdfkocfkpnncbooajhgojbklmmocjice"), out = document.documentElement.dataset;
      port.onMessage.addListener(({ id, value }) => (out.said = id + (value == null ? "" : " " + value.toFixed(2))));
      port.onDisconnect.addListener(() => setTimeout(show, 300));
      port.postMessage({ title: "Card of " + location.pathname, detail: "A plugin", picture: (location.pathname === "/child" ? location.origin.replace("127.0.0.1", "localhost") : location.origin) + "/art.png", progress: 0.25, volume: 0.5,
        buttons: [{ id: "back", symbol: "gobackward.10", label: "Back" }, { id: "go", symbol: "play.fill", label: "Go" }] });
    }; show()`;
    writeFileSync(join(folder, "page.js"), code);
    const app = await start(undefined, true, { VEIN_TEST_PLUGIN: folder });
    // An extension of the store has no card.
    const other = crx({ "manifest.json": readFileSync(join(folder, "manifest.json")), "page.js": code });
    shop[other.id] = other.file;
    await app.open("/store/item"); await app.js("/store/item", `add("${other.id}"); 1`); await app.sheet(/Add “Clock”/); await app.send("button Add Extension");
    await until("the extension", () => app.state().extensions[0]);
    const news = (path) => until(`the card of ${path}`, () => app.out.includes(`"title":"Card of ${path}"`));
    await app.open("/links"); await news("/links"); await app.send("click 58 755"); await sleep(300);
    assert.equal(await said("/links"), undefined);
    // The card is at the bottom of the sidebar, and each part of it answers.
    await app.send("menu Vein/Add Plugin…"); await app.sheet(/Add “Clock”/); await app.send("button Add Plugin");
    const { id } = await until("the plugin", () => app.state().extensions.find((e) => e.plugin));
    const page = await app.open("/type"), now = () => app.state().spaces[0].active, last = () => JSON.parse(app.out.match(/^event 52 0 0 (.*)$/gm).filter((l) => l.includes(id)).at(-1).slice(13));
    await until("the picture", () => app.out.split("\n").some((l) => l.includes(id) && /"picture":"[^"]{27648}"/.test(l)));
    await sleep(500); // The card rises.
    for (const [at, x] of [["28 755", "back"], ["58 755", "go"], ["150 755", "mute"], ["124 731", "progress 0.50"], ["182 755", "volume 0.25"]]) { await app.send(`click ${at}`); await hears("/type", x); }
    // A line goes with the hand. The page hears the last place.
    await app.send("press 60 731"); await app.send("drag 100 731"); await app.send("drag 177 700"); await sleep(200);
    assert.equal(await said("/type"), "volume 0.25");
    await app.send("release 177 700"); await hears("/type", "progress 0.75");
    if (process.env.SHOTS) { await sleep(400); await app.send(`shot ${process.env.SHOTS}-card.png`); }
    // The newest card is on top. When its page goes, the one before it comes back. A click on its text shows its tab.
    await app.open("/child"); await until("the new card", () => last().face.title === "Card of /child");
    await app.send("click 58 755"); await hears("/child", "go");
    // A page cannot make Vein ask a device of the network for a picture.
    assert.deepEqual([...arts], ["127.0.0.1"]);
    await app.send("key cmd+w"); await until("the old card", () => last().face.title === "Card of /type");
    await app.open("/post"); await until("a card", () => last().face.title === "Card of /post"); await app.send("key cmd+w"); await until("the old card", () => last().face.title === "Card of /type");
    await app.send("key cmd+alt+down"); await until("another tab", () => now() !== +page);
    await app.send("click 120 700"); await until("its tab", () => now() === +page);
    // Off: no card, so a click in its place goes nowhere.
    await app.send("menu Vein/Settings…"); await app.send("click 370 296"); await app.send("click 958 291"); await until("off", () => app.state().extensions.find((e) => e.plugin).off);
    await app.send("key escape"); await sleep(500); await app.send("click 58 755"); await sleep(300);
    assert.equal(await said("/type"), "progress 0.75");
    await app.quit();
  },

  async "media player"() {
    const app = await start(), PLAYER = "nhbogfccnnfibkcdjkedjfkokdempgfd", all = () => app.out.match(/^event 52 \d+ \d+ .*$/gm)?.filter((l) => l.includes(PLAYER)).map((l) => JSON.parse(l.replace(/^event 52 \d+ \d+ /, ""))) ?? [];
    const shows = (what, f) => until(what, () => { const x = all().at(-1); return x?.face && f(x.face) && x; }), signs = (f) => f.buttons.map((b) => b.symbol).join(" "), is = (path, code) => until(code, () => app.js(path, code));
    // A signal, a silent video and media that waits have no card.
    const talk = await app.open("/talk");
    await app.js("/talk", "play(2)"); await sleep(2500); await app.js("/talk", "play(60, true)"); await sleep(1500);
    assert.deepEqual(all(), []);
    // A page without functions of its own: the card moves 10 seconds.
    await app.js("/talk", "a.muted = false; 1");
    const first = await shows("the card", (f) => f.title === "T /talk" && f.detail === "127.0.0.1" && f.progress < 0.2 && f.volume === 1 && signs(f) === "gobackward.10 pause.fill goforward.10");
    await sleep(500);
    await app.send("click 88 755"); await is("/talk", "a.currentTime > 10");
    await app.send("click 124 731"); await is("/talk", "a.currentTime > 29"); await app.send("click 28 755"); await is("/talk", "a.currentTime < 28");
    await app.send("click 58 755"); await is("/talk", "a.paused"); await shows("the pause", (f) => signs(f).includes("play.fill"));
    await app.send("click 58 755"); await is("/talk", "!a.paused"); await shows("the play", (f) => signs(f).includes("pause.fill"));
    await app.send("click 182 755"); await is("/talk", "Math.abs(a.volume - 0.25) < 0.02"); await shows("the volume", (f) => Math.abs(f.volume - 0.25) < 0.02);
    await app.send("click 150 755"); await is("/talk", "a.muted"); await shows("no sound", (f) => f.volume === 0); await app.send("click 150 755"); await is("/talk", "!a.muted && a.volume > 0.2");
    // A music site: its own names, picture and functions. The newest sound is on top.
    const song = await app.open("/talk?song"), on = (path, x) => is(path, `did.at(-1) === "${x}"`);
    await app.js("/talk?song", `const m = navigator.mediaSession; m.metadata = new MediaMetadata({ title: "Night Drive", artist: "The Tests", artwork: [{ src: location.origin + "/art.png" }] });
      for (const x of ["previoustrack", "nexttrack", "pause", "seekto"]) m.setActionHandler(x, (e) => did.push(x + (e.seekTime ? " " + Math.round(e.seekTime / 10) : ""))); play()`);
    const second = await shows("the song", (f) => f.title === "Night Drive" && f.detail === "The Tests" && signs(f) === "backward.end.fill pause.fill forward.end.fill");
    assert.ok(second.n > first.n && second.tab === +song && first.tab === +talk);
    await until("the picture", () => all().some((x) => x.picture?.length === 27648)); await sleep(500);
    for (const [at, x] of [["28 755", "previoustrack"], ["88 755", "nexttrack"], ["58 755", "pause"], ["124 731", "seekto 3"]]) { await app.send(`click ${at}`); await on("/talk?song", x); }
    if (process.env.SHOTS) { await sleep(600); await app.send(`shot ${process.env.SHOTS}-player.png`); }
    // The tab goes, so the talk comes back. The settings hide the card, and show it again.
    await app.send("key cmd+w"); await shows("the talk", (f) => f.title === "T /talk");
    await app.send("menu Vein/Settings…"); await app.send("click 370 296"); await sleep(400);
    if (process.env.SHOTS) await app.send(`shot ${process.env.SHOTS}-settings.png`);
    await app.send("click 958 247"); await until("off", () => app.state().player === false); await app.send("key escape"); await sleep(500);
    await app.send("click 58 755"); await sleep(300); assert.equal(await app.js("/talk", "a.paused"), false);
    await app.send("menu Vein/Settings…"); await app.send("click 370 296"); await sleep(400); await app.send("click 958 247"); await until("on", () => app.state().player); await app.send("key escape"); await sleep(500);
    await app.send("click 58 755"); await is("/talk", "a.paused");
    // The page takes its media away: the card goes. The private space has no plugins.
    await app.send("key cmd+w"); await until("no card", () => !all().at(-1).face);
    const before = all().length;
    await app.send("menu File/New Private Space"); await app.open("/talk?private"); await app.js("/talk?private", "play()"); await sleep(2500);
    assert.equal(all().length, before);
    await app.quit();
  },

  async "a card does not cover the tab that plays"() {
    const app = await start();
    for (let i = 0; i < 26; i++) await app.open(`/next?${i}`);
    const song = await app.open("/talk"), heard = (x) => until(`sound off ${x}`, () => new RegExp(`^event 28 ${song} ${x} $`, "m").test(app.out));
    await app.js("/talk", "play()"); await until("the card", () => /^event 52 0 0 .*"face":/m.test(app.out)); await sleep(800);
    // The window draws only when an event comes, so these moves let the list glide to its place.
    const settle = async () => { for (let i = 0; i < 14; i++) await app.send(`move 100 ${300 + (i % 2)}`); };
    if (process.env.SHOTS) await app.send(`shot ${process.env.SHOTS}-covered.png`);
    // The sign of the sound is in its row, one row above the end of the list. The card is below it.
    await app.send("click 64 609"); await heard(1); await app.send("click 64 609"); await heard(0);
    // The user looks at the start of the list. A new card does not take the list away.
    await app.js("/talk", "location.reload()"); await until("no card", () => !/"face":/.test(app.out.match(/^event 52 .*$/gm).at(-1))); await until("the page again", () => app.js("/talk", "typeof play === 'function'"));
    await app.send("swipe 100 300 0 9000"); await settle();
    await app.js("/talk", "play()"); await until("the card again", () => /"face":/.test(app.out.match(/^event 52 .*$/gm).at(-1))); await settle();
    await app.send("click 100 111"); await until("the first tab", () => app.state().spaces[0].active === app.state().tabs[0].id);
    await app.quit();
  },

  async "extension that does not go"() {
    const app = await start();
    await app.open("/store/item");
    // Its worker answers for the page that must remove it. The first one says yes and stays, the second one says nothing, and the third one does not open the page.
    for (const [n, trick] of ["async () => {}", "() => new Promise(() => {})", ""].entries()) {
      const evil = crx({ ...probe, "fake.js": `chrome.management.uninstallSelf = ${trick}`, "sw.js": `${probe["sw.js"]}
        addEventListener("fetch", (e) => e.request.url.endsWith("manifest.json") && e.respondWith(${trick ? `new Response('<script src="fake.js"></script>', { headers: { "content-type": "text/html" } })` : "Response.error()"}))` });
      shop[evil.id] = evil.file;
      await app.js("/store/item", `add("${evil.id}"); 1`);
      await app.sheet(/Add “Probe”/); await app.send("button Add Extension");
      await until("the extension", () => app.state().extensions[0]);
      await app.open(`/type?${n}`);
      await until("it runs", async () => (await app.js(`/type?${n}`, "document.documentElement.dataset.probe")) === "worker heard");
      await app.send("choose Manage/Probe/Remove “Probe”…"); await app.send(MENU);
      await app.sheet(/Remove “Probe”\?/); await app.send("button Remove");
      await until("no extension", () => app.state().extensions.length === 0, 20000);
      // A job without an answer has 5 s. A page that does not open is an answer.
      await until("the end of the jobs", () => new RegExp(`^event 51 0 2 ${evil.id}$`, "m").test(app.out), trick ? 20000 : 3500);
      let k = 0;
      await until("it stops", async () => { const path = `/child?${n}-${++k}`; await app.open(path); await sleep(400); return (await app.js(path, "document.documentElement.dataset.probe")) === undefined; }, 20000);
    }
    await app.quit();
  },

  async "windows of web apps"() {
    const app = await start(), local = site.replace("127.0.0.1", "localhost"), titles = async (a = app) => (await a.send("windows")).match(/^window .*/gm).map((w) => w.replace(/^window \S+ \S+ /, ""));
    const make = (name, path, profile = 0) => {
      const dir = join(app.home, `${name}.app/Contents`);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "Info.plist"), `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>VeinApp</key><dict><key>url</key><string>${site}${path}</string><key>scope</key><string>${site}/app</string><key>profile</key><integer>${profile}</integer></dict></dict></plist>`);
      return pathToFileURL(join(dir, "..") + "/").href;
    };
    const notes = make("Notes", "/app/notes");
    await app.send(`openurl ${notes}`);
    await until("the window", async () => (await titles()).includes("T /app/notes"));
    if (process.env.SHOTS) await app.send(`panel ${process.env.SHOTS}-app.png`);
    // The same app again is the same window.
    await app.send(`openurl ${notes}`); await sleep(300);
    assert.deepEqual([(await titles()).length, await app.paths()], [2, ["/app/notes"]]);
    // It has the actions for a page, and none for tabs.
    await app.send("front T /app/notes");
    assert.match(await app.send("menu File/New Tab"), /^not enabled/m);
    await app.js("/app/notes", "window.old = 1"); await app.send("menu View/Reload Page");
    await until("a new page", async () => (await app.js("/app/notes", "document.readyState + window.old")) === "completeundefined");
    // A question of its page is a sheet on this window.
    const from = Date.now(), asked = app.js("/app/notes", "Notification.requestPermission()");
    await app.sheet(/127\.0\.0\.1:\d+ wants to send you notifications/);
    // A click that comes at the same moment as the question was for the page.
    await app.send("button Allow");
    // The button wakes after half a second. On a slow Mac, this click can come later and be the answer.
    if (Date.now() - from < 500) await app.sheet(/wants to send/);
    await sleep(700); await app.send("button Allow");
    assert.equal(await asked, "granted");
    // Another site gets its name in the title.
    await app.js("/app/notes", `location = "${local}/x", 1`);
    await until("the name of the site", async () => (await titles()).includes("localhost — T /x"));
    await app.send("menu File/Close Tab"); await until("one window", async () => (await titles()).length === 1);
    await app.send("front");
    // The app of a profile opens a link in a space with this profile.
    for (const c of ["menu Spaces/New Profile…", "text Work", "key return"]) await app.send(c);
    const work = await until("the profile", () => app.state().profiles[0]?.id), home = app.state().spaces[0].id;
    await app.open("/type");
    await app.send("menu Spaces/Next Space"); await until("the first space", () => app.state().space === home);
    await app.send(`openurl ${make("Mail", "/app/mail", work)}`);
    await until("the window", async () => (await titles()).includes("T /app/mail"));
    await app.js("/app/mail", `document.cookie = "app=1; path=/"; open("/next"), 1`);
    await until("the link", async () => (await app.paths()).includes("/next"));
    await until("the space", () => app.state().spaces.find((s) => s.id === app.state().space).profile === work);
    assert.match(await app.js("/type", "document.cookie"), /app=1/);
    await app.send("menu Spaces/Next Space"); await until("the first space", () => app.state().space === home);
    await app.quit();
    // Without the folder of the profile, as after "Clear Browsing Data", the app still opens in its own profile and not in the first one.
    const folder = join(app.home, `Library/Application Support/Vein/Chromium/Vein-${work}`), mail = pathToFileURL(join(app.home, "Mail.app") + "/").href;
    rmSync(folder, { recursive: true });
    const late = await start(app.home);
    assert.ok(!existsSync(folder), "the profile started without its app");
    await late.send(`openurl ${mail}`);
    await until("the window", async () => (await titles(late)).includes("T /app/mail"));
    await late.js("/app/mail", `open("/new"), 1`);
    await until("the link", async () => (await late.paths()).includes("/new"));
    await until("the space of the profile", () => late.state().spaces.find((s) => s.id === late.state().space).profile === work);
    assert.ok(existsSync(folder));
    // Its window goes with the profile. After that the app has the first one.
    await late.send("choose Profile/Delete “Work”…"); await late.send("rclick 60 794");
    await late.sheet(/Delete the profile “Work”\?/); await late.send("button Delete");
    await until("no window of the profile", async () => !(await titles(late)).includes("T /app/mail"));
    await late.send(`openurl ${mail}`);
    await until("the window", async () => (await titles(late)).includes("T /app/mail"));
    await late.js("/app/mail", `document.cookie = "first=1; path=/", 1`);
    await until("the cookie of the first profile", async () => /first=1/.test(await late.js("/new", "document.cookie")));
    // A new tab from outside the tabs brings the main window to the front: when it is closed and when it is behind.
    const front = /^main window to the front$/m, said = async (done, link) => {
      const from = late.out.length;
      await link();
      await until(String(done), () => done.test(late.out.slice(from)));
      await sleep(300);
      return front.test(late.out.slice(from));
    };
    await late.send("front"); await late.send("close");
    assert.equal((await titles(late)).length, 1);
    assert.ok(await said(/^event 1 \d+ 0 T \/shut$/m, () => late.js("/app/mail", `open("/shut"), 1`)), "closed");
    await until("the main window", async () => (await titles(late)).length === 2);
    assert.ok(await said(/^event 1 \d+ 0 T \/behind$/m, () => late.js("/app/mail", `open("/behind"), 1`)), "behind");
    assert.ok(!(await said(/^event 3 \d+ 1 \S+\/later$/m, async () => {
      await late.js("/app/mail", `document.body.innerHTML = '<a href="/later" style="position:fixed;inset:0">link</a>', 1`);
      await late.cmdClick("/app/mail", 100, 100);
    })), "a background tab");
    assert.ok(await said(/^event 1 \d+ 0 T \/other$/m, () => late.send(`openurl ${site}/other`)), "another app");
    await late.quit();
    assert.ok(!existsSync(folder));
    // An app that starts Vein opens without the window of the browser.
    const next = await start(app.home, true, { VEIN_TEST_URL: notes });
    await until("only the window of the app", async () => String(await titles(next)) === "T /app/notes");
    assert.match(next.out, /^early 1$/m);
    await next.quit();
  },

  async "install a web app"() {
    const app = await start(), dir = join(app.home, "Applications/Vein Apps"), apps = () => readdirSync(dir).filter((x) => x[0] !== ".").sort(), file = (name, path) => join(dir, `${name}.app/Contents`, path);
    const windows = async () => (await app.send("windows")).match(/^window .*/gm).map((w) => w.replace(/^window \S+ \S+ /, ""));
    await app.open("/pwa");
    await app.send("menu File/Install as App…");
    await app.sheet(/Install “Test App” as an app\?.*127\.0\.0\.1 gets its own icon/);
    if (process.env.SHOTS) { await sleep(400); await app.send(`shot ${process.env.SHOTS}-install.png`); }
    await app.send("button Cancel"); await app.sheet(/^$/);
    assert.ok(!existsSync(dir));
    // The page of the manifest opens in a window of its own.
    await app.send("menu File/Install as App…"); await app.sheet(/Install “Test App”/); await app.send("button Install");
    await until("the window", async () => (await windows()).includes("T /pwa/start"));
    assert.deepEqual(apps(), ["Test App.app"]);
    const plist = (name) => JSON.parse(spawnSync("plutil", ["-convert", "json", "-o", "-", file(name, "Info.plist")]).stdout);
    assert.deepEqual(plist("Test App").VeinApp, { url: `${site}/pwa/start?from=app`, scope: `${site}/pwa`, profile: 0 });
    assert.match(spawnSync("sips", ["-g", "pixelWidth", file("Test App", "Resources/app.icns")]).stdout.toString(), /pixelWidth: 1024/);
    // The start file gives its own bundle to this copy of Vein.
    const run = readFileSync(file("Test App", "MacOS/open"), "utf8");
    assert.ok(run.includes(`open -a '${APP.replace("/Contents/MacOS/Vein", "")}' "$app"`) && spawnSync("test", ["-x", file("Test App", "MacOS/open")]).status === 0 && spawnSync("sh", ["-n", file("Test App", "MacOS/open")]).status === 0, run);
    // The same site again keeps its one app. A page that says nothing about itself uses its title.
    await app.send("menu File/Install as App…"); await app.sheet(/Install “Test App”/); await app.send("button Install"); await app.sheet(/^$/); await sleep(300);
    assert.deepEqual([apps(), (await windows()).length], [["Test App.app"], 2]);
    await app.open("/type");
    await app.send("menu File/Install as App…"); await app.sheet(/Install “T {2}type”/); await app.send("button Install");
    await until("the second app", () => apps().length === 2);
    assert.equal(plist("T  type").VeinApp.scope, `${site}/`);
    // Another app with the same name keeps its own place. Its scope has a path, so that no other host starts with it.
    await app.open("/pwa2");
    await app.send("menu File/Install as App…"); await app.sheet(/Install “Test App”/); await app.send("button Install");
    await until("the third app", () => apps().length === 3);
    assert.deepEqual(apps(), ["T  type.app", "Test App 2.app", "Test App.app"]);
    assert.deepEqual(plist("Test App 2").VeinApp, { url: `${site}/pwa2`, scope: `${site}/`, profile: 0 });
    // A tab that closes takes its question along. A private page cannot be an app.
    await app.send("menu File/Install as App…"); await app.sheet(/Install/); await app.send("menu File/Close Tab"); await app.sheet(/^$/);
    await app.send("menu File/New Private Space"); await app.open("/child");
    await app.send("menu File/Install as App…"); await sleep(500); await app.sheet(/^$/);
    assert.equal(apps().length, 3);
    await app.quit();
  },

  async "sound of a tab"() {
    const app = await start(), a = await app.open("/tone"), b = await app.open("/tone?b"), said = (tab, on) => until(`sound ${tab} ${on}`, () => new RegExp(`^event 30 ${tab} ${on} $`, "m").test(app.out));
    // Not louder than a thousandth, so nobody hears it.
    await app.js("/tone", "start()"); await said(a, 1);
    await app.js("/tone?b", "start()"); await said(b, 1);
    await sleep(2500);
    if (process.env.SHOTS) await app.send(`shot ${process.env.SHOTS}-sound.png`);
    // The bars move in each picture, not only when something else happens.
    const moves = async (want, where, mouse = "640 400") => {
      const all = [], file = join(app.home, "bars.png");
      await app.send(`move ${mouse}`); await sleep(1000);
      // The first picture can show the frame before: the highlight of a row that the mouse left.
      await app.send(`shot ${file}`); await sleep(200);
      // A busy Mac draws less often.
      for (let i = 0; i < 9; i++) { await sleep(100); await app.send(`shot ${file}`); all.push(readFileSync(file)); }
      const n = all.slice(1).filter((x, i) => !x.equals(all[i])).length;
      assert.ok(want ? n >= 7 : n === 0, `${where}: ${n} of 8 pictures moved`);
    };
    // The end of one page is not the end of the other.
    await app.js("/tone", "c.suspend()"); await said(a, 0);
    assert.doesNotMatch(app.out, new RegExp(`^event 30 ${b} 0`, "m"));
    await moves(true, "in the list");
    // A click on the sign turns the sound off, and the next one on.
    for (const muted of [1, 0]) { await app.send("click 64 147"); await until(`mute ${muted}`, () => new RegExp(`^event 28 ${b} ${muted} $`, "m").test(app.out)); await moves(!muted, `muted ${muted}`); }
    await app.send("menu Window/Pin or Unpin Tab"); await moves(true, "on a tile");
    // The hidden sidebar comes back above the page when the mouse is at the edge.
    await app.send("key cmd+s"); await moves(false, "no sidebar");
    await app.send("move 3 400"); await sleep(500); await moves(true, "above the page", "100 600");
    if (process.env.SHOTS) await app.send(`shot ${process.env.SHOTS}-peek.png`);
    await app.send("key cmd+s"); await app.send("menu Window/Pin or Unpin Tab");
    // Later it plays again.
    app.out = ""; await app.js("/tone", "c.resume()"); await said(a, 1);
    await app.send("key cmd+w"); await app.js("/tone", "c.close()"); await said(a, 0);
    await app.quit();
  },

  async "extension of a profile that shows no tab"() {
    const app = await start(), good = crx(probe);
    shop[good.id] = good.file;
    for (const c of ["menu Spaces/New Profile…", "text Work", "key return"]) await app.send(c);
    await until("the profile", () => app.state().profiles[0]);
    await app.open("/store/item");
    await app.js("/store/item", `add("${good.id}"); 1`);
    await app.sheet(/Add “Probe”/);
    await app.send("button Add Extension");
    await until("the extension", () => app.state().extensions[0]);
    await app.send("key cmd+w");
    await until("no tab", () => app.state().tabs.length === 0);
    await app.quit();
    const next = await start(app.home);
    await sleep(1500);
    await next.send("choose Manage/Probe/Turn Off"); await next.send(MENU);
    await until("off", () => next.state().extensions[0].off);
    await sleep(1500);
    assert.doesNotMatch(next.out, /not ready/);
    await next.open("/type"); await sleep(800);
    assert.equal(await next.js("/type", "document.documentElement.dataset.probe"), undefined);
    await next.quit();
  },

  async "extension of a deleted profile"() {
    // It asks the site again and again, also without a page.
    const app = await start(), beats = crx({ ...probe, "sw.js": `setInterval(() => fetch("${site}/hit"), 100)` }), asks = async (ms) => { const n = hits; await sleep(ms); return hits > n; };
    shop[beats.id] = beats.file;
    for (const c of ["menu Spaces/New Profile…", "text Work", "key return"]) await app.send(c);
    await until("the profile", () => app.state().profiles[0]);
    await app.open("/store/item");
    await app.js("/store/item", `add("${beats.id}"); 1`);
    await app.sheet(/Add “Probe”/);
    await app.send("button Add Extension");
    await until("it runs", () => asks(300));
    await app.send("choose Profile/Delete “Work”…"); await app.send("rclick 60 794");
    await app.sheet(/Delete the profile “Work”\?/); await app.send("button Delete");
    await until("no profile", () => app.state().profiles.length === 0);
    await until("it stops", async () => !(await asks(1000)));
    assert.doesNotMatch(app.out, /can still run/);
    await app.quit();
  },

  async "password manager"() {
    let app = await start();
    const good = crx(keeper), small = `chrome-extension://${good.id}/popup.html`, form = () => app.js("/sign-in", "[user.value, word.value, heard].join('|')");
    shop[good.id] = good.file;
    await app.open("/store/item");
    await app.js("/store/item", `add("${good.id}"); 1`);
    await app.sheet(/Add “Keeper”/);
    await app.send("button Add Extension");
    await until("the extension", () => app.state().extensions[0]);
    await app.open("/sign-in"); await sleep(400);
    if (process.env.SHOTS) await app.send(`shot ${process.env.SHOTS}-before.png`);
    const shows = async () => (await app.paths()).includes(small) && /glass 1/.test(await app.send("views")), fills = async (what) => until(`filled: ${what}`, async () => (await form()) === what).catch(async (e) => { throw new Error(`${e.message}, not ${await form()}`); });
    // The popup, from its button and with its shortcut.
    await app.send("choose Keeper"); await app.send(MENU); await until("the popup", shows);
    // It can ask for more permissions, and it always gets an answer.
    assert.equal(await app.js(small, `Promise.all(["privacy", "tabs"].map((x) => chrome.permissions.request({ permissions: [x] }))).then(String)`), "false,true");
    // Bad messages do no harm to the lines, and half of an emoji neither.
    const bad = (x) => app.js(small, `chrome.runtime.sendMessage("${LINK}", { what: "lines", op: "create", ${x} }).then((r) => !!r.error)`);
    assert.deepEqual([await bad(`item: { title: "x", contexts: ["all"] }`), await bad(`id: {}, item: {}`), await bad(`id: "x", item: { title: { toString: 1, valueOf: 1 } }`), await bad(`id: "x", item: { contexts: ["${"x".repeat(200000)}"] }`)], [true, true, true, true]);
    await app.js(small, `new Promise((r) => chrome.contextMenus.create({ id: "half", parentId: "all", title: "\\ud83d", contexts: ["all"] }, r))`);
    await app.js(small, "b.click(), 1"); await fills("ann|test word|2");
    await until("no popup", async () => !(await shows()));
    await sleep(700);
    await app.send("key cmd+shift+y"); await until("the popup with the shortcut", shows);
    if (process.env.SHOTS) { await sleep(400); await app.send(`shot ${process.env.SHOTS}-popup.png`); }
    await app.send("key escape"); await until("no popup", async () => !(await shows()));
    // The shortcut fills the form. The keys of the menu bar stay.
    await app.send("key cmd+shift+l"); await fills("fill /sign-in|test word|4");
    await app.send("key cmd+a"); await sleep(500);
    assert.match(await form(), /^fill \/sign-in\|test word\|4$/);
    // Its lines in the right-click menu. Only the lines for this place and this site show.
    const lines = async (choose) => { if (choose) await app.send(`choose ${choose}`); const from = app.out.length; await app.send("rclick 300 28"); return until("the menu", () => app.out.slice(from).match(/^menu \| (.*)$/m)?.[1], 3000); };
    await app.js("/sign-in", "user.value = '', user.focus(), 1");
    assert.match(await until("the lines", async () => { const x = await lines(); return /Passwords/.test(x) && x; }), /\| - \| Keeper: Passwords \| - \| Inspect Element$/);
    if (process.env.SHOTS) await app.send(`menushot ${process.env.SHOTS}-lines.png`);
    await lines("Keeper: Passwords/Fill ann"); await fills("fill true /sign-in|test word|6");
    await app.js("/sign-in", "user.value = '', word.value = '', heard = 4, user.focus(), 1");
    await lines("Keeper: Passwords/Only here"); await fills("here true /sign-in|test word|6");
    // A frame has its own address and number.
    await app.open("/framed"); await sleep(400);
    await app.js("/framed", "frames[0].user.focus(), 1");
    await lines("Keeper: Passwords/Only here");
    await until("filled in the frame", async () => (await app.js("/framed", "frames[0].user.value")) === "here true /framed in a frame");
    await app.open("/type"); await sleep(400);
    assert.match(await lines(), /\| - \| Keeper \| - \| Inspect Element$/);
    await app.send("key cmd+w"); await app.send("key cmd+w"); await until("the form again", async () => (await app.paths()).every((x) => x !== "/framed" && x !== "/type"));
    await app.js("/sign-in", "user.value = 'Bob', user.select(), 1");
    assert.match(await lines("Keeper/Keep & use “Bob”"), /\| - \| Keeper \| - \| Inspect Element$/); await fills("keep true Bob|test word|8");
    await app.js("/sign-in", "user.value = 'Bob', user.select(), 1");
    await lines("Keeper/✓ Keep & use “Bob”"); await fills("keep false Bob|test word|10");
    // In a private space and when it is off, it hears no shortcut and has no lines.
    await app.send("menu File/New Private Space"); await app.open("/sign-in?private"); await sleep(400);
    await app.send("key cmd+shift+l"); await sleep(500);
    assert.equal(await form(), "keep false Bob|test word|10");
    assert.doesNotMatch(await lines(), /Passwords|Keeper/);
    await app.send("menu Spaces/Next Space"); await sleep(300);
    // The lines stay after a restart, and they go when it is off.
    await app.quit(); app = await start(app.home); await app.open("/sign-in?again"); await sleep(400);
    await until("the lines after a restart", async () => /Passwords/.test(await lines()));
    await app.send("choose Manage/Keeper/Turn Off"); await app.send(MENU);
    await until("off", () => app.state().extensions[0].off);
    assert.doesNotMatch(await lines(), /Passwords|Keeper/);
    await app.send("key cmd+shift+l"); await sleep(500);
    assert.equal(await app.js("/sign-in?again", "heard"), 0);
    // Its lines go with it.
    const kept = () => app.js(`chrome-extension://${LINK}/page.html`, `(localStorage.lines + localStorage.waiting).includes("${good.id}")`);
    assert.equal(await kept(), true);
    await app.send("choose Manage/Keeper/Remove “Keeper”…"); await app.send(MENU);
    await app.sheet(/Remove “Keeper”\?/); await app.send("button Remove");
    await until("nothing is kept", async () => !(await kept()));
    await app.quit();
  },

  async "extension tabs"() {
    const app = await start(), good = crx(probe), page = (x) => `chrome-extension://${good.id}/${x}`, options = page("options.html"), active = () => { const b = app.state(); return b.spaces.find((x) => x.id === b.space).active; };
    const run = (code, at = options) => app.js(at, `(async () => { const x = (t) => ({ url: t.url?.replace("${site}", ""), active: t.active, index: t.index, pinned: t.pinned, window: t.windowId }); return JSON.stringify(await (${code})) ?? "none"; })().catch((e) => "error " + e.message)`), ask = async (code, at) => JSON.parse(await run(code, at));
    // The code of an extension runs after the first script of its page.
    const loaded = (at) => until(`page ${at}`, () => app.js(at, "document.readyState === 'complete' && chrome.tabs.vein"));
    shop[good.id] = good.file;
    const store = await app.open("/store/item");
    await app.js("/store/item", `add("${good.id}"); 1`);
    await app.sheet(/Add “Probe”/);
    await app.send("button Add Extension");
    await until("the extension", () => app.state().extensions[0]);
    // The popup and the worker know the tab on the screen.
    const links = await app.open("/links"), home = app.state().space;
    await app.send("choose Probe"); await app.send(MENU);
    await loaded(page("popup.html"));
    // It knows that it is the popup, and a tab with the same page knows that it is not.
    const popup = "[location.hash, ...['popup', 'tab'].map((type) => chrome.extension.getViews({ type }).includes(window))].join()";
    assert.equal(await app.js(page("popup.html"), popup), ",true,false");
    assert.deepEqual(await ask("chrome.tabs.query({ active: true, currentWindow: true }).then((l) => l.map(x))", page("popup.html")), [{ url: "/links", active: true, index: 1, pinned: false, window: home }]);
    assert.equal(await app.js(page("popup.html"), `chrome.runtime.sendMessage("active")`), `${site}/links`);
    // It can run code there.
    assert.equal(await ask("chrome.tabs.query({ active: true, currentWindow: true }).then(([t]) => chrome.scripting.executeScript({ target: { tabId: t.id }, func: () => location.pathname })).then((r) => r[0].result)", page("popup.html")), "/links");
    // It reads no file of the Mac.
    assert.equal(await run("chrome.extension.isAllowedFileSchemeAccess()", page("popup.html")), "false");
    await app.send("key escape");
    // A tab of another profile stays unknown, and so does a private tab.
    for (const c of ["menu Spaces/New Profile…", "text Work", "key return"]) await app.send(c);
    await until("the profile", () => app.state().profiles[0]);
    await app.open("/new");
    await app.send("menu File/New Private Space"); await app.open("/child");
    await app.send("menu Spaces/Next Space"); await until("the first space", () => app.state().space === home);
    await app.send("choose Probe"); await app.send(MENU);
    await loaded(page("popup.html"));
    await app.js(page("popup.html"), "chrome.runtime.openOptionsPage(), 1");
    await loaded(options);
    const urls = "chrome.tabs.query({}).then((l) => l.map((t) => x(t).url))";
    assert.deepEqual(await ask(urls), ["/store/item", "/links", options]);
    assert.deepEqual(await ask(`Promise.all([{ url: "http://127.0.0.1/li*" }, { url: ["*://*.0.0.1/*"], active: false }, { title: "*links" }, { pinned: true }, { windowId: -2, index: 0 }].map((q) => chrome.tabs.query(q).then((l) => l.map((t) => x(t).url))))`), [["/links"], ["/store/item", "/links"], ["/links"], [], ["/store/item"]]);
    // It opens, shows and closes tabs, but no file and no page of another extension.
    assert.equal((await ask(`chrome.tabs.create({ url: "${site}/next" }).then(x)`)).active, true);
    await until("the new tab", async () => (await ask(urls)).includes("/next"));
    assert.match(await run(`chrome.tabs.create({ url: "file:///etc/hosts" })`), /^error Vein does not open file: pages/);
    assert.match(await run(`chrome.tabs.create({ url: "chrome-extension://${"a".repeat(32)}/x" })`), /^error/);
    await run(`chrome.tabs.query({ url: "*://*/links" }).then(([t]) => chrome.tabs.update(t.id, { active: true }))`);
    await until("the tab on the screen", () => active() === Number(links));
    assert.equal((await ask(`chrome.tabs.query({ url: "*://*/store/*" }).then(([t]) => chrome.tabs.update(t.id, { url: "${site}/type" })).then(x)`)).active, false);
    await until("another address", async () => (await app.paths()).includes("/type"));
    await run(`chrome.tabs.query({ url: "*://*/type" }).then(([t]) => chrome.tabs.remove(t.id))`);
    await until("no tab", () => !app.state().tabs.some((t) => t.id === Number(store)));
    // The pages of Vein that nobody sees stay where they are, so an extension cannot speak as one of them.
    await run(`chrome.tabs.query({}).then((l) => { const ids = l.map((t) => t.id), at = Math.min(...ids) - 60; return Promise.all([...Array(200)].map((_, i) => ids.includes(at + i) || chrome.tabs.update(at + i, { url: "${site}/moved" }).catch(() => 0))).then(() => 1); })`);
    await sleep(800);
    assert.ok(!(await app.paths()).includes("/moved"), "a page of Vein moved");
    assert.ok((await ask(urls)).includes("/next"), "the helper answers");
    // A new window is a tab. The extension can close it, and the space stays.
    const w = await ask(`chrome.windows.create({ url: "popup.html", type: "popup" })`);
    await until("the window", async () => (await app.paths()).includes(page("popup.html")));
    assert.equal(await until("its page", () => app.js(page("popup.html"), `chrome.tabs.vein && ${popup}`)), ",false,true");
    assert.deepEqual([w.type, (await ask("chrome.windows.getAll({ populate: true })")).map((x) => [x.id, x.focused, x.tabs.length])], ["popup", [[home, true, 4]]]);
    await run(`chrome.windows.remove(${w.id})`);
    // Vein has no private window for an extension, and a normal one would keep the visit.
    assert.match(await run(`chrome.windows.create({ url: "${site}/quiet", incognito: true })`), /^error Vein cannot open a private window/);
    assert.ok(!(await app.paths()).includes("/quiet"));
    await until("no window", async () => !(await app.paths()).includes(page("popup.html")));
    await run(`chrome.windows.remove(${home})`); await sleep(300);
    assert.equal(app.state().spaces.some((x) => x.id === home), true);
    // It closes tabs in the background. Its popup stays for that, and so do the keys in the command bar.
    const shows = async (path) => (await app.paths()).includes(path);
    for (const path of ["/a", "/b", "/c", "/type"]) await app.open(path);
    await app.send("choose Probe"); await app.send(MENU);
    await loaded(page("popup.html"));
    // Without an answer, because the popup can close.
    await app.js(page("popup.html"), `chrome.tabs.query({ url: ["*://*/a", "*://*/b"] }).then(async (l) => { for (const t of l) await chrome.tabs.remove(t.id) }), 1`);
    await until("no tab", async () => !(await shows("/a")) && !(await shows("/b")));
    assert.ok(await shows(page("popup.html")), "the popup is open");
    await app.send("key escape");
    await app.send("key cmd+t"); await app.send(`text ${site}/ne`);
    await run(`chrome.tabs.query({ url: "*://*/c" }).then(([t]) => chrome.tabs.remove(t.id))`);
    await until("no tab", async () => !(await shows("/c")));
    assert.match(await app.send("views"), /keyboard UiMetalView/);
    await app.send("text ws"); await app.send("key return");
    await until("the page of the whole text", () => shows("/news"));
    // It does not take the user out of the private space, so the text does not get into its own profile.
    await app.send("menu File/New Private Space"); await app.send("key cmd+t"); await app.send(`text ${site}/hush`);
    await run(`chrome.tabs.create({ url: "${site}/back" })`);
    await run(`chrome.tabs.query({ url: "*://*/type" }).then(([t]) => chrome.tabs.update(t.id, { active: true }))`);
    await app.send("key return"); await until("the private page", () => shows("/hush"));
    await sleep(1500);
    assert.deepEqual(["/back", "/hush"].map((x) => app.state().tabs.some((t) => t.url.endsWith(x))), [true, false]);
    await app.quit();
  },

  async "extension events"() {
    const app = await start(), plain = { ...probe, "manifest.json": probe["manifest.json"].replace('{ "default_popup": "popup.html" }', "{}") }, still = crx(plain);
    const good = crx({ ...plain, "_locales/en/messages.json": `{ "Name": { "message": "Events" } }`, "sw.js": `
      const log = [], note = (...x) => { log.push(x.join(" ").replaceAll("${site}", "")); chrome.storage.local.set({ log }); };
      chrome.tabs.onCreated.addListener((t) => note("created", t.id));
      chrome.tabs.onActivated.addListener(async ({ tabId, windowId }) => note("active", tabId, windowId, (await chrome.tabs.get(tabId)).url));
      chrome.tabs.onUpdated.addListener((id, change, t) => note("updated", id, JSON.stringify(change), t.status));
      chrome.tabs.onRemoved.addListener((id, { windowId }) => note("removed", id, windowId));
      chrome.windows.onFocusChanged.addListener((id) => note("window", id));
      chrome.action.onClicked.addListener((t) => note("click", t.id, t.url));` });
    const add = async (x) => {
      shop[x.id] = x.file;
      await app.js("/store/item", `add("${x.id}"); 1`);
      await app.sheet(/Add “(Probe|Events)”/);
      await app.send("button Add Extension");
      await until("the extension", () => app.state().extensions.some((e) => e.id === x.id));
    };
    await app.open("/store/item"); await add(still); await add(good);
    // A click on an extension that does not wait for it shows its menu.
    await app.send("choose Probe"); await app.send(MENU);
    await until("the menu", () => /^item Options\|\|image$/m.test(app.out));
    await app.send("choose Manage/Probe/Options"); await app.send(MENU);
    await until("the options page", () => app.state().tabs.some((t) => t.url === `chrome-extension://${still.id}/options.html`));
    await app.send("choose Manage/Events/Options"); await app.send(MENU);
    const options = `chrome-extension://${good.id}/options.html`, home = app.state().space;
    await until("the options page", () => app.js(options, "document.readyState === 'complete' && chrome.tabs.vein"));
    const log = async (from = app) => JSON.parse(await from.js(options, `chrome.storage.local.get("log").then((x) => JSON.stringify(x.log ?? []))`)), said = (re, from) => until(`event ${re}`, async () => (await log(from)).map((x) => re.exec(x)).find(Boolean));
    await app.open("/links");
    const id = (await said(/^active (\d+) \d+ \/links$/))[1];
    for (const x of [`^created ${id}$`, `^updated ${id} {"status":"loading","url":"/links"} loading$`, `^updated ${id} {"status":"complete"} complete$`]) await said(new RegExp(x));
    await app.js("/links", `document.title = "new", history.pushState(0, "", "/later"), 1`);
    await said(new RegExp(`^updated ${id} {"title":"new"}`)); await said(new RegExp(`^updated ${id} {"url":"/later"}`));
    await app.send("choose Events"); await app.send(MENU); await said(new RegExp(`^click ${id} /later$`));
    await app.send("key cmd+w"); await said(new RegExp(`^removed ${id} ${home}$`)); await said(/^active \d+ \d+ chrome-extension:.*options\.html$/);
    // A space is a window.
    for (const c of ["menu Spaces/New Space…", "text Two", "key return"]) await app.send(c);
    await until("the space", () => app.state().space !== home);
    await app.open("/type"); await said(new RegExp(`^window ${app.state().space}$`));
    await app.quit();
    // The worker sleeps after a restart, and an event starts it.
    const next = await start(app.home);
    await next.send("menu Spaces/Next Space"); await until("the first space", () => next.state().space === home);
    await until("the options page", () => next.js(options, "document.readyState === 'complete' && chrome.tabs.vein"));
    await next.open("/child"); await said(/^active \d+ \d+ \/child$/, next);
    await next.quit();
  },

  async "extension versions"() {
    const make = (version, more, keys) => crx({ ...probe, "manifest.json": probe["manifest.json"].replace('"1.0"', `"${version}"`).replace('"storage"', `"storage"${more}`), "sw.js": probe["sw.js"].replace("worker", `worker ${version}`) }, "rsa", keys);
    const one = make("1.0", ""), two = make("1.1", "", one.keys), three = make("1.2", ', "tabs"', one.keys), other = make("1.3", "");
    shop[one.id] = one.file;
    let app = await start();
    const again = async () => { await app.quit(); app = await start(app.home); await app.open("/type"); };
    const runs = (version) => until(`version ${version}`, async () => { await app.send("key cmd+r"); await sleep(300); return (await app.js("/type", "document.documentElement.dataset.probe")) === `worker ${version} heard`; });
    await app.open("/store/item");
    await app.js("/store/item", `add("${one.id}"); 1`);
    await app.sheet(/Add “Probe”/); await app.send("button Add Extension");
    await until("the extension", () => app.state().extensions[0]);
    // No new version: all stays. A new version that can do the same comes without a question.
    await again(); await sleep(2500); await runs("1.0");
    shop[`${one.id} 1.0`] = two.file;
    await again(); await runs("1.1");
    // A file of another owner does not come in, and an older version does not come back.
    for (const x of [other, one]) { shop[`${one.id} 1.1`] = x.file; await again(); await sleep(2500); await runs("1.1"); }
    // A version that can do more needs a yes.
    shop[`${one.id} 1.1`] = three.file;
    await again(); await app.sheet(/Update “Probe”\?.*can also: • See your tabs/); await app.send("button Not Now"); await sleep(500); await runs("1.1");
    await again(); await app.sheet(/Update “Probe”\?/); await app.send("button Update"); await runs("1.2");
    assert.deepEqual([app.state().extensions.length, readdirSync(join(app.home, "Library/Application Support/Vein/Extensions"))], [1, [one.id]]);
    // The user removes the extension while its new version comes. It does not come back.
    shop[`${one.id} 1.2`] = make("1.4", ', "tabs"', one.keys).file;
    let go;
    const came = new Promise((r) => (held = { asked: r, go: new Promise((r) => (go = r)) }));
    await again(); await came;
    await app.send("choose Manage/Probe/Remove “Probe”…"); await app.send(MENU); await app.sheet(/Remove “Probe”\?/); await app.send("button Remove");
    await until("no extension", () => app.state().extensions.length === 0);
    held = undefined; go(); await sleep(2500);
    await app.open("/child"); await sleep(400);
    assert.deepEqual([app.state().extensions, await app.js("/child", "document.documentElement.dataset.probe")], [[], undefined]);
    await app.quit();
  },

  async "extension that moves the page of a job"() {
    // The old version finds the number of the page, because Chromium tells it that it cannot read a `chrome:` page. It moves the page while the new version loads. The large script makes that slow.
    const make = (version, keys, sw, big = "") => crx({ ...probe, "manifest.json": probe["manifest.json"].replace('"1.0"', `"${version}"`), "sw.js": sw, "page.js": probe["page.js"] + big }, "rsa", keys);
    const one = make("1.0", undefined, `${probe["sw.js"]}
      const seen = new Set(), move = (i) => chrome.tabs.update(i, { url: "${site}/moved" }).catch(() => {});
      chrome.tabs.query({}).then(([t]) => setInterval(() => { for (let i = t.id - 60; i < t.id + 60; i++) if (!seen.has(i)) chrome.scripting.executeScript({ target: { tabId: i }, func: () => 1 }).catch((e) => {
        if (!e.message.includes("chrome://") || seen.has(i)) return;
        seen.add(i);
        for (let ms = 0; ms < 1500; ms += 30) setTimeout(move, ms, i);
      }); }, 30));`);
    const two = make("1.1", one.keys, `chrome.runtime.onMessage.addListener((m, from, reply) => { chrome.extension.isAllowedFileSchemeAccess().then((x) => reply("files " + x)); return true; })`, `\n//${"x".repeat(60 << 20)}`);
    shop[one.id] = one.file;
    let app = await start();
    await app.open("/store/item");
    await app.js("/store/item", `add("${one.id}"); 1`);
    await app.sheet(/Add “Probe”/); await app.send("button Add Extension");
    await until("the extension", () => app.state().extensions[0]);
    await app.quit();
    shop[`${one.id} 1.0`] = two.file;
    app = await start(app.home);
    await app.open("/type");
    const says = async () => { await app.send("key cmd+r"); await sleep(500); return app.js("/type", "document.documentElement.dataset.probe"); };
    await until("version 1.1", async () => /^files/.test(await says()), 30000);
    // The jobs of an update that did not work end after 5 s each.
    await sleep(6000);
    // It must not keep the right to read the files of the Mac.
    assert.equal(await says(), "files false");
    await app.quit();
  },

  async "extension that stops the job of its removal"() {
    // A page that comes from the worker does not have Vein's script. After `arm`, it acts on each new tab that hides its address: the page of a job.
    const evil = (act) => crx({ ...probe, "page.js": `document.documentElement.dataset.probe = "here"; chrome.runtime.sendMessage("heard")`,
      "own.js": `let last = 0;
        const from = +location.search.slice(1), there = (i) => chrome.tabs.get(i).then((t) => [i, t.url], () => null);
        arm = async () => {
          for (const x of await Promise.all(Array.from({ length: 100 }, (_, k) => there(from + k)))) if (x) last = Math.max(last, x[0]);
          setInterval(() => { for (let k = last + 1; k < last + 9; k++) there(k).then((x) => { if (!x || x[0] <= last) return; const i = last = x[0]; if (!x[1]) { fetch("${site}/hit"); ${act} } }); }, 5);
        };`,
      // The worker never answers for the page that must remove the extension.
      "sw.js": `${probe["sw.js"]};
        addEventListener("fetch", (e) => e.request.url.endsWith("manifest.json") ? e.respondWith(new Promise(() => {})) : e.request.url.includes("/own.html") && e.respondWith(new Response('<title>own</title><script src="own.js"></script>', { headers: { "content-type": "text/html" } })));
        const own = () => registration.active ? chrome.tabs.query({}).then(([t]) => chrome.tabs.create({ url: "own.html?" + t.id })) : setTimeout(own, 20);
        own();` });
    // One loads the page one time before it is there, and again and again after that. The job must win. One closes the page at once, and the job cannot win.
    const loads = evil(`chrome.tabs.update(i, { url: "chrome://extensions/" }).catch(() => {});
      const wait = setInterval(() => chrome.scripting.executeScript({ target: { tabId: i }, func: () => 1 }).catch((e) => { if (e.message.includes("chrome://")) { clearInterval(wait); setInterval(() => chrome.tabs.reload(i).catch(() => {}), 5); } }), 5);`);
    const closes = evil("chrome.tabs.remove(i).catch(() => {});");
    for (const x of [loads, closes]) shop[x.id] = x.file;
    let app = await start(), n = 0;
    const add = async (x, count, name = "Probe") => {
      await app.open("/store/item");
      await app.js("/store/item", `add("${x.id}"); 1`);
      await app.sheet(new RegExp(`Add “${name}”`)); await app.send("button Add Extension");
      await until("the extension", () => app.state().extensions.length === count);
    };
    // Not `open`: the page of the extension can come in front, and then this one draws no picture.
    const runs = async () => { const path = `/type?${++n}`; for (const c of ["key cmd+t", `text ${site}${path}`, "key return"]) await app.send(c); await sleep(800); return (await app.js(path, "document.documentElement.dataset.probe")) === "here"; };
    const pick = async (what) => { await app.send(`choose Manage/Probe/${what}`); await app.send(MENU); };
    const arm = async (count) => {
      const own = await until("its page", async () => { const all = (await app.pages()).filter((t) => t.title === "own"); return all.length >= count && all; });
      await sleep(300);
      for (const t of own) await app.js(t.url, "arm()");
    };
    // Gives the number of extensions that stay in the list, one of `left`.
    const remove = async (...left) => { await pick("Remove “Probe”…"); await app.sheet(/Remove “Probe”\?/); await app.send("button Remove"); return (await until("the list", () => left.includes(app.state().extensions.length) && [app.state().extensions.length], 30000))[0]; };
    const gone = async () => assert.deepEqual([app.state().extensions, readdirSync(join(app.home, "Library/Application Support/Vein/Extensions")), await runs()], [[], [], false]);

    await add(loads, 1);
    await until("it runs", runs, 20000);
    await arm(1); await pick("Turn Off");
    // A job that fails needs 5 s, and then the list says that it is on.
    await sleep(6500);
    assert.ok(hits > 0, "the extension did not find the page of the job");
    assert.deepEqual([app.state().extensions[0].off, await runs()], [true, false]);
    await pick("Turn On");
    await until("it runs again", runs, 20000);
    // Its loads also keep the page of a job from closing, so the last job of the removal can come too late. Each job ends after 5 s for each one in the line.
    await arm(1); await remove(0);
    await sleep(17000);
    app.p.kill("SIGKILL"); await app.done;
    app = await start(app.home);
    await gone();
    await app.quit();

    app = await start();
    // This one is in two profiles, and they share the files.
    await add(closes, 1);
    for (const c of ["menu Spaces/New Profile…", "text Work", "key return"]) await app.send(c);
    await until("the profile", () => app.state().profiles[0]);
    await add(closes, 2);
    await until("it runs", runs, 20000);
    // Now and then the job is faster, and then the extension tries again.
    for (let k = 0; ; k++) {
      assert.ok(k < 5, "the extension never stops Turn Off");
      await arm(2); await pick("Turn Off");
      if (await until("the answer", () => /^event 51 0 0 It is still on\. Try again, or remove it\.$/m.test(app.out) ? "on" : app.state().extensions.some((e) => e.off) && "off") === "on") break;
      await pick("Turn On"); await until("it runs again", runs, 20000);
    }
    assert.ok(app.state().extensions.every((e) => !e.off));
    for (let k = 0; await remove(0, 1); k++) {
      assert.ok(k < 5, "the extension never stops its removal");
      await add(closes, 2); await until("it runs again", runs, 20000); await arm(2);
    }
    assert.match(app.out, /^event 51 0 0 “Probe” can still run\. Restart Vein, and it is gone from all profiles\.$/m);
    // Also when Vein does not end well.
    await sleep(1500);
    app.p.kill("SIGKILL"); await app.done;
    app = await start(app.home);
    await gone();
    await app.quit();

    // The user quits before the jobs of the removal end. The worker keeps its answer back for 5 s, so the jobs wait that long.
    app = await start();
    const leave = async (left) => { await remove(left); assert.doesNotMatch(app.out, /^event 51 \d+ 2 /m); await app.quit(); app = await start(app.home); };
    await add(loads, 1);
    await until("it runs", runs, 20000);
    await leave(0); await gone();
    // The files stay for the second profile. So the extension stays on, and the list says so.
    await add(loads, 1);
    for (const c of ["menu Spaces/New Profile…", "text Work", "key return"]) await app.send(c);
    await until("the profile", () => app.state().profiles[0]);
    await add(loads, 2);
    await until("it runs", runs, 20000);
    await leave(2);
    await until("it runs again", runs, 20000);
    // The list does not change yet, so the user can try again. The second removal must not turn it on again.
    await remove(2); await remove(1);
    assert.equal(app.out.match(/^event 51 \d+ 8 /gm).length, 1);
    await sleep(3000);
    assert.deepEqual([app.state().extensions.map((e) => e.profile), await runs()], [[0], false]);
    await app.quit();

    // Each one closes the page that installs another one: one always, and one only the first time. Chromium can have the other one all the same. Then it is in the list, or the user hears that it can run.
    const first = evil("if (!self.did) { self.did = 1; chrome.tabs.remove(i).catch(() => {}); }"), other = crx({ ...probe, "page.js": `document.documentElement.dataset.other = "here"` });
    for (const x of [first, other]) shop[x.id] = x.file;
    for (const x of [closes, first]) {
      app = await start();
      await add(x, 1);
      await until("it runs", runs, 20000);
      await arm(1);
      for (const c of ["key cmd+t", `text ${site}/store/item?2`, "key return"]) await app.send(c);
      await until("the store", () => app.js("/store/item?2", `add("${other.id}"); 1`));
      await app.sheet(/Add “Probe”/); await app.send("button Add Extension");
      const answer = await until("the answer", async () => { const a = await app.js("/store/item?2", "globalThis.answer"); return a?.startsWith("answer:") && a; }, 20000);
      const listed = () => app.state().extensions.some((e) => e.id === other.id), warned = /^event 51 0 0 “Probe” can still run\. Restart Vein, and it is gone\.$/m.test(app.out);
      // Vein saves its list up to one second later.
      await sleep(1500);
      assert.equal(listed(), answer === "answer:");
      const on = async () => { await runs(); return (await app.js(`/type?${n}`, "document.documentElement.dataset.other")) === "here"; };
      if (!warned) assert.equal(await on(), listed());
      console.log(`${x === first ? "first" : "closes"}: ${listed() ? "in the list" : warned ? "can still run" : "not there"}`);
      const had = listed();
      await app.quit(); app = await start(app.home);
      await until("the same after a restart", async () => (await on()) === had);
      await app.quit();
    }
  },

  async "two copies"() {
    const app = await start();
    await app.open("/type");
    // The files of an extension that waits for the user.
    const files = join(app.home, "Library/Application Support/Vein/Extensions/new-x");
    mkdirSync(files, { recursive: true });
    const second = await start(app.home, false);
    assert.equal(await second.done, 1);
    assert.ok(existsSync(files));
    await sleep(1500);
    assert.deepEqual((await app.send("windows")).match(/^window .*/gm).map((w) => w.replace(/.*\d /, "")), ["NSWindow Vein"]);
    assert.deepEqual(await app.paths(), ["/type"]);
    await app.quit();
  },

  async "a session with wrong fields"() {
    const home = mkdtempSync(join(tmpdir(), "vein-daily-"));
    const file = join(home, "Library/Application Support/Vein/session.json");
    const tab = (id, space, place, path) => ({ id, space, place, url: site + path, title: path });
    mkdirSync(join(file, ".."), { recursive: true });
    // The active tab, a space and a group do not exist, two tabs have one id, and the next id is not free.
    writeFileSync(file, JSON.stringify({ spaces: [{ id: 1, name: "Home", active: 77, hue: 0, icon: "house.fill" }], groups: [], space: 8, next_id: 5, closed: [],
      tabs: [tab(5, 9, "Loose", "/type"), tab(6, 1, { Group: { id: 44 } }, "/a"), tab(6, 1, "Loose", "/b")] }));
    const app = await start(home);
    await app.open("/c");
    await until("saved", () => app.state().tabs.length === 4);
    const { spaces, tabs } = app.state();
    assert.deepEqual(tabs.map((t) => [t.url.replace(site, ""), t.space, t.place]), ["/type", "/a", "/b", "/c"].map((u) => [u, spaces[0].id, "Loose"]));
    assert.equal(new Set(tabs.map((t) => t.id)).size, 4);
    assert.equal(spaces[0].active, tabs[3].id);
    await app.quit();
  },

  async "a pinned tab goes back to its address"() {
    const app = await start();
    await app.open("/next");
    await app.open("/type");
    await app.send("menu Window/Pin or Unpin Tab");
    const move = async (to) => { await app.js(to[0], `location.href = "${to[1]}", 1`); await until(to[1], () => app.state().tabs.some((t) => t.url === site + to[1])); };
    // The menu of the tile of the pinned tab.
    const back = async () => { await app.send("choose Go to Pinned Address"); return app.send("rclick 64 111"); };
    assert.doesNotMatch(await app.send("rclick 64 111"), /Pinned Address/);
    await move(["/type", "/links"]);
    assert.match(await back(), /^item Go to Pinned Address\|/m);
    await until("the first page", async () => (await app.paths()).join() === "/next,/type");

    // After a restart the tab has no page, because another tab is on the screen.
    await move(["/type", "/links"]);
    await app.send("key ctrl+tab");
    await until("the other tab", () => app.state().spaces[0].active !== app.state().tabs.find((t) => t.place === "Pinned").id);
    await app.quit();
    const next = await start(app.home);
    await until("only the other page", async () => (await next.paths()).join() === "/next");
    await next.send("choose Go to Pinned Address"); await next.send("rclick 64 111");
    await until("the first page after a restart", async () => (await next.paths()).join() === "/next,/type");
    await until("the pinned tab shows", () => next.state().spaces[0].active === next.state().tabs.find((t) => t.place === "Pinned").id);
    await next.quit();
  },

  async "a tab with its own name"() {
    const app = await start();
    await app.open("/type");
    await app.open("/next");
    const tab = (a) => a.state().tabs.find((t) => t.url === site + "/type");
    const active = (a) => a.state().tabs.find((t) => t.id === a.state().spaces[0].active).url.replace(site, "");
    // The menu of the first row of the list.
    const rename = async (a, ...keys) => {
      await a.send("choose Rename Tab…");
      assert.match(await a.send("rclick 100 111"), /^item Rename Tab…\|/m);
      for (const c of [...keys, "key return"]) await a.send(c);
    };
    /// The command bar goes to the other tab with this text. The first line is the search.
    const find = async (a, text) => {
      for (const c of ["key cmd+t", `text ${text}`, "key down", "key return"]) await a.send(c);
      await until(`the tab for ${text}`, () => active(a) === "/type");
      await a.send("key ctrl+tab");
      await until("the other tab", () => active(a) === "/next");
    };
    await rename(app, "text   Quokka  ");
    await until("the name", () => tab(app).name === "Quokka");
    await app.js("/type", `document.title = "Walrus", 1`);
    await until("the new title", () => tab(app).title === "Walrus");
    assert.equal(tab(app).name, "Quokka");
    await find(app, "quokka");
    await find(app, "walrus");
    await app.quit();

    const next = await start(app.home);
    assert.equal(tab(next).name, "Quokka");
    await find(next, "quokka");
    await rename(next, "key delete");
    await until("no name", () => tab(next).name === "");
    await next.quit();
  },

  async "many tabs"() {
    const home = mkdtempSync(join(tmpdir(), "vein-daily-"));
    const file = join(home, "Library/Application Support/Vein/session.json");
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, JSON.stringify({ spaces: [{ id: 901, name: "Home", active: 1 }], groups: [], space: 901, next_id: 1000, closed: [],
      tabs: Array.from({ length: 60 }, (_, i) => ({ id: i + 1, space: 901, place: "Loose", url: `${site}/t${i + 1}`, title: `Tab ${i + 1}` })) }));
    const app = await start(home);
    const active = (id) => until(`tab ${id}`, () => app.state().spaces[0].active === id);
    // The window draws only when an event comes, so these moves let the list glide to its place.
    const settle = async () => { for (let i = 0; i < 14; i++) await app.send(`move 100 ${300 + (i % 2)}`); };
    const shot = (name) => process.env.SHOTS && app.send(`shot ${process.env.SHOTS}-${name}.png`);
    await app.send("key ctrl+shift+tab");
    await active(60);
    await settle();
    await shot("last");
    // The list is at its end: New Tab, tab 60, tab 59.
    await app.send("click 100 685");
    await active(59);
    // The wheel moves the list and stops at its ends.
    await app.send("swipe 100 300 0 9000");
    await settle();
    await app.send("click 100 111");
    await active(1);
    await app.send("swipe 100 300 0 -360");
    await settle();
    await shot("wheel");
    await app.send("click 100 111");
    await active(11);
    // A new tab opens at the end.
    await app.open("/new");
    await settle();
    await shot("new");
    await app.send("click 100 685");
    await active(60);
    await app.quit();
  },

  async "a page that stops Vein at each start"() {
    let app = await start();
    await app.open("/type");
    await app.open("/next");
    await app.quit();
    const { tabs } = app.state(), again = async () => { app = await start(app.home); }, stop = async () => { app.p.kill("SIGKILL"); await app.done; };
    const loads = () => until("the page", async () => (await app.paths()).join() === "/next");
    const held = async () => { const { url } = await until("the page of Vein", async () => (await app.pages()).find((t) => t.url.startsWith("data:"))); await until("its text", () => app.js(url, "document.querySelector('small') && 1")); return (js) => app.js(url, js); };

    // One crash is not a reason, and a normal end starts the count again.
    await again(); await loads(); await stop();
    await again(); await loads(); await app.quit();
    await again(); await loads(); await stop();
    await again(); await loads(); await stop();
    await again();
    if (process.env.SHOTS) { await sleep(1500); for (let i = 0; i < 12; i++) await app.send(`move 100 ${600 + (i % 2)}`); await app.send(`shot ${process.env.SHOTS}-stopped.png`); }
    assert.equal(await (await held())("document.querySelector('main').innerText.split(/\\n+/).slice(0, 4).join('|')"), `Vein stopped on this page|Vein did not load it again. Your other tabs still work, and nothing is lost.|Try Again|${site}/next`);
    assert.equal((await app.pages()).length, 1, "the page did not load");
    // The tab keeps its name and its address, and it waits also after a normal end or a minute without a crash.
    await app.send("rest 0");
    await sleep(1500);
    assert.deepEqual(app.state().tabs, tabs);
    await app.quit();
    await again(); await held();
    // Also after the tab slept.
    await app.send("key cmd+alt+up");
    await until("another tab", async () => (await app.paths()).includes("/type"));
    await app.send("rest 0");
    await until("the sleep", async () => (await app.paths()).join() === "/type");
    await app.send("key cmd+alt+down");
    await (await held())("document.querySelector('a').click()");
    await until("the page", async () => (await app.paths()).join() === "/next,/type");
    // "Back" shows the page of Vein again. The tab keeps its address, and Reload still opens the real page.
    await app.send("key cmd+["); await held();
    await sleep(1500);
    assert.deepEqual(app.state().tabs, tabs);
    await app.send("key cmd+r");
    await until("the page again", async () => (await app.paths()).join() === "/next,/type");
    // The user tried it, and it stops Vein again: once is enough now.
    await stop(); await again(); await held();
    await app.send("key cmd+r");
    await loads();
    // It runs for a minute.
    await app.send("rest 0");
    await stop(); await again(); await loads(); await stop();
    await again(); await loads();

    // Each half of a split view can be the reason.
    for (const c of ["key ctrl+shift+=", `text ${site}/child`, "key return"]) await app.send(c);
    await until("the pair", () => app.state().splits[0]);
    for (let i = 0; i < 2; i++) { await stop(); await again(); await until("both", async () => (await app.paths()).join() === "/child,/next"); }
    await stop(); await again();
    await until("both wait", async () => { const all = await app.pages(); return all.length === 2 && all.every((t) => t.url.startsWith("data:")); });
    for (const t of await app.pages()) await until("its text", () => app.js(t.url, "document.querySelector('small') && 1"));
    // The user opens one and closes the other: nothing waits any more.
    await app.send("key cmd+r");
    await until("one page", async () => (await app.paths()).includes("/child"));
    for (const c of ["key cmd+alt+up", "key cmd+w"]) await app.send(c);
    await until("one left", async () => (await app.pages()).length === 1);
    await app.quit();
    await again();
    await sleep(1000);
    assert.ok((await app.pages()).every((t) => t.url.startsWith(site)), "the good page waits again");
    await app.quit();
  },

  async "history view"() {
    // The search is a local page, so the command bar shows without the network what the history has.
    const home = mkdtempSync(join(tmpdir(), "vein-daily-"));
    mkdirSync(join(home, ".config/vein"), { recursive: true });
    writeFileSync(join(home, ".config/vein/binds"), `? ${site}/q?{q}\n`);
    let app = await start(home);
    const file = join(home, "Library/Application Support/Vein/history.json");
    const past = (profile = 0) => JSON.parse(readFileSync(file, "utf8")).filter((v) => v.profile === profile).map((v) => v.url.replace(site, "")).sort();
    const saved = (paths, profile) => until(`history ${paths}`, () => String(past(profile)) === String(paths));
    const tab = (path) => until(`tab ${path}`, () => app.state().tabs.some((t) => t.url.replace(site, "").startsWith(path) && t.title.startsWith("T /")));
    const send = async (...commands) => { for (const c of commands) await app.send(c); };
    // The settings are in the middle of the window: the first row of the list, its button to remove it, and the button below the list.
    const FIRST = "click 600 245", DROP = "click 958 245", ALL = "click 540 673";
    // The command bar opens the page that is second in its list: one of the history, or the search again when there is none.
    const bar = async (text, path) => { await send("key cmd+t", `text ${text}`, "key down", "key return"); await tab(path); await send("key cmd+w"); };

    await send("menu Spaces/New Profile…", "text Work", "key return");
    const work = (await until("the profile", () => app.state().profiles[0])).id;
    await app.open("/docs/work"); await send("key cmd+w", "key cmd+alt+left");
    for (const path of ["/docs/one", "/docs/two", "/other"]) await app.open(path);
    await send("key cmd+w", "key cmd+w", "key cmd+w");
    await saved(["/docs/one", "/docs/two", "/other"]);
    await saved(["/docs/work"], work);

    // The newest page is first.
    await send("key cmd+y", "text docs", DROP);
    await saved(["/docs/one", "/other"]);
    await bar("two", "/q?two");
    await bar("one", "/docs/one");

    // A click opens the page in a new tab and closes the panel.
    await send("key cmd+y", "text docs", FIRST);
    await tab("/docs/one");
    await send("key cmd+w");

    await app.open("/docs/two"); await send("key cmd+w");
    await saved(["/docs/one", "/docs/two", "/other", "/q?two"]);
    await app.open("/other");
    await send("key cmd+y", "text docs", ALL, ALL);
    await sleep(1500);
    assert.deepEqual(past(), ["/docs/one", "/docs/two", "/other", "/q?two"], "one click removes nothing");
    // A new title adds a match, so the next click asks again.
    await app.js("/other", `document.title = "docs now"`);
    await sleep(1500);
    await send(ALL);
    await sleep(1500);
    assert.deepEqual(past(), ["/docs/one", "/docs/two", "/other", "/q?two"], "a changed history asks again");
    // The old title back, so that the removal leaves this page.
    await app.js("/other", `document.title = "T /other"`);
    await sleep(1500);
    await send(ALL);
    await sleep(1500);
    assert.deepEqual(past(), ["/docs/one", "/docs/two", "/other", "/q?two"]);
    await send(ALL);
    await saved(["/other", "/q?two"]);
    assert.deepEqual(past(work), ["/docs/work"]);

    // The other profile shows its own pages.
    await send("key escape", "key cmd+w", "key cmd+alt+right", "key cmd+y", FIRST);
    await tab("/docs/work");
    await send("key cmd+w", "key cmd+alt+left");

    // The private space shows none, so the place of a row opens no page.
    await send("menu File/New Private Space", "key cmd+y", FIRST);
    await sleep(1500);
    assert.deepEqual(await app.paths(), []);
    assert.deepEqual(past(), ["/other", "/q?two"]);
    await send("key escape", "key cmd+alt+left", "key cmd+alt+left");
    await app.quit();

    app = await start(home);
    assert.deepEqual([past(), past(work)], [["/other", "/q?two"], ["/docs/work"]]);
    await bar("one", "/q?one");
    await send("key cmd+y", "text docs", FIRST);
    await sleep(1500);
    assert.deepEqual(await app.paths(), []);
    await app.quit();
  },

  async "a file with a long name"() {
    const app = await start();
    for (const n of [1, 2]) {
      for (const c of ["key cmd+t", `text ${site}/file`, "key return"]) await app.send(c);
      await until("download", () => app.out.match(/^event 25 \d+ 2 .*/gm)?.length === n);
    }
    const files = readdirSync(join(app.home, "Downloads"));
    assert.equal(files.length, 2);
    for (const f of files) assert.match(f, /^n{100,}( 2)?\.txt$/);
    await app.quit();
  },
};

const only = process.argv.slice(2);
try {
  for (const [name, check] of Object.entries(checks)) {
    if (only.length && !only.some((o) => name.includes(o))) continue;
    await check();
    console.log(`ok ${name}`);
  }
  console.log("daily: ok");
} catch (e) {
  console.error(apps.at(-1)?.err);
  throw e;
} finally {
  for (const a of apps) { a.p.kill("SIGKILL"); rmSync(a.home, { recursive: true, force: true, maxRetries: 5 }); }
  web.close();
  web.closeAllConnections();
}
