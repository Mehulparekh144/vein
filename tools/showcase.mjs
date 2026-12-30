// Takes the pictures of the website and the README: the real Vein.app in the background, with the demo pages of showcase.html.
// Run: node tools/showcase.mjs FOLDER [scene]. It writes FOLDER/SCENE-dark.png and FOLDER/SCENE-light.png.
import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:https";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const APP = new URL("../build/Vein.app/Contents/MacOS/Vein", import.meta.url).pathname, OUT = resolve(process.argv[2]), only = process.argv[3];
const root = mkdtempSync(join(tmpdir(), "vein-showcase-")), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=demo", "-keyout", join(root, "key"), "-out", join(root, "cert")], { stdio: "ignore" });
const file = readFileSync(new URL("showcase.html", import.meta.url));
const web = createServer({ key: readFileSync(join(root, "key")), cert: readFileSync(join(root, "cert")) }, (q, r) => r.setHeader("content-type", "text/html").end(file)).listen(0, "127.0.0.1");
await new Promise((r) => web.once("listening", r));

/// The icon of a demo site: 64 x 64 pixels, a rounded tile with a disc, a ring, a hill or bars.
function icon([red, green, blue], shape) {
  const px = Buffer.alloc(64 * 64 * 4), clamp = (v) => Math.min(1, Math.max(0, v));
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const X = x - 31.5, Y = y - 31.5, tile = clamp(17.5 - Math.hypot(Math.max(0, Math.abs(X) - 15), Math.max(0, Math.abs(Y) - 15)));
    const ink = clamp({ disc: 13 - Math.hypot(X, Y), ring: 5 - Math.abs(Math.hypot(X, Y) - 13), hill: Math.min(15 - Y, Y + 14 - Math.abs(X) * 1.2), bars: Math.min(3.5 - Math.abs(((X + 60) % 12) - 6), [9, 17, 11, 6][Math.floor((X + 24) / 12)] - Math.abs(Y) || 0) }[shape]);
    px.set([red, green, blue].map((c) => c + (255 - c) * ink).concat(255 * tile), (y * 64 + x) * 4);
  }
  return px;
}
const sites = { "notes.example": [[201, 88, 76], "disc"], "atlas.example": [[47, 125, 88], "hill"], "board.example": [[40, 108, 214], "bars"], "essay.example": [[196, 128, 40], "hill"],
  "mail.example": [[58, 120, 220], "ring"], "photos.example": [[222, 110, 60], "disc"], "tides.example": [[20, 132, 146], "bars"], "ferry.example": [[36, 74, 128], "hill"], "bank.example": [[70, 78, 92], "bars"] };

const spaces = [["Home", 0, "house.fill"], ["Work", 4, "briefcase.fill"], ["Code", 2, "chevron.left.forwardslash.chevron.right"], ["Travel", 5, "airplane"], ["Music", 6, "music.note"]];
const pins = ["https://github.com/", "https://www.youtube.com/", "https://en.wikipedia.org/", "https://mail.example/"].map((url) => [url, "Pinned"]);
/// Rows of the sidebar: a text = the group of the rows after it, "" = no group. The first row with `*` is on the screen.
const lists = {
  Home: ["Coast", ["notes", "*The island that moves at night"], ["tides", "Tide times, north shore"], ["ferry", "Winter timetable"], "Reading", ["essay", "Pack less, walk further"], ["en.wikipedia.org", "Sandbar"], "", ["photos", "Harbour at six"], ["bank", "Household budget"]],
  Work: ["Release", ["board", "*Spring release"], ["photos", "Photo set: harbour"], ["essay", "Cover text, draft 3"], "Research", ["tides", "Tide data, 2026"], ["ferry", "Ferry partners"], ["en.wikipedia.org", "Tide table"], "Numbers", ["bank", "Budget, first quarter"], ["board", "Bookings by week"], "", ["mail", "Inbox"], ["notes", "Notes from Monday"]],
  Travel: ["Ridge loop", ["atlas", "*Ridge loop: map"], ["essay", "Pack less, walk further"], ["tides", "Weather, three days"], "", ["ferry", "Winter timetable"], ["photos", "Last year"]],
};
const colors = { Coast: 3, Reading: 1, Release: 4, Research: 2, Numbers: 6, "Ridge loop": 2 };
function session(name) {
  const s = { spaces: spaces.map(([name, hue, icon], i) => ({ id: 901 + i, name, hue, icon })), groups: [], tabs: [], space: 901 + spaces.findIndex((x) => x[0] === name), next_id: 1000, closed: [], splits: [] }, home = s.spaces.find((x) => x.name === name);
  const add = (url, title, place) => s.tabs.push({ id: s.tabs.length + 1, space: s.space, place, url, title });
  for (const [url] of pins) add(url, "", "Pinned");
  let group = 0;
  for (const row of lists[name]) {
    if (typeof row === "string") { group = row && 950 + s.groups.length; if (row) s.groups.push({ id: group, space: s.space, name: row, open: true, hue: colors[row] }); continue; }
    const host = row[0].includes(".") ? row[0] : `${row[0]}.example`;
    add(`https://${host}/`, row[1].replace("*", ""), group ? { Group: { id: group } } : "Loose");
    if (row[1][0] === "*") home.active = s.tabs.length;
  }
  if (name === "Travel") s.splits.push({ left: home.active, right: home.active + 1, part: 0.56 });
  return s;
}


/// `own` = a look for the space that a person made: a color of the wheel (see `own_hue`), the grain and the transparency.
async function scene(name, space, steps, own) {
  if (only && only !== name) return;
  const home = join(root, name), data = join(home, "Library/Application Support/Vein");
  mkdirSync(join(data, "Icons"), { recursive: true });
  for (const [host, [color, shape]] of Object.entries(sites)) writeFileSync(join(data, "Icons", host), icon(color, shape));
  const all = session(space); Object.assign(all.spaces.find((x) => x.name === space), own);
  writeFileSync(join(data, "session.json"), JSON.stringify(all));
  const p = spawn(APP, ["--use-mock-keychain", "--disable-backgrounding-occluded-windows", "--ignore-certificate-errors", `--host-resolver-rules=MAP *.example 127.0.0.1:${web.address().port}, MAP * ~NOTFOUND`], { env: { ...process.env, VEIN_TEST: "1", VEIN_HOME: home } });
  let out = "";
  p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", () => {});
  const send = async (...all) => { for (const c of all) { const n = out.length; p.stdin.write(c + "\n"); while (!out.slice(n).includes(`ok ${c}`)) await sleep(20); await sleep(40); } };
  while (!/^ready/m.test(out)) await sleep(30);
  await sleep(2500);
  for (const [look, mode] of [["dark", 2], ["light", 1]]) {
    await send(`look ${mode}`); await sleep(400);
    await steps?.(send, look);
    // The last frame comes only when something moves.
    for (let i = 0; i < 14; i++) await send(`move 640 ${700 + (i % 2)}`);
    await sleep(500); await send(`shot ${join(OUT, `${name}-${look}.png`)}`);
    await send("key escape"); await sleep(300);
  }
  p.stdin.write("quit\n"); await Promise.race([new Promise((r) => p.on("exit", r)), sleep(5000)]); p.kill("SIGKILL");
}

mkdirSync(OUT, { recursive: true });
try {
  await Promise.all([
    scene("bar", "Home", (send) => send("key cmd+t", "text gh torvalds/linux")), scene("work", "Work"), scene("split", "Travel"),
    scene("colors", "Work", (send) => send("choose Color/Custom…", "rclick 60 794"), { hue: 91165, grain: 50, clear: 30 }),
  ]);
} finally { web.close(); rmSync(root, { recursive: true, force: true }); }
process.exit(0);
