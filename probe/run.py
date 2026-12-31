import http.server, json, os, re, subprocess, sys, threading, time
PANEL = sys.argv[1] == "panel"
PAGE = """<title>%s</title><body style="background:%s;font:40px sans-serif">%s</body>"""
SONG = """<script>
const wave = (s) => { const n = s * 8000, d = new DataView(new ArrayBuffer(44 + n * 2)), b = (at, x) => [...x].forEach((c, i) => d.setUint8(at + i, c.charCodeAt())); b(0, "RIFF"); d.setUint32(4, 36 + n * 2, true); b(8, "WAVEfmt ");
 d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true); d.setUint32(24, 8000, true); d.setUint32(28, 16000, true); d.setUint16(32, 2, true); d.setUint16(34, 16, true); b(36, "data"); d.setUint32(40, n * 2, true);
 for (let i = 0; i < n; i++) d.setInt16(44 + i * 2, 4000 * Math.sin(i / 3), true); return URL.createObjectURL(new Blob([d], { type: "audio/wav" })); };
let a; onclick = () => { a ??= new Audio(wave(200)); a.paused ? a.play() : a.pause(); }; onbeforeunload = (e) => { if (a) e.preventDefault(); };
setInterval(() => document.body.textContent = `Song ${a ? (a.paused ? "paused" : "plays") : "waits"} ${document.visibilityState}`, 300);
</script>"""
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(s):
        s.send_response(200); s.send_header("content-type", "text/html"); s.end_headers()
        n = s.path.strip("/")
        s.wfile.write((PAGE % (n, "#ffe" if n == "song" else "#eef", n) + (SONG if n == "song" else "")).encode())
    def log_message(*_): pass
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 8123), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
home, app, log = os.environ["VEIN_HOME"], os.path.abspath("build/Vein.app"), os.path.abspath("out/app.txt")
sh = lambda *a: subprocess.run(a, capture_output=True, text=True)
act = lambda *a: sh("./act", *map(str, a)).stdout.strip()
def state():
    try: d = json.load(open(home + "/Library/Application Support/Vein/session.json")); return [x.get("active") for x in d["spaces"]], [t["url"].rsplit("/", 1)[1] for t in d["tabs"]], d.get("player")
    except Exception as e: return repr(e)
seen = [0]; step = [0]
def tell(what, wait=1.6):
    time.sleep(wait); step[0] += 1
    t = open(log, errors="replace").read(); new = t[seen[0]:]; seen[0] = len(t)
    ev = [l[:60] if l.startswith("event 30") else "card " + ("yes" if '"face":{' in l else "no") for l in new.splitlines() if re.match(r"event (30|52) ", l) and '"what"' not in l]
    print(f"{step[0]:02} {what:34} active/tabs/player {state()} | {ev[:6]}", flush=True)
    sh("screencapture", "-x", f"out/{step[0]:02}-{what.replace(' ', '-')}.png")
def menu(name): r = sh("osascript", "-e", f'tell application "System Events" to tell process "Vein" to click menu item "{name}" of menu 1 of menu bar item "Vein" of menu bar 1'); r.returncode and print("  menu:", r.stderr.strip()[:200])
row = lambda i: 111 + 36 * i
def tabs(name):
    for i in (1, 3): act("click", 90, row(i)); tell(f"{name} tab {i}")
    act("click", 90, row(6)); tell(f"{name} song tab")

MANY = sys.argv[1] == "many"
def name():
    try: d = json.load(open(home + "/Library/Application Support/Vein/session.json")); a = d["spaces"][0]["active"]; return next(t["url"].rsplit("/", 1)[1] for t in d["tabs"] if t["id"] == a)
    except Exception as e: return repr(e)
def hit(y, what="click"):
    act("click", 90, y); time.sleep(1.8); print(f"   {what} at {y}: active is {name()}"); tell(f"{what} at {y}", 0.1); act("key", 53); time.sleep(0.6)
if MANY:
    for i in range(30): sh("open", "-a", app, f"http://127.0.0.1:8123/p{i}"); time.sleep(0.7)
    sh("open", "-a", app, "http://127.0.0.1:8123/song"); time.sleep(3)
    print("window", act("where")); tell("start")
    act("click", 700, 400); tell("song plays", 4)
    for y in (560, 520, 480, 300): hit(y)
    act("click", 700, 400); act("move", 90, 300); tell("other page clicked", 1)
    for i in range(12): act("wheel", 90, 300, -120)
    tell("scrolled down", 1); hit(560); hit(300)
    for i in range(12): act("wheel", 90, 300, 120)
    tell("scrolled up", 1); hit(300); hit(560)
    sys.exit()

for i in range(6): sh("open", "-a", app, f"http://127.0.0.1:8123/p{i}"); time.sleep(1.2)
sh("open", "-a", app, "http://127.0.0.1:8123/song"); time.sleep(2)
print("window", act("where")); tell("start")
act("click", 700, 400); tell("song plays", 4)
if PANEL: menu("Add Plugin…"); tell("panel", 2.5); act("key", 53); tell("panel closed")
menu("Settings…"); tell("settings"); act("key", 53); tell("settings closed")
tabs("a")
act("key", 15, "cmd"); tell("reload asks"); act("key", 36); tell("reloaded", 2.5)
act("click", 700, 400); tell("song again", 4)
tabs("b")
