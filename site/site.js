// The command bar of the page. It has words of `src/core/binds.blood` and the rules of `src/core/suggest.blood`. A plain script, so the page also works as a file.
const words = {
  gh: "https://github.com/{}",
  yt: "https://www.youtube.com/results?search_query={q}",
  w: "https://en.wikipedia.org/w/index.php?search={q}",
  r: "https://www.reddit.com/r/{}",
  npm: "https://www.npmjs.com/package/{}",
  maps: "https://www.google.com/maps/search/{q}",
};
/// `gh torvalds/linux` -> the address.
function address(text) {
  const [word, ...rest] = text.trim().split(/\s+/), more = rest.join(" ");
  if (Object.hasOwn(words, word)) return more ? words[word].replace("{q}", encodeURIComponent(more)).replace("{}", encodeURI(more)) : new URL(words[word]).origin + "/";
  if (/^(https?:\/\/)?[\w-]+(\.[\w-]+)+(:\d+)?(\/\S*)?$/.test(text.trim())) return text.trim().replace(/^(?!https?:)/, "https://");
  return `https://www.google.com/search?q=${encodeURIComponent(text.trim())}`;
}

const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)], still = matchMedia("(prefers-reduced-motion: reduce)").matches, OUT = "cubic-bezier(.23, 1, .32, 1)";
/// Runs `then` one time for each element, when it comes on the screen.
const seen = (list, then) => { const o = new IntersectionObserver((all) => { for (const e of all) if (e.isIntersecting) { o.unobserve(e.target); then(e.target); } }, { rootMargin: "0px 0px -12%" }); list.forEach((x) => o.observe(x)); };
document.documentElement.classList.add("js"); seen($$("h2"), (h) => h.classList.add("on"));

// ---- The color of the page. The headline answers the first time.
const hue = $(".hue input"), root = document.documentElement; let mine = false;
const paint = (angle) => { hue.value = angle; root.style.setProperty("--hue", angle); };
hue.oninput = () => {
  paint(hue.value); $("meta[name=theme-color]").content = getComputedStyle(document.body).backgroundColor;
  if (mine) return;
  mine = true; const word = $("h1 span"); word.textContent = "Now it’s";
  if (!still) word.animate([{ clipPath: "inset(0 0 100%)", transform: "translateY(.5em)" }, { clipPath: "inset(-.2em -.2em -.3em)", transform: "none" }], { duration: 500, easing: OUT });
};
hue.onpointerdown = () => (mine ||= null); // A hand on the slider stops the hint, but it is not a new color yet.
// The slider moves a little and comes back, one time, so the visitor sees what it does.
if (!still) setTimeout(() => { const from = performance.now(); (function tick(now) { const t = Math.max(0, now - from) / 1600; if (mine !== false) return; paint(t < 1 ? 24 + 46 * Math.sin(Math.PI * t) ** 2 : 24); if (t < 1) requestAnimationFrame(tick); })(from); }, 1200);

// ---- The windows: a swipe, a click on a window or a name
const strip = $(".strip"), windows = $$(".strip img"), names = $$(".views button"), copy = $(".views").appendChild(document.createElement("div"));
copy.ariaHidden = true; copy.append(...names.map((b) => Object.assign(document.createElement("span"), { textContent: b.textContent })));
function mark() {
  const middle = strip.scrollLeft + strip.clientWidth / 2, far = windows.map((w) => Math.abs(w.offsetLeft - strip.offsetLeft + w.offsetWidth / 2 - middle)), at = far.indexOf(Math.min(...far));
  windows.forEach((w, i) => w.classList.toggle("on", i === at)); names.forEach((b, i) => (b.ariaPressed = i === at));
  const b = names[at]; copy.style.clipPath = `inset(0 ${copy.offsetWidth - b.offsetLeft - b.offsetWidth}px 0 ${b.offsetLeft}px round 99px)`;
}
strip.onscroll = mark; const sizes = new ResizeObserver(mark); sizes.observe(strip); sizes.observe(copy); // The names get a different size when the font comes.
[names, windows].forEach((list) => list.forEach((x, i) => (x.onclick = () => windows[i].scrollIntoView({ behavior: still ? "auto" : "smooth", block: "nearest", inline: innerWidth > 600 ? "center" : "start" }))));

// ---- The command bar
const bar = $(".bar"), input = $(".bar input"), icon = $(".bar img"), output = $(".bar output");
/// The new icon and address come in with a short move, but only when the site changes. The app does the same.
function show() {
  const url = address(input.value), host = url.split("/")[2], known = { "github.com": "gh", "www.youtube.com": "yt", "en.wikipedia.org": "w", "www.reddit.com": "r", "www.google.com": "google" }[host], next = `img/${known ?? "icon"}.png`;
  output.textContent = url.replaceAll("%20", " ").replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
  if (icon.getAttribute("src") === next) return;
  icon.src = next; if (still) return;
  icon.animate([{ opacity: 0, transform: "scale(.8)" }, {}], { duration: 200, easing: OUT }); output.animate([{ opacity: 0, transform: "translateY(6px)" }, {}], { duration: 200, easing: OUT });
}
let typing; // The demo stops when the visitor types or takes a different word.
input.oninput = () => { clearInterval(typing); show(); };
for (const b of $$("p > button")) b.onclick = () => {
  const text = b.textContent; let n = still ? text.length - 1 : 0; clearInterval(typing);
  typing = setInterval(() => { input.value = text.slice(0, ++n); show(); if (n >= text.length) clearInterval(typing); }, 45);
};
bar.onsubmit = (e) => { e.preventDefault(); if (input.value.trim()) open(address(input.value), "_blank", "noopener"); };
