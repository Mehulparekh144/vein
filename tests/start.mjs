// Integration test of the start screen and the empty private space, with the mouse, in the real Vein.app. Run: node tests/start.mjs
// SHOTS=prefix also takes pictures.
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

const APP = process.env.APP ?? new URL("../build/Vein.app/Contents/MacOS/Vein", import.meta.url).pathname;
const home = mkdtempSync(join(tmpdir(), "vein-start-"));
const web = createServer((q, r) => r.writeHead(200, { "content-type": "text/html" }).end("<title>T go</title>")).listen(0, "127.0.0.1");
await new Promise((r) => web.once("listening", r));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const p = spawn(APP, ["--use-mock-keychain", "--disable-backgrounding-occluded-windows"], { env: { ...process.env, VEIN_TEST: "1", VEIN_HOME: home } });
let out = "", err = "", mark = 0;
p.stdout.on("data", (d) => (out += d));
p.stderr.on("data", (d) => (err += d));
const done = new Promise((r) => p.on("exit", r));
const send = async (...cmds) => { mark = out.length; for (const c of cmds) { p.stdin.write(c + "\n"); await sleep(60); } };
const line = async (re) => { for (let i = 0; i < 400; i++) { if (re.test(out.slice(mark))) return; await sleep(30); } throw new Error(`timeout: ${re}`); };
/// The window is not on the screen, so it draws only when an event comes.
const settle = async () => { for (let i = 0; i < 12; i++) await send(`move 760 ${30 + (i % 2)}`); };
const shot = async (name) => { if (process.env.SHOTS) { await settle(); await send(`shot ${process.env.SHOTS}-${name}.png`); await sleep(400); } };

try {
  await line(/^ready/m);
  if (process.env.LOOK) await send(`look ${process.env.LOOK}`);
  await sleep(500);
  await settle();
  await shot("fresh");
  // The first row opens the command bar.
  await send("click 760 440", `text http://127.0.0.1:${web.address().port}/`, "key return");
  await line(/^event 1 \d+ 0 T go/m);
  // After the first page the screen is short.
  await send("key cmd+w");
  await settle();
  await shot("short");
  // The private space says what it does.
  await send("key cmd+shift+n");
  await settle();
  await shot("private");
  await send("quit");
  assert.equal(await Promise.race([done, sleep(8000)]), 0);
  assert.doesNotMatch(out, /^ACTIVE/m, "the test took the focus");
  assert.doesNotMatch(readFileSync(join(home, "Library/Application Support/Vein/session.json"), "utf8"), /Private/);
  console.log("start: ok");
} catch (e) {
  console.error(err, out.slice(-2500));
  throw e;
} finally {
  p.kill("SIGKILL");
  web.close();
  web.closeAllConnections();
  rmSync(home, { recursive: true, force: true });
}
