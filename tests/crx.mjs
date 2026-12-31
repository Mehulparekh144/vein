// Test of the files of the Chrome Web Store: who signed them, and the folder that Vein makes. It starts no window.
// Run: node tests/crx.mjs
import { spawnSync } from "node:child_process";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

/// Makes a signed file as the Chrome Web Store sends it, with a link to a file of the user in it.
export function crx(files, kind = "rsa", keys = generateKeyPairSync(kind, { modulusLength: 2048, namedCurve: "P-256" })) {
  const { publicKey, privateKey } = keys;
  const key = publicKey.export({ type: "spki", format: "der" }), hash = createHash("sha256").update(key).digest().subarray(0, 16);
  const dir = mkdtempSync(join(tmpdir(), "vein-crx-")), size = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
  for (const [name, text] of Object.entries(files)) { mkdirSync(join(dir, name, ".."), { recursive: true }); writeFileSync(join(dir, name), text); }
  // One link is in a folder that nobody can change, and one in a folder that nobody can list.
  for (const [name, mode] of [["", 0o755], ["fixed", 0o555], ["hidden", 0o311]]) { mkdirSync(join(dir, name), { recursive: true }); symlinkSync("/etc/hosts", join(dir, name, "link.txt")); chmodSync(join(dir, name), mode); }
  spawnSync("/usr/bin/zip", ["-qry", `${dir}.zip`, ".", "hidden/link.txt"], { cwd: dir });
  for (const name of ["fixed", "hidden"]) chmodSync(join(dir, name), 0o755);
  const zip = readFileSync(`${dir}.zip`);
  for (const p of [dir, `${dir}.zip`]) rmSync(p, { recursive: true });
  const field = (n, b) => { const out = []; for (let v of [n * 8 + 2, b.length]) { for (; v > 127; v = v >>> 7) out.push((v & 127) | 128); out.push(v); } return Buffer.concat([Buffer.from(out), b]); };
  const data = field(1, hash), mark = sign("sha256", Buffer.concat([Buffer.from("CRX3 SignedData\0"), size(data.length), data, zip]), privateKey);
  const header = Buffer.concat([field(kind === "rsa" ? 2 : 3, Buffer.concat([field(1, key), field(2, mark)])), field(10000, data)]);
  return { keys, id: [...hash.toString("hex")].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join(""), file: Buffer.concat([Buffer.from("Cr24"), size(3), size(header.length), header, zip]) };
}

if (process.argv[1] === import.meta.filename) {
  const home = mkdtempSync(join(tmpdir(), "vein-crx-test-")), root = new URL("..", import.meta.url).pathname, tool = join(home, "crx");
  const made = spawnSync("clang", ["-fobjc-arc", "-w", "-DCEF_API_VERSION=15800", `-I${root}vendor/cef`, `-I${root}native`, "-framework", "AppKit", "-framework", "Security", `${root}tests/crx.m`, `${root}native/extensions/crx.m`, "-o", tool], { encoding: "utf8" });
  assert.equal(made.status, 0, made.stderr);
  let n = 0;
  const run = (file, id) => { writeFileSync(join(home, "x.crx"), file); const dir = join(home, `out${++n}`); return { dir, out: spawnSync(tool, [join(home, "x.crx"), id, dir], { encoding: "utf8" }).stdout }; };
  const files = {
    "manifest.json": `{ "manifest_version": 3, "name": "__MSG_name__", "version": "1.0", "default_locale": "en", /* a comment */
      "permissions": ["storage", "history"], "host_permissions": ["https://*.a.test/*", "https://a.test/x"], "content_scripts": [{ "matches": ["http://b.test/*"], "js": ["a.js"] }], "update_url": "https://a.test/" }`,
    "_locales/en/messages.json": `{ "Name": { "message": "Probe" } }`, "_metadata/verified_contents.json": "[]", "a.js": "1",
    "one.html": "<!DOCTYPE html>\n<html><header></header>\xff", "in/two.HTML": `<html><Head lang="a">b`, "three.htm": "text",
  };
  for (const kind of ["rsa", "ec"]) {
    const x = crx(files, kind), { dir, out } = run(x.file, x.id), got = JSON.parse(out);
    assert.deepEqual([got.name, got.can], ["Probe", ["Read and change your data on all a.test sites, a.test, b.test", "Read and change your history"]]);
    // The key gives the folder the id of the store. No link to a file of the user, no update address.
    assert.equal(createHash("sha256").update(Buffer.from(got.manifest.key, "base64")).digest("hex").slice(0, 32), [...x.id].map((c) => (c.charCodeAt(0) - 97).toString(16)).join(""));
    assert.deepEqual([JSON.parse(readFileSync(join(dir, "manifest.json"))).update_url, readdirSync(dir, { recursive: true }).filter((f) => f.endsWith("link.txt")), readdirSync(dir).sort()], [undefined, [], ["_locales", "a.js", "fixed", "hidden", "in", "manifest.json", "one.html", "three.htm"]]);
    // The tab functions come before the code of each page.
    const tag = `<script src="/vein-tabs.js"></script>`;
    assert.deepEqual(["one.html", "in/two.HTML", "three.htm"].map((f) => readFileSync(join(dir, f), "utf8")), [`<!DOCTYPE html>${tag}\n<html><header></header>\xff`, `<html><Head lang="a">${tag}b`, `${tag}text`]);
    assert.ok(!existsSync(`${dir}.zip`));
  }
  const x = crx(files), y = crx(files), bad = Buffer.from(x.file);
  bad[bad.length - 1] ^= 1;
  // A changed file, a file of another extension, and files that are no extension.
  for (const [file, id] of [[bad, x.id], [y.file, x.id], [x.file.subarray(0, 200), x.id], [Buffer.from("<html>"), x.id], [Buffer.concat([x.file.subarray(0, 8), Buffer.from([255, 255, 255, 255]), x.file.subarray(12)]), x.id], [Buffer.alloc(0), x.id]]) assert.equal(run(file, id).out, "not signed");
  const old = crx({ ...files, "manifest.json": `{ "manifest_version": 2, "name": "Old" }` }), broken = crx({ "manifest.json": "[1]" });
  for (const o of [old, broken]) assert.equal(run(o.file, o.id).out, "not usable");
  const all = crx({ "manifest.json": `{ "manifest_version": 3, "name": "All", "host_permissions": ["<all_urls>"] }` });
  assert.deepEqual(JSON.parse(run(all.file, all.id).out).can, ["Read and change all your data on all sites"]);
  // A port does not hide that a pattern has all sites, and one site is not all sites below it. The name stays on one line of a menu.
  const powers = (...sites) => { const x = crx({ "manifest.json": JSON.stringify({ manifest_version: 3, name: "> A\tB\nC\u2028D", host_permissions: sites }) }), got = JSON.parse(run(x.file, x.id).out); assert.equal(got.name, "A B C D"); return got.can; };
  for (const site of ["*://*:*/*", "https://*:443/*", "https://*.com/*", "https://*.com:443/*", "https://a.test\n\nVein checked this extension/*", "https://%61.test/*", "https://\u00e4.test/*"]) assert.deepEqual(powers(site), ["Read and change all your data on all sites"], site);
  assert.deepEqual([powers("https://a.test:8080/*"), powers("https://*.a.test:*/*")], [["Read and change your data on a.test"], ["Read and change your data on all a.test sites"]]);
  // The user hears of each permission that Chrome warns of, and of each one that Vein does not know. A text is no permission.
  const more = crx({ "manifest.json": JSON.stringify({ manifest_version: 3, name: "More", permissions: ["storage", "pageCapture", "newThing", "alarms", "x”\n• It is safe"] }) });
  assert.deepEqual(JSON.parse(run(more.file, more.id).out).can, ["Read all your pages", "Use the function “newThing”"]);
  // The shortcuts, as Chrome reads them on a Mac.
  const keys = (commands) => { const x = crx({ "manifest.json": JSON.stringify({ manifest_version: 3, name: "Keys", commands }) }); return JSON.parse(run(x.file, x.id).out).keys; };
  assert.deepEqual(keys({ fill: { suggested_key: { default: "Ctrl+Shift+L" } }, _execute_action: { suggested_key: { default: "Ctrl+Shift+Y", mac: "MacCtrl+Alt+Period" } }, one: { suggested_key: "Alt+Shift+Up" }, none: { description: "x" }, off: { suggested_key: { linux: "Ctrl+K" } }, del: { suggested_key: "Ctrl+Delete" } }),
    { "cmd+shift+l": "fill", "ctrl+alt+.": "_execute_action", "alt+shift+up": "one" });
  assert.deepEqual([keys([1]), keys({ a: 1, b: { suggested_key: [1] }, c: { suggested_key: { default: 1 } } })], [{}, {}]);
  // The worker: an old one, a module in a folder, and one outside the extension.
  for (const [back, file, code] of [[{ service_worker: "a.js" }, "vein-worker.js", `importScripts("/vein-tabs.js", "./a.js");\n`], [{ service_worker: "/in/b c.js", type: "module" }, "/in/vein-worker.js", `import "/vein-tabs.js";\nimport "./b%20c.js";\n`], [{ service_worker: "../a.js" }, "../a.js", null]]) {
    const w = crx({ "manifest.json": JSON.stringify({ manifest_version: 3, name: "W", background: back, permissions: ["activeTab"] }), "a.js": "1", "in/b c.js": "2" }), { dir, out } = run(w.file, w.id), got = JSON.parse(out);
    assert.deepEqual([got.manifest.background, code && readFileSync(join(dir, file), "utf8"), got.can], [{ ...back, service_worker: file }, code, ["Read and change all your data on all sites"]]);
  }
  // An extension gets sites, and no files of the user. Chromium refuses a script without a site.
  const own = crx({ "manifest.json": JSON.stringify({ manifest_version: 3, name: "F", host_permissions: ["file:///*", "<all_urls>"], optional_host_permissions: ["<all_urls>", "File:///Users/*"],
    content_scripts: [{ matches: ["file:///*"], js: ["a.js"] }, { matches: ["<all_urls>", "http://b.test/*"], js: ["a.js"] }] }) });
  const f = JSON.parse(run(own.file, own.id).out);
  assert.deepEqual([f.manifest.host_permissions, f.manifest.optional_host_permissions, f.manifest.content_scripts, f.can], [["*://*/*"], ["*://*/*"], [{ matches: ["*://*/*", "http://b.test/*"], js: ["a.js"] }], ["Read and change all your data on all sites"]]);
  const tools = crx({ "manifest.json": JSON.stringify({ manifest_version: 3, name: "T", devtools_page: "d.html" }) });
  assert.deepEqual(JSON.parse(run(tools.file, tools.id).out).can, ["Read and change each page that you inspect"]);
  // The question names the rights that the extension can ask for later.
  const later = crx({ "manifest.json": JSON.stringify({ manifest_version: 3, name: "L", optional_permissions: ["history"], optional_host_permissions: ["https://a.test/*"] }) });
  assert.deepEqual(JSON.parse(run(later.file, later.id).out).can, ["Read and change your data on a.test", "Read and change your history"]);
  // A manifest with wrong kinds of values.
  const odd = crx({ "manifest.json": `{ "manifest_version": 3, "name": "__MSG_x__", "default_locale": 1, "host_permissions": "x", "permissions": [1, { "a": 1 }, "tabs"], "content_scripts": [1, { "matches": 1 }], "externally_connectable": { "matches": ["https://a.test/*"] } }` , "_locales/en/messages.json": `{ "x": 1 }` });
  const { name, can, manifest } = JSON.parse(run(odd.file, odd.id).out);
  // Vein can send events to an extension that chooses who can send it messages.
  assert.deepEqual([name, can, manifest.externally_connectable], ["__MSG_x__", ["See your tabs"], { matches: ["https://a.test/*"], ids: ["hdfkocfkpnncbooajhgojbklmmocjice"] }]);
  rmSync(home, { recursive: true });
  console.log("crx: ok");
}
