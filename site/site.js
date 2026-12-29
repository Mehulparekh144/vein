// The command bar of the page. It has words of `binds.blood` and the rules of `suggest.blood`. A plain script, so the page also works as a file.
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

const bar = document.querySelector(".bar"), input = bar.querySelector("input"), icon = bar.querySelector("img");
function show() {
  const url = address(input.value), host = url.split("/")[2], known = { "github.com": "gh", "www.youtube.com": "yt", "en.wikipedia.org": "w", "www.reddit.com": "r", "www.google.com": "google" }[host];
  icon.src = `img/${known ?? "icon"}.png`;
  bar.querySelector("output").textContent = url.replaceAll("%20", " ").replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
}
input.oninput = show;
bar.onsubmit = (e) => { e.preventDefault(); if (input.value.trim()) open(address(input.value), "_blank", "noopener"); };
for (const b of document.querySelectorAll("p button")) b.onclick = () => { input.value = b.textContent; show(); };
