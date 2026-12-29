// Integration test of the Mac parts: menus, window, links from other apps. It drives the real Vein.app in the background.
// Run: node tests/shell.mjs [folder for pictures]
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

const APP = new URL("../build/Vein.app/Contents/MacOS/Vein", import.meta.url).pathname;
const home = mkdtempSync(join(tmpdir(), "vein-shell-"));
const pics = process.argv[2];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, f) {
  const end = Date.now() + 8000;
  for (;;) {
    let v;
    try { v = await f(); } catch { v = false; }
    if (v) return v;
    if (Date.now() > end) throw new Error(`timeout: ${what}`);
    await sleep(20);
  }
}
const state = () => JSON.parse(readFileSync(join(home, "Library/Application Support/Vein/session.json"), "utf8"));

function start(...args) {
  const p = spawn(APP, ["--use-mock-keychain", "--disable-backgrounding-occluded-windows", ...args], { env: { ...process.env, VEIN_TEST: "1", VEIN_HOME: home } });
  let out = "", err = "";
  p.stdout.on("data", (d) => (out += d));
  p.stderr.on("data", (d) => (err += d));
  const done = new Promise((r) => p.on("exit", r));
  const app = {
    p, done, err: () => err, out: () => out,
    line: (re) => until(re, () => out.match(re)),
    // Sends one command and returns what the app printed for it.
    async send(cmd) {
      const from = out.length;
      p.stdin.write(cmd + "\n");
      await until(cmd, () => out.slice(from).includes(`ok ${cmd}\n`));
      await sleep(60);
      return out.slice(from);
    },
    async quit() { p.stdin.write("quit\n"); assert.equal(await Promise.race([done, sleep(8000)]), 0); assert.doesNotMatch(err, /did not close|vein helper/); assert.doesNotMatch(out, /^ACTIVE/m, "the test took the focus"); },
  };
  return app;
}

// The app has its icon and the mark.
const res = new URL("../build/Vein.app/Contents/", import.meta.url).pathname;
const plist = JSON.parse(execFileSync("plutil", ["-convert", "json", "-o", "-", `${res}Info.plist`]));
assert.equal(readFileSync(`${res}Resources/${plist.CFBundleIconFile}.icns`).subarray(0, 4).toString(), "icns");
assert.equal(readFileSync(`${res}Resources/mark.rgba`).length, 256 * 256 * 4);

let app = start();
try {
  await app.line(/ready/);

  // Context menu: rows, pictures, disabled and checked rows, a submenu, and the answer.
  const rows = String.raw`Pin Tab\tpin\n-\nMove to Group\tfolder\n>Work\t\tc\n>New Group…\tplus\nClose Tab\txmark\td`;
  let out = await app.send(`popup 7 ${rows}`);
  assert.match(out, /item Pin Tab\|\|image\nitem -\|\|.*\nitem Move to Group\|\|image\nitem Move to Group\/Work\|\|checked \nitem Move to Group\/New Group…\|\|image\nitem Close Tab\|\|disabled image\n/);
  assert.match(out, /event 41 7 4294967295 \n/);
  if (pics) await app.send(`menushot ${join(pics, "context-menu.png")}`);
  await app.send("choose Move to Group/New Group…");
  out = await app.send(`popup 8 ${rows}`);
  assert.deepEqual(out.match(/event 41 .*/g), ["event 41 8 4 "]);
  await app.send("choose Close Tab");
  out = await app.send(`popup 9 ${rows}`);
  assert.deepEqual(out.match(/event 41 .*/g), ["event 41 9 4294967295 "]);

  await app.quit();
  console.log("shell: ok");
} catch (e) {
  console.error(app.err());
  throw e;
} finally {
  app.p.kill("SIGKILL");
}
