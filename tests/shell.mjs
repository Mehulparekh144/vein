// Integration test of the Mac parts: menus, window, links from other apps. It drives the real Vein.app in the background.
// Run: node tests/shell.mjs [folder for pictures]
import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

const APP = new URL("../build/Vein.app/Contents/MacOS/Vein", import.meta.url).pathname;
const home = mkdtempSync(join(tmpdir(), "vein-shell-"));
const pics = process.argv[2];
const hits = [];
// Each load of a page gets a new number, so a test can see that a page did not load again.
const web = createServer((q, r) => {
  if (q.url === "/updates.json") return r.end(JSON.stringify({ macosarm64: { versions: [{ channel: "stable", files: [{ name: "cef_binary_1.2.3+gabc12+chromium-999.0.8.7_macosarm64_minimal.tar.bz2" }] }] } }));
  if (q.url !== "/favicon.ico") hits.push(q.url);
  r.setHeader("content-type", "text/html");
  r.end(`<title>${q.url} load ${hits.length}</title><p>${q.url}`);
}).listen(0, "127.0.0.1");
await new Promise((r) => web.once("listening", r));
const site = `127.0.0.1:${web.address().port}`;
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
const binds = (text) => { mkdirSync(join(home, ".config/vein"), { recursive: true }); writeFileSync(join(home, ".config/vein/binds"), text); };
const count = (text, re) => (text.match(re) ?? []).length;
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
    /// `more` = what the app prints a moment after the command.
    async send(cmd, more = /^/) {
      const from = out.length;
      p.stdin.write(cmd + "\n");
      await until(cmd, () => out.slice(from).includes(`ok ${cmd}\n`) && more.test(out.slice(from)));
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
const version = readFileSync(new URL("../package.blood", import.meta.url), "utf8").match(/version: "(.+)"/)[1];
assert.equal(plist.CFBundleShortVersionString, version);
assert.ok(readFileSync(`${res}Resources/Licenses.html`).length > 1e6);
assert.equal(readFileSync(`${res}Resources/mark.rgba`).length, 256 * 256 * 4);

binds("key cmd+shift+y close-tab\n");
let app = start();
try {
  await app.line(/ready/);

  // Context menu: rows, pictures, disabled and checked rows, a submenu, and the answer.
  const rows = String.raw`Pin Tab\tpin\n-\nMove to Group\tfolder\n>Work\t\tc\n>New Group…\tplus\nClose Tab\txmark\td`;
  let out = await app.send(`popup 7 ${rows}`, /event 41/);
  assert.match(out, /item Pin Tab\|\|image\nitem -\|\|.*\nitem Move to Group\|\|image\nitem Move to Group\/Work\|\|checked \nitem Move to Group\/New Group…\|\|image\nitem Close Tab\|\|disabled image\n/);
  assert.match(out, /event 41 7 4294967295 \n/);
  if (pics) await app.send(`menushot ${join(pics, "context-menu.png")}`);
  await app.send("choose Move to Group/New Group…");
  out = await app.send(`popup 8 ${rows}`, /event 41/);
  assert.deepEqual(out.match(/event 41 .*/g), ["event 41 8 4 "]);
  await app.send("choose Close Tab");
  out = await app.send(`popup 9 ${rows}`, /event 41/);
  assert.deepEqual(out.match(/event 41 .*/g), ["event 41 9 4294967295 "]);

  // Menu bar: the items, the user's shortcut, and no item for an action that does not exist.
  let menu = await app.send("menu");
  for (const item of ["Vein/Settings…|⌘,|", "Vein/Quit Vein|⌘Q|", "File/New Tab|⌘T|", "File/Close Tab|⇧⌘Y|", "Edit/Copy|⌘C|", "Edit/Find…|⌘F|", "Spaces/Next Space|⌥⌘→|", "Window/Minimize|⌘M|", "Help/Edit Quick Words and Shortcuts as Text||"])
    assert.ok(menu.includes(`item ${item}`), item);
  assert.doesNotMatch(menu, /\|⌘W\|/);
  if (pics) await app.send(`menushot ${join(pics, "menu-bar.png")}`);

  // An item runs its action once. A shortcut runs it once too, and the menu does not see the key.
  out = await app.send("menu File/New Tab");
  assert.match(out, /^done$/m);
  assert.equal(count(out, /event 40 0 0 command-bar/g), 1);
  // ⌘A goes to the text field, so the second text replaces the first.
  await app.send("text wrong");
  await app.send("key cmd+a");
  await app.send("text 127.0.0.1:1/from-menu");
  await app.send("key return");
  await until("tab from the menu", () => state().tabs.length === 1 && state().tabs[0].url.endsWith("127.0.0.1:1/from-menu"));
  await app.send("key cmd+shift+y");
  await until("close by shortcut", () => state().tabs.length === 0);
  assert.equal(count(app.out(), /event 4 .*cmd\+shift\+y/g), 1);
  assert.equal(count(app.out(), /event 40 /g), 1);

  // The Dock menu. It brings the window to the front, so Vein reads the changed binds file, and the menu shows the new shortcut.
  binds("key cmd+shift+u close-tab\n");
  await app.send("blur");
  assert.match(await app.send("dock"), /item New Tab\|\|.*\nitem New Space…\|\|/);
  out = await app.send("dock New Space…");
  assert.equal(count(out, /event 40 0 0 new-space/g), 1);
  await app.send("text Play");
  await app.send("key return");
  await until("space from the Dock", () => state().spaces.at(-1).name === "Play");
  assert.ok((await app.send("menu")).includes("item File/Close Tab|⇧⌘U|"));

  // Close hides the window. The page goes on, and Vein still runs actions. The Dock icon shows the window again.
  await app.send("menu File/New Tab");
  await app.send(`text ${site}/keep`);
  await app.send("key return");
  await until("page", () => state().tabs.at(-1).title === "/keep load 1");

  // While Vein records, one shortcut goes to event 43 and does nothing else: no action, no menu item, no key for the page.
  async function record(...keys) {
    const from = app.out().length;
    await app.send("record 1");
    for (const k of keys) await app.send(`key ${k}`);
    await until(`record ${keys}`, () => app.out().slice(from).includes("event 43 "));
    await sleep(100);
    return app.out().slice(from).match(/^event (4|40|43) .*/gm);
  }
  assert.deepEqual(await record("cmd+shift+u", "cmd+shift+u repeat"), ["event 43 0 0 cmd+shift+u"]);
  assert.deepEqual(await record("cmd+q", "cmd+q repeat"), ["event 43 0 0 cmd+q"]);
  // A key without a modifier, and a key that has no name in the binds file, do not end it.
  assert.deepEqual(await record("a", "cmd+f5", "ctrl+alt+shift+left"), ["event 43 0 0 ctrl+alt+shift+left"]);
  assert.deepEqual(await record("escape"), ["event 43 0 0 "]);
  // One shortcut ends it. The next one runs again.
  assert.deepEqual(await record("cmd+c", "cmd+s", "cmd+s"), ["event 43 0 0 cmd+c", "event 4 0 0 cmd+s", "event 4 0 0 cmd+s"]);
  await app.send("record 1");
  await app.send("record 0");
  await app.send("key cmd+s");
  await app.send("key cmd+s");
  assert.equal(count(app.out(), /event 43 /g), 5);
  assert.equal(count(app.out(), /event 4 0 0 cmd\+s$/gm), 4);

  await app.send("frame 60 70 900 600");
  assert.match(await app.send("close"), /visible 0/);
  await sleep(500);
  assert.equal(app.p.exitCode, null);
  assert.match(await app.send("dockclick"), /visible 1/);
  assert.match(await app.send("menu File/Close Window"), /^done$/m);
  assert.match(await app.send("dock New Tab"), /event 40 0 0 command-bar/);
  assert.match(await app.send("dockclick"), /visible 1/);
  await app.send(`text ${site}/more`);
  await app.send("key return");
  await until("page after close", () => state().tabs.at(-1).title === "/more load 2");
  assert.deepEqual(hits, ["/keep", "/more"]);

  // Quit works while the window is hidden, and the next start has the same place, size and tabs.
  await app.send("close");
  const tabs = state().tabs.length;
  await app.quit();
  app = start();
  await app.line(/ready/);
  assert.match(await app.send("frame"), /frame \{\{60, 70\}, \{900, 600\}\}/);
  assert.equal(state().tabs.length, tabs);
  // A place on a screen that is gone: Vein opens in the middle of the screen.
  await app.quit();
  writeFileSync(join(home, "Library/Application Support/Vein/window.json"), `{"x":90000,"y":90000,"w":800,"h":500}`);
  app = start();
  await app.line(/ready/);
  const [, x] = (await app.send("frame")).match(/frame \{\{(\d+), \d+\}, \{800, 500\}\}/);
  assert.ok(x < 9000);
  await app.quit();

  // A link from another app starts Vein: the address waits until Chromium runs.
  process.env.VEIN_TEST_URL = `http://${site}/early?a=1&b=%20x`;
  app = start();
  await app.line(/early 1/);
  await app.line(/ready/);
  await until("early link", () => hits.includes("/early?a=1&b=%20x") && state().tabs.at(-1).url.endsWith("/early?a=1&b=%20x"));
  // A link while Vein runs with a closed window: the window comes back with one new tab.
  await app.send("close");
  const had = state().tabs.length;
  await app.send(`openurl http://${site}/late`);
  await until("late link", () => state().tabs.length === had + 1 && hits.includes("/late"));
  assert.match(await app.send("dockclick"), /visible 1/);
  // An address with a script does nothing.
  assert.doesNotMatch(await app.send("openurl javascript:alert(1)"), /event 42/);
  assert.equal(count(app.out(), /event 42 /g), 2);
  // The About panel has the version of the app and of Chromium.
  assert.match(await app.send("menu Vein/About Vein"), /^done$/m);
  out = await app.send(`panel ${join(pics ?? home, "about.png")}`);
  assert.match(out, new RegExp(`text Version ${version}$`, "m"));
  assert.match(out, /text Chromium \d+\.\d+\.\d+\.\d+$/m);
  // Only a release build can become the default browser. The driver keeps the question away from macOS.
  assert.match(await app.send("menu Vein/Set as Default Browser…"), readFileSync(join(res, "Info.plist"), "utf8").includes("CFBundleURLTypes") ? /^default http\ndefault https\ndone$/m : /^not enabled$/m);
  await app.quit();

  // A newer Chromium shows at the bottom of the sidebar. A click runs the update in the Terminal.
  process.env.VEIN_TEST_UPDATES = `http://${site}/updates.json`;
  app = start();
  await app.line(/event 44 0 0 Update to Chromium 999\.0\.8\.7/);
  await app.line(/ready/);
  await app.send("frame 0 0 1280 820");
  await sleep(400);
  if (pics) await app.send(`shot ${join(pics, "update.png")}`);
  assert.match(await app.send("click 120 756", /open /), /^open file:.*\/tools\/update\.sh with Terminal\.app$/m);
  await app.quit();
  console.log("shell: ok");
} catch (e) {
  console.error(app.err());
  throw e;
} finally {
  app.p.kill("SIGKILL");
  web.close();
  web.closeAllConnections();
  rmSync(home, { recursive: true, force: true, maxRetries: 5 });
}
