// Integration test of the panels: downloads, questions and notices, with the mouse, in the real Vein.app. Run: node tests/panels.mjs
// SHOTS=folder also takes pictures.
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

const APP = process.env.APP ?? new URL("../build/Vein.app/Contents/MacOS/Vein", import.meta.url).pathname;
const web = createServer((q, r) => {
  const url = new URL(q.url, "http://x");
  if (url.pathname === "/file") {
    r.writeHead(200, { "content-type": "application/octet-stream", "content-disposition": `attachment; filename="${url.searchParams.get("name")}"`, "content-length": 40 << 20 });
    const part = Buffer.alloc(1 << 20, 7);
    let n = 0;
    const next = () => { if (++n > 40) return r.end(); r.write(part); setTimeout(next, Number(url.searchParams.get("slow"))); };
    return next();
  }
  r.writeHead(200, { "content-type": "text/html" }).end(`<title>T start</title><style>body{margin:0;font:16px system-ui;color-scheme:light dark}a,button{position:fixed;left:0;width:100%;height:150px;border:0;display:grid;place-items:center;font:inherit}</style>
    <a href="/file?name=Trail%20map.pdf" style="top:120px">Trail map</a><a href="/file?name=Lake%20tour.mp4&slow=200" style="top:270px">Lake tour</a>
    <button style="top:420px" onclick="navigator.mediaDevices.getUserMedia({ video: true }).then(() => document.title = 'T yes', () => document.title = 'T no')">Call</button>`);
}).listen(0, "127.0.0.1");
await new Promise((r) => web.once("listening", r));

const home = mkdtempSync(join(tmpdir(), "vein-panels-"));
const data = join(home, "Library/Application Support/Vein");
mkdirSync(data, { recursive: true });
writeFileSync(join(data, "session.json"), JSON.stringify({ spaces: [{ id: 1, name: "Home", active: 11, icon: "house.fill" }], groups: [], space: 1, next_id: 40, closed: [],
  tabs: [{ id: 11, space: 1, place: "Loose", url: `http://127.0.0.1:${web.address().port}/`, title: "Trails" }] }));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const p = spawn(APP, ["--use-mock-keychain", "--disable-backgrounding-occluded-windows", "--use-fake-device-for-media-stream"], { env: { ...process.env, VEIN_TEST: "1", VEIN_HOME: home } });
let out = "", err = "", mark = 0;
p.stdout.on("data", (d) => (out += d));
p.stderr.on("data", (d) => (err += d));
const done = new Promise((r) => p.on("exit", r));
const send = async (...cmds) => { mark = out.length; for (const c of cmds) { p.stdin.write(c + "\n"); await sleep(60); } };
const line = async (re) => { for (let i = 0; i < 400; i++) { if (re.test(out.slice(mark))) return; await sleep(30); } throw new Error(`timeout: ${re}`); };
/// The window is not on the screen, so it draws only when an event comes.
const mouse = async (x, y) => { for (let i = 0; i < 12; i++) await send(`move ${x} ${y + (i % 2)}`); };
const shot = async (name) => { if (process.env.SHOTS) { await send(`shot ${process.env.SHOTS}-${name}.png`); await sleep(400); } };

try {
  await line(/^ready/m);
  if (process.env.LOOK) await send(`look ${process.env.LOOK}`);
  await line(/^event 1 11 0 T start/m);
  await sleep(300);
  // A notice tells that the file is there.
  await send("click 500 200");
  await line(/^event 25 \d+ 2 .*Trail map\.pdf/m);
  await mouse(100, 600);
  await shot("note");
  await send("click 500 350");
  await line(/^event 25 \d+ 0 [1-9].*Lake tour\.mp4/m);
  // The button beside the dots opens the list. The newest file is first.
  await send("click 178 794");
  await sleep(1200);
  await mouse(100, 742);
  await shot("files");
  await send("click 300 694");
  await line(/^event 25 \d+ 3 /m);
  await mouse(100, 742);
  await send("click 100 742");
  await line(/^open .*Trail%20map\.pdf/m);
  // A question waits for the answer.
  await mouse(700, 300);
  await send("click 500 480");
  await line(/^event 26 11 \d+ camera\t/m);
  // A click that comes at the same moment as the question was for the page.
  // So are the next clicks of a person who clicks fast.
  await send("move 565 98", "click 565 98");
  for (let i = 0; i < 3; i++) { await sleep(240); await send("click 565 98"); }
  await mouse(100, 600);
  assert.doesNotMatch(out.slice(mark), /T (yes|no)/, "a stolen click is an answer");
  await shot("ask");
  await send("click 480 98");
  await line(/^event 1 11 0 T no/m);
  await mouse(700, 300);
  await send("click 500 480");
  await line(/^event 26 11 \d+ camera\t/m);
  await mouse(700, 300);
  await send("click 565 98");
  await line(/^event 1 11 0 T yes/m);
  // A private download ends after its space is gone. The list has the two other files, and nothing above them.
  await send("key cmd+shift+n", "key cmd+t", `text http://127.0.0.1:${web.address().port}/file?name=Secret.bin&slow=50`, "key return");
  await line(/^event 25 \d+ 0 [1-9].*Secret\.bin/m);
  await send("menu Spaces/Delete Space");
  await line(/^event 25 \d+ 2 .*Secret\.bin/m);
  await send("click 178 794");
  await sleep(1200);
  await mouse(100, 646);
  await shot("private");
  await send("click 100 646"); await sleep(300);
  assert.doesNotMatch(out.slice(mark), /^open /m, "the name of a private file stays");
  await mouse(100, 742);
  await send("click 100 742");
  await line(/^open .*Trail%20map\.pdf/m);
  await send("quit");
  assert.equal(await Promise.race([done, sleep(8000)]), 0);
  assert.doesNotMatch(out, /^ACTIVE/m, "the test took the focus");
  console.log("panels: ok");
} catch (e) {
  console.error(err, out.slice(-2500));
  throw e;
} finally {
  p.kill("SIGKILL");
  web.close();
  web.closeAllConnections();
  rmSync(home, { recursive: true, force: true });
}
