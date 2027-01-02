// Integration test of the input of pages: drives the real Vein.app against a local web server, in the background. Run: node tests/input.mjs
// `post` and `wheel` go through the Blood loop as real events do, and `trace` shows what the loop lets through to AppKit.
// A test copy cannot be active, so AppKit drops some of these events after that, for example a release or a scroll in a popup window.
// The driver gives a modifier key to the view itself.
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

const APP = process.env.APP ?? new URL("../build/Vein.app/Contents/MacOS/Vein", import.meta.url).pathname;
const home = mkdtempSync(join(tmpdir(), "vein-input-"));
const page = `<!doctype html><title>T /log</title><body style="margin:0;height:3000px;width:3000px"><input style="position:fixed;top:10px;left:10px"><script>
window.log = [];
const put = (t) => addEventListener(t, (e) => log.push(t + " " + (e.code ?? e.data ?? e.button)), true);
["keydown", "keyup", "mousedown", "compositionstart", "compositionupdate", "compositionend"].forEach(put);
addEventListener("wheel", (e) => log.push("wheel " + e.deltaX + " " + e.deltaY));
addEventListener("focus", (e) => e.target === window && log.push("focus"));
addEventListener("blur", (e) => e.target === window && log.push("blur"));
document.documentElement.addEventListener("mouseleave", () => log.push("mouseleave"));
document.querySelector("input").focus();
</script>`;
const web = createServer((q, r) => r.writeHead(200, { "content-type": "text/html" }).end(page)).listen(0, "127.0.0.1");
await new Promise((r) => web.once("listening", r));
const site = `http://127.0.0.1:${web.address().port}`;
mkdirSync(join(home, ".config/vein"), { recursive: true });
writeFileSync(join(home, ".config/vein/binds"), "key ctrl+p next-tab\n");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let out = "", err = "", mark = 0;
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
p.stdout.on("data", (d) => (out += d));
p.stderr.on("data", (d) => (err += d));
const done = new Promise((r) => p.on("exit", r));

async function send(...cmds) { mark = out.length; for (const c of cmds) { p.stdin.write(c + "\n"); await sleep(60); } }
async function js(expression) {
  const t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.url === `${site}/log`);
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  const gone = (no) => () => no(new Error("the page is gone"));
  await new Promise((r, no) => { ws.onopen = r; ws.onerror = gone(no); });
  ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression, userGesture: true, returnByValue: true } }));
  const d = await new Promise((r, no) => { ws.onmessage = (m) => r(JSON.parse(m.data)); ws.onerror = ws.onclose = gone(no); setTimeout(no, 20000, new Error("no answer from the page")).unref(); });
  ws.close();
  return d.result.result.value;
}
const sent = () => [...out.slice(mark).matchAll(/^sent (\d+)$/gm)].map((m) => Number(m[1])).filter((t) => t !== 13); // 13 = AppKit's own
const sends = (want) => until(`sent ${want}`, () => sent().join() === want);
/// Sends the commands and waits until the log of the page has all these entries, in this order.
async function gets(what, cmds, want) {
  await js("log.length = 0");
  await send(...cmds);
  let log;
  await until(what, async () => { log = await js("log"); let i = 0; return want.every((w) => (i = log.indexOf(w, i) + 1)); })
    .catch((e) => { throw new Error(`${e.message}\npage got: ${log}`); });
  return log;
}

const checks = {
  async "mouse buttons 3 to 5"() {
    for (const [button, name] of [[2, 1], [3, 3], [4, 4]])
      await gets(`button ${button}`, [`post 25 700 400 ${button}`, `post 26 700 400 ${button}`], [`mousedown ${name}`]);
    await sends("25,26");
  },
  async "scroll with phases, momentum and a horizontal part"() {
    await gets("wheel", ["wheel 700 400 -30 0 1 0", "wheel 700 400 -30 -10 2 0", "wheel 700 400 0 0 4 0", "wheel 700 400 -20 0 0 1", "wheel 700 400 -5 0 0 2", "wheel 700 400 0 0 0 3"],
      ["wheel 30 0", "wheel 30 10", "wheel 20 0", "wheel 5 0"]);
    await sends("22,22,22,22,22,22");
  },
  async "the pointer leaves"() {
    await gets("mouseleave", ["post 5 700 400", "post 5 40 400"], ["mouseleave"]);
  },
  async "keys without text, and Caps Lock"() {
    const keys = { f1: "F1", f12: "F12", home: "Home", end: "End", pageup: "PageUp", pagedown: "PageDown", fdelete: "Delete", enter: "NumpadEnter" };
    for (const [key, code] of Object.entries(keys)) await gets(key, [`key ${key}`], [`keydown ${code}`, `keyup ${code}`]);
    await gets("Caps Lock", ["flags 57 65536", "flags 57 0"], ["keydown CapsLock", "keyup CapsLock"]);
  },
  async "no keyup without keydown after a shortcut that only Vein gets"() {
    await gets("a free chord", ["key ctrl+k"], ["keydown KeyK", "keyup KeyK"]);
    // The release of Control comes after the release of the letter.
    const log = await gets("a shortcut", ["key ctrl+p"], ["keyup ControlLeft"]);
    assert.ok(!log.includes("keyup KeyP"), `${log}`);
  },
  async "input method"() {
    await js("document.querySelector('input').focus()"); // the presses above took it
    await gets("composition", ["mark n", "mark ni", "insert X"], ["compositionstart ", "compositionupdate n", "compositionupdate ni", "compositionend X"]);
    // While the input method has a word in work, Vein takes its shortcut itself. Else it can get lost.
    const log = await gets("a shortcut in a composition", ["mark n", "key cmd+0", "insert X"], ["compositionend X"]);
    await until("the shortcut", () => /^event 4 0 0 cmd\+0$/m.test(out.slice(mark)));
    assert.ok(!log.includes("keydown Digit0"), `${log}`);
  },
  async "focus and blur"() {
    for (const chord of ["cmd+t", "cmd+f"]) {
      await gets(`blur for ${chord}`, [`key ${chord}`], ["blur"]);
      assert.equal(await js("document.hasFocus()"), false);
      await gets("focus again", ["key escape"], ["focus"]);
      assert.equal(await js("document.hasFocus()"), true);
    }
    await gets("another app", ["blur"], ["blur"]);
  },
  async "a popup window of a page"() {
    await js(`window.w = open("", "", "width=300,height=300"); w.document.title = "popup words"; w.log = [];
      w.addEventListener("mousedown", (e) => w.log.push("mousedown " + e.button));
      for (const t of ["keydown", "keyup"]) w.addEventListener(t, (e) => w.log.push(t + " " + e.code)); 0`);
    await until("the window", async () => { await send("windows"); return out.slice(mark).includes("popup words"); });
    await send("front popup words", "flags 56 131330", "flags 56 256", "post 25 100 100 3");
    await until("the popup", async () => (await js("w.log.join()")) === "keydown ShiftLeft,keyup ShiftLeft,mousedown 3");
    // The Blood loop passes the modifier key on.
    await sends("12,12,25");
    await js("w.close(); 0");
    await send("front");
  },
};

let failed = 0;
try {
  await until("ready", () => /^ready/m.test(out));
  await send("key cmd+t", `text ${site}/log`, "key return");
  await until("the page", () => /^event 1 \d+ 0 T \/log$/m.test(out));
  await until("the focus", () => js("document.hasFocus() && !!window.log"));
  await sleep(500); // Chromium drops input on a page that is not on the screen yet.
  await send("trace 1");
  for (const [name, check] of Object.entries(checks)) {
    try { await check(); console.log(`ok   ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}\n${e.message}`); }
  }
  await send("quit");
  assert.equal(await Promise.race([done, sleep(8000)]), 0);
  assert.doesNotMatch(out, /^ACTIVE/m, "the test took the focus");
} catch (e) {
  console.error(err, out.slice(-1500));
  throw e;
} finally {
  p.kill("SIGKILL");
  web.close();
  rmSync(home, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
