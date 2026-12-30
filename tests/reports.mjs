// Checks the server for reports with a false GitHub. No window, no network. Run: node tests/reports.mjs
import assert from "node:assert/strict";
import { generateKeyPairSync, verify } from "node:crypto";
import server from "../reports/worker.mjs";

// GitHub gives a key in this form.
const key = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs1", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
const yes = { limit: async () => ({ success: true }) }, no = { limit: async () => ({ success: false }) };
const kept = new Map(), PICTURES = { put: async (name, bytes, { expirationTtl }) => { assert.equal(expirationTtl, 7_776_000); kept.set(name, bytes); }, get: async (name) => kept.get(name) ?? null };
const env = { PICTURES, REPO: "me/reports", APP_ID: "7", APP_KEY: key.privateKey, EACH: yes, ALL: yes };

/// The false GitHub. It refuses a call without the correct pass, as the real one does.
let calls = [], broken = false;
globalThis.fetch = async (url, { method, headers, body }) => {
  const path = new URL(url).pathname, pass = headers.authorization.slice(7), answer = (status, o) => new Response(JSON.stringify(o), { status });
  assert.ok(url.startsWith("https://api.github.com/") && headers["user-agent"]);
  if (path === "/repos/me/reports/installation" || path === "/app/installations/5/access_tokens") {
    const [head, claims, seal] = pass.split("."), { iss, iat, exp } = JSON.parse(Buffer.from(claims, "base64url")), now = Date.now() / 1000;
    assert.ok(verify("sha256", `${head}.${claims}`, key.publicKey, Buffer.from(seal, "base64url")), "the seal of the pass");
    assert.ok(iss === "7" && iat < now && exp > now && exp - iat <= 600, "GitHub takes a pass for 10 minutes at most");
    return path.endsWith("installation") ? answer(200, { id: 5 }) : answer(201, { token: "TOKEN" });
  }
  assert.equal(pass, "TOKEN");
  if (broken) return answer(500, {});
  calls.push([method, path, JSON.parse(body)]);
  return answer(201, {});
};
const send = async (report, more = {}, how = {}) => {
  calls = [];
  const body = typeof report === "string" ? report : JSON.stringify(report);
  return (await server.fetch(new Request("https://x.example/", { method: "POST", body, ...how }), { ...env, ...more })).status;
};

// A report with all parts. The text of a stranger stays inside its block.
const picture = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString("base64");
assert.equal(await send({ did: "I opened a page\n```\n@octocat ![x](https://evil.example/x.png)", log: "Vein 1.1.1\nEXC_CRASH SIGABRT, TCC 0", picture }), 201);
const [[post, to, issue]] = calls, [name] = kept.keys();
assert.deepEqual([post, to, issue.title], ["POST", "/repos/me/reports/issues", "EXC_CRASH SIGABRT: I opened a page"]);
assert.equal(issue.body, "```text\nI opened a page\n'''\n@octocat ![x](https://evil.example/x.png)\n```\n\n```text\nVein 1.1.1\nEXC_CRASH SIGABRT, TCC 0\n```\n\n"
  + `[Picture of the window](https://x.example/${name}.jpg)`);
const look = (path) => server.fetch(new Request(`https://x.example${path}`), env), shown = await look(`/${name}.jpg`);
assert.deepEqual([shown.status, shown.headers.get("content-type"), Buffer.from(await shown.arrayBuffer()).toString("base64")], [200, "image/jpeg", picture]);
for (const path of ["/", `/${name}`, `/${crypto.randomUUID()}.jpg`]) assert.equal((await look(path)).status, 404, path);

// Without words and without a picture, the log gives the title.
assert.equal(await send({ did: " \n", log: "\nVein 1.1.1\nmore" }), 201);
assert.deepEqual(calls, [["POST", "/repos/me/reports/issues", { title: "Vein 1.1.1", body: "```text\nVein 1.1.1\nmore\n```" }]]);

// These make no issue.
for (const bad of ["", "no JSON", "null", "[]", {}, { log: " " }, { log: 5 }, { log: "x".repeat(10_001) }, { log: "x", did: "x".repeat(5001) }, { log: "x", did: {} }, { log: "x", picture: "PHN2Zz4=" }, { log: "x", picture: "/9j/<svg>" }]) {
  assert.equal(await send(bad), 400, JSON.stringify(bad).slice(0, 40));
  assert.equal(calls.length, 0);
}
assert.equal(await send({ log: "x", picture: "/9j/" + "A".repeat(1_500_000) }), 413);
assert.equal(await send(undefined, {}, { method: "PUT" }), 405);
assert.equal(await send({ log: "x" }, { EACH: no }), 429);
assert.equal(await send({ log: "x" }, { ALL: no }), 429);
assert.equal(calls.length, 0);

// When GitHub has a problem, Vein must know it, and the log of the server has no text of the person.
const said = [], real = console.error;
console.error = (s) => said.push(s);
broken = true;
assert.equal(await send({ did: "my secret", log: "x" }), 502);
console.error = real;
assert.deepEqual(said, ['{"message":"no issue","error":"Error: POST /repos/me/reports/issues: 500"}']);
console.log("reports: ok");
