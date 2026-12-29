// Integration test of defects that a daily user found or would find. Each check starts the real Vein.app in the background.
// Run: node tests/daily.mjs [part of a check name]
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

const APP = new URL("../build/Vein.app/Contents/MacOS/Vein", import.meta.url).pathname;
const page = {
  "/full": `<div id="d" style="position:fixed;inset:0">video</div><input id="i"><script>keys = []; onkeydown = (e) => keys.push(e.key)</script>`,
  "/type": `<input id="i" autofocus>`,
};
const web = createServer((q, r) => {
  const path = q.url.split("?")[0];
  r.setHeader("content-type", "text/html");
  r.end(`<!doctype html><title>T ${path}</title>${page[path] ?? `<p>${path}`}`);
}).listen(0, "127.0.0.1");
await new Promise((r) => web.once("listening", r));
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

const apps = [];
async function start(home = mkdtempSync(join(tmpdir(), "vein-daily-"))) {
  const port = 20000 + Math.floor(Math.random() * 20000);
  const p = spawn(APP, ["--use-mock-keychain", "--disable-backgrounding-occluded-windows", `--remote-debugging-port=${port}`], { env: { ...process.env, VEIN_TEST: "1", VEIN_HOME: home } });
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
      return (await until(`page ${path}`, () => app.out.slice(from).match(new RegExp(`^event 1 (\\d+) 0 T ${path}$`, "m"))))[1];
    },
    pages: async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).filter((t) => t.type === "page"),
    paths: async () => (await app.pages()).map((t) => t.url.replace(site, "")).sort(),
    /// Runs JavaScript in the page with this path, as if the user clicked there.
    async js(path, expression) {
      const t = (await app.pages()).find((t) => t.url === site + path);
      const ws = new WebSocket(t.webSocketDebuggerUrl);
      await new Promise((r) => (ws.onopen = r));
      ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression, userGesture: true, awaitPromise: true, returnByValue: true } }));
      const d = await new Promise((r) => (ws.onmessage = (m) => r(JSON.parse(m.data))));
      ws.close();
      return d.result.result.value;
    },
    /// Where the page is in the window, as "x y w h". The window has 1280 x 820 points.
    async place() { return (await app.send("views")).match(/^views \{\{(.*?), (.*?)\}, \{(.*?), (.*?)\}\}/m).slice(1).join(" "); },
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
  await until("start", () => /^ready/m.test(app.out), 20000);
  return app;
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
  for (const a of apps) a.p.kill("SIGKILL");
  web.close();
  web.closeAllConnections();
}
