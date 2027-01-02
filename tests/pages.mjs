// Integration test of the page features: drives the real Vein.app against a local web server, in the background. Run: node tests/pages.mjs
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { createServer as createTls } from "node:https";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

const APP = process.env.APP ?? new URL("../build/Vein.app/Contents/MacOS/Vein", import.meta.url).pathname;
const home = mkdtempSync(join(tmpdir(), "vein-pages-"));
const hits = [];
let broken = true;
const body = {
  "/words": `<body style="margin:0"><a id="a" href="/words2" style="position:fixed;inset:0 0 50% 0">needle one</a><p style="margin-top:60vh">needle two <p>Needle three`,
  "/slow": `<p>slow`,
  "/ads": `<body><script>for (const [tag, host] of [["script", "cdn.adnxs.com"], ["img", "adnxs.com"], ["iframe", "a.b.adnxs.com."], ["img", "fine.example"]]) {
    const e = document.createElement(tag); e.src = "http://" + host + ":" + location.port + "/" + tag; document.body.append(e); }</script>`,
  "/hushqz-door": `<link rel="icon" href="/dot.png"><a href="/hushqz-next" target="_blank" style="position:fixed;inset:0">next</a>`,
  "/icon": `<link rel="icon" href="/dot.png">`,
  "/keys": `<script>window.log = []; for (const t of ["keydown", "keyup"]) addEventListener(t, (e) => log.push(t + " " + e.code))</script>`,
  // With `stop` it uses each shortcut. It needs `slow` milliseconds for a key, and tells the keys in its title too.
  "/chords": `<input id="i" autofocus>needle t needle t<script>window.log = []; window.stop = false; window.slow = 0;
    addEventListener("keydown", (e) => { const end = Date.now() + slow; while (Date.now() < end); log.push(e.code); document.title = "got " + e.code; if (stop && (e.metaKey || e.ctrlKey)) e.preventDefault(); });</script>`,
  "/shy": `<input id="i" autofocus onkeydown="this.dataset.got = event.code" onkeyup="this.dataset.up = event.code">`,
  "/edit": `<input id="i" autofocus onkeydown="if (event.code === 'KeyS') { event.preventDefault(); this.value = 'edited'; }">`,
  "/field": `<input id="i" autofocus>`,
  "/asks": `<script>prompt("Name?")</script>`,
  "/mails": `<script>setTimeout(() => (location = "mailto:a@b.c"), 100)</script>`,
  "/leave": `<input id="i" autofocus><script>onbeforeunload = (e) => e.preventDefault()</script>`,
  // The small video plays first. The big one must win.
  "/video": `<canvas></canvas><video id="small" width="50" height="50"></video><video id="big" width="300" height="200"></video><script>
    const c = document.querySelector("canvas"), x = c.getContext("2d"); setInterval(() => x.fillRect(0, 0, Math.random() * 99, 9), 30);
    for (const v of document.querySelectorAll("video")) { v.srcObject = c.captureStream(); v.muted = true; v.play(); }</script>`,
  // A game: it asks as the games do, first for the movement without the speed-up of macOS. The menu lies over the canvas and takes the click.
  "/aim": `<canvas id="c" style="position:fixed;inset:0;width:100%;height:100%"></canvas><div id="menu" style="position:fixed;inset:0">Play</div><script>
    const c = document.querySelector("canvas"), log = window.log = [];
    const lock = () => c.requestPointerLock({ unadjustedMovement: true }).catch(() => c.requestPointerLock()).then(() => log.push("yes"), (e) => log.push("no " + e.name));
    const play = () => { const a = new AudioContext(), o = a.createOscillator(), g = a.createGain(); g.gain.value = 0.001; o.connect(g).connect(a.destination); o.start(); };
    addEventListener("click", play, { once: true });
    addEventListener("click", () => { if (!document.pointerLockElement) lock(); });
    for (const t of ["pointerlockchange", "pointerlockerror"]) document.addEventListener(t, () => log.push(t + " " + (document.pointerLockElement === c)));
    addEventListener("blur", () => log.push("blur"));
    addEventListener("mousemove", () => (window.under = true));
    c.addEventListener("mousemove", (e) => log.push("move " + e.movementX + " " + e.movementY));
    c.addEventListener("mousedown", () => log.push("shot"));</script>`,
  "/arcade": `<iframe style="position:fixed;inset:0;width:100%;height:100%;border:0" allow="fullscreen"></iframe><script>document.querySelector("iframe").src = "http://game.example:" + location.port + "/aim"</script>`,
  "/trick": `<a href="data:text/html,<title>T trick</title>" style="position:fixed;inset:0">x</a>`,
  "/files": `<a id="a" href="/file" style="position:fixed;inset:0">file</a>`,
  "/menu": `<style>*{position:fixed;left:0;width:400px;height:50px;margin:0}</style><a href="/linked" style="top:0">link</a><img src="/dot.svg" style="top:100px">
    <input value="wrod  R&D" style="top:200px"><p id="p" style="top:300px">R&amp;D text`,
};
const web = createServer((q, r) => {
  hits.push(q);
  if (q.url === "/nothing") return r.writeHead(204).end();
  if (q.url.startsWith("/flaky") && broken) return q.socket.destroy();
  if (/^\/vault(\?|$)/.test(q.url) && q.headers.authorization !== `Basic ${btoa("me:pa55 word")}`)
    return r.writeHead(401, { "www-authenticate": 'Basic realm="Vault & Co"', "content-type": "text/html" }).end("<title>T denied</title>");
  r.setHeader("cache-control", "max-age=999");
  if (q.url === "/dot.png") return r.end(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64"));
  if (q.url === "/dot.svg") return r.setHeader("content-type", "image/svg+xml").end(`<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40"/></svg>`);
  if (/^\/file(\?|$)/.test(q.url)) {
    // 1 MB. `slow` needs about 2 seconds.
    r.setHeader("content-type", "application/octet-stream");
    r.setHeader("content-disposition", `attachment; filename="${new URL(q.url, site).searchParams.get("name") ?? "a b.bin"}"`);
    r.setHeader("content-length", 1 << 20);
    const part = Buffer.alloc(1 << 14, 7);
    let n = 0;
    const next = () => { if (++n > 64) return r.end(); r.write(part); q.url.includes("stuck") ? setTimeout(next, 500) : q.url.includes("slow") ? setTimeout(next, 30) : next(); };
    return q.url.includes("late") ? setTimeout(next, 500) : next();
  }
  r.setHeader("content-type", "text/html");
  r.write(`<!doctype html><title>T ${q.url}</title>${body[q.url] ?? `<p>${q.url}`}`);
  if (q.url !== "/slow") r.end();
}).listen(0, "127.0.0.1");
await new Promise((r) => web.once("listening", r));
const site = `http://127.0.0.1:${web.address().port}`;

mkdirSync(join(home, ".config/vein"), { recursive: true });
// The menu bar shows the last shortcut of an action, so ctrl+K is not in it.
writeFileSync(join(home, ".config/vein/binds"), `? ${site}/search/{q}\nkey ctrl+k toggle-sidebar\nkey alt+u toggle-sidebar\nkey cmd+s toggle-sidebar\n`);

const session = (folder = home) => JSON.parse(readFileSync(join(folder, "Library/Application Support/Vein/session.json")));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, f) {
  const end = Date.now() + 15000;
  for (;;) {
    let v;
    try { v = await f(); } catch { v = false; }
    if (v) return v;
    if (Date.now() > end) throw new Error(`timeout: ${what}\n${out.slice(-3000)}`);
    await sleep(30);
  }
}

let out = "", err = "", mark = 0, port, p, done;
/// Starts Vein with the files in this folder.
function launch(folder) {
  mark = out.length;
  port = 20000 + Math.floor(Math.random() * 20000);
  p = spawn(APP, ["--use-mock-keychain", "--disable-backgrounding-occluded-windows", `--remote-debugging-port=${port}`, "--use-fake-device-for-media-stream",
    "--host-resolver-rules=MAP *adnxs.com 127.0.0.1, MAP *adnxs.com. 127.0.0.1, MAP *.example 127.0.0.1"],
    { env: { ...process.env, VEIN_TEST: "1", VEIN_HOME: folder } });
  p.stdout.on("data", (d) => (out += d));
  p.stderr.on("data", (d) => (err += d));
  done = new Promise((r) => p.on("exit", r));
  return line(/^ready/m);
}
async function quit() {
  await send("quit");
  assert.equal(await Promise.race([done, sleep(8000)]), 0);
}

/// Sends driver commands. `event` then sees only the output after them.
async function send(...cmds) { mark = out.length; for (const c of cmds) { p.stdin.write(c + "\n"); await sleep(60); } }
const line = (re) => until(re, () => out.slice(mark).match(re));
/// Waits for an event with this kind. `flag` and `text` are regular expressions.
const event = (kind, tab, flag, text = "") => line(new RegExp(`^event ${kind} ${tab} ${flag} ${text}$`, "m"));
const targets = async () => (await fetch(`http://127.0.0.1:${port}/json`)).json();
/// Sends commands of the DevTools protocol to the page with this path (or the newest page) and gives the last answer.
async function devtools(path, ...commands) {
  const t = (await targets()).find((t) => (path ? t.url === new URL(path, site).href : t.type === "page"));
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let answer;
  for (const [method, params] of commands) {
    ws.send(JSON.stringify({ id: 1, method, params }));
    answer = await new Promise((r) => (ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id === 1) r(d); }));
  }
  return { result: answer?.result, ws, close: () => ws.close() };
}
/// Runs JavaScript in the page with this path, as if the user clicked there.
async function js(path, expression) {
  const d = await devtools(path, ["Runtime.evaluate", { expression, userGesture: true, awaitPromise: true, returnByValue: true }]);
  d.close();
  return d.result.result.value;
}
/// The class of the view that has the keyboard. `UiMetalView` is Vein, and each other one is a page.
const keyboard = async () => { await send("views"); return (await line(/^views .* keyboard (\S+)$/m))[1]; };
/// A server that wants the user name "me" and the password "word". Each check has its own, because Chromium remembers the password of a server.
async function locked() {
  const server = createServer((q, r) => q.headers.authorization === `Basic ${btoa("me:word")}` ? r.writeHead(200, { "content-type": "text/html" }).end("<title>T inside</title>")
    : r.writeHead(401, { "www-authenticate": 'Basic realm="Other"', "content-type": "text/html" }).end("<title>T denied</title>")).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  return { vault: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() };
}
/// Waits until the text of the sheet on the window fits. No sheet = no text.
const sheet = (re) => until(`sheet ${re}`, async () => { await send("sheet"); return re.test(out.slice(mark).match(/^sheet(.*)$/m)[1]); });
async function open(path) {
  await send("key cmd+t", `text ${site}${path}`, "key return");
  return (await line(new RegExp(`^event 1 (\\d+) 0 T ${path}$`, "m")))[1];
}

/// The address that Vein shows for a tab.
const shown = (id) => session().tabs.find((t) => t.id === Number(id))?.url;
const newest = () => session().tabs.at(-1);

const checks = {
  async "rights of the sites"() {
    // A Vein of its own: the other checks must not get this profile and these rights.
    // It is the first check: a restart after the private pages could hide what they leave on the disk.
    const folder = join(home, "rights"), yes = [`${site}\tother`];
    mkdirSync(folder);
    await quit();
    await launch(folder);
    const rights = async (who) => { await send(`rights ${who}`); await line(new RegExp(`^ok rights ${who}$`, "m")); return out.slice(mark).split("\n").filter((l) => /^(?!event|ok).*\t/.test(l)); };
    /// Asks in the page and answers. This right asks nothing of macOS.
    const fonts = async (path, allow) => {
      mark = out.length;
      // The click and the request reach Chromium on two ways. Without a wait the request can be first, and then there is no question.
      const result = js(path, `new Promise((r) => setTimeout(r, 200)).then(() => queryLocalFonts()).then((f) => f.length > 0, (e) => e.name)`);
      const [, n] = await event(26, "\\d+", "(\\d+)", `other\t${site}/`);
      await send(`permit ${n} ${allow}`);
      return result;
    };
    await open("/words");
    assert.deepEqual(await rights(0), []);
    assert.equal(await fonts("/words", 0), false);
    assert.deepEqual(await rights(0), [], "a no is in the list");
    assert.equal(await fonts("/words", 1), true);
    assert.deepEqual(await rights(0), yes);

    // Each profile has its own rights. The list does not start a profile.
    await send("menu Spaces/New Profile…", "text Work", "key return");
    const work = (await until("the profile", () => session(folder).profiles[0])).id;
    assert.deepEqual(await rights(work), []);
    await sleep(300);
    assert.ok(!existsSync(join(folder, `Library/Application Support/Vein/Chromium/Vein-${work}`)), "the list started the profile");
    await open("/words2");
    assert.deepEqual(await rights(work), []);
    assert.equal(await fonts("/words2", 1), true);
    assert.deepEqual(await rights(work), yes);

    // The preferences of the private space show the rights of the first profile.
    await send("key cmd+shift+n");
    await open("/icon");
    assert.deepEqual(await rights(1), []);
    assert.equal(await fonts("/icon", 1), true);
    assert.deepEqual(await rights(1), yes);
    await send(`revoke 1 ${site} other`);
    assert.deepEqual([await rights(1), await rights(0), await rights(work)], [[], yes, yes]);
    await send("key cmd+w", "key cmd+alt+left");

    // Work is on the screen after the start, and the first profile has no page.
    await quit();
    await launch(folder);
    await until("the page of Work", async () => (await targets()).some((t) => t.url.endsWith("/words2")));
    assert.deepEqual([await rights(0), await rights(work)], [yes, yes], "a right did not stay");
    await send(`revoke ${work} ${site} windows`);
    assert.deepEqual(await rights(work), yes, "another kind takes the right back");
    await send(`revoke ${work} ${site} other`);
    assert.deepEqual([await rights(0), await rights(work)], [yes, []]);
    assert.equal(await fonts("/words2", 0), false);
    await send(`revoke 0 ${site} other`);
    assert.deepEqual(await rights(0), []);
    await send("key cmd+alt+left");
    await until("the page of the first profile", () => js("/words", "document.readyState === 'complete'"));
    assert.equal(await fonts("/words", 0), false);
    await quit();
    await launch(home);
  },

  async "rights in the settings"() {
    // Run with SHOTS=prefix and look at the pictures: a test cannot read the text that Vein draws.
    const folder = join(home, "settings-rights");
    mkdirSync(folder);
    await quit();
    await launch(folder);
    const rights = async (who) => { await send(`rights ${who}`); await line(new RegExp(`^ok rights ${who}$`, "m")); return out.slice(mark).split("\n").filter((l) => /^(?!event|ok).*\t/.test(l)); };
    /// Asks in the page and answers yes or no. This right asks nothing of macOS.
    const fonts = async (path, allow) => {
      mark = out.length;
      const result = js(path, `new Promise((r) => setTimeout(r, 200)).then(() => queryLocalFonts()).then((f) => f.length > 0, (e) => e.name)`);
      const [, n] = await event(26, "\\d+", "(\\d+)", `other\t${site}/`);
      await send(`permit ${n} ${allow}`);
      return result;
    };
    /// The window is not on the screen, so it draws only when an event comes.
    const settle = async () => { for (let i = 0; i < 12; i++) await send(`move 640 ${30 + (i % 2)}`); };
    // The window is 1280 x 820, so the panel is at 280, 119.
    const part = async (name) => {
      await send("menu Vein/Settings…");
      await settle();
      await send("click 370 332"); // Permissions
      await settle();
      if (process.env.SHOTS) { await send(`shot ${process.env.SHOTS}-rights-${name}.png`); await sleep(400); }
    };
    /// Clicks the button of the first row.
    const remove = async () => { await send("click 950 204"); await settle(); };

    await open("/words");
    assert.equal(await fonts("/words", 1), true);
    await part("list");
    await remove();
    assert.deepEqual(await rights(0), []);
    await send("key escape");
    assert.equal(await fonts("/words", 0), false, "the page did not ask again");

    // A profile keeps running without pages.
    await send("menu Spaces/New Profile…", "text Work", "key return");
    const work = (await until("the profile", () => session(folder).profiles[0])).id;
    await open("/words2");
    assert.equal(await fonts("/words2", 1), true);
    await send("key cmd+w");
    await until("no page of Work", async () => !(await targets()).some((t) => t.url.endsWith("/words2")));
    assert.deepEqual(await rights(work), [`${site}\tother`]);
    await send(`revoke ${work} ${site} other`);
    assert.deepEqual(await rights(work), []);
    await open("/words2");
    assert.equal(await fonts("/words2", 1), true);
    await send("key cmd+w");
    await until("the closed tab in the session", () => !session(folder).tabs.some((t) => t.url.endsWith("/words2")));

    // Work is on the screen after the start, and it did not start: it has no page.
    await quit();
    await launch(folder);
    await part("not-running"); // "This profile is not running."
    assert.deepEqual(await rights(work), [], "the part started the profile");
    await send("key escape");
    await open("/words2");
    await until("the right of Work", async () => (await rights(work)).length === 1);
    await part("running");
    await remove();
    assert.deepEqual(await rights(work), [], "the list did not show the line");
    if (process.env.SHOTS) { await send(`shot ${process.env.SHOTS}-rights-empty.png`); await sleep(400); }
    await send("key escape");
    await quit();
    await launch(home);
  },

  async "mouse: a game holds it, and Escape gives it back"() {
    await open("/words"); // a tab that nobody sees
    // Game sites show the game in a frame from another site.
    for (const [path, game] of [["/aim", "/aim"], ["/arcade", `${site.replace("127.0.0.1", "game.example")}/aim`]]) {
      const tab = await open(path);
      const log = () => js(game, "log.join()");
      const next = async (what, ...cmds) => { await js(game, "log.length = 0"); await send(...cmds); assert.equal(await until(what, log), what); };
      // Chromium drops a click on a frame that is not on the screen yet.
      await until("the game under the pointer", async () => { await send("move 700 400"); return js(game, "window.under"); });
      await next("pointerlockchange true,yes", "click 700 400");
      await event(45, tab, 1); // the notice
      // The first sound opens the page for the extensions, which nobody sees. It must not take the keyboard from the game.
      await until("the page for the extensions", () => /^event 52 /m.test(out));
      await js("/words", "console.debug('vein-pointer on'); 0");
      await next("move 7 -3", "nudge 7 -3");
      await next("shot", "click 700 400");
      await js(game, "c.requestFullscreen().then(() => 0)");
      await event(45, tab, 0);
      await next("move 1 2", "nudge 1 2");
      await next("pointerlockchange false", "key escape");
      await until("the window again", () => js(game, "!document.fullscreenElement"));
      // The mouse belongs to the user again.
      await send("nudge 7 -3");
      assert.equal(await log(), "pointerlockchange false");
      await next("pointerlockchange true,yes", "click 700 400");
      await send("key cmd+t");
      await until("the mouse for the command bar", async () => /pointerlockchange false/.test(await log()));
      await send("key escape");
      if (path === "/aim") {
        // A question and the notice of a finished download have a button above the page.
        await next("pointerlockchange true,yes", "click 700 400");
        await js(game, `log.length = 0; navigator.mediaDevices.getUserMedia({ video: true }).catch(() => 0); 0`);
        const [, n] = await event(26, tab, "(\\d+)", `camera\t${site}/`);
        await until("the mouse for the question", async () => (await log()) === "pointerlockchange false");
        await send(`permit ${n} 0`);
        await next("pointerlockchange true,yes", "click 700 400");
        await js(game, `log.length = 0; Object.assign(document.createElement("a"), { href: "/file?name=aim.bin" }).click(); 0`);
        await event(25, "\\d+", 2, ".*/aim\\.bin");
        await until("the mouse for the notice", async () => (await log()) === "pointerlockchange false");
      }
      if (path === "/arcade") {
        // At the end of the last round, because the driver cannot give the keyboard back to the window.
        await next("pointerlockchange true,yes", "click 700 400");
        await send("blur");
        await until("the mouse for another app", async () => /pointerlockchange false/.test(await log()));
      }
      await send("key cmd+w");
    }
    await send("key cmd+w"); // the tab that nobody sees
  },
  async "trust: address of a page that never came"() {
    // The answer 204 opens no page, so the page that asked can write in the empty one.
    await open("/words");
    const had = await until("the session", () => session().tabs.at(-1)?.url.endsWith("/words") && session().tabs.length);
    await js("/words", `window.w = open("${site.replace("127.0.0.1", "bank.example")}/nothing"); setTimeout(() => { w.document.title = "T false"; w.document.body.innerHTML = "<h1>Sign in to your bank"; }, 700); 0`);
    await until("the false page", () => session().tabs.length === had + 1 && newest().title === "T false");
    assert.doesNotMatch(newest().url, /bank/, "the false page has the address of the bank");
    await send("key cmd+w", "key cmd+w");
  },
  async "trust: very long address"() {
    await open("/words");
    const had = await until("the session", () => session().tabs.at(-1)?.url.endsWith("/words") && session().tabs.length);
    await js("/words", `window.w = open("${site.replace("127.0.0.1", "bank.example")}/words2"); 0`);
    await until("the bank", () => session().tabs.length === had + 1 && /bank/.test(newest().url));
    await js("/words", `w.location = "${site.replace("127.0.0.1", "evil.example")}/words3#" + "x".repeat(3e5); 0`);
    await event(1, "\\d+", 0, "T /words3");
    await until("the address of the page", () => newest().url.includes("evil.example"));
    await send("key cmd+w");
    // A new tab with such an address must be in the list.
    await js("/words", `open("${site}/words4#" + "x".repeat(3e5)); 0`);
    await until("the tab", () => session().tabs.length === had + 1 && newest().url.includes("/words4"));
    await send("key cmd+w", "key cmd+w");
  },
  async "trust: link to a page without a site"() {
    const id = await open("/trick");
    const had = await until("the session", () => newest().id === Number(id) && session().tabs.length);
    await send("click 700 400 cmd");
    await sleep(1500);
    assert.equal(session().tabs.length, had, "a site opened a data: page");
    assert.doesNotMatch(out.slice(mark), /^event (1|2|3) .*T trick/m);
    await send("key cmd+w");
  },
  async "trust: a popup window names its site"() {
    await open("/words");
    await js("/words", `window.w = open("${site.replace("127.0.0.1", "evil.example")}/words2", "", "width=300,height=300"); 0`);
    await until("the site in the title", async () => { await send("windows"); return /^window .* evil\.example — T \/words2/m.test(out.slice(mark)); });
    await js("/words", "w.close(); 0");
    // A page can write any title in an empty window, or in a page that it makes itself.
    const title = async (re) => until(`the title ${re}`, async () => { await send("windows"); return re.test(out.slice(mark)); });
    await js("/words", `window.w = open("", "", "width=300,height=300"); w.document.title = "bank.example — Sign in"; 0`);
    await title(/^window \S+ \S+ about:blank — bank\.example — Sign in$/m);
    await js("/words", `w.close(); window.w = open(URL.createObjectURL(new Blob(["<meta charset=utf-8><title>bank.example — Sign in</title>"], { type: "text/html" })), "", "width=300,height=300"); 0`);
    await title(/^window \S+ \S+ 127\.0\.0\.1 — bank\.example — Sign in$/m);
    await js("/words", "w.close(); 0");
    await send("key cmd+w");
  },
  async "page state"() {
    const id = await open("/words");
    await event(5, id, 1);
    await event(20, id, 100);
    await event(5, id, 0);
    // A page that is not on the screen yet loses the first move.
    let x = 700;
    await until("link under the mouse", async () => { await send(`move ${x++} 100`); await sleep(100); return out.slice(mark).includes(`event 21 ${id} 0 ${site}/words2`); });
    await send("click 700 100");
    await event(5, id, 2);
    await send("key cmd+[");
    await event(5, id, 4);
    await send("key cmd+w");
  },

  async "find"() {
    const id = await open("/words");
    await send(`find ${id} 1 0 needle`);
    await event(22, id, 1, "3");
    await send(`find ${id} 1 1 needle`);
    await event(22, id, 2, "3");
    await send(`find ${id} 0 1 needle`);
    await event(22, id, 1, "3");
    await send(`find ${id} 1 0 nothing`);
    await event(22, id, 0, "0");
    await send(`find ${id} 1 0 needle t`);
    await event(22, id, 1, "2");
    await send("key cmd+w");
  },

  async "find bar"() {
    const id = await open("/words");
    await send("key cmd+f", "text needle t");
    await event(22, id, 1, "2");
    await send("key return");
    await event(22, id, 2, "2");
    await send("key shift+return");
    await event(22, id, 1, "2");
    // The bar opens again with the same text. Chromium 158 starts at the first result, and 160 after the selected one.
    await send("key escape", "key cmd+f");
    await event(22, id, "[12]", "2");
    await send("key escape");
    // The page closes a tab that it opened while the user types in the bar. The keys still go to the bar and not to the page.
    await js("/words", `w = open("/next"); onkeydown = (e) => { if (!e.metaKey) document.title = "got " + e.key }; 1`);
    const next = await until("the new tab", () => session().tabs.find((t) => t.url.endsWith("/next"))?.id);
    await send("menu Window/Previous Tab", "key cmd+f", "text needle");
    out = ""; await js("/words", "w.close(); 1");
    await until("no new tab", () => !session().tabs.some((t) => t.id === next));
    out = ""; await send("text  one");
    await event(22, id, 1, "1");
    assert.equal(await js("/words", "document.title"), "T /words");
    // In the page, the keys stay in the page.
    await js("/words", `w = open("/next"); 1`);
    const again = await until("the new tab", () => session().tabs.find((t) => t.url.endsWith("/next"))?.id);
    await send("menu Window/Previous Tab", "key cmd+f", "click 700 700");
    await js("/words", "w.close(); 1");
    await until("no new tab", () => !session().tabs.some((t) => t.id === again));
    await send("key x");
    await until("the key", async () => (await js("/words", "document.title")) === "got x");
    await send("key cmd+w");
  },

  async "zoom"() {
    const id = await open("/words");
    await send("key cmd+=");
    await event(23, id, 110);
    await send("key cmd+shift+=");
    await event(23, id, 125);
    await send("key cmd+0");
    await event(23, id, 100);
    await send("key cmd+-");
    await event(23, id, 90);
    await send("key cmd+0", "key cmd+w");
  },

  async "reload, stop and print"() {
    await open("/words");
    hits.length = 0;
    await send("key cmd+shift+r");
    await until("reload without cache", () => hits.some((q) => q.url === "/words" && q.headers["cache-control"] === "no-cache"));
    await send("key cmd+p");
    await line(/^print panel, 20 keys$/m);
    const slow = await open("/slow");
    await send("key cmd+.");
    await event(5, slow, 0);
    // The reload button is the stop button while a page loads.
    await send("click 226 25");
    await event(5, slow, 1);
    await send("click 226 25");
    await event(5, slow, 0);
    await send("key cmd+w", "key cmd+w");
  },

  async "context menu"() {
    const id = await open("/menu");
    await event(5, id, 0);
    // Chromium takes no click before the first picture of the page.
    await js("/menu", "new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))");
    const at = { link: "300 30", image: "300 130", input: "265 225", text: "300 330", page: "900 600" };
    /// The items of the menu at this place. `item` is the one to run.
    const menu = async (where, item) => { await send(...(item ? [`choose ${item}`] : []), `rclick ${at[where]}`); return (await line(/^menu \| (.*)$/m))[1]; };
    assert.equal(await menu("page"), "Reload Page | - | View Page Source | - | Inspect Element");
    assert.equal(await menu("link", "Copy Link"), "Open Link in New Tab | Open Link in Background | Copy Link | - | Inspect Element");
    await send("clip");
    await line(new RegExp(`^clip .* ${site}/linked$`, "m"));
    await menu("link", "Open Link in Background");
    await event(3, id, 1, `${site}/linked`);
    assert.equal(await menu("image", "Copy Image Address"), "Save Image | Copy Image | Copy Image Address | - | Inspect Element");
    await send("clip");
    await line(new RegExp(`^clip .* ${site}/dot.svg$`, "m"));
    await menu("image", "Copy Image");
    await menu("image", "Save Image");
    await event(25, "\\d+", 2, ".*/Downloads/dot.svg");
    await until("image copy", async () => { await send("clip"); return /clip .*(png|tiff)/.test(out.slice(mark)); });
    assert.equal(await menu("input"), "Cut | Copy | Paste | Select All | Search for “wrod” | - | Inspect Element");
    await js("/menu", "document.querySelector('input').focus(); document.execCommand('insertText', false, 'helllo ')");
    // The spelling check of macOS answers after a moment.
    await until("spelling", async () => /Learn Spelling \| - \| Undo \| - \| Cut \| Copy/.test(await menu("input", "hello")));
    await until("correction", async () => (await js("/menu", "document.querySelector('input').value")).startsWith("hello "));
    await js("/menu", "getSelection().selectAllChildren(p)");
    assert.equal(await menu("text", "Copy"), "Copy | Search for “R&D text” | - | Inspect Element");
    await send("clip");
    await line(/^clip .* R&D text$/m);
    await menu("text", "Inspect Element");
    await until("DevTools", async () => (await targets()).some((t) => t.url.startsWith("devtools://")));
    await send("key cmd+alt+i");
    await menu("text", "Search for “R&D text”");
    await event(24, id, 0, "R&D text");
    await until("search", () => hits.some((q) => q.url === "/search/R%26D%20text"));
    await send("key cmd+w", "key cmd+w", "key cmd+w");
  },

  async "downloads"() {
    const dir = join(home, "Downloads");
    const id = await open("/files");
    await event(5, id, 0);
    // A real click: Chromium asks before a page starts more downloads by script.
    const start = async (path) => { await js("/files", `a.href = "${path}"`); await send("click 700 400"); return (await line(/^event 25 (\d+) 0 /m))[1]; };
    let d = await start("/file");
    await event(25, d, 2, `${1 << 20}\t${1 << 20}\t${dir}/a b.bin`);
    assert.equal(statSync(join(dir, "a b.bin")).size, 1 << 20);
    d = await start("/file?name=../../../evil%2Fa+b.bin");
    await event(25, d, 2, `.*\t${dir}/[^/]+`);
    assert.equal(readdirSync(dir).filter((f) => f.endsWith("a b.bin")).length, 2);
    // macOS checks a file with this mark before it opens.
    assert.match(execFileSync("xattr", ["-p", "com.apple.quarantine", join(dir, "a b.bin")]).toString(), /^0/);

    // Pause, resume and cancel.
    d = await start("/file?slow");
    await event(25, d, 0, `\\d+\t${1 << 20}\t${dir}/a b 2.bin`);
    await send(`download ${d} 0`);
    await event(25, d, 1, ".*");
    await send(`download ${d} 1`);
    await event(25, d, 2, ".*");
    await send(`download ${d} 3`);
    await line(/^open file:.*\/a%20b%202.bin$/m);
    await send(`download ${d} 4`);
    await line(/^show file:.*\/a%20b%202.bin$/m);
    d = await start("/file?slow&2");
    await send(`download ${d} 2`);
    await event(25, d, 3, ".*");
    await until("no file after cancel", () => !existsSync(join(dir, "a b 3.bin")));

    // A download goes on when its tab closes. The page then goes away.
    // Only pages: the worker of an extension stops by itself.
    const count = async () => (await targets()).filter((t) => t.type === "page").length;
    const before = await count();
    d = await start("/file?slow&3");
    await send("key cmd+w");
    await event(25, d, 2, ".*");
    await until("page gone", async () => await count() === before - 1);

    // A tab that opens only for a file closes. The file can start before the tab has its page, or after that.
    await event(5, await open("/files"), 0);
    await js("/files", `a.target = "_blank"`);
    for (const path of ["/file?now", "/file?late"]) {
      await start(path);
      await event(25, "\\d+", 2, ".*");
      await until("empty tab gone", async () => await count() === before);
    }
    await sleep(1200);
    assert.ok(!session().tabs.some((t) => t.url.includes("/file?")), "an empty tab stays");
    await send("key cmd+w");
  },

  async "questions"() {
    const id = await open("/words");
    await event(5, id, 0);
    const camera = `navigator.mediaDevices.getUserMedia({ video: true }).then((s) => s.getVideoTracks().length, (e) => e.name)`;
    /// Asks in the page, answers, and gives the result of the page.
    const ask = async (code, kind, allow) => {
      mark = out.length;
      const result = js("/words", code);
      const [, n] = await event(26, id, "(\\d+)", `${kind}\t${site}/`);
      await send(`permit ${n} ${allow}`);
      return result;
    };
    assert.equal(await ask(camera, "camera", 0), "NotAllowedError");
    assert.equal(await ask(camera, "camera", 1), 1);
    mark = out.length;
    assert.equal(await js("/words", camera), 1, "the page keeps its camera");
    assert.equal(await ask(camera.replace("video: true", "video: true, audio: true"), "camera and microphone", 0), "NotAllowedError");
    // No test allows location or notifications: macOS would then ask the person at the Mac.
    assert.equal(await ask(`new Promise((r) => navigator.geolocation.getCurrentPosition(() => r("ok"), (e) => r(e.code)))`, "location", 0), 1);
    assert.equal(await ask(`Notification.requestPermission()`, "notifications", 0), "default");
    assert.ok(await ask(`queryLocalFonts().then((f) => f.length > 0, (e) => e.name)`, "other", 1));

    // A question goes away with its page.
    mark = out.length;
    js("/words", `navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => {}); 0`);
    await event(26, id, "\\d+", `microphone\t${site}/`);
    await js("/words", `location.href = "/words2"`);
    await event(27, id, "\\d+");
    await send("key cmd+w");
  },

  async "pages that do not open"() {
    const id = await open("/words");
    const closed = "http://127.0.0.1:1/no?a='&b=\"<b>";
    const go = (url) => js("/words", `location.href = ${JSON.stringify(url)}; 0`);
    const read = (code) => js("", code);
    await go(closed);
    await event(2, id, 1, "http://127.0.0.1:1/no.*");
    await event(1, id, 0, "Page did not open");
    assert.match(await read("document.body.innerText"), /127\.0\.0\.1 does not answer[^]*Try Again[^]*CONNECTION_REFUSED|UNSAFE_PORT/);
    assert.equal(await read("document.querySelector('a').href"), new URL(closed).href);
    assert.equal(await read("document.querySelectorAll('b').length"), 0, "text of the address must not become HTML");
    await send("key cmd+[");
    await event(1, id, 0, "T /words");

    // Try Again and Reload ask the site again.
    await go("/flaky?1");
    await event(1, id, 0, "Page did not open");
    broken = false;
    await read("document.querySelector('a').click()");
    await event(1, id, 0, "T /flaky\\?1");
    await send(`key cmd+w`);
    const two = await open("/words");
    broken = true;
    await go("/flaky?2");
    await event(1, two, 0, "Page did not open");
    broken = false;
    await send("key cmd+r");
    await event(1, two, 0, "T /flaky\\?2");
    await send(`key cmd+w`);

    // A certificate that nobody trusts: the warning of Chromium.
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=localhost", "-keyout", join(home, "key"), "-out", join(home, "cert")], { stdio: "ignore" });
    const tls = createTls({ key: readFileSync(join(home, "key")), cert: readFileSync(join(home, "cert")) }, (q, r) => r.end("secret")).listen(0, "127.0.0.1");
    await new Promise((r) => tls.once("listening", r));
    const three = await open("/words");
    await go(`https://self.example:${tls.address().port}/`);
    await event(2, three, 1, `https://self.example:${tls.address().port}/`);
    await event(1, three, 0, "Privacy error");
    await until("the warning", () => read("!!document.getElementById('proceed-link')"));
    await until("no advertisement", async () => !/Chrome/.test(await read("document.body.innerText")));
    await send("key cmd+[");
    await event(1, three, 0, "T /words");
    await go(`https://self.example:${tls.address().port}/`);
    await until("the warning", () => read("!!document.getElementById('proceed-link')"));
    await read("document.getElementById('details-button').click(), document.getElementById('proceed-link').click()");
    await until("the page itself", async () => (await read("document.body.innerText")) === "secret");
    // 2 = the certificate proves the site. This one does not, so Vein must not show the lock.
    await event(2, three, 0, `https://self.example:${tls.address().port}/`);
    await send("key cmd+[");
    await event(1, three, 0, "T /words");
    // A server of this Mac may make its own certificate.
    await go(`https://127.0.0.1:${tls.address().port}/`);
    await until("the page without a warning", async () => (await read("document.body.innerText")) === "secret");
    await send("key cmd+[");
    await event(1, three, 0, "T /words");
    tls.close();

    const offline = await devtools("/words", ["Network.enable"], ["Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }]);
    await go("/words3");
    await event(1, three, 0, "No internet connection");
    offline.close();
    await send("key cmd+[");
    await event(1, three, 0, "T /words");

    // A crash keeps the address, and Reload opens the page again.
    const crash = await devtools("/words");
    crash.ws.send(JSON.stringify({ id: 1, method: "Page.crash" }));
    await event(1, three, 0, "Page crashed");
    crash.close();
    await send("key cmd+r");
    await event(1, three, 0, "T /words");
    await send("key cmd+w");
  },

  async "sign in"() {
    // A picture from another site must not ask for a password.
    await event(5, await open("/words"), 0);
    await js("/words", `new Promise((r) => { const i = new Image(); i.onerror = r; i.src = "${site.replace("127.0.0.1", "localhost")}/vault"; }).then(() => 1)`);
    await sheet(/^$/);

    await send("key cmd+t", `text ${site}/vault`, "key return");
    await sheet(/Sign in to 127\.0\.0\.1:\d+ \| The site says: “Vault & Co” This connection is not encrypted/);
    await send("text me", "key tab", "text wr0ng", "key return");
    await sheet(/The user name or the password was not correct/);
    await send("text me", "key tab", "text pa55 word", "key return");
    await event(1, "\\d+", 0, "T /vault");
    await sheet(/^$/);
    assert.doesNotMatch(out.replace(/^ok text .*$/gm, "") + err, /wr0ng|pa55/, "a password is in the output");
    await send("key cmd+w", "key cmd+w");
  },
  async "sign in, cancel"() {
    // Another realm path needs its own answer, because Chromium keeps the good one for this server.
    const other = createServer((q, r) => r.writeHead(401, { "www-authenticate": 'Basic realm="Other"', "content-type": "text/html" }).end("<title>T denied</title>")).listen(0, "127.0.0.1");
    await new Promise((r) => other.once("listening", r));
    await send("key cmd+t", `text 127.0.0.1:${other.address().port}/`, "key return");
    await sheet(/Sign in/);
    await send("key escape");
    await event(1, "\\d+", 0, "T denied");
    await send("key cmd+w");
    other.close();
  },
  async "keyboard: sign-in"() {
    const { vault, close } = await locked();
    // A dialog of the page does not take the place of the sign-in. DevTools gives no answer while the page waits for the password, so timers do the rest.
    const id = await open("/words");
    await js("/words", `setTimeout(() => (document.title = "T " + prompt("Now?")), 1500); setTimeout(() => (location = "/asks"), 4000); location = "${vault}"; 0`);
    await sheet(/Sign in/);
    await event(1, id, 0, "T null");
    await sheet(/Sign in/);

    // A new page closes the sign-in. Vein then has the keyboard, and the dialog of the new page waits a moment.
    await sheet(/^$/);
    const from = Date.now();
    assert.equal(await keyboard(), "UiMetalView");
    await sheet(/Name\?/);
    assert.ok(Date.now() - from > 800, "the dialog did not wait");
    await send("key escape");

    // The same when the page closes the tab with the sign-in.
    await open("/words");
    await js("/words", `w = open("/words2"); 0`);
    await event(1, "\\d+", 0, "T /words2");
    await js("/words", `w.location = "${vault}"; 0`);
    await sheet(/Sign in/);
    await js("/words", "w.close(); 0");
    await sheet(/^$/);
    await sleep(300);
    assert.equal(await keyboard(), "UiMetalView");

    // The usual way still works, and the page gets the keyboard.
    await sleep(1000);
    await send("key cmd+t", `text ${vault}`, "key return");
    await sheet(/Sign in/);
    await send("text me", "key tab", "text word", "key return");
    await event(1, "\\d+", 0, "T inside");
    await sheet(/^$/);
    assert.notEqual(await keyboard(), "UiMetalView");
    await send("key cmd+w", "key cmd+w", "key cmd+w");
    close();
  },
  async "keyboard: sign-in in a window of its own"() {
    const { vault, close } = await locked();
    await open("/words");
    await js("/words", `w = open("/words2", "", "width=300,height=300"); 0`);
    await until("the window", async () => { await send("windows"); return /^window .* — T \/words2/m.test(out.slice(mark)); });
    await send("front T /words2");
    await js("/words", `w.location = "${vault}"; 0`);
    await sheet(/Sign in/);
    // The dialog of the next page in this window waits a moment.
    await js("/words", `w.location = "/asks"; 0`);
    await sheet(/^$/);
    let from = Date.now();
    await sheet(/Name\?/);
    assert.ok(Date.now() - from > 800, "the dialog did not wait");
    await send("key escape");
    await sheet(/^$/);

    // The window goes away. Vein has the keyboard, and the dialog of the page in the main window waits.
    await js("/words", `w.location = "${vault}"; 0`);
    await sheet(/Sign in/);
    from = Date.now();
    await js("/words", `w.close(); setTimeout(() => prompt("Later?"), 100); 0`);
    await send("front");
    await sleep(400);
    assert.equal(await keyboard(), "UiMetalView");
    await sheet(/Later\?/);
    assert.ok(Date.now() - from > 1000, "the dialog did not wait");
    await send("key escape", "key cmd+w");
    close();
  },
  async "keyboard: sign-in above a tab with a dialog"() {
    const { vault, close } = await locked(), first = `${site.replace("127.0.0.1", "game.example")}/words`;
    await send("key cmd+t", `text ${first}`, "key return");
    await event(1, "\\d+", 0, "T /words");
    await js(first, `open("${site}/words2"); 0`);
    await event(1, "\\d+", 0, "T /words2");
    // The end of the tab and the next tab race here, so one try does not show a wrong order.
    for (let i = 0; i < 8; i++) {
      await js("/words2", `setTimeout(() => prompt("Late?"), 400); 0`);
      await js(first, `w = open("/words3?${i}"); 0`);
      await event(1, "\\d+", 0, `T /words3\\?${i}`);
      await sleep(600);
      await js(first, `w.location = "${vault}"; 0`);
      await sheet(/Sign in/);
      // The tab with the dialog is the next one.
      const from = Date.now();
      await js(first, "w.close(); 0");
      await sheet(/^$|Late/);
      await sheet(/Late\?/);
      assert.ok(Date.now() - from > 1000, `try ${i}: the dialog did not wait`);
      await send("key escape");
    }
    await send("key cmd+w", "key cmd+w");
    close();
  },
  async "keyboard: sign-in before a link for another app"() {
    const { vault, close } = await locked();
    await open("/words");
    await js("/words", `setTimeout(() => (location = "/mails"), 1500); location = "${vault}"; 0`);
    await sheet(/Sign in/);
    await sheet(/Open this link/);
    // A click at the moment when the question comes is not an answer, also when the question had to wait.
    await send("button Open");
    await sheet(/Open this link/);
    await sleep(700);
    await send("button Open");
    await line(/^open mailto:a@b\.c/m);
    await send("key cmd+w");
    close();
  },
  async "keyboard: sign-in and reload"() {
    const { vault, close } = await locked();
    await send("key cmd+t", `text ${vault}`, "key return");
    await sheet(/Sign in/);
    await send("menu View/Reload Page");
    await line(/^done$/m);
    await sheet(/^$/);
    await sheet(/Sign in/);
    await send("text me", "key tab", "text word", "key return");
    await event(1, "\\d+", 0, "T inside");
    await send("key cmd+w");
    close();
  },
  async "trust: password in an address"() {
    // After "sign in", because Chromium then knows the password of this server.
    await send("key cmd+t", `text ${site.replace("//", "//me:pa55%20word@")}/vault`, "key return");
    await event(1, "\\d+", 0, "T /vault");
    await until("the address", () => newest().url === `${site}/vault`);
    for (const f of ["session", "history"]) assert.doesNotMatch(readFileSync(join(home, `Library/Application Support/Vein/${f}.json`), "utf8"), /pa55/, `the password is in ${f}.json`);
    await send("key cmd+w");

    // A background tab does not load yet, so its address is the one of the link. Chromium knows no password of this name.
    const later = site.replace("127.0.0.1", "later.example");
    const id = await open("/words");
    const saved = () => readFileSync(join(home, "Library/Application Support/Vein/session.json"), "utf8");
    await js("/words", `a.href = "${later.replace("//", "//me:pa55%20word@")}/vault?later"; 0`);
    const had = await until("the session", () => newest().id === Number(id) && session().tabs.length);
    await send("click 700 200 cmd");
    await until("the background tab", () => session().tabs.length === had + 1);
    assert.equal(newest().url, `${later}/vault?later`);
    assert.equal(newest().title, `${later}/vault?later`);
    assert.doesNotMatch(saved(), /pa55/, "the password is in session.json");
    await send("key cmd+alt+down");
    await event(1, String(newest().id), 0, "T /vault\\?later");
    assert.doesNotMatch(saved(), /pa55/, "the password is in session.json");
    await send("key cmd+w", "key cmd+w");
  },

  async "trust: a data: page"() {
    // It has no site, so the tab must not keep the address and the lock of the site before it.
    const id = await open("/words");
    const { close } = await devtools("/words", ["Page.navigate", { url: "data:text/html,Bank" }]);
    await event(2, id, 0, "data:text/html,Bank");
    close();
    await until("its own address", () => newest().url === "data:text/html,Bank");
    await send("key cmd+w");
  },

  async "page dialogs"() {
    const id = await open("/words");
    /// Runs code that opens a sheet, uses the keys on it, and gives the result of the code.
    const ask = async (code, re, ...keys) => {
      const result = js("/words", code);
      await sheet(re);
      await send(...keys);
      return result;
    };
    assert.equal(await ask(`alert("<b>hi</b>"), "done"`, /127\.0\.0\.1 says \| <b>hi<\/b>/, "key return"), "done");
    assert.equal(await ask(`confirm("Go on?")`, /Go on\?/, "key return"), true);
    assert.equal(await ask(`confirm("Go on?")`, /Go on\?/, "key escape"), false);
    assert.equal(await ask(`prompt("Name?", "old")`, /Name\?/, "key return"), "old");
    assert.equal(await ask(`prompt("Name?", "old")`, /Name\?/, "text new", "key return"), "new");
    assert.equal(await ask(`prompt("Name?")`, /Name\?/, "key escape"), null);

    // From the second question on, the user can block the next ones, also when the page loads again and again.
    const more = await open("/words2");
    await js("/words2", `setTimeout(() => { alert("first"); alert("second"); }, 50); 0`);
    await sheet(/first/);
    await send("key return");
    await sheet(/second/);
    await send("button Block more questions from this site", "key return");
    await sheet(/^$/);
    const answers = js("/words2", `confirm("Go on?") + " " + prompt("Name?", "old")`);
    await sleep(300);
    await sheet(/^$/);
    assert.equal(await answers, "false null");
    await send("key cmd+r");
    await event(5, more, 0);
    assert.equal(await js("/words2", `confirm("Go on?")`), false);
    // A page that never stops closes too.
    js("/words2", `for (;;) alert("again")`).catch(() => {});
    await sleep(300);
    await send("key cmd+w");
    await until("the tab closed", async () => !(await targets()).some((t) => t.url.endsWith("/words2")));

    // A page with changes asks before it goes away.
    await js("/words", `window.kept = 1; addEventListener("beforeunload", (e) => e.preventDefault()); 0`);
    await send("key cmd+r");
    await sheet(/Reload this page\?/);
    await send("key escape");
    await sheet(/^$/);
    assert.equal(await js("/words", "window.kept"), 1);
    js("/words", `location.href = "/words2"; 0`);
    await sheet(/Leave this page\?/);
    await send("key return");
    await event(1, id, 0, "T /words2");
    await sheet(/^$/);
    // A sheet goes away with its tab.
    js("/words2", `alert("last")`).catch(() => {});
    await sheet(/last/);
    await send("menu File/Close Tab");
    await sheet(/^$/);
  },

  async "trust: dialog of a tab that is not on the screen"() {
    const id = await open("/words");
    await js("/words", `setTimeout(() => (document.title = "T " + prompt("Password?")), 700); 0`);
    await open("/words2");
    await sleep(1200);
    await sheet(/^$/);
    await send("key ctrl+tab");
    await sheet(/Password\?/);
    await send("text x", "key return");
    await event(1, id, 0, "T x");
    // A tab that waits like this closes without an answer.
    await js("/words", `setTimeout(() => { for (;;) alert("again"); }, 700); 0`);
    await send("key ctrl+tab");
    await sleep(1200);
    await sheet(/^$/);
    // The two tabs are the only ones. A middle click in the list closes the first.
    await send(`mclick 100 ${111 + 36 * session().tabs.findIndex((t) => t.id === Number(id))}`);
    await until("the tab closed", () => !session().tabs.some((t) => t.id === Number(id)));
    await sheet(/^$/);
    await send("key cmd+w");
  },

  async "private pages"() {
    const stored = `document.cookie + " " + localStorage.x`;
    await send(`show 9001 1 ${site}/icon`, `show 9002 1 ${site}/hushqz`);
    await event(1, 9002, 0, "T /hushqz");
    await until("the icon of the private page", () => hits.some((h) => h.url === "/icon"));
    await js("/icon", `document.cookie = "a=hushqz-cookie"; localStorage.x = "hushqz-store"; 0`);
    assert.equal(await js("/hushqz", stored), "a=hushqz-cookie hushqz-store", "private pages work together");
    await open("/words");
    assert.equal(await js("/words", stored), " undefined", "a normal page sees nothing of them");
    // One page is still open, so the store must stay.
    await send("drop 9001");
    await until("closed", async () => !(await targets()).some((t) => t.url === `${site}/icon`));
    assert.equal(await js("/hushqz", stored), "a=hushqz-cookie hushqz-store");
    await send("drop 9002");
    await until("closed", async () => !(await targets()).some((t) => t.url === `${site}/hushqz`));
    await send(`show 9003 1 ${site}/hushqz`);
    await event(1, 9003, 0, "T /hushqz");
    assert.equal(await js("/hushqz", stored), " undefined", "the last private page takes all with it");
    await send("drop 9003");
    assert.doesNotMatch(out, /^event 8 /m, "a private page left its icon");
    await open("/icon");
    await event(8, 0, 0, site.slice(7));
    await send("key cmd+w", "key cmd+w");
    await until("closed", async () => !(await targets()).some((t) => t.url === `${site}/words`));
    // grep gives 1 when no file has the text.
    assert.equal(spawnSync("grep", ["-rqa", "hushqz", home]).status, 1, "a private page left something on the disk");
  },

  async "trust: the private space closes its windows"() {
    await send("key cmd+shift+n");
    await open("/secret");
    await js("/secret", `window.open("/secret2", "x", "width=300,height=300"); 0`);
    await event(1, 0, 0, "T /secret2");
    await send("menu Spaces/Delete Space");
    await until("closed", async () => !(await targets()).some((t) => t.url.includes("/secret")));
    // A download goes on. The next private space knows nothing of the old one.
    await send("key cmd+shift+n");
    await open("/secret");
    await js("/secret", `document.cookie = "a=old"; location = "/file?stuck&name=long.bin"; 0`);
    const load = (await line(/^event 25 (\d+) 0 [1-9].*long\.bin/m))[1];
    await send("menu Spaces/Delete Space");
    await until("closed", async () => !(await targets()).some((t) => t.url.includes("/secret")));
    await send("key cmd+shift+n");
    await open("/secret");
    assert.equal(await js("/secret", "document.cookie"), "", "the cookies of the old private space");
    await send(`download ${load} 2`);
    await send("menu Spaces/Delete Space");
    await until("closed", async () => !(await targets()).some((t) => t.url.includes("/secret")));
  },

  async "mute, picture in picture, another browser"() {
    const id = await open("/video");
    await send("menu View/Mute or Unmute Tab");
    await event(28, id, 1);
    await send("menu View/Mute or Unmute Tab");
    await event(28, id, 0);
    const small = () => js("/video", `document.pictureInPictureElement?.id ?? "none"`);
    await until("videos", () => js("/video", `[...document.querySelectorAll("video")].every((v) => v.readyState > 1)`));
    await send("menu View/Picture in Picture");
    await until("small window", async () => (await small()) === "big");
    await send("windows");
    await line(/^ok windows/m);
    assert.doesNotMatch(out.slice(mark), /^window \d/m, "a test window is in front");
    await send("menu View/Picture in Picture");
    await until("back in the page", async () => (await small()) === "none");
    await send("menu File/Open in Another Browser");
    await line(new RegExp(`^open ${site}/video with (Google Chrome|Safari).app$`, "m"));
    await send("key cmd+w");
  },

  async "modifier keys"() {
    await open("/keys");
    const log = () => js("/keys", "log.join()");
    for (const [code, key, mods] of [["ShiftLeft", 56, 131330], ["ShiftRight", 60, 131332], ["ControlLeft", 59, 262401], ["AltLeft", 58, 524576], ["MetaLeft", 55, 1048840]]) {
      await js("/keys", "log.length = 0");
      await send(`flags ${key} ${mods}`, `flags ${key} 256`);
      await until(code, async () => (await log()).includes(`keyup ${code}`));
      await sleep(200);
      assert.equal(await log(), `keydown ${code},keyup ${code}`);
    }
    // The command bar has the keyboard.
    await js("/keys", "log.length = 0");
    await send("key cmd+t", "flags 56 131330", "flags 56 256");
    await sleep(500);
    assert.equal(await log(), "");
    await send("key escape", "key cmd+w");
  },

  async "shortcuts: the page gets them first"() {
    await open("/words");
    const tab = await open("/chords");
    await until("the field", () => js("/chords", "document.activeElement === i && document.hasFocus()"));
    await sleep(300); // Chromium drops input on a page that is not on the screen yet.
    await send("menu");
    assert.doesNotMatch(out.slice(mark), /⌃K/);
    const side = async () => { await send("views"); return (await line(/^views \{\{(\d+),/m))[1]; };
    /// The shortcuts that ran, by the key and by the menu bar.
    const ran = () => [...out.slice(mark).matchAll(/^event (?:4|40) 0 \d (.*)$/gm)].map((m) => m[1]);
    /// Presses the keys without a pause. The page must get these codes, and Vein must run these actions.
    const press = async (stop, cmds, codes, acts, path = "/chords") => {
      await js(path, `log.length = 0; i.value = ""; stop = ${stop}`);
      mark = out.length;
      p.stdin.write(cmds.join("\n") + "\n");
      await until(`${cmds}`, async () => (await js(path, "log.join()")) === codes && ran().join() === acts);
      await sleep(250); // A second run, or one that must not be, comes now.
      assert.equal(await js(path, "log.join()"), codes, `${cmds}`);
      assert.equal(ran().join(), acts, `${cmds}`);
    };
    const all = { "cmd+s": "KeyS", "cmd+f": "KeyF", "cmd+p": "KeyP", "cmd+d": "KeyD", "cmd+[": "BracketLeft", "ctrl+k": "KeyK" };
    // The page uses the key.
    for (const [chord, code] of Object.entries(all)) {
      await press(true, [`key ${chord}`], code, "");
      assert.doesNotMatch(out.slice(mark), /print panel/);
      assert.equal(await side(), "248");
      assert.ok(await js("/chords", "document.hasFocus()"), `${chord} took the keyboard`);
    }
    // Nobody tells that the page used the key, and the text after it must still come.
    for (const [chord, code] of [["cmd+s", "KeyS"], ["cmd+f", "KeyF"]]) {
      await press(true, [`key ${chord}`, "text abc"], `${code},KeyA,KeyA,KeyA`, "");
      assert.equal(await js("/chords", "i.value"), "abc");
    }
    // The page does not use it.
    for (const [chord, x] of [["cmd+s", "8"], ["ctrl+k", "248"], ["cmd+s", "8"], ["cmd+s", "248"]]) {
      await press(false, [`key ${chord}`], all[chord], chord);
      await until(`the sidebar after ${chord}`, async () => (await side()) === x);
    }
    // Option can start a letter in a field, and Chromium tells nothing then. So Vein takes such a shortcut itself.
    for (const x of ["8", "248"]) {
      await press(true, ["key alt+u"], "", "alt+u");
      await until("the sidebar after alt+u", async () => (await side()) === x);
    }
    await press(false, ["key cmd+p"], "KeyP", "cmd+p");
    assert.equal(out.slice(mark).match(/print panel/g).length, 1);
    await press(false, ["key cmd+s repeat"], "KeyS", "cmd+s");
    await press(false, ["key cmd+s repeat"], "KeyS", "cmd+s");
    // The key belongs to the tab after the command. Chromium still hides that page, so it cannot answer.
    for (let i = 0; i < 8; i++) {
      mark = out.length;
      await js("/chords", `w = open("/new${i}"); 0`);
      await event(1, "\\d+", 0, `T /new${i}`);
      p.stdin.write("menu Window/Previous Tab\nkey cmd+s\n");
      await event(4, 0, 0, "cmd\\+s");
      await js("/chords", "w.close(); 0");
      await sleep(100);
    }
    assert.equal(await side(), "248");
    await sleep(1500);
    // The text must wait for the answer of the page, and then for the find bar. A busy page gets more than 50 ms for that.
    for (const ms of [20, 20, 20, 150, 150]) {
      await js("/chords", `slow = ${ms}; 0`);
      await press(false, ["key cmd+f", "text needle t"], "KeyF", "cmd+f");
      await event(22, tab, "\\d+", "2");
      assert.equal(await js("/chords", "i.value"), "");
      await send("key escape");
      await until("the page again", () => js("/chords", "document.hasFocus()"));
    }
    await send("key cmd+w");
    await event(6, tab, 0);
    await send("key cmd+w"); // Other checks look for a tab with this address.
  },

  async "shortcuts: a page that answers late"() {
    await open("/words");
    const tab = await open("/chords");
    await until("the field", () => js("/chords", "document.hasFocus()"));
    await sleep(300);
    const busy = () => js("/chords", "log.length = 0; setTimeout(() => { const end = Date.now() + 1500; while (Date.now() < end); console.log('free'); log.push('free') }); 0");
    const free = () => until("the page", async () => (await js("/chords", "log.join()")).startsWith("free,"));
    // The page cannot stop the command bar.
    await busy();
    const from = out.length;
    await send("key cmd+s", "key cmd+f", "key cmd+t");
    await sleep(400);
    assert.match(out.slice(from), /^event 4 0 0 cmd\+t$/m);
    // The user types in the bar while the page answers. The late answers must not take the keyboard or the text.
    await send(`text ${site}/ne`);
    await free();
    await sleep(200);
    assert.doesNotMatch(out.slice(from), /^event 4 0 0 cmd\+[sf]$/m);
    await send("text xt", "key return");
    const next = (await line(/^event 1 (\d+) 0 T \/next$/m))[1];
    await send("key cmd+w");
    await event(6, next, 0);
    await until("the page again", () => js("/chords", "document.hasFocus()"));
    // Chromium shows a page up to 1 s late. A command that hides the window buttons before that takes the keyboard from the page.
    await sleep(1500);
    // Two times, so that the sidebar is open again.
    for (let i = 0; i < 2; i++) { await send("key cmd+s"); await event(4, 0, 0, "cmd\\+s"); }
    // The user is in another tab at the time of the answer.
    await busy();
    await send("key cmd+r", "key cmd+alt+up");
    await free();
    await sleep(200);
    assert.doesNotMatch(out.slice(mark), /^event 4 0 0 cmd\+r$/m);
    await send("key cmd+alt+down", "key cmd+w");
    await event(6, tab, 0);
    await send("key cmd+w");
  },

  async "shortcuts: two pages in a split view"() {
    const left = await open("/chords");
    await until("the field", () => js("/chords", "document.hasFocus()"));
    await sleep(300);
    await send("key ctrl+shift+=", `text ${site}/keys`, "key return");
    const right = (await line(/^event 1 (\d+) 0 T \/keys$/m))[1];
    await until("the page beside", () => js("/keys", "document.hasFocus()"));
    await sleep(300);
    for (const path of ["/chords", "/keys"]) await js(path, "window.kept = true");
    // The left page answers when the user is in the right one. That page must not load again.
    await send("click 500 400");
    await event(47, left, 0);
    await js("/chords", "log.length = 0; setTimeout(() => { const end = Date.now() + 1000; while (Date.now() < end); log.push('free') }); 0");
    await send("key cmd+r", "click 1000 400");
    await event(47, right, 0);
    await until("the page", async () => (await js("/chords", "log.join()")) === "free,KeyR");
    await sleep(300);
    assert.doesNotMatch(out.slice(mark), /^event 4 0 0 cmd\+r$/m);
    for (const path of ["/chords", "/keys"]) assert.equal(await js(path, "window.kept"), true, path);
    // Without a pause after the click, the shortcut is for the page below the mouse.
    mark = out.length;
    p.stdin.write("click 500 400\nkey cmd+r\n");
    await event(4, 0, 0, "cmd\\+r");
    assert.match(out.slice(mark), new RegExp(`^event 47 ${left} 0 $[^]*^event 4 0 0 cmd\\+r$`, "m"));
    await until("the left page is new", () => js("/chords", "!!window.log && !window.kept"));
    assert.equal(await js("/keys", "window.kept"), true);
    await send("key cmd+w");
    await event(6, left, 0);
    await send("key cmd+w");
    await event(6, right, 0);
  },

  async "shortcuts: a page cannot take the ones for tabs"() {
    const tab = await open("/chords");
    await until("the field", () => js("/chords", "document.hasFocus()"));
    await sleep(300);
    await js("/chords", "stop = true; 0");
    for (const chord of ["cmd+t", "cmd+l"]) {
      await send(`key ${chord}`);
      await event(4, 0, 0, chord.replace("+", "\\+"));
      await until("the command bar", async () => !(await js("/chords", "document.hasFocus()")));
      await send("key escape");
      await until("the page again", () => js("/chords", "document.hasFocus()"));
    }
    await send("key cmd+1");
    await event(4, 0, 0, "cmd\\+1");
    await send("key cmd+9"); // This tab is the last one.
    await event(4, 0, 0, "cmd\\+9");
    await until("the page again", () => js("/chords", "document.hasFocus()"));
    assert.equal(await js("/chords", "log.join()"), "");
    await sleep(1500); // Chromium shows the page late, as above.
    // The same page stops a shortcut that is not for tabs.
    await send("key cmd+s");
    await until("the page stops it", async () => (await js("/chords", "log.join()")) === "KeyS");
    await sleep(300);
    assert.doesNotMatch(out.slice(mark), /^event 4 0 0 cmd\+s$/m);
    await send("key cmd+w");
    await event(6, tab, 0);
    assert.doesNotMatch(out.slice(mark), /got KeyW/);
  },

  async "sleeping tabs"() {
    const here = async (path) => (await targets()).some((t) => t.url === site + path);
    // A lone modifier and a shortcut that the page does not use are not typing.
    await open("/shy");
    await until("the field", () => js("/shy", "document.activeElement === i"));
    await send("flags 55 1048840", "flags 55 256");
    await until("the modifier", async () => (await js("/shy", "i.dataset.got")) === "MetaLeft");
    // The user lets go of Command first, so the release of the 0 is a key without a modifier.
    await send("key cmd+0 early");
    await until("the shortcut", async () => (await js("/shy", "i.dataset.got + i.dataset.up")) === "Digit0Digit0");
    await open("/edit");
    await until("the field", () => js("/edit", "document.hasFocus()"));
    await sleep(300);
    await send("key cmd+s");
    await until("the change", async () => (await js("/edit", "i.value")) === "edited");
    // A shortcut outside the field must not take that back.
    await js("/edit", "i.blur(); 0");
    await send("key cmd+0");
    await event(4, 0, 0, "cmd\\+0");
    const words = await open("/words");
    const camera = js("/words", `navigator.mediaDevices.getUserMedia({ video: true }).then((s) => ((stop = () => s.getTracks()[0].stop()), 1))`);
    await event(26, words, "\\d+", `camera\t${site}/`);
    await sleep(700);
    await send("click 556 98"); // Allow
    assert.equal(await camera, 1);
    await open("/field");
    // The title comes before the field is there.
    await until("the field", () => js("/field", "document.activeElement === i"));
    await send("text hello");
    await until("the text", async () => (await js("/field", "i.value")) === "hello");
    await open("/leave");
    await js("/leave", `document.execCommand("insertText", false, "x")`);
    await open("/icon");
    await send("key cmd+d");
    const video = await open("/video");
    await until("videos", () => js("/video", `[...document.querySelectorAll("video")].every((v) => v.readyState > 1)`));
    await send("menu View/Picture in Picture");
    await until("small window", () => js("/video", "document.pictureInPictureElement !== null"));
    await open("/files");
    await send("rest 0");
    await sleep(500);
    assert.doesNotMatch(out.slice(mark), /^event 53 /m, "a tab sleeps while a video is in its small window");
    await js("/video", "document.exitPictureInPicture().then(() => 1)");
    await sleep(500);
    await send("rest 0");
    await event(53, video, 0);
    await until("the video is gone", async () => !(await here("/video")));
    await until("the page with only a modifier sleeps", async () => !(await here("/shy")));
    await sleep(300);
    // The camera, the change by a shortcut, the text, the page that asks before it goes, the pinned tab and the tab on the screen.
    for (const path of ["/words", "/edit", "/field", "/leave", "/icon", "/files"]) assert.ok(await here(path), `${path} stays`);
    await sheet(/^$/);
    assert.equal(await js("/field", "i.value"), "hello");
    if (process.env.SHOTS) { for (let i = 0; i < 20; i++) await send(`move 700 ${300 + (i % 2)}`); await send(`shot ${process.env.SHOTS}-asleep.png`); await sleep(400); }
    await js("/words", "stop(), 1");
    await until("a tab sleeps after its camera stops", async () => { await send("rest 0"); await sleep(200); return !(await here("/words")); });
    // The tabs are still in the list, and the page comes back with a click.
    assert.ok(shown(words).endsWith("/words") && shown(video).endsWith("/video"));
    await until("the page is back", async () => { await send("key cmd+alt+up"); await sleep(200); return here("/words"); });
    await send("key cmd+w"); // The last check of this file looks for a tab with this address.
  },

  async "local servers"() {
    const dir = join(home, "my-app"), free = createServer().listen(0, "127.0.0.1");
    await new Promise((r) => free.once("listening", r));
    const at = free.address().port;
    await new Promise((r) => free.close(r));
    mkdirSync(dir);
    const start = () => spawn(process.execPath, ["-e", `require("http").createServer((q, r) => r.setHeader("content-type", "text/html").end("<title>T local " + q.url + "</title>")).listen(${at}, "127.0.0.1")`], { cwd: dir, stdio: "ignore" });
    let server = start();
    try {
      await until("the server", () => fetch(`http://127.0.0.1:${at}/`));
      // The name of the folder finds the server.
      await send("key cmd+t", "text my-a", "key down", "key return");
      const id = (await line(/^event 1 (\d+) 0 T local \/$/m))[1];
      await event(2, id, 0, `http://localhost:${at}/`);
      await until("saved", () => shown(id) === `http://localhost:${at}/`);
      await send("key cmd+l", `text :${at}/cart`, "key return");
      await event(1, id, 0, "T local /cart");
      // The server stops. The page tells it, and opens again when the server is back.
      server.kill("SIGKILL");
      await until("the end of the server", () => fetch(`http://127.0.0.1:${at}/`).then(() => false, () => true));
      await send("key cmd+r");
      await event(1, id, 0, "No server here yet");
      await sleep(2500);
      assert.doesNotMatch(out.slice(mark), /T local/);
      server = start();
      await event(1, id, 0, "T local /cart");
      await send("key cmd+w");
    } finally { server.kill("SIGKILL"); }
  },

  async "ads"() {
    const got = (host) => hits.some((h) => h.headers.host.startsWith(host));
    const id = await open("/ads");
    await event(29, id, 3);
    await until("a normal host", () => got("fine.example"));
    assert.ok(!hits.some((h) => h.headers.host.includes("adnxs")), "an ad host got a request");

    // The number in the address row opens a menu that says what it is. The hidden window draws it only when an event comes.
    const shield = async (item, menu) => { for (let i = 0; i < 8; i++) await send(`move 220 ${66 + (i % 2)}`); await send(`choose ${item} on ${site.slice(7)}`, "click 220 67"); await line(menu); };
    await shield("Allow Ads", /^item 3 ads and trackers blocked on this page\|\|disabled/m);
    await event(29, id, 0);
    await until("ads", () => got("cdn.adnxs.com") && got("adnxs.com") && got("a.b.adnxs.com"));
    await until("saved", () => session().unblocked[0] === site.slice(7));
    await shield("Block Ads", /^item Ads can load on this site\|\|disabled/m);
    await event(29, id, 3);
    await send("menu View/Block or Allow Ads on All Sites");
    await event(29, id, 0);
    await send("menu View/Block or Allow Ads on All Sites");
    await event(29, id, 3);

    // The user can open such a site, and it gets its own files.
    hits.length = 0;
    await send("key cmd+w", "key cmd+t", `text http://www.adnxs.com:${web.address().port}/ads`, "key return");
    await until("the site itself", () => got("www.adnxs.com") && got("cdn.adnxs.com"));
    await send("key cmd+w");
  },

  // This space stays on the screen, so the next check and the end of the app are private too.
  async "private space"() {
    const secret = site.replace("127.0.0.1", "hushqz.example");
    await send("key cmd+shift+n", "key cmd+t", `text ${secret}/hushqz-door`, "key return");
    const id = (await line(/^event 1 (\d+) 0 T \/hushqz-door$/m))[1];
    await js(`${secret}/hushqz-door`, `document.cookie = "a=hushqz; max-age=9999"; localStorage.x = "hushqz"; 0`);
    await send("choose Mute Tab", "rclick 100 111");
    await event(28, id, 1);
    assert.doesNotMatch(out.slice(mark), /Move to Space/, "a private tab must not leave its space");
    await send("choose Unmute Tab", "rclick 100 111");
    await event(28, id, 0);
    // A link in the page stays private, and a link from another app does not become private.
    await send("click 700 300");
    assert.equal((await event(3, id, "(\\d+)", "about:blank"))[1] & 2, 2);
    await event(1, "\\d+", 0, "T /hushqz-next");
    await send("menu View/Block or Allow Ads on This Site");
    await event(1, "\\d+", 0, "T /hushqz-next");
    await send(`openurl ${site}/late`);
    await event(1, "\\d+", 0, "T /late");
    assert.equal(await js("/late", "document.cookie"), "");
    await until("saved", () => session().tabs.some((t) => t.url === `${site}/late`) && session().space === 1);
    await send("key cmd+shift+n", "key cmd+w");
    await until("the last private tab", async () => !(await targets()).some((t) => t.url.endsWith("/hushqz-next")));
  },

  async "view source and DevTools"() {
    await open("/words");
    await send("key cmd+alt+u");
    await event(2, "\\d+", 0, `view-source:${site}/words`);
    await until("source page", async () => (await targets()).some((t) => t.url.startsWith("view-source:")));
    await send("key cmd+w", "key cmd+alt+i");
    await until("DevTools", async () => (await targets()).some((t) => t.url.startsWith("devtools://")));
    await event(1, 0, 0, "DevTools - .*");
    await send("windows");
    await line(/^window -\d+ \S+ DevTools - /m);
    assert.doesNotMatch(out.slice(mark), /^window \d/m, "a test window is in front");
    await send("key cmd+alt+i");
    await until("DevTools closed", async () => !(await targets()).some((t) => t.url.startsWith("devtools://")));
    // The app must also stop with open DevTools.
    await send("key cmd+alt+i");
  },
};

try {
  await launch(home);
  const only = process.argv.slice(2);
  for (const [name, check] of Object.entries(checks)) {
    if (only.length && !only.some((o) => name.includes(o))) continue;
    await check();
    console.log(`ok ${name}`);
  }
  await quit();
  if (!only.length) {
    assert.deepEqual(session().spaces.map((s) => s.name), ["Home"]);
    assert.ok(!session().tabs.some((t) => t.url.endsWith("/words")), "a private tab is in the session");
    assert.ok(!readdirSync(home, { recursive: true }).some((f) => f.includes("hushqz")), "a private site has a file");
    const left = spawnSync("grep", ["-raoE", ".{0,60}hushqz.{0,40}", home], { encoding: "latin1", env: { LC_ALL: "C" } });
    // grep gives 1 when no file has the text.
    assert.equal(left.status, 1, `the private space left something on the disk: ${left.stdout.slice(0, 2000)}`);
  }
  assert.doesNotMatch(err, /did not close|vein helper/);
  assert.doesNotMatch(out, /^ACTIVE/m, "the test took the focus");
  console.log("pages: ok");
} catch (e) {
  console.error(err);
  throw e;
} finally {
  p.kill("SIGKILL");
  web.close();
  web.closeAllConnections();
  rmSync(home, { recursive: true, force: true });
}
