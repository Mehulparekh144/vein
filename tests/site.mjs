// Checks the website and the README without a browser: all files are there, and the command bar of the page has the words and the rules of the app. Run: node tests/site.mjs
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import assert from "node:assert/strict";

const root = join(import.meta.dirname, ".."), read = (f) => readFileSync(join(root, f), "utf8");
const page = read("site/index.html"), code = read("site/site.js"), readme = read("README.md");
let n = 0;
for (const [file, text] of [["site/index.html", page], ["site/style.css", read("site/style.css")], ["site/site.js", code], ["README.md", readme]])
  for (const [, at] of text.matchAll(/(?:src|srcset|href|image" content)="([^"]+)"|\]\((?!http)([^)]+)\)|url\((fonts[^)]+)\)/g).map((m) => [0, m[1] ?? m[2] ?? m[3]]))
    if (!/^(https:|#)/.test(at)) { assert.ok(existsSync(join(root, dirname(file), at)), `${file}: ${at}`); n++; }
for (const id of page.matchAll(/href="#([^"]+)"/g)) assert.ok(page.includes(`id="${id[1]}"`), id[1]);
assert.ok(!page.includes("module"), "a module does not run when the page is opened as a file");

// What a search engine reads. The address of the website is in many places, and all must be the same.
const meta = (name) => page.match(new RegExp(`(?:name|property)="${name}" content="([^"]*)"`))[1], home = page.match(/rel="canonical" href="([^"]+)"/)[1];
const [site, product] = JSON.parse(page.match(/ld\+json">([^]*?)<\/script>/)[1])["@graph"], title = page.match(/<title>(.*)<\/title>/)[1];
assert.ok(title.length <= 60, `a search result cuts the title: ${title.length}`);
assert.ok(meta("description").length <= 160, `a search result cuts the description: ${meta("description").length}`);
assert.equal(page.match(/<h1/g).length, 1);
for (const at of [meta("og:url"), site.url, product.url, read("site/sitemap.xml").match(/<loc>(.*)<\/loc>/)[1]]) assert.equal(at, home);
for (const at of [meta("og:image"), product.image]) { assert.ok(at.startsWith(home) && existsSync(join(root, "site", at.slice(home.length))), at); n++; }
assert.ok(page.includes(`href="${product.downloadUrl}"`), "the download of the data is not the download of the page");

// The visitor picks the color of the page, and the text must be readable on each one. This is oklch as a screen with sRGB shows it.
const css = read("site/style.css"), shine = (L, C, h) => {
  const a = C * Math.cos(h * Math.PI / 180), b = C * Math.sin(h * Math.PI / 180), [l, m, s] = [L + .3963 * a + .2158 * b, L - .1056 * a - .0639 * b, L - .0895 * a - 1.2915 * b].map((x) => x ** 3);
  const [red, green, blue] = [4.0767 * l - 3.3077 * m + .231 * s, -1.2684 * l + 2.6098 * m - .3413 * s, -.0042 * l - .7034 * m + 1.7076 * s].map((x) => Math.min(1, Math.max(0, x)));
  return .2126 * red + .7152 * green + .0722 * blue + .05;
}, color = (name) => css.match(new RegExp(`--${name}: oklch\\(([\\d.]+) ([\\d.]+)`)).slice(1).map(Number), [ground, ink] = [color("blood"), color("ink")];
for (let h = 0; h < 360; h++) assert.ok(shine(...ink, 24) / shine(...ground, h) >= 4.5, `the text is not readable on the color ${h}`);

// The website and the first lines of the README make no claims, see `docs/PRODUCT.md`.
for (const text of [page, readme.slice(0, readme.indexOf("## Install"))]) assert.doesNotMatch(text, /\b(better|best|fast\w*|quick\w*|smaller|smallest|secure|safe\w*|private\w*|powerful|\d+ ms|open source)\b/i);

// The words of the page are words of the app, with the same address, and each has its icon.
const { words, address } = new Function(`${code.slice(0, code.indexOf("\nconst $"))}; return { words, address }`)();
const app = new Map(read("src/core/binds.blood").split("\n").map((l) => l.trim().split(/\s+/)).filter((w) => /^https?:/.test(w[1])));
for (const [word, at] of Object.entries(words)) assert.equal(at, app.get(word), word);
for (const [, icon] of code.match(/known = (\{[^}]*\})/)[1].matchAll(/: "(\w+)"/g)) assert.ok(existsSync(join(root, `site/img/${icon}.png`)), icon);

for (const [text, want] of [["gh torvalds/linux", "https://github.com/torvalds/linux"], ["gh", "https://github.com/"], ["w a&b c", "https://en.wikipedia.org/w/index.php?search=a%26b%20c"], ["example.com/x", "https://example.com/x"],
  ["http://a.b:80/", "http://a.b:80/"], ["two words", "https://www.google.com/search?q=two%20words"], ["javascript:alert(1)", "https://www.google.com/search?q=javascript%3Aalert(1)"], ["", "https://www.google.com/search?q="]]) assert.equal(address(text), want, text);
console.log(`site: ok, ${n} files`);
