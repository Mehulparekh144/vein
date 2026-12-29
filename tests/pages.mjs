// Integration test of the page features: drives the real Vein.app against a local web server, in the background. Run: node tests/pages.mjs
import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

const APP = new URL("../build/Vein.app/Contents/MacOS/Vein", import.meta.url).pathname;
const home = mkdtempSync(join(tmpdir(), "vein-pages-"));
const hits = [];
const body = {
  "/words": `<body style="margin:0"><a id="a" href="/words2" style="position:fixed;inset:0 0 50% 0">needle one</a><p style="margin-top:60vh">needle two <p>Needle three`,
  "/slow": `<p>slow`,
  "/files": `<a id="a" href="/file" style="position:fixed;inset:0">file</a>`,
  "/menu": `<style>*{position:fixed;left:0;width:400px;height:50px;margin:0}</style><a href="/linked" style="top:0">link</a><img src="/dot.svg" style="top:100px">
    <input value="wrod  R&D" style="top:200px"><p id="p" style="top:300px">R&amp;D text`,
};
const web = createServer((q, r) => {
  hits.push(q);
  r.setHeader("cache-control", "max-age=999");
  if (q.url === "/dot.svg") return r.setHeader("content-type", "image/svg+xml").end(`<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40"/></svg>`);
  if (/^\/file(\?|$)/.test(q.url)) {
    // 1 MB. `slow` needs about 2 seconds.
    r.setHeader("content-type", "application/octet-stream");
    r.setHeader("content-disposition", `attachment; filename="${new URL(q.url, site).searchParams.get("name") ?? "a b.bin"}"`);
    r.setHeader("content-length", 1 << 20);
    const part = Buffer.alloc(1 << 14, 7);
    let n = 0;
    const next = () => { if (++n > 64) return r.end(); r.write(part); q.url.includes("slow") ? setTimeout(next, 30) : next(); };
    return next();
  }
  r.setHeader("content-type", "text/html");
  r.write(`<!doctype html><title>T ${q.url}</title>${body[q.url] ?? `<p>${q.url}`}`);
  if (q.url !== "/slow") r.end();
}).listen(0, "127.0.0.1");
await new Promise((r) => web.once("listening", r));
const site = `http://127.0.0.1:${web.address().port}`;

mkdirSync(join(home, ".config/vein"), { recursive: true });
writeFileSync(join(home, ".config/vein/binds"), `? ${site}/search/{q}\n`);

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

const port = 20000 + Math.floor(Math.random() * 20000);
const p = spawn(APP, ["--use-mock-keychain", "--disable-backgrounding-occluded-windows", `--remote-debugging-port=${port}`, "--use-fake-device-for-media-stream"],
  { env: { ...process.env, VEIN_TEST: "1", VEIN_HOME: home } });
let out = "", err = "", mark = 0;
p.stdout.on("data", (d) => (out += d));
p.stderr.on("data", (d) => (err += d));
const done = new Promise((r) => p.on("exit", r));

/// Sends driver commands. `event` then sees only the output after them.
async function send(...cmds) { mark = out.length; for (const c of cmds) { p.stdin.write(c + "\n"); await sleep(60); } }
const line = (re) => until(re, () => out.slice(mark).match(re));
/// Waits for an event with this kind. `flag` and `text` are regular expressions.
const event = (kind, tab, flag, text = "") => line(new RegExp(`^event ${kind} ${tab} ${flag} ${text}$`, "m"));
const targets = async () => (await fetch(`http://127.0.0.1:${port}/json`)).json();
/// Runs JavaScript in the page with this path, as if the user clicked there.
async function js(path, expression) {
  const t = (await targets()).find((t) => t.url === site + path);
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression, userGesture: true, awaitPromise: true, returnByValue: true } }));
  const answer = JSON.parse((await new Promise((r) => (ws.onmessage = r))).data);
  ws.close();
  return answer.result.result.value;
}
async function open(path) {
  await send("key cmd+t", `text ${site}${path}`, "key return");
  return (await line(new RegExp(`^event 1 (\\d+) 0 T ${path}$`, "m")))[1];
}

const checks = {
  async "page state"() {
    const id = await open("/words");
    await event(5, id, 1);
    await event(20, id, 100);
    await event(5, id, 0);
    await send("move 700 100");
    await event(21, id, 0, `${site}/words2`);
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
    // The bar opens again with the same text.
    await send("key escape", "key cmd+f");
    await event(22, id, 1, "2");
    await send("key escape");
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
    await line(/^print panel$/m);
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
    const before = (await targets()).length;
    d = await start("/file?slow&3");
    await send("key cmd+w");
    await event(25, d, 2, ".*");
    await until("page gone", async () => (await targets()).length === before - 1);

    // A tab that opens only for a file closes.
    await event(5, await open("/files"), 0);
    await js("/files", `a.target = "_blank"`);
    await send("click 700 400");
    d = (await event(25, "(\\d+)", 2, ".*"))[1];
    await event(6, "\\d+", 0);
    await until("empty tab gone", async () => (await targets()).length === before);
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
  await line(/^ready/m);
  const only = process.argv.slice(2);
  for (const [name, check] of Object.entries(checks)) {
    if (only.length && !only.some((o) => name.includes(o))) continue;
    await check();
    console.log(`ok ${name}`);
  }
  await send("quit");
  assert.equal(await Promise.race([done, sleep(8000)]), 0);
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
