// Sweep: asks Chromium for each feature that a web page or a plugin can use, and checks that Vein still runs. Run: node tests/features.mjs [NAME...]
// Chromium thinks that each page is in a window of Chrome. Vein has no such window, so a feature that opens a dialog there can stop the whole app.
// Run this at each update of Chromium. Add a probe when Chromium gets a new feature with a dialog.
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

const APP = process.env.APP ?? new URL("../build/Vein.app/Contents/MacOS/Vein", import.meta.url).pathname;
// macOS asks the person at the Mac about devices, location and so on. Only a machine without a person may get these questions.
const ALONE = !!process.env.CI;
const home = mkdtempSync(join(tmpdir(), "vein-features-")), folder = mkdtempSync(join(tmpdir(), "vein-folder-")), plugin = mkdtempSync(join(tmpdir(), "vein-plugin-"));
writeFileSync(join(folder, "a.txt"), "a");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PAGES = {
  "/fr": `<html lang="fr"><title>T /fr</title>` + `<p>Bonjour tout le monde. Ceci est une page en français, et le navigateur peut proposer de la traduire.`.repeat(20),
  "/login": `<form action="/done" method="post"><input id="u" name="username" autocomplete="username"><input id="w" name="password" type="password" autocomplete="current-password"><button>Sign in</button></form>`,
  "/join": `<form action="/done" method="post"><input id="u" name="email" type="email" autocomplete="email"><input id="w" name="password" type="password" autocomplete="new-password"><button>Join</button></form>`,
  "/card": `<form action="/done" method="post"><input id="u" name="cc-name" autocomplete="cc-name"><input id="w" name="cardnumber" autocomplete="cc-number"><input name="exp" autocomplete="cc-exp" value="12/39"><input name="cvc" autocomplete="cc-csc" value="123"><button>Pay</button></form>`,
  "/address": `<form action="/done" method="post"><input id="u" name="name" autocomplete="name"><input id="w" name="street" autocomplete="street-address"><input name="city" autocomplete="address-level2" value="Berlin"><input name="zip" autocomplete="postal-code" value="10115"><input name="country" autocomplete="country-name" value="Germany"><input name="tel" autocomplete="tel" value="+4930123456"><button>Send</button></form>`,
  "/app": `<link rel="manifest" href="/app.webmanifest"><script>addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); window.offer = e; })</script>`,
  "/pay": `<title>T /pay</title><p>Pay`,
  "/other": `<title>T /other</title><p>Other`,
  "/pdf": `<embed src="/x.pdf" type="application/pdf" style="width:100%;height:90vh">`,
  "/rules": `<script type="speculationrules">{"prerender":[{"urls":["/other"],"eagerness":"immediate"}],"prefetch":[{"urls":["/done"],"eagerness":"immediate"}]}</script>`,
  "/tag-app": `<link rel="manifest" href="/app.webmanifest"><install style="position:fixed;left:200px;top:200px;font-size:40px;width:300px;height:60px"></install>`,
  ...Object.fromEntries(["permission type=geolocation", "permission type=camera", "geolocation", "usermedia", "install"].map((x) => [`/tag-${x.replace(/\W/g, "-")}`, `<${x} style="position:fixed;left:200px;top:200px;font-size:40px;width:300px;height:60px"></${x.split(" ")[0]}>`])),
};
const PDF = "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>";
const accounts = { accounts: [{ id: "1", name: "Me", email: "me@example.test" }] };
const JSONS = {
  "/idp.json": { accounts_endpoint: "/accounts", id_assertion_endpoint: "/token", login_url: "/login", disconnect_endpoint: "/token", client_metadata_endpoint: "/client" }, "/accounts": accounts, "/client": {},
  "/token": { token: "x" }, "/.well-known/web-identity": { provider_urls: [] },
  "/app.webmanifest": { name: "Test", id: "/app", start_url: "/app", scope: "/", display: "standalone", icons: [{ src: "/icon.png", sizes: "512x512", type: "image/png" }], screenshots: [{ src: "/icon.png", sizes: "512x512", type: "image/png", form_factor: "wide" }] },
  "/method.json": { default_applications: ["/handler.json"], supported_origins: ["*"] },
  "/handler.json": { name: "Pay", start_url: "/pay", icons: [{ src: "/icon.png", sizes: "512x512", type: "image/png" }], serviceworker: { src: "/sw.js", scope: "/", use_cache: false } },
};
const icon = readFileSync(new URL("../site/img/icon.png", import.meta.url));
const web = createServer(async (q, r) => {
  const path = q.url.split("?")[0];
  r.setHeader("access-control-allow-origin", q.headers.origin ?? "*").setHeader("access-control-allow-credentials", "true").setHeader("cache-control", "no-store").setHeader("set-login", "logged-in");
  if (path === "/icon.png") return r.setHeader("content-type", "image/png").end(icon);
  if (path === "/x.pdf") return r.setHeader("content-type", "application/pdf").end(PDF);
  if (path === "/method") return r.setHeader("link", `</method.json>; rel="payment-method-manifest"`).end();
  if (path === "/vault") return r.writeHead(401, { "www-authenticate": 'Basic realm="x"' }).end();
  if (path === "/file.sh") return r.setHeader("content-disposition", "attachment").end("#!/bin/sh\n");
  if (path === "/sw.js") return r.setHeader("content-type", "text/javascript").end(`addEventListener("install", () => skipWaiting()); addEventListener("activate", (e) => e.waitUntil(clients.claim()));
    addEventListener("canmakepayment", (e) => e.respondWith(true)); addEventListener("paymentrequest", (e) => e.respondWith(e.openWindow("/pay").then(() => new Promise(() => {}))));`);
  if (JSONS[path]) return r.setHeader("content-type", "application/json").end(JSON.stringify(JSONS[path]));
  for await (const _ of q);
  r.setHeader("content-type", "text/html").end(`<!doctype html><title>T ${path}</title>${PAGES[path] ?? `<p>${path}<video muted></video><input type="file"><canvas></canvas>`}`);
}).listen(0, "127.0.0.1");
await new Promise((r) => web.once("listening", r));
let count = 0;
/// A tab of an earlier start can have the same address, so each one is new.
const fresh = (path) => `${path}?${++count}`;
const port = web.address().port, site = `http://127.0.0.1:${port}`;
/// A public name without HTTPS. Chromium treats a local address in another way.
const PUBLIC = "http://shop.vein-test.com";

// ---- The probes. A text is JavaScript that the page runs as if the user clicked. Its result is only for the reader of the output.
const VIDEO = `const v = document.querySelector("video"), c = document.querySelector("canvas"); c.getContext("2d").fillRect(0, 0, 9, 9); v.srcObject = c.captureStream(30); await v.play(); setInterval(() => c.getContext("2d").fillRect(Math.random() * 99, 0, 9, 9), 30);`;
const SW = `await navigator.serviceWorker.register("/sw.js"); const sw = await navigator.serviceWorker.ready;`;
const identity = (more = "", outer = "") => `await navigator.credentials.get({ ${outer} identity: { ${more} providers: [{ configURL: location.origin + "/idp.json", clientId: "x", nonce: "1" }] } })`;
const pay = (method, data = "{}") => `${SW} const r = new PaymentRequest([{ supportedMethods: ${method}, data: ${data} }], { total: { label: "x", amount: { currency: "USD", value: "1.00" } } }, { requestShipping: true, requestPayerEmail: true, shippingOptions: [{ id: "a", label: "a", amount: { currency: "USD", value: "0.00" }, selected: true }] }); const can = await r.canMakePayment(); await r.show(); return can`;
const web_probes = {
  "location": `await new Promise((r, no) => navigator.geolocation.getCurrentPosition(r, (e) => no(Error(e.code))))`,
  "notifications": `return await Notification.requestPermission()`,
  "push": `${SW} await sw.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U" })`,
  "midi": `return (await navigator.requestMIDIAccess({ sysex: true })).inputs.size`,
  "clipboard read": `return (await navigator.clipboard.read()).length`,
  "clipboard text": `await navigator.clipboard.writeText("x"); return await navigator.clipboard.readText()`,
  "screens": `return (await getScreenDetails()).screens.length`,
  "local fonts": `return (await queryLocalFonts()).length > 0`,
  "idle": `return await IdleDetector.requestPermission()`,
  "keyboard lock": `await document.documentElement.requestFullscreen(); await navigator.keyboard.lock(); document.exitFullscreen()`,
  "stay in storage": `return await navigator.storage.persist()`,
  "cookies in a frame": `const f = document.createElement("iframe"); f.src = "http://localhost:${port}/other"; document.body.append(f); await new Promise((r) => (f.onload = r)); await document.requestStorageAccessFor("http://localhost:${port}")`,
  "camera": `return (await navigator.mediaDevices.getUserMedia({ video: { pan: true, tilt: true, zoom: true }, audio: true })).id`,
  "speaker choice": `return (await navigator.mediaDevices.selectAudioOutput()).label`,
  "screen": `return (await navigator.mediaDevices.getDisplayMedia({ video: true })).id`,
  "screen with sound": `return (await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true, systemAudio: "include", surfaceSwitching: "include" })).id`,
  "screen this tab": `return (await navigator.mediaDevices.getDisplayMedia({ video: true, preferCurrentTab: true, selfBrowserSurface: "include" })).id`,
  "speech to text": `const r = new webkitSpeechRecognition(); await new Promise((ok, no) => { r.onend = ok; r.onerror = (e) => no(Error(e.error)); r.start(); })`,
  "speech on this mac": `return await SpeechRecognition.available({ langs: ["en-US"], processLocally: true })`,
  "text to speech": `const u = new SpeechSynthesisUtterance("a"); u.volume = 0; speechSynthesis.speak(u); return speechSynthesis.getVoices().length`,
  "wake lock": `return (await navigator.wakeLock.request("screen")).type`,

  "sign-in prompt": identity(),
  "sign-in prompt of a button": identity(`mode: "active",`),
  "sign-in prompt later": identity("", `mediation: "conditional",`),
  "sign-in prompt silent": identity("", `mediation: "silent",`),
  "sign-in prompt first login": `navigator.login.setStatus("logged-out"); ${identity(`mode: "active",`)}`,
  "sign-in provider": `await IdentityProvider.getUserInfo({ configURL: location.origin + "/idp.json", clientId: "x" })`,
  "sign-in provider register": `await IdentityProvider.register(location.origin + "/idp.json")`,
  "sign-in end": `await IdentityCredential.disconnect({ configURL: location.origin + "/idp.json", clientId: "x", accountHint: "1" })`,
  "password store": `await navigator.credentials.store(new PasswordCredential({ id: "a", password: "b", name: "A" }))`,
  "password get": `return String(await navigator.credentials.get({ password: true, mediation: "required" }))`,
  "password and sign-in": `return String(await navigator.credentials.get({ password: true, mediation: "required", identity: { providers: [{ configURL: location.origin + "/idp.json", clientId: "x" }] } }))`,
  "code from a phone": `await navigator.credentials.get({ otp: { transport: ["sms"] } })`,
  "pay with a site": pay(`location.origin + "/method"`),
  "pay with an unknown site": pay(`"https://pay.example/x"`),
  "pay with a card": pay(`"basic-card"`),
  "pay with Google": pay(`"https://google.com/pay"`, `{ environment: "TEST", apiVersion: 2, apiVersionMinor: 0, merchantInfo: { merchantName: "x" }, allowedPaymentMethods: [] }`),
  "pay with a key": pay(`"secure-payment-confirmation"`, `{ rpId: "localhost", credentialIds: [new Uint8Array([1])], challenge: new Uint8Array(32), instrument: { displayName: "x", icon: location.origin + "/icon.png" }, payeeOrigin: "https://x.example", timeout: 60000 }`),

  "share": `await navigator.share({ title: "x", text: "y", url: "/" })`,
  "share a file": `await navigator.share({ files: [new File(["x"], "x.txt", { type: "text/plain" })] })`,
  "color of the screen": `return (await new EyeDropper().open()).sRGBHex`,
  "page in a window": `(await documentPictureInPicture.requestWindow({ width: 200, height: 200 })).document.body.append("x")`,
  "video in a window": `${VIDEO} await v.requestPictureInPicture(); await new Promise((r) => setTimeout(r, 300)); await document.exitPictureInPicture()`,
  "video in a window by itself": `${VIDEO} navigator.mediaSession.metadata = new MediaMetadata({ title: "x" }); navigator.mediaSession.setActionHandler("enterpictureinpicture", () => v.requestPictureInPicture()); navigator.mediaSession.playbackState = "playing"`,
  "window small": `const w = open("/other", "", "popup,width=200,height=200"); await new Promise((r) => setTimeout(r, 500)); w.moveTo(0, 0); w.resizeTo(300, 300); w.focus(); w.close()`,
  "window without a page": `open("about:blank").document.write("x")`,
  "window twice": `open("/other"); open("/other")`,
  "link to another app": `location.href = "vein-no-such-app:x"`,
  "link to another app in a frame": `const f = document.createElement("iframe"); f.src = "vein-no-such-app:x"; document.body.append(f)`,
  "print": `print()`,
  "questions of a page": `setTimeout(() => { alert("x"); confirm("x"); prompt("x"); })`,
  "open links of a kind": `navigator.registerProtocolHandler("web+vein", location.origin + "/?q=%s"); navigator.registerProtocolHandler("mailto", location.origin + "/?q=%s")`,
  "full screen": `await document.documentElement.requestFullscreen(); await new Promise((r) => setTimeout(r, 400)); await document.exitFullscreen()`,
  "app badge": `await navigator.setAppBadge(3)`,
  "app install of another": `return await navigator.install(location.origin + "/app", location.origin + "/app")`,
  "app related": `return (await navigator.getInstalledRelatedApps()).length`,
  "load in the background": `${SW} await sw.backgroundFetch.fetch("a", ["/icon.png"], { title: "x", downloadTotal: 9 })`,
  "sync in the background": `${SW} await sw.sync.register("a"); await sw.periodicSync.register("a", { minInterval: 1e8 })`,
  "content index": `${SW} await sw.index.add({ id: "a", title: "x", description: "x", url: "/other", icons: [{ src: "/icon.png" }] })`,
  "cookie store": `await cookieStore.set("a", "b")`,
  "notice of a worker": `${SW} await sw.showNotification("x")`,

  "color field": `const i = document.createElement("input"); i.type = "color"; document.body.append(i); i.showPicker()`,
  ...Object.fromEntries(["date", "time", "month", "week", "datetime-local"].map((t) => [`${t} field`, `const i = document.createElement("input"); i.type = "${t}"; document.body.append(i); i.showPicker()`])),
  "list field": `document.body.insertAdjacentHTML("beforeend", "<select id=s><option>1<option>2</select><input id=l list=d><datalist id=d><option>1</datalist>"); s.showPicker(); l.showPicker()`,

  "widevine": `return (await navigator.requestMediaKeySystemAccess("com.widevine.alpha", [{ initDataTypes: ["cenc"], videoCapabilities: [{ contentType: 'video/mp4; codecs="avc1.42E01E"', robustness: "SW_SECURE_DECODE" }] }])).keySystem`,
  "clear key": `return await (await navigator.requestMediaKeySystemAccess("org.w3.clearkey", [{ initDataTypes: ["cenc"], videoCapabilities: [{ contentType: 'video/webm; codecs="vp9"' }] }])).createMediaKeys().then(String)`,
  "virtual reality": `return await navigator.xr.isSessionSupported("immersive-vr")`,
  "virtual reality start": `await navigator.xr.requestSession("inline")`,
  "gpu": `return !!(await (await navigator.gpu.requestAdapter()).requestDevice())`,
  "gamepad": `return navigator.getGamepads().length`,
  "contacts": `await navigator.contacts.select(["name"])`,
  "keyboard layout": `return (await navigator.keyboard.getLayoutMap()).size`,
  "game mouse check": `return (await document.body.requestPointerLock?.toString()).length`,
  ...Object.fromEntries(["LanguageModel", "Summarizer", "Writer", "Rewriter", "Proofreader", "LanguageDetector"].map((x) => [`ai ${x}`, `await ${x}.availability(); return String(await ${x}.create())`])),
  "ai Translator": `await Translator.availability({ sourceLanguage: "en", targetLanguage: "fr" }); return String(await Translator.create({ sourceLanguage: "en", targetLanguage: "fr" }))`,
  "ads": `await navigator.runAdAuction({ seller: location.origin, decisionLogicURL: location.origin + "/x.js", interestGroupBuyers: [location.origin] })`,
  "ad topics": `return (await document.browsingTopics()).length`,
  "shared storage": `await sharedStorage.set("a", "b"); return String(await sharedStorage.worklet)`,
  "private token": `await document.hasPrivateToken(location.origin)`,
  "crowd": `const p = new PressureObserver(() => {}); await p.observe("cpu")`,
  "view change": `await document.startViewTransition(() => document.body.append("x")).finished`,
  "service in a frame": `const f = document.createElement("fencedframe"); document.body.append(f); f.config = new FencedFrameConfig("/other")`,
  "handwriting": `return String(await navigator.createHandwritingRecognizer({ languages: ["en"] }))`,
  "barcode": `return (await BarcodeDetector.getSupportedFormats()).length`,
  "launch files": `launchQueue.setConsumer(() => {})`,
  "smart card": `await navigator.smartCard.establishContext()`,
  "direct sockets": `new TCPSocket("127.0.0.1", ${port})`,
  "reload of a form": `const f = document.createElement("form"); f.method = "post"; f.action = "/done"; document.body.append(f); f.submit()`,
  "busy page": `setTimeout(() => { const end = Date.now() + 2500; while (Date.now() < end); }, 50)`,
  "many downloads": `for (let i = 0; i < 4; i++) { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["x"])); a.download = "a" + i; a.click(); await new Promise((r) => setTimeout(r, 50)); }`,
};
/// These reach devices, other computers or the questions of macOS. The window for a digital ID looks for a phone near the Mac.
const alone_probes = {
  "digital id": `await navigator.credentials.get({ digital: { requests: [{ protocol: "openid4vp-v1-unsigned", data: { response_type: "vp_token", nonce: "1", dcql_query: { credentials: [{ id: "a", format: "mso_mdoc", meta: { doctype_value: "org.iso.18013.5.1.mDL" }, claims: [{ path: ["org.iso.18013.5.1", "family_name"] }] }] } } }] } })`,
  "digital id store": `await navigator.credentials.create({ digital: { requests: [{ protocol: "openid4vci1.0", data: {} }] } })`,
  "usb": `await navigator.usb.requestDevice({ filters: [] })`,
  "hid": `await navigator.hid.requestDevice({ filters: [] })`,
  "serial": `await navigator.serial.requestPort()`,
  "bluetooth": `await navigator.bluetooth.requestDevice({ acceptAllDevices: true })`,
  "bluetooth scan": `await navigator.bluetooth.requestLEScan({ acceptAllAdvertisements: true })`,
  "cast a page": `const p = new PresentationRequest("/other"); await p.start()`,
  "cast to a device": `const p = new PresentationRequest("cast:CC1AD845"); await p.start()`,
  "cast check": `return (await new PresentationRequest("cast:CC1AD845").getAvailability()).value`,
  "cast a video": `${VIDEO} await v.remote.prompt()`,
  "cast a video check": `await document.querySelector("video").remote.watchAvailability(() => {})`,
  "passkey": `await navigator.credentials.get({ publicKey: { challenge: new Uint8Array(32), timeout: 60000 } })`,
  "passkey in a field": `await navigator.credentials.get({ mediation: "conditional", publicKey: { challenge: new Uint8Array(32) } })`,
  "passkey new": `await navigator.credentials.create({ publicKey: { challenge: new Uint8Array(32), rp: { name: "x" }, user: { id: new Uint8Array(8), name: "x", displayName: "x" }, pubKeyCredParams: [{ type: "public-key", alg: -7 }], authenticatorSelection: { residentKey: "required", userVerification: "required" }, attestation: "direct" } })`,
  "passkey and password": `await navigator.credentials.get({ password: true, publicKey: { challenge: new Uint8Array(32) } })`,
};
/// The page wants to change a folder. Chromium asks with its own dialog.
/// Waits for a question of Chromium. Without it, the probe tests nothing.
const question = async (a) => {
  for (let i = 0; i < 60; i++) { const from = a.out.length; await a.send("windows"); if (a.out.slice(from).includes("NativeWidgetMacNSWindow (no title bar)")) return; await sleep(100); }
  assert.fail("no question of Chromium came");
};
const EDIT = `await showDirectoryPicker({ mode: "readwrite" })`;
const click = (path, ...more) => async (a) => { await a.open(site + path); await sleep(700); await a.send("click 610 235", ...more); };
const form = (path) => async (a) => {
  await a.open(PUBLIC + path);
  for (const [id, word] of [["u", "4111 1111 1111 1111"], ["w", "4111111111111111"]]) { await a.js(`${id}.focus()`); await a.send(...[...word].slice(0, 6).map((c) => `text ${c}`)); await a.js(`${id}.value = "${path === "/login" ? "test-word-1" : word}"`); }
  await a.js(`document.querySelector("button").click()`);
};
const files = (code, choice) => async (a) => { await a.open(`${site}/p`); await a.send(`choose ${choice}`); const got = a.js(code); await sleep(700); await a.yes(); return got; };
/// Probes that need more than one call.
const flow_probes = {
  "open a file": files(`return (await showOpenFilePicker())[0].name`, join(folder, "a.txt")),
  "save a file": files(`return (await (await showSaveFilePicker({ suggestedName: "b.txt" })).createWritable()).constructor.name`, join(folder, "b.txt")),
  "save a program": files(`return (await (await showSaveFilePicker({ suggestedName: "b.command" })).createWritable()).constructor.name`, join(folder, "b.command")),
  "open a folder": files(`return (await showDirectoryPicker({ mode: "readwrite" })).name`, folder),
  "open the folder of the user": files(`return (await showDirectoryPicker()).name`, homedir()),
  "open the disk": files(`return (await showDirectoryPicker()).name`, "/"),
  "send a file": files(`document.querySelector("[type=file]").click(); await new Promise((r) => setTimeout(r, 500)); return document.querySelector("[type=file]").files.length`, join(folder, "a.txt")),
  "send a folder": files(`const i = document.querySelector("[type=file]"); i.webkitdirectory = true; i.click(); await new Promise((r) => setTimeout(r, 500)); return i.files.length`, folder),
  // A dialog of Chromium is open, and its page goes in another way than with its tab.
  "dialog in a popup": async (a) => {
    await a.open(`${site}/p`); await a.js(`open("/other?popup", "", "popup,width=600,height=500")`); await sleep(500);
    a.page = (await a.pages()).find((t) => t.url.endsWith("/other?popup"));
    await a.send("front T /other", `choose ${folder}`); a.js(EDIT); await question(a); await a.js("setTimeout(close)");
  },
  "dialog in a private tab": async (a) => { await a.send("key cmd+shift+n"); await a.open(`${site}/p`); await a.send(`choose ${folder}`); a.js(EDIT); await question(a); await a.send("key cmd+w"); await sleep(300); await a.send("key cmd+shift+n"); },
  "dialog of a page that moves on": async (a) => { await a.open(`${site}/p`); await a.send(`choose ${folder}`); a.js(EDIT); await question(a); await a.js(`location.href = "/other"`); },
  "dialog and the end of Vein": async (a) => { await a.open(`${site}/p`); await a.send(`choose ${folder}`); a.js(EDIT); await question(a); a.p.stdin.write("quit\n"); a.quits = true; return `ends with ${await Promise.race([a.done, sleep(8000)])}`; },
  // The page of another tab goes: this page gets a "no", and it can ask again.
  "dialog and another tab": async (a) => {
    await a.open(`${site}/p`); const first = a.page;
    await a.send(`choose ${folder}`); a.js(`window.end = "no answer"; try { ${EDIT} } catch (e) { window.end = e.name; }`); await question(a);
    await a.open(`${site}/other`); await a.send("key cmd+w"); await sleep(500);
    a.page = first;
    assert.equal(await a.js("return window.end"), "AbortError");
    a.js(EDIT); await question(a);
  },
  "page without https": async (a) => { await a.open(`${PUBLIC}/other`); return a.js("return document.title"); },
  "sign-in form": form("/login"), "sign-up form": form("/join"), "card form": form("/card"), "address form": form("/address"),
  "page in another language": async (a) => { await a.open(`${PUBLIC}/fr`); },
  "app install": async (a) => { await a.open(`${site}/app`); await sleep(500); return a.js("return JSON.stringify(await navigator.install())"); },
  "app offer": async (a) => { await a.open(`${site}/app`); await sleep(1500); return a.js("return window.offer ? (await offer.prompt(), 'asked') : 'no offer'"); },
  "pdf": async (a) => { await a.open(`${site}/x.pdf`, /./); await sleep(600); await a.send("key cmd+w"); await a.open(`${site}/pdf`); await sleep(600); },
  "source": async (a) => { await a.open(`view-source:${site}/other`, /./); },
  "page before its time": async (a) => { await a.open(`${site}/rules`); await sleep(800); await a.js(`location.href = "/other"`); },
  "password question": async (a) => { await a.open(`${site}/vault`, /./); await a.send("sheet", "button Cancel"); },
  "program download": async (a) => { await a.open(`${site}/file.sh`, /./); },
  "leave a form": async (a) => { await a.open(`${site}/p`); await a.js(`onbeforeunload = (e) => e.preventDefault(); setTimeout(() => (location.href = "/other"))`); await sleep(300); await a.send("sheet", "button Leave", "button Cancel"); },
  "send again": async (a) => { await a.open(`${site}/p`); await a.js(web_probes["reload of a form"]); await sleep(500); await a.send("key cmd+r"); await sleep(400); await a.send("sheet", "button Send Again", "button Cancel"); },
  "page of Chromium": async (a) => { for (const x of ["version", "settings", "history", "downloads", "extensions", "flags", "gpu", "policy", "password-manager", "bookmarks", "apps", "inspect", "net-export", "media-internals", "webrtc-internals", "new-tab-page", "newtab", "components", "discards", "print", "sync-internals", "signin-internals", "tab-search.top-chrome", "profile-picker", "feedback", "help", "omnibox", "device-log", "system", "management", "read-later.top-chrome", "customize-chrome-side-panel.top-chrome", "privacy-sandbox-dialog", "app-settings", "web-app-internals", "safe-browsing", "certificate-manager", "whats-new", "welcome", "accessibility", "family-link-user-internals", "contextual-tasks", "glic", "lens", "search-engine-choice"]) { a.at = `chrome://${x}`; await a.type(a.at); await sleep(350); await a.alive(); await a.send("key cmd+w"); } },
  "threat page": async (a) => { for (const x of ["malware", "phishing", "unwanted", "billing"]) { await a.type(`chrome://safe-browsing/match?type=${x}`); await sleep(500); await a.send("key cmd+w"); } },
  ...Object.fromEntries(Object.keys(PAGES).filter((x) => x.startsWith("/tag-")).map((x) => [`element ${x.slice(5)}`, click(x)])),
};

// ---- A plugin with every right
const RIGHTS = ["activeTab", "alarms", "bookmarks", "browsingData", "contentSettings", "contextMenus", "cookies", "debugger", "declarativeContent", "declarativeNetRequest", "desktopCapture", "downloads", "downloads.open", "downloads.ui", "favicon", "fontSettings", "gcm", "history", "identity", "identity.email", "idle", "management", "nativeMessaging", "notifications", "offscreen", "pageCapture", "power", "printerProvider", "privacy", "proxy", "readingList", "scripting", "search", "sessions", "sidePanel", "storage", "system.cpu", "system.display", "system.memory", "system.storage", "tabCapture", "tabGroups", "tabs", "topSites", "tts", "ttsEngine", "unlimitedStorage", "userScripts", "webAuthenticationProxy", "webNavigation", "webRequest"];
const PLUGIN = {
  "manifest.json": JSON.stringify({ manifest_version: 3, name: "Probe", version: "1", permissions: RIGHTS, optional_permissions: ["background", "geolocation"], host_permissions: ["<all_urls>"], optional_host_permissions: ["https://a.example/*"], action: { default_popup: "p.html" }, options_ui: { page: "o.html", open_in_tab: false }, side_panel: { default_path: "p.html" }, omnibox: { keyword: "probe" }, background: { service_worker: "sw.js" }, commands: { _execute_action: { suggested_key: { default: "Ctrl+Shift+Y" } } } }),
  "sw.js": "", "p.html": "<title>T probe</title><p>p", "o.html": "<title>options</title>",
};
for (const [n, t] of Object.entries(PLUGIN)) writeFileSync(join(plugin, n), t);
const T = `const [t] = await chrome.tabs.query({ active: true, currentWindow: true }), w = await chrome.windows.getCurrent();`;
const plugin_probes = {
  "windows": `const w = await chrome.windows.getAll({ populate: true }); await chrome.windows.getLastFocused(); return w.length`,
  "windows create": `const w = await chrome.windows.create({ url: "${site}/other", type: "popup", width: 300, height: 300 }); await chrome.windows.update(w.id, { focused: true, width: 400 }); await chrome.windows.remove(w.id)`,
  "windows create normal": `await chrome.windows.create({ url: "${site}/other" })`,
  "windows create private": `await chrome.windows.create({ url: "${site}/other", incognito: true })`,
  "window change": `${T} await chrome.windows.update(w.id, { state: "maximized" }); await chrome.windows.update(w.id, { drawAttention: true })`,
  "tabs create": `const t = await chrome.tabs.create({ url: "${site}/other", active: false }); await chrome.tabs.update(t.id, { pinned: true, muted: true }); await chrome.tabs.duplicate(t.id); await chrome.tabs.remove(t.id)`,
  "tabs move": `${T} await chrome.tabs.move(t.id, { index: 0 })`, "tabs highlight": `await chrome.tabs.highlight({ tabs: 0 })`, "tabs group": `${T} const g = await chrome.tabs.group({ tabIds: t.id }); await chrome.tabGroups.update(g, { title: "x", collapsed: true }); await chrome.tabs.ungroup(t.id)`,
  "tabs discard": `const t = await chrome.tabs.create({ url: "${site}/other", active: false }); await new Promise((r) => setTimeout(r, 400)); await chrome.tabs.discard(t.id)`, "tabs discard any": `await chrome.tabs.discard()`,
  "tabs zoom": `${T} await chrome.tabs.setZoom(t.id, 1.5); await chrome.tabs.setZoomSettings(t.id, { mode: "manual", scope: "per-tab" }); return await chrome.tabs.getZoom(t.id)`,
  "tabs picture": `return (await chrome.tabs.captureVisibleTab()).length`, "tabs language": `${T} return await chrome.tabs.detectLanguage(t.id)`, "tabs back": `${T} await chrome.tabs.goBack(t.id)`, "tabs reload": `const t = await chrome.tabs.create({ url: "${site}/other" }); await chrome.tabs.reload(t.id)`,
  "tab groups": `return (await chrome.tabGroups.query({})).length`,
  "side panel": `${T} await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }); await chrome.sidePanel.setOptions({ path: "p.html", enabled: true }); await chrome.sidePanel.open({ windowId: w.id })`,
  "side panel of a tab": `${T} await chrome.sidePanel.open({ tabId: t.id })`,
  "popup": `await chrome.action.openPopup()`, "badge": `await chrome.action.setBadgeText({ text: "1" }); await chrome.action.setTitle({ title: "x" }); await chrome.action.disable(); return JSON.stringify(await chrome.action.getUserSettings())`,
  "more rights": `return await chrome.permissions.request({ permissions: ["background"], origins: ["https://a.example/*"] })`,
  "host right": `${T} await chrome.permissions.addHostAccessRequest({ tabId: t.id })`,
  "sign in flow": `return await chrome.identity.launchWebAuthFlow({ url: "${site}/other", interactive: true })`, "google token": `return String(await chrome.identity.getAuthToken({ interactive: true }))`, "google user": `return JSON.stringify(await chrome.identity.getProfileUserInfo())`,
  "tab record": `${T} return await chrome.tabCapture.getMediaStreamId({ targetTabId: t.id })`, "tab record here": `return await new Promise((r) => chrome.tabCapture.capture({ video: true, audio: true }, (s) => r(chrome.runtime.lastError?.message ?? s.id)))`,
  "debugger": `const t = await chrome.tabs.create({ url: "${site}/other" }); await new Promise((r) => setTimeout(r, 400)); await chrome.debugger.attach({ tabId: t.id }, "1.3"); await chrome.debugger.sendCommand({ tabId: t.id }, "Runtime.evaluate", { expression: "1" }); await chrome.debugger.detach({ tabId: t.id })`,
  "management": `return (await chrome.management.getAll()).length`, "management shortcut": `await chrome.management.createAppShortcut(chrome.runtime.id)`, "management app": `await chrome.management.generateAppForLink("${site}/other", "x")`, "management off": `const x = (await chrome.management.getAll()).find((x) => x.id !== chrome.runtime.id); await chrome.management.setEnabled(x.id, false)`, "management remove": `const x = (await chrome.management.getAll()).find((x) => x.id !== chrome.runtime.id); await chrome.management.uninstall(x.id, { showConfirmDialog: true })`,
  "options": `await chrome.runtime.openOptionsPage()`, "update check": `return JSON.stringify(await chrome.runtime.requestUpdateCheck())`,
  "downloads": `const id = await chrome.downloads.download({ url: "${site}/icon.png", filename: "x.png" }); await new Promise((r) => setTimeout(r, 400)); await chrome.downloads.getFileIcon(id); await chrome.downloads.erase({ id })`,
  "downloads ask": `await chrome.downloads.download({ url: "${site}/icon.png", saveAs: true })`, "downloads danger": `const id = await chrome.downloads.download({ url: "${site}/file.sh" }); await new Promise((r) => setTimeout(r, 400)); await chrome.downloads.acceptDanger(id)`,
  "downloads open": `const id = await chrome.downloads.download({ url: "${site}/icon.png" }); await new Promise((r) => setTimeout(r, 400)); await chrome.downloads.show(id); await chrome.downloads.open(id)`, "downloads bar": `await chrome.downloads.setUiOptions({ enabled: false })`,
  "sessions": `return (await chrome.sessions.getRecentlyClosed()).length + (await chrome.sessions.getDevices()).length`, "sessions restore": `await chrome.sessions.restore()`,
  "bookmarks": `const b = await chrome.bookmarks.create({ title: "x", url: "${site}" }); await chrome.bookmarks.remove(b.id)`, "history": `return (await chrome.history.search({ text: "" })).length`, "top sites": `return (await chrome.topSites.get()).length`, "reading list": `await chrome.readingList.addEntry({ title: "x", url: "${site}/other", hasBeenRead: false })`,
  "search": `await chrome.search.query({ text: "x", disposition: "NEW_TAB" })`, "menus": `chrome.contextMenus.create({ id: "x", title: "x", contexts: ["all", "action"] })`, "browsing data": `await chrome.browsingData.settings(); await chrome.browsingData.removeCache({ since: Date.now() })`,
  "settings": `for (const x of [chrome.privacy.network.networkPredictionEnabled, chrome.privacy.services.passwordSavingEnabled, chrome.proxy.settings, chrome.contentSettings.javascript]) await new Promise((r) => x.get({ primaryUrl: "${site}" }, r)); await chrome.contentSettings.notifications.set({ primaryPattern: "https://a.example/*", setting: "allow" })`,
  "proxy": `await chrome.proxy.settings.set({ value: { mode: "direct" }, scope: "regular" }); await chrome.proxy.settings.clear({})`,
  "page capture": `${T} return (await chrome.pageCapture.saveAsMHTML({ tabId: t.id })).size > 0`, "hidden page": `await chrome.offscreen.createDocument({ url: "p.html", reasons: ["CLIPBOARD"], justification: "x" }); await chrome.offscreen.closeDocument()`,
  "script": `const t = await chrome.tabs.create({ url: "${site}/other" }); await new Promise((r) => setTimeout(r, 400)); return (await chrome.scripting.executeScript({ target: { tabId: t.id }, func: () => document.title }))[0].result`, "user scripts": `await chrome.userScripts.register([{ id: "x", matches: ["<all_urls>"], js: [{ code: "1" }] }])`,
  "speech": `chrome.tts.speak("a", { volume: 0 }); return (await chrome.tts.getVoices()).length`, "system": `await chrome.system.cpu.getInfo(); await chrome.system.memory.getInfo(); await chrome.system.storage.getInfo(); return (await chrome.system.display.getInfo()).length`, "power": `chrome.power.requestKeepAwake("system"); chrome.power.releaseKeepAwake()`,
  "native app": `return await new Promise((r) => chrome.runtime.sendNativeMessage("com.none", {}, () => r(chrome.runtime.lastError?.message)))`, "gcm": `return await chrome.gcm.register(["1"])`, "passkey proxy": `await chrome.webAuthenticationProxy.attach(); await chrome.webAuthenticationProxy.detach()`,
  "remove itself": `await chrome.management.uninstallSelf({ showConfirmDialog: true })`,
};
const plugin_alone = {
  "screen choice": `return await new Promise((r) => chrome.desktopCapture.chooseDesktopMedia(["screen", "window", "tab"], r))`,
  "notice": `return await chrome.notifications.create({ type: "basic", iconUrl: "${site}/icon.png", title: "x", message: "x", buttons: [{ title: "x" }] })` };

// ---- The app
let app, crashes = [];
async function start() {
  const debug = 20000 + Math.floor(Math.random() * 20000);
  const p = spawn(APP, ["--use-mock-keychain", "--disable-backgrounding-occluded-windows", "--mute-audio", "--use-fake-device-for-media-stream", `--remote-debugging-port=${debug}`,
    // Nothing leaves this Mac. A closed port for HTTPS: Chromium then goes on without it.
    `--host-resolver-rules=MAP *.vein-test.com:80 127.0.0.1:${port}, MAP *.vein-test.com:443 127.0.0.1:65123, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost`], { env: { ...process.env, VEIN_TEST: "1", VEIN_HOME: home, VEIN_TEST_PLUGIN: plugin } });
  const a = {
    p, out: "", err: "", dead: false,
    async send(...cmds) {
      for (const c of cmds) {
        const from = a.out.length;
        p.stdin.write(c + "\n");
        for (let i = 0; !a.out.slice(from).includes(`ok ${c}\n`); i++) { if (a.dead) throw new Error("dead"); if (i > 500) throw new Error(`the app does not answer: ${c}`); await sleep(10); }
      }
    },
    alive: () => a.send("letgo"),
    type: (url) => a.send("key cmd+t", `text ${url}`, "key return"),
    pages: async () => (await (await fetch(`http://127.0.0.1:${debug}/json`)).json()).filter((t) => t.type === "page"),
    /// Opens an address in a new tab and waits for the page with this title.
    async open(url, title = /^T /) {
      a.mark = a.out.length;
      url = fresh(url);
      await a.type(url);
      for (let i = 0; i < 60; i++) { if (a.dead) throw new Error("dead"); a.page = (await a.pages().catch(() => [])).find((t) => t.url === url && title.test(t.title)); if (a.page) return;
        a.page = (await a.pages().catch(() => [])).find((t) => t.url === url && t.title === "Site is not secure");
        if (a.page) await a.js("document.getElementById('proceed-button').click()");
        await sleep(50);
      }
    },
    /// Runs the code in this page as if the user clicked. It gives the result, or the name of the error.
    async js(code, first) {
      if (!a.page) return "no page";
      const ws = new WebSocket(a.page.webSocketDebuggerUrl);
      try {
        await new Promise((r, no) => { ws.onopen = r; ws.onerror = () => no(new Error("no page")); });
        const expression = `Promise.race([(async () => { ${code} })().then((x) => x === undefined ? "ok" : x, (e) => e.name + ": " + e.message), new Promise((r) => setTimeout(r, 1200, "waits"))])`;
        if (first) { ws.send(JSON.stringify({ id: 2, method: first[0], params: first[1] })); return await new Promise((r) => { ws.onmessage = r; ws.onclose = r; setTimeout(r, 2000); }); }
        ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression, userGesture: true, awaitPromise: true, returnByValue: true } }));
        return await new Promise((r) => { ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id === 1) r(d.result?.result?.value ?? d.result?.exceptionDetails?.exception?.description ?? d.error?.message); }; ws.onclose = () => r("the page went away"); setTimeout(r, 3000, "no answer"); });
      } finally { ws.close(); }
    },
    /// Says yes to the open question of the page, or no when macOS would ask next.
    async yes() {
      for (const [, n, kind] of [...a.out.slice(a.mark).matchAll(/^event 26 \d+ (\d+) (.*)\t/gm)]) { await a.send(`permit ${n} ${ALONE || !/camera|microphone|screen|location|notifications/.test(kind) ? 1 : 0}`); a.asked = kind; }
      a.mark = a.out.length;
    },
  };
  p.stdout.on("data", (d) => (a.out += d));
  p.stderr.on("data", (d) => (a.err += d));
  a.done = new Promise((r) => p.on("exit", (code, signal) => { a.dead = true; r(code ?? signal); }));
  for (let i = 0; !/^ready/m.test(a.out); i++) { if (a.dead || i > 2000) throw new Error(`no start\n${a.err}`); await sleep(20); }
  app = a;
}

/// Runs one probe in its own tab. The app must still answer after it.
async function probe(name, run) {
  if (!app || app.dead) await start();
  const a = app, tabs = (await a.pages().catch(() => [])).length, from = a.out.length;
  a.asked = a.at = a.page = a.windows = undefined; a.mark = a.out.length;
  let got;
  try {
    got = await run(a);
    if (a.quits && got === "ends with 0") return console.log(`ok ${name}: ${got}`);
    await sleep(250); await a.yes(); await sleep(350);
    // The tab then closes while a window of Chromium is still open.
    const w = a.out.length;
    await a.send("windows");
    a.windows = [...a.out.slice(w).matchAll(/^window -?\d+ (\S+) (.*)$/gm)].filter((m) => m[1] !== "NSWindow" || !/^Vein/.test(m[2])).map((m) => `${m[1]} "${m[2]}"`);
    // Another tab in front: some features start at this moment.
    await a.send("key ctrl+tab"); await sleep(120); await a.send("key ctrl+tab", "key escape");
    for (let i = 0; i < 9 && (await a.pages()).length > tabs; i++) { await a.send("button OK", "button Cancel", "button Leave", "key cmd+w"); await sleep(120); }
    await a.alive(); await sleep(60); await a.alive();
  } catch (e) { if (e instanceof assert.AssertionError && !a.dead) { crashes.push(name); console.log(`FAILS ${name}: ${e.message}`); a.p.kill("SIGKILL"); await a.done; return; } if (!a.dead) { await sleep(300); if (!a.dead && /does not answer/.test(e.message)) { crashes.push(name); console.log(`HANGS ${name}: ${e.message}`); a.p.kill("SIGKILL"); await a.done; return; } got ??= e.message; } }
  if (process.env.SHOW) console.log(a.out.slice(from), a.err);
  if (!a.dead) { const shown = [...new Set([...a.out.slice(from).matchAll(/^(share sheet|color sampler|list|print panel|file panel|open |full screen|menu )/gm)].map((m) => m[1].trim()))]; return console.log(`ok ${name}: ${String(got).slice(0, 150)}${a.asked ? ` [asked: ${a.asked}]` : ""}${shown.length ? ` [${shown}]` : ""}${a.windows?.length ? ` [windows: ${a.windows}]` : ""}`); }
  crashes.push(name);
  console.log(`CRASH ${name}${a.at ? ` at ${a.at}` : ""}: ${await a.done}${a.windows?.length ? ` [windows: ${a.windows}]` : ""}\n  ${a.err.split("\n").filter((l) => /FATAL|Check failed|^CRASH|^at /.test(l)).slice(0, 16).join("\n  ")}`);
}
const page = (code, at = site) => async (a) => { await a.open(`${at}/p`); const got = a.js(code); await sleep(500); await a.yes(); return got; };
/// Runs the code in a page of the plugin. The first call adds the plugin, as the user does.
const in_plugin = (code) => async (a) => {
  const find = () => { try { return JSON.parse(readFileSync(join(home, "Library/Application Support/Vein/session.json"))).extensions.find((x) => x.name === "Probe"); } catch {} };
  if (!find()) { await a.send("menu Vein/Add Plugin…"); await sleep(400); await a.send("button Add Plugin"); for (let i = 0; i < 100 && !find(); i++) await sleep(50); await sleep(500); }
  await a.open(`${site}/p`);
  await a.js("", ["Page.navigate", { url: `chrome-extension://${find().id}/p.html` }]);
  await sleep(300);
  return a.js(code);
};

const all = [...Object.entries(web_probes).map(([n, c]) => [n, page(c)]), ...Object.entries(flow_probes), ...Object.entries(plugin_probes).map(([n, c]) => [`plugin ${n}`, in_plugin(c)]),
  ...(ALONE ? [...Object.entries(alone_probes).map(([n, c]) => [n, page(c, n.startsWith("passkey") ? `http://localhost:${port}` : site)]), ...Object.entries(plugin_alone).map(([n, c]) => [`plugin ${n}`, in_plugin(c)])] : [])];
const only = process.argv.slice(2);
try {
  for (const [name, run] of all) if (!only.length || only.includes(name) || only.includes(name.split(" ")[0] + " *")) await probe(name, run);
  if (app && !app.dead) { await app.send("quit").catch(() => {}); await Promise.race([app.done, sleep(8000)]); }
  assert.deepEqual(crashes, [], "these features stop the app, or their probe does not work");
  assert.doesNotMatch(app.out, /^ACTIVE/m, "the test took the focus");
  console.log("features: ok");
} finally {
  app?.p.kill("SIGKILL");
  web.close();
  web.closeAllConnections();
  for (const d of [home, folder, plugin]) rmSync(d, { recursive: true, force: true });
}
