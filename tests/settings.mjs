// Integration test of the settings, with the mouse, in the real Vein.app. Run: node tests/settings.mjs
// SHOTS=prefix also takes pictures.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

const APP = process.env.APP ?? new URL("../build/Vein.app/Contents/MacOS/Vein", import.meta.url).pathname;
const home = mkdtempSync(join(tmpdir(), "vein-settings-"));
const data = join(home, "Library/Application Support/Vein");
const binds = join(home, ".config/vein/binds");
mkdirSync(data, { recursive: true });
const page = "data:text/html,<title>T start</title><style>:root{color-scheme:light dark}body{font:16px system-ui;padding:40px}</style><h1>Trails</h1>";
writeFileSync(join(data, "session.json"), JSON.stringify({ spaces: [{ id: 1, name: "Home", active: 11, icon: "house.fill" }], groups: [], space: 1, next_id: 40, closed: [],
  tabs: [{ id: 11, space: 1, place: "Loose", url: page, title: "Trails" }] }));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const p = spawn(APP, ["--use-mock-keychain", "--disable-backgrounding-occluded-windows"], { env: { ...process.env, VEIN_TEST: "1", VEIN_HOME: home } });
let out = "", err = "", mark = 0;
p.stdout.on("data", (d) => (out += d));
p.stderr.on("data", (d) => (err += d));
const done = new Promise((r) => p.on("exit", r));
const send = async (...cmds) => { mark = out.length; for (const c of cmds) { p.stdin.write(c + "\n"); await sleep(60); } };
const line = async (re) => { for (let i = 0; i < 400; i++) { if (re.test(out.slice(mark))) return; await sleep(30); } throw new Error(`timeout: ${re}`); };
const until = async (what, ok) => { for (let i = 0; i < 200; i++) { if (ok()) return; await sleep(30); } throw new Error(`timeout: ${what}`); };
const session = () => JSON.parse(readFileSync(join(data, "session.json"), "utf8"));
/// The window is not on the screen, so it draws only when an event comes.
const settle = async () => { for (let i = 0; i < 12; i++) await send(`move 640 ${30 + (i % 2)}`); };
const shot = async (name) => { if (process.env.SHOTS) { await settle(); await send(`shot ${process.env.SHOTS}-${name}.png`); await sleep(400); } };
// The window is 1280 x 820, so the panel is at 280, 119.
const at = (x, y) => `click ${280 + x} ${119 + y}`;

try {
  await line(/^event 1 11 0 T start/m);
  if (process.env.LOOK) await send(`look ${process.env.LOOK}`);
  await sleep(300);
  await send("menu Vein/Settings…");
  await settle();
  await shot("general");
  if (!process.env.LOOK) {
    // Dark, then light, then as macOS.
    await send(at(600, 110));
    await until("dark", () => session().look === 2);
    await send(at(450, 110));
    await line(/^event 7 0 \d*[02468]\b/m);
    await until("light", () => session().look === 1);
    await send(at(290, 110));
    await until("system", () => session().look === 0);
  }
  // The search and the blocker.
  await send(at(330, 274));
  await until("search", () => /^\? +https:\/\/duckduckgo\.com\/\?q=\{q\}$/m.test(readFileSync(binds, "utf8")));
  await send(at(670, 340));
  await until("blocker", () => session().unblocked?.includes("*"));
  await send(at(670, 402));
  await until("no sleeping tabs", () => session().awake === true);
  await shot("changed");
  // Quick words: add one, change it, delete one.
  const file = () => readFileSync(binds, "utf8");
  await send(at(90, 69));
  await settle();
  await send(at(250, 546), "text so", at(400, 546), "text stackoverflow.com/search?q={q}");
  await shot("words");
  await send("key return");
  await until("add", () => /^so https:\/\/stackoverflow\.com\/search\?q=\{q\}$/m.test(file()));
  await settle();
  // The new word is the last row. A word without an address says what is wrong.
  await send(at(250, 546), "text bad word", "key return");
  await shot("wrong");
  assert.doesNotMatch(file(), /bad/);
  await send("move 900 233", at(676, 114));
  await until("delete", () => /^gh off$/m.test(file()));
  // Shortcuts: record one, take one from another command, remove one.
  await send(at(90, 105));
  await settle();
  await send(at(674, 114));
  await shot("record");
  await send("key cmd+q");
  await sleep(200);
  await settle();
  await send("key cmd+shift+y");
  await until("record", () => /^key cmd\+shift\+y command-bar$/m.test(file()));
  await settle();
  await send(at(674, 154), "key cmd+w");
  await until("take", () => /^key cmd\+w edit-address$/m.test(file()) && !/ close-tab$/m.test(file()));
  await shot("keys");
  // A command of the menu bar closes the panel, and Vein stops to record. The next shortcut works as a shortcut.
  const before = file();
  await send(at(674, 154));
  await settle();
  await send("menu File/New Tab");
  await settle();
  await send("key cmd+l");
  await settle();
  assert.equal(file(), before);
  await send("key escape", "menu Vein/Settings…");
  await settle();
  // Escape and a click outside close the panel. The second command opens it again.
  await send("click 100 700");
  await settle();
  // The new shortcut works. The page gets the keys back.
  await send("key cmd+shift+y");
  await settle();
  await shot("after");
  await send("quit");
  assert.equal(await Promise.race([done, sleep(8000)]), 0);
  assert.doesNotMatch(out, /^ACTIVE/m, "the test took the focus");
  console.log("settings: ok");
} catch (e) {
  console.error(err, out.slice(-2500));
  throw e;
} finally {
  p.kill("SIGKILL");
  rmSync(home, { recursive: true, force: true });
}
