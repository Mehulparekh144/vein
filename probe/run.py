import http.server, json, os, re, subprocess, sys, threading, time
PANEL = sys.argv[1] == "panel"
PAGE = """<title>%s</title><body style="background:%s;font:40px sans-serif">%s</body>"""
SONG = """<script>
const wave = (s) => { const n = s * 8000, d = new DataView(new ArrayBuffer(44 + n * 2)), b = (at, x) => [...x].forEach((c, i) => d.setUint8(at + i, c.charCodeAt())); b(0, "RIFF"); d.setUint32(4, 36 + n * 2, true); b(8, "WAVEfmt ");
 d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true); d.setUint32(24, 8000, true); d.setUint32(28, 16000, true); d.setUint16(32, 2, true); d.setUint16(34, 16, true); b(36, "data"); d.setUint32(40, n * 2, true);
 for (let i = 0; i < n; i++) d.setInt16(44 + i * 2, 4000 * Math.sin(i / 3), true); return URL.createObjectURL(new Blob([d], { type: "audio/wav" })); };
let a; onclick = () => { a ??= new Audio(wave(200)); a.paused ? a.play() : a.pause(); }; onbeforeunload = (e) => { if (a) e.preventDefault(); };
setInterval(() => document.title = document.body.textContent = `Song ${a ? (a.paused ? "paused" : "plays") : "waits"} ${document.visibilityState}`, 300);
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

if sys.argv[1] == "random":
    import random
    seed = int(sys.argv[2]); R = random.Random(seed); done = []; bad = 0
    def say(x): print(f"{time.time() - t0:6.1f} {x}", flush=True)
    t0 = time.time(); nap = lambda a, b: time.sleep(R.uniform(a, b))
    CODE = dict(a=0, s=1, d=2, e=14, t=17, r=15, l=37)
    def word(w):
        for c in w: act("key", CODE[c])
    def calm():
        for _ in range(2): act("key", 53); time.sleep(0.25)
    def flag(): e = re.findall(r"^event 30 \d+ (\d)", open(log, errors="replace").read(), re.M); return e[-1] if e else "-"
    def title():
        try: d = json.load(open(home + "/Library/Application Support/Vein/session.json")); return next(t["title"] for t in d["tabs"] if t["url"].endswith("song"))
        except Exception as e: return repr(e)
    def fail(what):
        global bad; bad += 1; say(f"FAIL {what} | last: {done[-9:]}"); sh("screencapture", "-x", f"out/fail-{bad:02}.png")
    names = [f"p{i}" for i in range(6)] + ["song"]
    def tab(i, how="click"):
        y = row(i) + R.uniform(-9, 9); act(how, R.uniform(60, 170), y); end = time.time() + 3
        while time.time() < end and name() != names[i]: time.sleep(0.3)
        if name() != names[i]: fail(f"{how} on row {i} ({names[i]}): active is {name()}")
    def menu_mouse(w, stay): act("at", 66, 12); time.sleep(stay); word(w); act("key", 36)
    def song(): act("click", 90, row(6)); time.sleep(0.6); act("click", 700, 400)
    acts = {
        "tab": lambda: tab(R.randrange(7)), "tab2": lambda: tab(R.randrange(7)), "tabs fast": lambda: ([act("click", 90, row(R.randrange(7))) for _ in range(4)], tab(R.randrange(7))),
        "nudge": lambda: tab(R.randrange(7), "nudge"), "song": song, "song2": song,
        "panel": lambda: (menu_mouse("add", R.uniform(0.2, 2)), time.sleep(1.5), nap(0.3, 2.5), act("key", 53)),
        "menu": lambda: (act("at", 66, 12), nap(0.2, 2.5), act("key", 53)),
        "settings": lambda: (menu_mouse("set", R.uniform(0.2, 1)), nap(0.3, 1), act("click", 230, 223), nap(0.2, 0.8), act("click", 818, 174), nap(0.1, 1), act("click", 818, 174) if R.random() < .7 else 0, nap(0.1, 0.8), act("key", 53)),
        "bar": lambda: (act("key", CODE["t"], "cmd"), nap(0.05, 1), act("key", 53)), "bar row": lambda: (act("click", 90, row(7)), nap(0.05, 1), act("key", 53)),
        "reload": lambda: (act("key", CODE["r"], "cmd"), nap(0.6, 1.5), act("key", 36)),
        "away": lambda: (sh("open", "-a", "Finder"), nap(0.3, 2), sh("open", "-a", app)), "wheel": lambda: [act("wheel", 90, 300, R.choice([-90, 90])) for _ in range(5)],
        "move": lambda: [act("move", R.uniform(10, 240), R.uniform(60, 600)) for _ in range(4)],
    }
    for n in names: sh("open", "-a", app, f"http://127.0.0.1:8123/{n}"); time.sleep(1)
    time.sleep(2); song(); time.sleep(3); pid = sh("pgrep", "-x", "Vein").stdout.split(); say(f"pid {pid}")
    while time.time() - t0 < 560:
        k = R.choice(list(acts)); done.append(k); say(k); acts[k](); nap(0, 0.6)
        now = sh("pgrep", "-f", "build/Vein.app/Contents/MacOS/Vein$").stdout.split() or sh("pgrep", "-x", "Vein").stdout.split()
        if now != pid: fail(f"Vein was {pid} and is {now}"); pid = now; time.sleep(3) if not now else 0
        if len(done) % 4 == 0:
            calm(); time.sleep(4.5); a = title()
            if ("plays" in a) != (flag() == "1"): fail(f"sign {flag()} but the page says {a}")
            tab(R.randrange(7))
        if bad > 12: break
    say(f"{len(done)} actions, {bad} failures"); sys.exit()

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
