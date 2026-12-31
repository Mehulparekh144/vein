// Measures Vein beside Google Chrome and Brave: the same page, an empty profile, one after the other. All windows stay in the background. Run: node bench/compare.mjs
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const STARTS = +(process.env.STARTS ?? 10), root = mkdtempSync(join(tmpdir(), "vein-compare-"));
const apps = { Vein: process.env.VEIN ?? new URL("../build/Vein.app", import.meta.url).pathname, Chrome: "/Applications/Google Chrome.app", Brave: "/Applications/Brave Browser.app" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => performance.timeOrigin + performance.now();
// `open` starts the browsers, so they do not end with this script. This process ends them in all cases.
spawn("sh", ["-c", `while kill -0 ${process.pid} 2>/dev/null; do sleep 0.3; done; pkill -9 -f '[/=]${root.split("/").at(-1)}'`], { detached: true, stdio: "ignore" }).unref();

let paint;
const web = createServer((q, r) => {
  if (q.method === "POST") { paint ??= +q.url.slice(1); return r.end(); }
  r.setHeader("content-type", "text/html");
  r.end(`<!doctype html><title>Page</title><script>new PerformanceObserver((l) => l.getEntriesByName("first-contentful-paint").forEach((e) => navigator.sendBeacon("/" + (performance.timeOrigin + e.startTime)))).observe({ type: "paint", buffered: true })</script>
    <h1>Page</h1>${"<p>Some words for a page of a normal size, with a <a href=/x>link</a>.</p>".repeat(300)}`);
}).listen(0, "127.0.0.1");
await new Promise((r) => web.once("listening", r));
const page = `http://127.0.0.1:${web.address().port}/`;

/// The processes of the browser that this script started, and their memory as Activity Monitor shows it.
const main = () => spawnSync("pgrep", ["-f", `[/=]${root.split("/").at(-1)}`]).stdout.toString().trim().split("\n").filter(Boolean);
function memory() {
  const ids = new Set(main()), all = execFileSync("ps", ["-axo", "pid=,ppid="]).toString().trim().split("\n").map((l) => l.trim().split(/\s+/));
  for (const [pid, up] of all) if (ids.has(up)) ids.add(pid);
  return execFileSync("top", ["-l", "1", "-stats", "pid,mem"]).toString().split("\n").map((l) => l.trim().split(/\s+/)).filter((x) => ids.has(x[0]))
    .reduce((s, x) => s + parseFloat(x[1]) * { K: 1 / 1024, M: 1, G: 1024 }[x[1].replace(/[\d.+-]/g, "")[0]], 0);
}

async function start(name) {
  const home = join(root, name), data = join(home, "Library/Application Support/Vein"), more = ["--use-mock-keychain", "--disable-backgrounding-occluded-windows"];
  if (name === "Vein" && !existsSync(data)) {
    mkdirSync(data, { recursive: true });
    writeFileSync(join(data, "session.json"), JSON.stringify({ spaces: [{ id: 901, name: "Home", active: 1 }], groups: [], tabs: [{ id: 1, space: 901, place: "Loose", url: page, title: "Page" }], space: 901, next_id: 1000, closed: [] }));
  }
  rmSync(join(data, "tries.json"), { force: true }); // `stop` looks like a crash to Vein
  paint = undefined;
  const from = now();
  spawn("open", name === "Vein" ? ["-g", "-n", "-a", apps[name], "--env", "VEIN_TEST=1", "--env", `VEIN_HOME=${home}`, "--args", ...more, `--compare=${root}`]
    : ["-g", "-n", "-a", apps[name], "--args", ...more, `--user-data-dir=${home}`, "--no-first-run", "--no-default-browser-check", page], { stdio: "ignore" });
  for (let i = 0; i < 3000 && !paint; i++) await sleep(10);
  if (!paint) throw new Error(`${name}: no page`);
  return paint - from;
}
async function stop() {
  spawnSync("pkill", ["-TERM", "-f", `[/=]${root.split("/").at(-1)}`]);
  for (let i = 0; i < 50 && main().length; i++) await sleep(100);
  spawnSync("pkill", ["-9", "-f", `[/=]${root.split("/").at(-1)}`]);
  await sleep(700);
}

const show = (x) => x.toFixed(0), rows = [];
try {
  const names = Object.keys(apps).filter((n) => existsSync(apps[n])), times = Object.fromEntries(names.map((n) => [n, []]));
  // The first start of an empty profile makes its files, so it does not count.
  for (let i = -1; i < STARTS; i++) for (const n of names) { const t = await start(n); if (i >= 0) times[n].push(t); await sleep(500); if (i === STARTS - 1) { await sleep(3000); times[n].mb = memory(); } await stop(); }
  for (const n of names) {
    const t = times[n].toSorted((a, b) => a - b), version = execFileSync("defaults", ["read", join(apps[n], "Contents/Info"), "CFBundleShortVersionString"]).toString().trim();
    rows.push(`| ${n} ${version} | ${show(t[t.length >> 1])} (${show(t[0])} to ${show(t.at(-1))}) ms | ${show(times[n].mb)} MB | ${execFileSync("du", ["-sm", apps[n]]).toString().split("\t")[0]} MB |`);
  }
  console.log(["| Browser | Start to the first text: median (range) | Memory, 1 tab | On the disk |", "|---|---|---|---|", ...rows].join("\n"));
} finally {
  await stop(); web.close(); web.closeAllConnections();
  rmSync(root, { recursive: true, force: true });
}
