// Measures the speed of the real Vein.app in the background, about one minute. Run: node tests/speed.mjs [Vein.app ...]
// More than one app = the starts alternate, so both see the same load of the Mac.
import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const apps = process.argv.length > 2 ? process.argv.slice(2) : [new URL("../build/Vein.app", import.meta.url).pathname];
const STARTS = +(process.env.STARTS ?? 10), REST = 20;
const now = () => performance.timeOrigin + performance.now();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, f) => { for (let i = 0; i < 6000; i++) { if (await f()) return; await sleep(5); } throw new Error(`timeout: ${what}`); };

/// Each page tells the server when its first text and its first frame after a tab switch are ready.
const seen = [];
const web = createServer((q, r) => {
  if (q.method === "POST") { const [, what, at] = q.url.split("/"); seen.push({ host: q.headers.host.split(".")[0], what, at: +at }); return r.end(); }
  r.setHeader("content-type", "text/html");
  r.end(`<!doctype html><title>${q.headers.host}</title><script>
    const tell = (what, at) => navigator.sendBeacon("/" + what + "/" + (performance.timeOrigin + at));
    new PerformanceObserver((l) => l.getEntriesByName("first-contentful-paint").forEach((e) => tell("paint", e.startTime))).observe({ type: "paint", buffered: true });
    document.onvisibilitychange = () => document.hidden || requestAnimationFrame(() => setTimeout(() => tell("shown", performance.now())));
  </script><h1>${q.headers.host}</h1>${"<p>Some words for a page of a normal size, with a <a href=/x>link</a>.</p>".repeat(300)}`);
}).listen(0, "127.0.0.1");
await new Promise((r) => web.once("listening", r));
const site = (i) => `http://site${i}.example:${web.address().port}`;

/// The files of a user with history, icons and 100 tabs in three groups. Tab 1 is on the screen.
const root = mkdtempSync(join(tmpdir(), "vein-speed-")), files = join(root, "files"), data = join(files, "Library/Application Support/Vein");
mkdirSync(join(data, "Icons"), { recursive: true });
for (let i = 1; i <= 100; i++) writeFileSync(join(data, "Icons", site(i).slice(7)), Buffer.alloc(64 * 64 * 4, i * 2));
writeFileSync(join(data, "history.json"), JSON.stringify(Array.from({ length: 5000 }, (_, i) => ({ url: `https://www.host${i % 400}.com/some/path/${i}`, title: `The title of the page with the number ${i}`, count: 1 + i % 9, last: i }))));
writeFileSync(join(data, "session.json"), JSON.stringify({
  spaces: [{ id: 901, name: "Home", active: 1 }, { id: 902, name: "Work", active: 21, hue: 4 }], groups: [903, 904, 905].map((id) => ({ id, space: 901, name: `G${id}`, open: true })),
  tabs: Array.from({ length: 100 }, (_, i) => ({ id: i + 1, space: i === 20 ? 902 : 901, place: i > 40 && i < 71 ? { Group: { id: 903 + i % 3 } } : "Loose", url: `${site(i + 1)}/`, title: `The title of tab ${i + 1}` })),
  space: 901, next_id: 1000, closed: [] }));

const homes = new Map();
async function start(app) {
  if (!homes.has(app)) { homes.set(app, join(root, `home${homes.size}`)); cpSync(files, homes.get(app), { recursive: true }); }
  seen.length = 0;
  const from = now();
  const p = spawn(join(app, "Contents/MacOS/Vein"), ["--use-mock-keychain", "--disable-backgrounding-occluded-windows", "--host-resolver-rules=MAP *.example 127.0.0.1"], { env: { ...process.env, VEIN_TEST: "1", VEIN_HOME: homes.get(app) } });
  let out = "";
  p.stdout.on("data", (d) => (out += d));
  p.stderr.on("data", () => {});
  const done = new Promise((r) => p.on("exit", r));
  await until("first page", () => seen.some((s) => s.what === "paint") && /^ready/m.test(out));
  return {
    from, pid: p.pid, out: () => out, times: { window: +out.match(/^window (\d+)/m)[1], chromium: +out.match(/^ready (\d+)/m)[1], paint: seen[0].at - from },
    async send(c) { const n = out.length; p.stdin.write(c + "\n"); await until(c, () => out.slice(n).includes(`ok ${c}`)); return n; },
    async quit() { p.stdin.write("quit\n"); await Promise.race([done, sleep(8000)]); p.kill("SIGKILL"); },
  };
}

const table = new Map();
const add = (app, name, unit, x) => { const k = `${name}|${unit}`; if (!table.has(k)) table.set(k, new Map()); const m = table.get(k); if (!m.has(app)) m.set(app, []); m.get(app).push(x); };

try {
  for (let i = -1; i < STARTS; i++) for (const app of apps) {
    const v = await start(app);
    // The first start of a new home makes the Chromium files.
    if (i >= 0) { add(app, "Start to window", "ms", v.times.window); add(app, "Start to running Chromium", "ms", v.times.chromium); add(app, "Start to first page paint", "ms", v.times.paint); }
    await sleep(300);
    await v.quit();
  }
  for (const app of apps) {
    const v = await start(app);
    await sleep(1500);
    /// The app and its helpers: memory as Activity Monitor shows it, CPU seconds and wake-ups.
    const all = () => { const t = execFileSync("ps", ["-axo", "pid=,ppid=,time="]).toString().trim().split("\n").map((l) => l.trim().split(/\s+/)); return t.filter((x) => +x[0] === v.pid || +x[1] === v.pid); };
    const memory = () => { const ids = new Set(all().map((x) => x[0])); return execFileSync("top", ["-l", "1", "-stats", "pid,mem"]).toString().split("\n").map((l) => l.trim().split(/\s+/)).filter((x) => ids.has(x[0]))
      .reduce((s, x) => s + parseFloat(x[1]) * { K: 1 / 1024, M: 1, G: 1024 }[x[1].replace(/[\d.+-]/g, "")[0]], 0); };
    const cpu = () => all().reduce((s, x) => s + x[2].split(":").reduce((a, b) => a * 60 + +b, 0), 0);
    add(app, "Memory, 1 tab", "MB", memory());
    // The test window draws only when an event comes. The moves over the sidebar end the fade of the last bar.
    for (let i = 0; i < 30; i++) {
      const n = await v.send("bar");
      await until("bar", () => /^bar/m.test(v.out().slice(n)));
      add(app, "cmd+t to the bar", "ms", +v.out().slice(n).match(/^bar ([\d.]+)/m)[1]);
      await sleep(120);
      await v.send("key cmd+t");
      for (let k = 0; k < 8; k++) { await sleep(40); await v.send(`move 60 ${300 + 30 * k}`); }
    }
    const next = async (key, name) => {
      const n = seen.length, at = now();
      await v.send(key);
      await until(key, () => seen.length > n);
      if (name) add(app, name, "ms", seen[n].at - at);
      await sleep(60);
    };
    await next("key cmd+alt+down");
    for (let i = 0; i < 30; i++) await next(i % 2 ? "key cmd+alt+down" : "key cmd+alt+up", "Switch to a loaded tab");
    await next("key cmd+alt+right");
    for (let i = 0; i < 30; i++) await next(i % 2 ? "key cmd+alt+right" : "key cmd+alt+left", "Switch to the other space");
    await next("key cmd+alt+left");
    // Three tabs are loaded now.
    const load = async (n) => { for (let i = 0; i < n; i++) await next("key cmd+alt+down"); await sleep(2000); };
    await load(7);
    add(app, "Memory, 10 tabs", "MB", memory());
    await sleep(3000);
    const c = cpu();
    await sleep(REST * 1000);
    add(app, `CPU at rest, 10 tabs`, "%", (cpu() - c) / REST * 100);
    await load(10);
    add(app, "Memory, 20 tabs", "MB", memory());
    await v.quit();
  }
  const show = (x) => x.toFixed(x < 10 ? 1 : 0);
  console.log(`| Metric | ${apps.map((_, i) => `App ${i + 1}: median (worst)`).join(" | ")} |\n|---|${apps.map(() => "---|").join("")}`);
  for (const [k, m] of table) console.log(`| ${k.replace("|", ", ")} | ${apps.map((a) => { const x = m.get(a).toSorted((a, b) => a - b); return x.length > 1 ? `${show(x[x.length >> 1])} (${show(x.at(-1))})` : show(x[0]); }).join(" | ")} |`);
} finally {
  web.close();
  web.closeAllConnections();
  rmSync(root, { recursive: true, force: true });
}
