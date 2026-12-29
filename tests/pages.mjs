// Integration test of the page features: drives the real Vein.app against a local web server, in the background. Run: node tests/pages.mjs
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

const APP = new URL("../build/Vein.app/Contents/MacOS/Vein", import.meta.url).pathname;
const home = mkdtempSync(join(tmpdir(), "vein-pages-"));
const hits = [];
const body = {
  "/words": `<body style="margin:0"><a id="a" href="/words2" style="position:fixed;inset:0 0 50% 0">needle one</a><p style="margin-top:60vh">needle two <p>Needle three`,
  "/slow": `<p>slow`,
};
const web = createServer((q, r) => {
  hits.push(q);
  r.setHeader("content-type", "text/html");
  r.setHeader("cache-control", "max-age=999");
  r.write(`<!doctype html><title>T ${q.url}</title>${body[q.url] ?? `<p>${q.url}`}`);
  if (q.url !== "/slow") r.end();
}).listen(0, "127.0.0.1");
await new Promise((r) => web.once("listening", r));
const site = `http://127.0.0.1:${web.address().port}`;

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
const p = spawn(APP, ["--use-mock-keychain", "--disable-backgrounding-occluded-windows", `--remote-debugging-port=${port}`],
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
    await send("key cmd+w", "key cmd+w");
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
