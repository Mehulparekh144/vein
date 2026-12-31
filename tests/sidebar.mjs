// Integration test of the sidebar: drives the real Vein.app with the mouse and reads the saved session. Run: node tests/sidebar.mjs
import { execFileSync, spawn } from "node:child_process";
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
/// The middle of a list row, without and with one line of pinned tabs.
const row = (i, pins = 0) => 111 + 42 * pins + 36 * i;
const drag = (x1, y1, x2, y2) => send(`press ${x1} ${y1}`, `drag ${x1 + (x2 - x1) / 2} ${(y1 + y2) / 2}`, `drag ${x2} ${y2}`, `release ${x2} ${y2}`);
/// Where the line has color at the height `y`: the first and the last point of each part, from the left window edge.
const line = async (y, wide = 40) => {
  const png = join(home, "shot.png"), bmp = join(home, "shot.bmp");
  for (let i = 0; i < 12; i++) await send(`move 600 ${600 + (i % 2)}`);
  out = ""; await send(`shot ${png}`);
  for (let i = 0; i < 100 && !out.includes("ok shot"); i++) await sleep(30);
  execFileSync("sips", ["-s", "format", "bmp", png, "--out", bmp], { stdio: "ignore" });
  const b = readFileSync(bmp), at = b.readUInt32LE(10), w = b.readInt32LE(18), h = b.readInt32LE(22), by = b.readUInt16LE(28) / 8, step = Math.ceil(w * by / 4) * 4, parts = [];
  for (let x = 0; x < wide * 2; x++) {
    const p = at + (h > 0 ? h - 1 - y * 2 : y * 2) * step + x * by, c = [b[p], b[p + 1], b[p + 2]];
    if (Math.max(...c) - Math.min(...c) < 60) continue;
    if (parts.at(-1)?.[1] === x / 2 - 0.5) parts.at(-1)[1] = x / 2; else parts.push([x / 2, x / 2]);
  }
  return parts;
};

try {
  for (let i = 0; i < 400 && !/^ready/m.test(out); i++) await sleep(30);
  // Into the group, out of it, and to the end.
  await drag(100, row(4), 100, row(2));
  await saved("G .a .d .b c");
  await drag(100, row(1), 100, row(4));
  await saved("G .d .b c a");
  // Above the list = pinned. The list then starts lower.
  await drag(100, row(3), 100, 62);
  await saved("*c G .d .b a");
  await drag(100, row(3, 1), 60, 62);
  await saved("*c *a G .d .b");
  // The first tile goes behind the second one, and then down into the list.
  await drag(26, 112, 105, 112);
  await saved("*a *c G .d .b");
  await drag(26, 112, 60, 420);
  await saved("*c G .d .b a");
  // The line runs beside all rows, a second one beside the tabs of the group, and it is thick at the active tab.
  await sleep(500);
  const near = (parts, ...want) => assert.ok(parts.length === want.length && parts.every(([a, b], i) => Math.abs((a + b) / 2 - want[i][0]) < 1 && Math.abs(b - a - want[i][1]) < 1.5), `${JSON.stringify(parts)} is not ${JSON.stringify(want)}`);
  near(await line(row(1, 1)), [18, 1], [32, 1]);
  near(await line(row(3, 1)), [18, 5.5]);
  // A press without a move folds the group and shows a tab.
  await send(`press 100 ${row(0, 1)}`, `release 100 ${row(0, 1)}`);
  await sleep(1300);
  assert.equal(JSON.parse(readFileSync(file, "utf8")).groups[0].open, false);
  // Now the group is a ring on the line.
  near(await line(row(0, 1)), [12.5, 1.5], [23.5, 1.5]);

  // Menus. No menu opens in a test: the driver prints it and takes the line that `choose` named.
  const menu = async (x, y, line) => {
    // New rows take a moment to come on the screen.
    for (let i = 0; i < 20; i++) {
      out = "";
      await send(`choose ${line}`, `rclick ${x} ${y}`);
      for (let k = 0; k < 10 && !/^event 41/m.test(out); k++) await sleep(30);
      if (/^event 41 1 \d{1,3} /m.test(out)) return;
    }
    throw new Error(`no menu line: ${line}`);
  };
  const state = () => JSON.parse(readFileSync(file, "utf8"));
  const until = async (what, f) => { for (let i = 0; i < 270; i++) { try { if (f()) return; } catch {} await sleep(30); } throw new Error(`timeout: ${what}`); };
  await menu(100, row(0, 1), "Rename Group…");
  await send("text Work", "key return");
  await saved("*c Work .d .b a");
  // A new group has a color. An old one gets it from the menu.
  await menu(100, row(0, 1), "Color/Moss");
  await until("color of the group", () => state().groups[0].hue === 2);
  await menu(100, row(0, 1), "Color/No Color");
  await until("no color", () => state().groups[0].hue === null);
  await menu(100, row(0, 1), "Color/Moss");
  await menu(100, row(1, 1), "Move to Group/New Group…");
  await send("text New", "key return");
  // The first group is closed and shows only its active tab, and that tab went away.
  await saved("*c Work .d .b New .a");
  assert.equal(state().groups[1].hue, 1);
  if (process.env.SHOTS) { await sleep(900); await send(`shot ${process.env.SHOTS}-groups.png`); await sleep(400); }
  await menu(26, 112, "Unpin Tab");
  await saved("Work .d .b New .a c");
  await menu(100, row(3), "Duplicate Tab");
  await saved("Work .d .b New .a c c");
  await send(`mclick 100 ${row(4)}`);
  await saved("Work .d .b New .a c");
  // Spaces: the name at the bottom is the space.
  await menu(60, 794, "Color/Teal");
  await menu(60, 794, "Icon/Music");
  await until("color and icon", () => state().spaces[0].hue === 3 && state().spaces[0].icon === "music.note");
  await send("key cmd+ctrl+n", "text My games", "key return");
  await until("icon by name", () => state().spaces[1]?.icon === "gamecontroller.fill");
  await send("key cmd+alt+left");
  await menu(100, row(3), "Move to Space/My games");
  await until("tab moved", () => state().tabs.find((t) => t.title === "c").space === state().spaces[1].id);
  await saved("Work .d .b New .a");
  // Two fingers on the trackpad change the space, also above a row. The rest of the gesture does nothing.
  const home2 = () => state().space === state().spaces[0].id;
  await send(...Array(8).fill(`swipe 100 ${row(0)} -20`));
  await until("swipe to the next space", () => !home2());
  await sleep(300);
  await send(...Array(8).fill("swipe 100 300 20"));
  await until("swipe back", home2);
  // One dot for each space, at the right of the name. A click on it shows the space.
  await send("click 202 794");
  await until("the second dot", () => !home2());
  await sleep(300);
  await send("click 182 794");
  await until("the first dot", home2);
  // The hidden sidebar comes above the page while the mouse is at the edge.
  // The window is not on the screen, so it draws only when an event comes.
  const mouse = async (x, y) => { for (let i = 0; i < 12; i++) await send(`move ${x} ${y + (i % 2)}`); };
  const buttons = async (want) => { out = ""; await send("frame"); await until(`buttons ${want}`, () => out.includes(`buttons ${want}`)); };
  await send("key cmd+s");
  await mouse(700, 400);
  await buttons(0);
  // The user sees no line beside the page.
  near(await line(600, 8));
  const folds = async () => { const was = state().groups[0].open; await send(`click 100 ${row(0)}`); await sleep(1300); return state().groups[0].open !== was; };
  assert.equal(await folds(), false, "the page has the click");
  await mouse(4, 300);
  await buttons(1);
  assert.equal(await folds(), true, "the sidebar has the click");
  await mouse(700, 400);
  await buttons(0);
  assert.equal(await folds(), false, "the page has the click again");
  await send("quit");
  assert.equal(await Promise.race([done, sleep(8000)]), 0);
  assert.doesNotMatch(out, /^ACTIVE/m, "the test took the focus");
  console.log("sidebar: ok");
} catch (e) {
  console.error(err, out.slice(-1500), rows());
  throw e;
} finally {
  p.kill("SIGKILL");
  rmSync(home, { recursive: true, force: true });
}
