// Integration test: drives the real Vein.app against a local web server, in the background. Run: node tests/e2e.mjs
import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import reports from "../reports/worker.mjs";

const APP = new URL("../build/Vein.app/Contents/MacOS/Vein", import.meta.url).pathname;
const home = mkdtempSync(join(tmpdir(), "vein-e2e-"));
const hits = [];
// A page that asks the browser for its own "Sign in with Google" prompt (FedCM), and the service behind it.
const IDP = { "/idp.json": { accounts_endpoint: "/accounts", id_assertion_endpoint: "/token", login_url: "/login" }, "/accounts": { accounts: [{ id: "1", name: "Me", email: "me@example.test" }] } };
const SIGN_IN = `<script>navigator.credentials.get({ identity: { providers: [{ configURL: location.origin + "/idp.json", clientId: "vein" }] } })
  .then(() => "yes", (e) => e.name).then((end) => (document.title = "T /sign-in ended " + end))</script>`;
const web = createServer(async (q, r) => {
  hits.push(q.url);
  if (q.url === "/report") return r.writeHead((await reports.fetch(new Request(`http://${site}/`, { method: q.method, body: q, duplex: "half" }), hub)).status).end();
  if (q.url === "/icon.png") return r.end(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64"));
  if (IDP[q.url]) return r.setHeader("content-type", "application/json").end(JSON.stringify(IDP[q.url]));
  r.setHeader("content-type", "text/html");
  if (q.url === "/cookie") r.setHeader("set-cookie", "who=me; Max-Age=9999");
  const link = q.url === "/link" ? `<a href="/from-link" target="_blank" style="position:fixed;inset:0">open</a>` : "";
  if (q.url === "/ticker") return r.end(`<title>tick 0</title><script>let n = 0; setInterval(() => (document.title = "tick " + ++n), 100)</script>`);
  r.end(`<link rel="icon" href="/icon.png"><title>T ${q.url} ${q.headers.cookie ?? ""}</title>${link}<p>${q.url}${q.url === "/sign-in" ? SIGN_IN : ""}`);
}).listen(0, "127.0.0.1");
await new Promise((r) => web.once("listening", r));
const site = `127.0.0.1:${web.address().port}`;

// The real server for reports, with a false GitHub.
const issues = [], yes = { limit: async () => ({ success: true }) }, real = fetch;
const pictures = [], hub = { PICTURES: { put: async (name, bytes) => pictures.push([name, bytes]) }, REPO: "me/reports", APP_ID: "7", APP_KEY: generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs1", format: "pem" }), EACH: yes, ALL: yes };
globalThis.fetch = async (url, how) => {
  if (!String(url).startsWith("https://api.github.com/")) return real(url, how);
  if (hub.broken) return new Response("{}", { status: 500 });
  if (url.endsWith("/issues")) issues.push(JSON.parse(how.body));
  return new Response('{"id":5,"token":"T"}');
};

mkdirSync(join(home, ".config/vein"), { recursive: true });
writeFileSync(join(home, ".config/vein/binds"), `loc http://${site}/{}\nkey cmd+shift+d pin-tab\nbroken\n`);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, f) {
  const end = Date.now() + 8000;
  for (;;) {
    let v;
    try { v = await f(); } catch { v = false; }
    if (v) return v;
    if (Date.now() > end) throw new Error(`timeout: ${what}\n${JSON.stringify(state(), null, 1)}`);
    await sleep(30);
  }
}
const state = () => JSON.parse(readFileSync(join(home, "Library/Application Support/Vein/session.json"), "utf8"));
const tab = (path) => state().tabs.find((t) => t.url.endsWith(path));

function start() {
  const port = 20000 + Math.floor(Math.random() * 20000);
  const p = spawn(APP, ["--use-mock-keychain", "--disable-backgrounding-occluded-windows", `--remote-debugging-port=${port}`,
    `--host-resolver-rules=MAP plain.vein-test.com:80 ${site}, MAP plain.vein-test.com:443 127.0.0.1:65123`], { env: { ...process.env, VEIN_TEST: "1", VEIN_HOME: home, VEIN_TEST_REPORT: `http://${site}/report` } });
  let out = "", err = "";
  p.stdout.on("data", (d) => (out += d));
  p.stderr.on("data", (d) => (err += d));
  const done = new Promise((r) => p.on("exit", r));
  const app = {
    p, done, err: () => err, out: () => out,
    line: (re) => until(re, () => out.match(re)),
    async send(...cmds) { for (const c of cmds) { p.stdin.write(c + "\n"); await sleep(60); } },
    async open(text) { await app.send("key cmd+t", `text ${text}`, "key return"); },
    pages: async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).filter((t) => t.type === "page"),
    /// The answer of the page to this JavaScript.
    async js(path, expression) {
      const ws = new WebSocket((await app.pages()).find((t) => t.url.endsWith(path)).webSocketDebuggerUrl);
      await new Promise((yes, no) => { ws.onopen = yes; ws.onerror = no; });
      ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression, returnByValue: true } }));
      const answer = JSON.parse((await new Promise((r) => (ws.onmessage = r))).data);
      ws.close();
      return answer.result?.result.value;
    },
    async quit() { await app.send("quit"); assert.equal(await Promise.race([done, sleep(8000)]), 0); assert.doesNotMatch(err, /did not close|vein helper/); assert.doesNotMatch(out, /^ACTIVE/m, "the test took the focus"); },
  };
  return app;
}

// macOS kills an app that asks for one of these things without a text. Bluetooth: a passkey on a phone.
const plist = JSON.parse(execFileSync("plutil", ["-convert", "json", "-o", "-", join(APP, "../../Info.plist")]));
for (const thing of ["Camera", "Microphone", "Location", "BluetoothAlways"]) assert.ok(plist[`NS${thing}UsageDescription`], `Info.plist has no text for ${thing}`);

let app = start();
try {
  await app.line(/ready/);

  // A word bind from the user's file, then a typed address.
  await app.open("loc a/b");
  await until("bind page", () => tab("/a/b")?.title.startsWith("T /a/b"));
  // All pixels of the site icon are on the disk for the next start.
  await until("site icon", () => readFileSync(join(home, "Library/Application Support/Vein/Icons", site)).length === 64 * 64 * 4);

  // More keys than one turn takes: the last ones must not wait for the next key.
  await app.send("key cmd+t", "text loc one-two-three-four-five-six-seven-eight");
  await sleep(300);
  await app.send("key return");
  await until("long text", () => tab("/one-two-three-four-five-six-seven-eight"));
  await app.send("key cmd+w");
  await app.open(`${site}/cookie`);
  await until("typed page", () => tab("/cookie")?.title.startsWith("T /cookie"));

  // Shortcuts work while the page has the keyboard. The user's shortcut pins the tab.
  await app.send("key cmd+shift+d");
  await until("pin", () => tab("/cookie").place === "Pinned");

  // Group: ctrl+tab moves to the other tab, cmd+alt+g names a group for it.
  await app.send("key ctrl+tab", "key cmd+alt+g", "text work", "key return");
  await until("group", () => state().groups[0]?.name === "work" && tab("/a/b").place.Group?.id === state().groups[0].id);

  // A link with a new-tab target opens in the same group.
  await app.open("loc link");
  await until("link page", () => tab("/link")?.title.startsWith("T /link"));
  await app.send("key cmd+alt+g", "key return");
  await until("join group", () => tab("/link").place.Group);
  await app.send("click 700 400");
  await until("click on link", () => tab("/from-link"));
  assert.deepEqual(tab("/from-link").place, tab("/a/b").place);
  await until("link target loads", () => hits.includes("/from-link"));

  // Close stops the page itself, not only the row. Reopen brings it back.
  const before = (await app.pages()).length;
  await app.send("key cmd+w");
  await until("close", async () => !tab("/from-link") && (await app.pages()).length === before - 1);
  await app.send("key cmd+shift+t");
  await until("reopen", async () => tab("/from-link") && (await app.pages()).length === before);

  // A space has its own tabs.
  await app.send("key cmd+ctrl+n", "text Play", "key return");
  await until("space", () => state().spaces.length === 2 && state().space === state().spaces[1].id);
  await app.open("loc play");
  await until("tab in space", () => tab("/play")?.space === state().spaces[1].id);
  await app.send("key cmd+alt+left");
  await until("space switch", () => state().space === state().spaces[0].id);

  // A double-click on the empty top makes the window larger, and the next one brings its size back. One click does nothing, and a button there keeps its own clicks, also one that is off.
  const frame = async () => { const from = app.out().length; await app.send("frame"); return (await until("frame", () => app.out().slice(from).match(/^frame (.*) buttons/m)))[1]; };
  await app.send("frame 60 60 800 600");
  const small = await frame();
  for (const clicks of [["click 100 25"], ["click 225 25", "click 225 25"], ["click 196 25", "click 196 25"]]) { await app.send(...clicks); await sleep(700); assert.equal(await frame(), small, clicks[0]); }
  for (const at of ["100 25", "600 4"]) {
    await app.send(`click ${at}`, `click ${at}`); await until(`larger, ${at}`, async () => (await frame()) !== small); await sleep(700);
    await app.send(`click ${at}`, `click ${at}`); await until(`small again, ${at}`, async () => (await frame()) === small); await sleep(700);
  }

  // A site without HTTPS: Chromium asks first, and "Continue" opens the site.
  await app.open("http://plain.vein-test.com/plain");
  await until("the question before a site without HTTPS", () => app.js("/plain", "!!document.getElementById('proceed-button')"));
  assert.ok(!hits.includes("/plain"), "the site opened before the answer");
  // The button works only when the script of the page is ready.
  await until("site without HTTPS", async () => tab("/plain")?.title.startsWith("T /plain") || void await app.js("/plain", "document.getElementById('proceed-button')?.click()"));

  // Vein has no window for the sign-in prompt of Chromium, and Chromium crashed there. The page gets a "no" at once.
  await app.open("loc sign-in");
  await until("sign-in page", () => tab("/sign-in")?.title.startsWith("T /sign-in ended"));
  assert.equal(tab("/sign-in").title, "T /sign-in ended NotSupportedError");
  assert.ok(!hits.includes("/idp.json"), "Chromium still asks the sign-in service");
  await app.send("key cmd+w");

  // A page that fails keeps its address.
  await app.open("127.0.0.1:1/no");
  await until("error page", () => tab(":1/no")?.title === "Page did not open");
  await app.send("key cmd+w");
  await until("error closed", () => !tab(":1/no"));
  // A page that changes its title all the time. In a private tab nothing goes to the disk.
  const file = (name) => join(home, "Library/Application Support/Vein", name);
  const written = (name) => statSync(file(name), { bigint: true }).mtimeNs;
  const both = () => [written("session.json"), written("history.json")];
  await app.send("key cmd+shift+n");
  await app.open("loc ticker");
  await until("private ticker", () => hits.includes("/ticker"));
  // A title of an earlier page can still wait for its save.
  await sleep(6500);
  let old = both();
  await sleep(6000);
  assert.deepEqual(both(), old, "a title of a private tab caused a save");
  await app.send("key cmd+w", "key cmd+alt+left");

  // In a normal space the title is saved now and then, and the history only when it changed.
  await app.open("loc ticker");
  await until("ticker", () => tab("/ticker")?.title.startsWith("tick "));
  const saves = new Set();
  for (const end = Date.now() + 13000; Date.now() < end; await sleep(50)) saves.add(written("session.json"));
  // The first value is from before. Then at most one save in each 5 seconds.
  assert.ok(saves.size >= 2 && saves.size <= 4, `${saves.size - 1} saves in 13 seconds`);
  await app.send("key cmd+w");
  await sleep(6000);
  old = both();
  await app.send("key ctrl+tab");
  await until("a save for the tab switch", () => written("session.json") !== old[0]);
  assert.equal(written("history.json"), old[1], "the tab switch wrote the history");

  // A quit saves a title that still waits.
  await app.open("loc titled");
  await until("titled page", () => tab("/titled")?.title.startsWith("T /titled"));
  await sleep(6000);
  await app.js("/titled", "document.title = 'last title'");
  await sleep(300);
  assert.notEqual(tab("/titled").title, "last title", "the title did not wait");
  const saved = state();
  await app.quit();
  assert.equal(tab("/titled").title, "last title");
  assert.ok(JSON.parse(readFileSync(file("history.json"), "utf8")).some((v) => v.url.endsWith("/titled") && v.title === "last title"));

  // Restart: same tabs, and only the tab on the screen loads. Cookies are still there.
  hits.length = 0;
  app = start();
  await app.line(/ready/);
  await until("restore", async () => (await app.pages()).length === 1);
  await sleep(500);
  assert.equal(new Set(hits.filter((u) => u !== "/icon.png")).size, 1);
  assert.deepEqual(state().tabs.map((t) => t.url), saved.tabs.map((t) => t.url));
  await app.open("loc after");
  await until("cookie", () => tab("/after")?.title === "T /after who=me");

  // cmd+1 to cmd+8 go to a tab by its place in the sidebar, and cmd+9 to the last one. A pinned tab is first.
  await app.send("key cmd+ctrl+n", "text Nums", "key return");
  for (const name of ["one", "two", "pinned"]) {
    await app.open(`loc ${name}`);
    await until(name, () => tab(`/${name}`)?.title.startsWith(`T /${name}`));
  }
  await app.send("key cmd+shift+d");
  await until("pin", () => tab("/pinned").place === "Pinned");
  const active = () => state().spaces.find((s) => s.id === state().space).active;
  for (const [n, path] of [[2, "/one"], [3, "/two"], [1, "/pinned"], [9, "/two"]]) {
    await app.send(`key cmd+${n}`);
    await until(`cmd+${n}`, () => active() === tab(path).id);
  }
  // No tab has this number.
  await app.send("key cmd+5");
  await sleep(300);
  assert.equal(active(), tab("/two").id);
  // cmd+0 is still "Actual Size".
  const width = () => app.js("/two", "innerWidth");
  const full = await width();
  await app.send("key cmd+=");
  await until("zoom in", async () => (await width()) < full);
  await app.send("key cmd+0");
  await until("actual size", async () => (await width()) === full);
  assert.equal(active(), tab("/two").id);
  await app.send("sheet");
  await app.line(/^sheet$/m);
  await app.quit();

  // Vein asks one time about a crash, and sends what the user sees. The file of macOS has the name of the user and an address: they stay on this Mac.
  const logs = join(home, "Library/Logs/DiagnosticReports");
  mkdirSync(logs, { recursive: true });
  const crash = (path, why) => `{"name":"Vein"}\n${JSON.stringify({ procName: "Vein", procPath: path, captureTime: "2026-12-30 12:16:29.1480 -0800", bundleInfo: { CFBundleShortVersionString: "1.1.1" }, crashReporterKey: "KEY-OF-THIS-MAC",
    exception: { type: "EXC_CRASH", signal: "SIGABRT" }, termination: { namespace: "TCC", code: 0, details: [why] }, faultingThread: 1, usedImages: [{ name: "Vein" }],
    threads: [{}, { frames: [{ imageIndex: 0, imageOffset: 4096, symbol: "+[A b]" }] }] })}`;
  writeFileSync(join(logs, "Vein-2026-12-30-121633.ips"), crash(APP, "no text in /Users/somebody/x at https://secret.example/page"));
  // A crash of a different copy of Vein, and a file in a form that Vein does not know.
  writeFileSync(join(logs, "Vein-2026-12-30-121634.ips"), crash("/Applications/Other.app/Contents/MacOS/Vein", "of another copy"));
  writeFileSync(join(logs, "Vein-2026-12-30-121635.ips"), "no JSON");
  const asks = (title) => until(title, async () => { await app.send("sheet"); return app.out().includes(`sheet | ${title}`); });
  app = start();
  await app.line(/ready/);
  await asks("Vein stopped last time");
  await app.send("panel /dev/null");
  const shown = (await app.line(/^text (Vein \d[\s\S]*?0x1000.*)$/m))[1];
  assert.match(shown, /^Vein [\d.]+, macOS \d+\.\d+\.\d+, Chromium [\d.]+, \S+\n\nVein 1\.1\.1, 2026-12-30 12:16\nEXC_CRASH SIGABRT, TCC 0 \nno text in ~\/x at \(address\)\n0 Vein 0x1000 \+\[A b\]$/);
  await app.send("text I used a passkey");
  if (process.env.SHOTS) await app.send(`shot ${process.env.SHOTS}report.png`);
  // The server has a problem: Vein says it and keeps the words.
  hub.broken = true;
  await app.send("button Add a picture of this window", "button Send");
  await asks("The report was not sent");
  assert.equal(issues.length, 0);
  hub.broken = false;
  await app.send("button Send");
  await until("report", () => issues.length === 1);
  const [{ title, body }] = issues, [name, jpeg] = pictures.at(-1);
  assert.equal(title, "EXC_CRASH SIGABRT: I used a passkey");
  assert.equal(body, `\`\`\`text\nI used a passkey\n\`\`\`\n\n\`\`\`text\n${shown}\n\`\`\`\n\n[Picture of the window](http://${site}/${name}.jpg)`, `the report has only what the user saw: ${body}`);
  assert.ok(jpeg.length > 5000 && jpeg.length < 1e6, `the picture has ${jpeg.length} bytes`);
  if (process.env.SHOTS) { writeFileSync(`${process.env.SHOTS}sent.jpg`, jpeg); await sleep(500); await app.send(`shot ${process.env.SHOTS}thanks.png`); await sleep(500); }
  await app.quit();
  app = start();
  await app.line(/ready/);
  await sleep(1500);
  await app.send("sheet");
  await app.line(/^sheet$/m);
  await app.quit();
  console.log("e2e: ok");
} catch (e) {
  console.error(app.err());
  throw e;
} finally {
  app.p.kill("SIGKILL");
  web.close();
  web.closeAllConnections();
  rmSync(home, { recursive: true, force: true });
}
