// Integration test of tools/update.sh: it builds, tests and installs the real Vein into a folder in build/. Only the server with the Chromium builds is local.
// Run: node tests/update.mjs
import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";

const top = new URL("..", import.meta.url).pathname;
const pin = () => readFileSync(join(top, "tools/cef.pin"), "utf8");
const was = pin();
const now = was.split(" ")[0];
const file = (chromium, kind = "minimal", end = "xz") => `cef_binary_1.2.3+gabc12+chromium-${chromium}_macosarm64_${kind}.tar.${end}`;
const build = (channel, name) => ({ channel, files: [{ type: "minimal", name }] });
let list, body = "not an archive";
const web = createServer((q, r) => {
  if (q.url === "/index.json") return r.end(JSON.stringify(list));
  r.end(q.url.endsWith(".sha256") ? "0".repeat(64) : body);
}).listen(0, "127.0.0.1");
await new Promise((r) => web.once("listening", r));

// The choice of the build. The list has the newest file first, and that can be an old Chromium.
mkdirSync(join(top, "build"), { recursive: true });
execFileSync(join(top, "tools/fetch-cef.sh"));
execFileSync("clang", ["-fobjc-arc", "-Ivendor/cef", "-framework", "Foundation", "tools/newest.m", "-o", "build/newest"], { cwd: top });
const pick = (versions, ...how) => execFileSync(join(top, "build/newest"), how, { input: JSON.stringify({ macosarm64: { versions } }) }).toString().trim() || null;
const chromium = now.match(/chromium-([\d.]+)/)[1];
assert.equal(pick([build("stable", file("100.0.1.1")), build("stable", now)]), null, "an old Chromium");
assert.equal(pick([build("beta", file("999.0.1.1", "beta_minimal"))]), null, "a beta");
assert.equal(pick([build("beta", file("999.0.1.1", "beta_minimal")), build("stable", now)], "beta"), file("999.0.1.1", "beta_minimal"), "a beta that the user wants");
assert.equal(pick([build("stable", file("999.0.1.1", "minimal", "bz2"))]), file("999.0.1.1", "minimal", "bz2"), "the old archive format");
assert.equal(pick([build("stable", file("999.0.1.1", "client"))]), null, "another kind of file");
assert.equal(pick([build("stable", file("999.0.1.1;id"))]), null, "a name that is a command");
assert.equal(pick([build("stable", file("999.0.9.9")), build("stable", file("999.0.10.1")), build("stable", file("999.0.8.1"))]), file("999.0.10.1"), "10 is more than 9");
for (const bad of ["", "[]", "{}", '{"macosarm64":{"versions":[]}}', "<html>"]) assert.throws(() => execFileSync(join(top, "build/newest"), { input: bad, stdio: "pipe" }), `not a list: ${bad}`);

// A program with the name of the installed Vein. It runs until the test ends it.
const apps = mkdtempSync(join(top, "build/apps-"));
const old = join(apps, "Vein.app/Contents/MacOS");
mkdirSync(old, { recursive: true });
writeFileSync(join(apps, "wait.c"), "#include <unistd.h>\nint main(void) { return sleep(900); }\n");
execFileSync("clang", [join(apps, "wait.c"), "-o", join(old, "Vein")]);

// A Mac with a certificate of Apple. The real signature stays without one, and the log tells which one the script wanted.
const bin = join(apps, "bin"), log = join(apps, "signs"), key = "A1B2".repeat(10);
mkdirSync(bin);
writeFileSync(join(bin, "security"), `#!/bin/sh\necho '  1) ${"F".repeat(40)} "Apple Distribution: T (T1)"'\necho '  2) ${key} "Apple Development: T (T1)"'\necho '     2 valid identities found'\n`, { mode: 0o755 });
writeFileSync(join(bin, "codesign"), `#!/bin/sh\necho "$*" >> '${log}'\nfor a; do shift; [ "$a" = ${key} ] && a=-; set -- "$@" "$a"; done\nexec /usr/bin/codesign "$@"\n`, { mode: 0o755 });

function update() {
  const p = spawn(join(top, "tools/update.sh"), { env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, VEIN_APPS: apps, CEF_HOST: `http://127.0.0.1:${web.address().port}` } });
  const run = { out: "", done: new Promise((r) => p.on("exit", r)) };
  for (const s of [p.stdout, p.stderr]) s.on("data", (d) => (run.out += d));
  return run;
}

// A download that is not the promised file stops the update.
list = { macosarm64: { versions: [build("stable", file("999.0.1.1"))] } };
let run = update();
assert.notEqual(await run.done, 0);
assert.match(run.out, /The installed Vein did not change/);
assert.equal(pin(), was);
assert.ok(existsSync(join(top, "vendor/cef/.sha")), "the old Chromium is still there");
assert.ok(!existsSync(join(apps, "Vein.app/Contents/Info.plist")));

// The full way. The open Vein keeps its files until it quits.
const vein = spawn(join(old, "Vein"));
list = { macosarm64: { versions: [build("stable", now)] } };
run = update();
while (!run.out.includes("Quit the open Vein")) {
  if (await Promise.race([run.done, new Promise((r) => setTimeout(r, 200, "runs"))]) !== "runs") throw new Error(run.out);
}
assert.ok(!existsSync(join(apps, "Vein.app/Contents/Info.plist")), "the app changed below the open Vein");
vein.kill();
assert.equal(await run.done, 0, run.out);
execFileSync("codesign", ["--verify", "--deep", join(apps, "Vein.app")]);
// Without the compression the app has about 280 MB, and with all languages 350 MB.
const [size] = execFileSync("du", ["-sm", join(apps, "Vein.app")]).toString().split("\t");
assert.ok(size < 200, `the installed app is small: ${size} MB`);
const signs = readFileSync(log, "utf8").split("\n").filter((l) => l.startsWith("--force"));
assert.deepEqual(signs.map((l) => l.includes(`-s ${key} `)), [...Array(7).fill(false), ...Array(7).fill(true)], "the test copy has no certificate, and the installed one has it");
const plist = JSON.parse(execFileSync("plutil", ["-convert", "json", "-o", "-", join(apps, "Vein.app/Contents/Info.plist")]));
assert.ok(plist.CFBundleURLTypes, "the installed Vein can open web links");
assert.equal(`${plist.VeinSource}/`, top, "the installed Vein can start its next update");
assert.ok(existsSync(join(top, "build/Vein.old/Contents/MacOS/Vein")), "the old Vein is kept");
assert.equal(pin(), was);

web.close();
// The installed copy shows its window, so no other test may find it. `tools/bundle.sh` makes the test copy again.
console.log(`ok: update of Chromium ${chromium}`);
process.exit(0);
