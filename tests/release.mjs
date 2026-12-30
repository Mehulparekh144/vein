// Integration test of the update inside Vein: an old copy gets a new one from a disk image, replaces itself and keeps its tabs. Only GitHub and the `open` command are false.
// Run: node tests/release.mjs [folder for pictures]
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

const top = new URL("..", import.meta.url).pathname, pics = process.argv[2];
const dir = mkdtempSync(join(tmpdir(), "vein-release-")), apps = join(dir, "apps"), bin = join(dir, "bin"), log = join(dir, "opened");
const app = join(apps, "Vein.app"), plist = (a) => join(a, "Contents/Info.plist");
const version = (a) => execFileSync("/usr/libexec/PlistBuddy", ["-c", "Print CFBundleShortVersionString", plist(a)]).toString().trim();
for (const d of [apps, bin, join(dir, "next")]) mkdirSync(d);

// The new version is this build with another number, in a disk image as `tools/dmg.sh` makes it.
const next = join(dir, "next/Vein.app"), image = join(dir, "Vein.dmg");
execFileSync("cp", ["-Rc", join(top, "build/Vein.app"), next]);
execFileSync("/usr/libexec/PlistBuddy", ["-c", "Set CFBundleShortVersionString 99.0.0", plist(next)]);
execFileSync("codesign", ["--force", "-o", "runtime", "--entitlements", join(top, "tools/vein.entitlements"), "-s", "-", next], { stdio: "ignore" });
execFileSync("hdiutil", ["create", "-quiet", "-fs", "HFS+", "-volname", "Vein", "-format", "ULFO", "-srcfolder", join(dir, "next"), image]);
const fresh = () => { rmSync(app, { recursive: true, force: true }); execFileSync("cp", ["-Rc", join(top, "build/Vein.app"), app]); };
// Nothing of a test may come to the front, so the new Vein starts only when the test starts it. `mv` can fail as it does when macOS protects the app.
writeFileSync(join(bin, "open"), `#!/bin/sh\necho "$1" >> '${log}'\n`, { mode: 0o755 });
writeFileSync(join(bin, "mv"), `#!/bin/sh\ncase "$1" in */Update/Vein) [ -e '${dir}/protect' ] && exit 1;; esac\nexec /bin/mv "$@"\n`, { mode: 0o755 });

const good = `sha256:${createHash("sha256").update(readFileSync(image)).digest("hex")}`;
let release, got = 0;
const web = createServer((q, r) => {
  if (q.url === "/latest") return r.end(typeof release === "string" ? release : JSON.stringify(release));
  if (q.url === "/Vein.dmg") { got++; return r.end(readFileSync(image)); }
  r.setHeader("content-type", "text/html");
  r.end(`<title>T ${q.url}</title>`);
}).listen(0, "127.0.0.1");
await new Promise((r) => web.once("listening", r));
const site = `http://127.0.0.1:${web.address().port}`;
const says = (tag, digest) => ({ tag_name: tag, assets: [{ name: "Vein.dmg", digest, browser_download_url: `${site}/Vein.dmg` }] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, f) {
  const end = Date.now() + 30000;
  for (;;) {
    let v;
    try { v = await f(); } catch { v = false; }
    if (v) return v;
    if (Date.now() > end) throw new Error(`timeout: ${what}\n${run?.out.slice(-2000)}`);
    await sleep(30);
  }
}

let run;
function start(home) {
  const p = spawn(join(app, "Contents/MacOS/Vein"), ["--use-mock-keychain", "--disable-backgrounding-occluded-windows", "--host-resolver-rules=MAP *.pages.dev 127.0.0.1:9"],
    { env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, VEIN_TEST: "1", VEIN_HOME: home, VEIN_TEST_RELEASE: `${site}/latest` } });
  run = { p, home, out: "", done: new Promise((r) => p.on("exit", r)) };
  p.stdout.on("data", (d) => (run.out += d));
  const app_ = run;
  Object.assign(run, {
    data: (x) => join(home, "Library/Application Support/Vein", x),
    async send(...cmds) { for (const c of cmds) { const at = app_.out.length; p.stdin.write(c + "\n"); await until(c, () => app_.out.slice(at).includes(`ok ${c}\n`)); await sleep(80); } },
    /// Looks for a new version. The look before this one can still run, so it asks until it gets another answer.
    async ask(text) {
      do { await sleep(100); app_.out = ""; await app_.send("menu Vein/Update Vein…"); }
      while ((await app_.line(new RegExp(`^event 44 0 1 (${text}|Vein looks for a new version now)`, "m")))[1].startsWith("Vein looks"));
    },
    line: (re) => until(re, () => app_.out.match(re)),
    async end() { assert.equal(await Promise.race([app_.done, sleep(10000)]), 0, `Vein did not end\n${app_.out.slice(-1500)}`); },
    async quit() { p.stdin.write("quit\n"); await app_.end(); },
  });
  return run;
}
const home = () => mkdtempSync(join(dir, "home-"));
const FRAME = "frame 0 0 1000 640", LINE = "click 120 576"; // the line at the bottom of the sidebar. The end of the input follows: a thread that waits for it blocks the end of Vein

try {
  // A file that is not the promised one, answers that are no release, and a release that is not newer change nothing.
  fresh();
  release = says("v99.0.0", good.replace(/.$/, (c) => (c === "0" ? "1" : "0")));
  let v = start(home());
  await v.line(/^ready/m);
  await until("the download", () => got === 1);
  await until("no rest of the false file", () => !existsSync(v.data("Update")));
  for (const [answer, text] of [[says("v99.0.0", good.replace(/.$/, "x")), "Vein 99\\.0\\.0 did not download"], ["<html>", "GitHub did not answer"], [says("v99.0.0;id", good), "GitHub did not answer"],
    [{ tag_name: "v99.0.0", assets: [] }, "The new version is not complete"], [says("v0.0.1", good), `Vein ${version(app)} is the newest version`]]) {
    release = answer;
    await v.ask(text);
  }
  assert.doesNotMatch(v.out, /^event 44 0 0/m);
  await v.quit();

  // The real one. One click, and the new version is there with the same tabs.
  release = says("v99.0.0", good);
  v = start(home());
  await v.line(/^event 44 0 0 Update to Vein 99\.0\.0\. Vein restarts, and your tabs stay\.$/m);
  await v.send(FRAME, "key cmd+t", `text ${site}/mine`, "key return");
  await v.line(/^event 1 \d+ 0 T \/mine$/m);
  if (pics) { await sleep(500); await v.send(`shot ${join(pics, "release.png")}`); }
  v.p.stdin.end(LINE + "\n");
  await v.end();
  await until("the new version starts", () => existsSync(log) && readFileSync(log, "utf8") === `${app}\n`);
  assert.equal(version(app), "99.0.0");
  execFileSync("codesign", ["--verify", "--deep", "--strict", app]);
  v = start(v.home);
  await v.line(/^event 1 \d+ 0 T \/mine$/m);
  await until("the old version is gone", () => !existsSync(v.data("Update")));
  await v.ask("Vein 99\\.0\\.0 is the newest version");
  await v.quit();

  // macOS stops the change: the old version comes back, and the user can download the new one. It does not load the file again.
  fresh();
  writeFileSync(join(dir, "protect"), "");
  v = start(home());
  await v.line(/^event 44 0 0 Update to/m);
  await v.send(FRAME);
  await sleep(400);
  v.p.stdin.end(LINE + "\n");
  await v.end();
  await until("the old version starts", () => readFileSync(log, "utf8") === `${app}\n${app}\n`);
  assert.notEqual(version(app), "99.0.0");
  const files = got;
  v = start(v.home);
  await v.line(/^event 44 0 0 Vein 99\.0\.0 is here\. Click to download it\.$/m);
  await v.send(FRAME);
  await sleep(400);
  await v.send(LINE);
  await until("the website", () => JSON.parse(readFileSync(v.data("session.json"), "utf8")).tabs.some((t) => t.url === "https://getvein.pages.dev/"));
  await v.quit();

  // Vein cannot change its folder: it says so and does not download.
  chmodSync(apps, 0o555);
  v = start(home());
  await v.line(/^event 44 0 0 Vein 99\.0\.0 is here\. Click to download it\.$/m);
  assert.equal(got, files);
  await v.quit();
  console.log("release: ok");
} finally {
  run?.p.kill("SIGKILL");
  web.close();
  web.closeAllConnections();
  chmodSync(apps, 0o755);
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
}
