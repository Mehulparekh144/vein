// The server for reports: Vein sends a report here, and this makes an issue of it. So the person needs no account, and Vein has no key of GitHub.
// It runs on Cloudflare Workers. How to start it: docs/REPORTS.md. Test: node tests/reports.mjs
import { Buffer } from "node:buffer";
import { sign } from "node:crypto";

const MOST = 1_500_000; // bytes of one report with its picture

export default {
  async fetch(request, env) {
    if (request.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST" } });
    // The address of the person is only the key of this limit. Nothing writes it down.
    const one = await env.EACH.limit({ key: request.headers.get("cf-connecting-ip") ?? "" });
    if (!one.success || !(await env.ALL.limit({ key: "all" })).success) return new Response(null, { status: 429 });
    const text = await read(request.body);
    if (text === null) return new Response(null, { status: 413 });
    const report = parse(text);
    if (!report) return new Response(null, { status: 400 });
    try {
      await make_issue(report, env);
    } catch (e) {
      console.error(JSON.stringify({ message: "no issue", error: String(e) }));
      return new Response(null, { status: 502 });
    }
    return new Response(null, { status: 201 });
  },
};

/// The body as text. It stops when the body is too long, so a very long one does not fill the memory.
async function read(body) {
  const parts = [];
  let size = 0;
  for await (const part of body ?? []) {
    if ((size += part.length) > MOST) return null;
    parts.push(part);
  }
  return Buffer.concat(parts).toString();
}

/// The report, or null when it is not one from Vein.
function parse(text) {
  let r;
  try { r = JSON.parse(text); } catch { return null; }
  const { did = "", log, picture = "" } = r ?? {};
  if (typeof did !== "string" || typeof log !== "string" || typeof picture !== "string" || !log.trim() || did.length > 5000 || log.length > 10_000) return null;
  // Each JPEG starts with these letters in base64.
  if (picture && !/^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(picture)) return null;
  return { did: did.trim(), log: log.trim(), picture };
}

/// Text of a person that we do not know. As code it cannot name people, load pictures or make links.
const quote = (text) => `\`\`\`text\n${text.replaceAll("```", "'''")}\n\`\`\``;

async function make_issue({ did, log, picture }, env) {
  const hub = await sign_in(env);
  let shot = "";
  if (picture) {
    const name = `pictures/${crypto.randomUUID()}.jpg`;
    await hub("PUT", `/repos/${env.REPO}/contents/${name}`, { message: "Add the picture of a report", content: picture });
    shot = `\n\n![The window](https://github.com/${env.REPO}/blob/main/${name}?raw=true)`;
  }
  const crash = log.match(/^EXC_\w+ \w+/m)?.[0];
  const title = `${crash ? `${crash}: ` : ""}${(did || log).split("\n")[0]}`.slice(0, 100);
  await hub("POST", `/repos/${env.REPO}/issues`, { title, body: `${did ? `${quote(did)}\n\n` : ""}${quote(log)}${shot}` });
}

/// Calls GitHub as the app "Vein Reports". The key of the app makes a pass for one hour, and only for the repository of the reports.
async function sign_in(env) {
  const now = Math.floor(Date.now() / 1000), part = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  // GitHub refuses a pass from the future, and its clock can be a little behind.
  const head = `${part({ alg: "RS256", typ: "JWT" })}.${part({ iss: env.APP_ID, iat: now - 60, exp: now + 300 })}`;
  const app = hub_with(`${head}.${sign("sha256", Buffer.from(head), env.APP_KEY).toString("base64url")}`);
  const { id } = await app("GET", `/repos/${env.REPO}/installation`);
  const { token } = await app("POST", `/app/installations/${id}/access_tokens`);
  return hub_with(token);
}

const hub_with = (token) => async (method, path, body) => {
  const headers = { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "user-agent": "vein-reports", "x-github-api-version": "2022-11-28" };
  const r = await fetch(`https://api.github.com${path}`, { method, headers, body: body && JSON.stringify(body) });
  if (!r.ok) throw new Error(`${method} ${path.split("/").slice(0, 5).join("/")}: ${r.status}`);
  return r.json();
};
