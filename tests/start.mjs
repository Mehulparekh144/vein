// Integration test of the start screen and the empty private space, with the mouse, in the real Vein.app. Run: node tests/start.mjs
// SHOTS=prefix also takes pictures.
import { execFileSync, spawn } from "node:child_process";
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
/// The pixels of a box in the window, in points. sips makes a file without compression from the picture.
const pixels = async (x, y, w, h) => {
  const png = join(home, "shot.png"), bmp = join(home, "shot.bmp");
  await send(`shot ${png}`);
  await sleep(400);
  execFileSync("sips", ["-s", "format", "bmp", png, "--out", bmp], { stdio: "ignore" });
  const b = readFileSync(bmp), start = b.readUInt32LE(10), width = b.readInt32LE(18), height = b.readInt32LE(22), px = b.readUInt16LE(28) / 8;
  const scale = width / 1280, row = Math.ceil((width * px) / 4) * 4;
  const list = [];
  for (let j = y * scale; j < (y + h) * scale; j++) for (let i = x * scale; i < (x + w) * scale; i++) {
    const at = start + (height > 0 ? height - 1 - j : j) * row + i * px;
    list.push([b[at + 2], b[at + 1], b[at]]);
  }
  return list;
};

try {
  await line(/^ready/m);
  // The logo is white. It must be there without a move of the mouse.
  await sleep(500);
  const logo = Math.max(...(await pixels(735, 240, 50, 70)).map((c) => Math.min(...c)));
  assert.ok(logo > 240, `no logo on the first screen: ${logo}`);
  // A space without tabs has the plus of "New Tab" and no line above it.
  const tint = async (y) => Math.max(...(await pixels(16, y, 4, 6)).map((c) => Math.max(...c) - Math.min(...c)));
  const [above, plus] = [await tint(96), await tint(108)];
  assert.ok(plus > above + 40, `a line above the plus: ${above} and ${plus}`);
  if (process.env.LOOK) await send(`look ${process.env.LOOK}`);
  await sleep(500);
  await settle();
  await shot("fresh");
  // A quick word gives the bar the colors of its site: a line below the text. It fades at both ends.
  const line_of = async (word) => {
    await send("key cmd+t", `text ${word}`);
    for (let i = 0; i < 3; i++) await settle();
    await shot(`word-${word}`);
    const strong = async (x) => (await pixels(x, 184, 4, 8)).sort((a, b) => Math.max(...b) - Math.min(...b) - Math.max(...a) + Math.min(...a))[0];
    const parts = [await strong(524), await strong(751)];
    await send("key escape");
    await settle();
    return parts.map((c) => (Math.max(...c) - Math.min(...c) > 50 ? "color" : "none")).join();
  };
  assert.equal(await line_of("google"), "color,color");
  assert.equal(await line_of("googled"), "none,none");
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
