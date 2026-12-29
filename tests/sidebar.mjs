// Integration test of the sidebar: drives the real Vein.app with the mouse and reads the saved session. Run: node tests/sidebar.mjs
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

const APP = new URL("../build/Vein.app/Contents/MacOS/Vein", import.meta.url).pathname;
const home = mkdtempSync(join(tmpdir(), "vein-side-"));
const data = join(home, "Library/Application Support/Vein");
const file = join(data, "session.json");
const tab = (id, title, place = "Loose") => ({ id, space: 1, place, url: `data:text/html,<title>${title}</title>`, title });
mkdirSync(data, { recursive: true });
writeFileSync(file, JSON.stringify({ spaces: [{ id: 1, name: "Home", active: 13 }], groups: [{ id: 5, space: 1, name: "G", open: true }],
  tabs: [tab(11, "a", { Group: { id: 5 } }), tab(12, "b", { Group: { id: 5 } }), tab(13, "c"), tab(14, "d")], space: 1, next_id: 40, closed: [] }));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/// The saved rows: `*` = pinned, `.` = in a group.
const rows = () => {
  const s = JSON.parse(readFileSync(file, "utf8"));
  const show = (keep, sign) => s.tabs.filter((t) => t.space === s.space && keep(t.place)).map((t) => sign + t.title);
  return [...show((p) => p === "Pinned", "*"), ...s.groups.filter((g) => g.space === s.space).flatMap((g) => [g.name, ...show((p) => p.Group?.id === g.id, ".")]), ...show((p) => p === "Loose", "")].join(" ");
};
async function saved(want) {
  const end = Date.now() + 8000;
  for (;;) {
    let now; try { now = rows(); } catch {}
    if (now === want) return;
    if (Date.now() > end) assert.equal(now, want);
    await sleep(30);
  }
}

const p = spawn(APP, ["--use-mock-keychain"], { env: { ...process.env, VEIN_TEST: "1", VEIN_HOME: home } });
let out = "", err = "";
p.stdout.on("data", (d) => (out += d));
p.stderr.on("data", (d) => (err += d));
const done = new Promise((r) => p.on("exit", r));
const send = async (...cmds) => { for (const c of cmds) { p.stdin.write(c + "\n"); await sleep(50); } };
/// The middle of a list row, without and with one line of pinned tiles.
const row = (i, pins = 0) => 141 + 50 * pins + 36 * i;
const drag = (x1, y1, x2, y2) => send(`press ${x1} ${y1}`, `drag ${x1 + (x2 - x1) / 2} ${(y1 + y2) / 2}`, `drag ${x2} ${y2}`, `release ${x2} ${y2}`);

try {
  for (let i = 0; i < 400 && !/^ready/m.test(out); i++) await sleep(30);
  // Into the group, out of it, and to the end.
  await drag(100, row(4), 100, row(2));
  await saved("G .a .d .b c");
  await drag(100, row(1), 100, row(4));
  await saved("G .d .b c a");
  // Above the list = pinned. The list then starts lower.
  await drag(100, row(3), 100, 90);
  await saved("*c G .d .b a");
  await drag(100, row(3, 1), 60, 90);
  await saved("*c *a G .d .b");
  // The first tile goes behind the second one, and then down into the list.
  await drag(36, 116, 100, 116);
  await saved("*a *c G .d .b");
  await drag(36, 116, 60, 420);
  await saved("*c G .d .b a");
  // A press without a move folds the group and shows a tab.
  await send(`press 100 ${row(0, 1)}`, `release 100 ${row(0, 1)}`);
  await sleep(1300);
  assert.equal(JSON.parse(readFileSync(file, "utf8")).groups[0].open, false);
  await send("quit");
  assert.equal(await Promise.race([done, sleep(8000)]), 0);
  assert.doesNotMatch(out, /^ACTIVE/m, "the test took the focus");
  console.log("sidebar: ok");
} catch (e) {
  console.error(err, out.slice(-1500));
  throw e;
} finally {
  p.kill("SIGKILL");
  rmSync(home, { recursive: true, force: true });
}
