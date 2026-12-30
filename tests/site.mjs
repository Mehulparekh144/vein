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

// The page and the README have the same measured values.
for (const [, name, ms, disk, use] of page.matchAll(/<th>(\w+)<\/th><td>(\d+) ms<\/td><td>([\d,]+) MB<\/td><td>(\d+) MB/g)) { n++; assert.match(readme, new RegExp(`\\| \\**${name} .*\\b${ms} ms.*\\b${use} MB.*\\b${disk} MB`), name); }

// The words of the page are words of the app, with the same address, and each has its icon.
const { words, address } = new Function(`${code.slice(0, code.indexOf("\nconst $"))}; return { words, address }`)();
const app = new Map(read("src/core/binds.blood").split("\n").map((l) => l.trim().split(/\s+/)).filter((w) => /^https?:/.test(w[1])));
for (const [word, at] of Object.entries(words)) assert.equal(at, app.get(word), word);
for (const [, icon] of code.match(/known = (\{[^}]*\})/)[1].matchAll(/: "(\w+)"/g)) assert.ok(existsSync(join(root, `site/img/${icon}.png`)), icon);

for (const [text, want] of [["gh torvalds/linux", "https://github.com/torvalds/linux"], ["gh", "https://github.com/"], ["w a&b c", "https://en.wikipedia.org/w/index.php?search=a%26b%20c"], ["example.com/x", "https://example.com/x"],
  ["http://a.b:80/", "http://a.b:80/"], ["two words", "https://www.google.com/search?q=two%20words"], ["javascript:alert(1)", "https://www.google.com/search?q=javascript%3Aalert(1)"], ["", "https://www.google.com/search?q="]]) assert.equal(address(text), want, text);
console.log(`site: ok, ${n} files`);
