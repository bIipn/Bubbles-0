// npm run test:web: a chat app on the web asks the models here, the way ChatGPT,
// Claude, Gemini or Grok would. A real connector client finds the bridge's web
// door by its address, introduces itself, is sent to the page that waits for a
// yes, and gets in only once the yes is given in the app. Stand-ins answer for
// the models, and a stand-in plays the program that gives a computer its web
// address, so it needs no accounts and puts nothing on the internet.
// Needs "npm run build" first.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { UnauthorizedError } from "@modelcontextprotocol/sdk/client/auth.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { setUp } from "./setup.mjs";
import { start } from "./stand-ins.mjs";

const PORT = 4197;
const APP = `http://127.0.0.1:${PORT}`;
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

// ── The app, in a folder of its own, with stand-ins for Gemini and for a local model ──
const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "bubbles-web-")));
const standins = await start();
const clis = path.join(home, "clis");
fs.mkdirSync(clis);
const root = setUp({ home, clis, standins: standins.port });

// Stand-ins for two programs that give a computer a web address. One says its address the way Cloudflare's
// does and stays; the other fails the way ngrok does without an account.
const tunnels = path.join(home, "tunnels");
fs.mkdirSync(tunnels);
const standIn = (name, script) => {
  const file = path.join(tunnels, `${name}.mjs`);
  fs.writeFileSync(file, script);
  if (process.platform === "win32") fs.writeFileSync(path.join(tunnels, `${name}.cmd`), `@"${process.execPath}" "${file}" %*\r\n`);
  else fs.writeFileSync(path.join(tunnels, name), `#!/bin/sh\nexec "${process.execPath}" "${file}" "$@"\n`, { mode: 0o755 });
};
standIn(
  "cloudflared",
  `import fs from "node:fs";
fs.writeFileSync(${JSON.stringify(path.join(home, "cloudflared-args.json"))}, JSON.stringify(process.argv.slice(2)));
fs.writeFileSync(${JSON.stringify(path.join(home, "cloudflared-pid"))}, String(process.pid));
console.error("2026-12-28T20:01:10Z INF Thank you for trying Cloudflare Tunnel. See https://www.cloudflare.com/website-terms/");
setTimeout(() => console.error("2026-12-28T20:01:11Z INF |  https://bubbles-test-door.trycloudflare.com  |"), 300);
setInterval(() => {}, 1000);`,
);
standIn("ngrok", `console.log('t=2026-12-28T12:01:10-0800 lvl=eror msg="authentication failed: Usage of ngrok requires a verified account and authtoken. ERR_NGROK_4018"');\nprocess.exit(1);`);

const bundle = path.resolve(".next/standalone/server.js");
const how = fs.existsSync(bundle) ? [bundle] : ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", String(PORT)];
// What lets an app ask lasts three seconds here, so the test sees it being renewed. One call waits four
// seconds, so a slow answer is still being written when it returns.
const env = { ...process.env, PATH: `${tunnels}${path.delimiter}${process.env.PATH}`, BUBBLES_HOME: root, PORT: String(PORT), HOSTNAME: "127.0.0.1", BUBBLES_WEB_ACCESS_SECONDS: "3", BUBBLES_BRIDGE_WAIT_MS: "4000" };
// The last pipe is for telling the app to close in words, which is how the desktop app does it on every system.
const app = spawn(process.execPath, how, { env, stdio: ["ignore", "ignore", "inherit", "ipc"] });

const call = async (method, url, body) => {
  const res = await fetch(APP + url, { method, headers: { "x-bubbles": "1", "content-type": "application/json" }, body: body && JSON.stringify(body) });
  const json = await res.json();
  if (!res.ok) throw new Error(`${url}: ${json.error}`);
  return json;
};
const until = async (fn, what, ms = 30_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await wait(100)) {
    const value = await fn();
    if (value) return value;
  }
  throw new Error(`Waited too long for ${what}`);
};
const web = async () => (await call("GET", "/api/bridge/state")).web;
const words = (r) => r.content.filter((c) => c.type === "text").map((c) => c.text).join("\n");
const chatOf = (r) => words(r).match(/chat "(t[0-9a-f]+)"/)?.[1];

/** A request to the door as it arrives through a tunnel: on this computer, under the web address's name. */
const knock = (port, name, where, more = {}) =>
  new Promise((ok, no) => {
    const req = http.request({ host: "127.0.0.1", port, path: where, method: more.method ?? "GET", headers: { host: name, ...more.headers } }, (res) => {
      let text = "";
      res.on("data", (d) => (text += d));
      res.on("end", () => ok({ status: res.statusCode, headers: res.headers, text }));
    });
    req.on("error", no);
    req.end(more.body);
  });

const clients = [];
/**
 * A chat app on the web, as the connector client sees it: it keeps what it is given, and "sends the person
 * to a page" by noting where. back is where the app wants the person sent afterwards, which is how the bridge tells who it is.
 */
class ChatApp {
  constructor(name, back) {
    Object.assign(this, { name, back });
  }
  get redirectUrl() {
    return this.back;
  }
  get clientMetadata() {
    return { client_name: this.name, redirect_uris: [this.back], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" };
  }
  clientInformation() {
    return this.known;
  }
  saveClientInformation(info) {
    this.known = info;
  }
  tokens() {
    return this.held;
  }
  saveTokens(tokens) {
    this.held = tokens;
    this.renewals = (this.renewals ?? 0) + 1;
  }
  redirectToAuthorization(url) {
    this.sentTo = url;
  }
  saveCodeVerifier(v) {
    this.verifier = v;
  }
  codeVerifier() {
    return this.verifier;
  }
  /** Told that what it holds is no good any more, it lets go of it, as a real app does. */
  invalidateCredentials(what) {
    if (what === "all" || what === "tokens") this.held = undefined;
    if (what === "all" || what === "client") this.known = undefined;
  }
  /** Something of the app's own that has to come back with the person, unchanged. */
  state() {
    return `from-${this.name}`;
  }
}

let address;
/** The app tries to connect. Without a yes it is turned away, and told where to send the person. */
async function tryToConnect(chat) {
  const transport = new StreamableHTTPClientTransport(new URL(address), { authProvider: chat });
  const client = new Client({ name: chat.name, version: "1.0.0" });
  try {
    await client.connect(transport);
    clients.push(client);
    return { client };
  } catch (e) {
    if (!(e instanceof UnauthorizedError)) throw e;
    return { transport };
  }
}
/** The page the person is sent to: what it says, and what it waits with. */
async function openPage(chat) {
  const res = await fetch(chat.sentTo, { headers: { accept: "text/html" } });
  const html = await res.text();
  return { status: res.status, html, policy: res.headers.get("content-security-policy"), id: html.match(/data-id="([^"]+)"/)?.[1], key: html.match(/data-k="([^"]+)"/)?.[1], code: html.match(/class="code">([^<]+)</)?.[1] };
}
const asksThePage = async (page) => (await fetch(`${new URL(address).origin}/authorize/wait?id=${encodeURIComponent(page.id)}&k=${encodeURIComponent(page.key)}`)).json();
/** The whole way in: turned away, the page, the yes in the app, back with the yes, connected. */
async function letIn(chat) {
  const first = await tryToConnect(chat);
  assert.ok(first.transport, "it is turned away until the person says yes");
  const page = await openPage(chat);
  const waiting = (await web()).waiting.find((w) => w.code === page.code);
  assert.ok(waiting, "the app shows the same code as the page");
  await call("POST", "/api/bridge/web", { allow: waiting.id });
  const said = await asksThePage(page);
  assert.equal(said.state, "allowed");
  await first.transport.finishAuth(new URL(said.to).searchParams.get("code"));
  const second = await tryToConnect(chat);
  assert.ok(second.client, "with the yes, it connects");
  return { client: second.client, page, waiting, to: new URL(said.to) };
}
const use = async (client, name, args = {}, options) => {
  const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 120_000, ...options });
  if (process.env.SHOW) console.log(`\n      ${name} ${JSON.stringify(args)}\n      ${r.isError ? "(as a problem) " : ""}${words(r).slice(0, 700).replaceAll("\n", "\n      ")}\n`);
  return r;
};

let failures = 0;
const only = process.env.ONLY && new RegExp(process.env.ONLY, "i");
const report = async (name, fn) => {
  if (only && !only.test(name)) return;
  try {
    await fn();
    console.log(`  ok    ${name}`);
  } catch (e) {
    failures++;
    console.log(`  FAIL  ${name}\n        ${String(e.stack ?? e.message).split("\n").slice(0, process.env.MORE ? 40 : 8).join("\n        ")}`);
  }
};

try {
  await until(() => fetch(`${APP}/api/state`).then((r) => r.ok, () => false), "the app to start", 60_000);
  await call("GET", "/api/accounts");

  console.log("\nthe door");
  let port;
  await report("the door is shut until the person opens it, and says which programs can give it an address", async () => {
    const before = await web();
    assert.equal(before.on, false);
    assert.equal(before.state, "closed");
    assert.equal(before.address, undefined);
    port = before.port;
    await assert.rejects(fetch(`http://127.0.0.1:${port}/mcp`, { method: "POST" }), "nothing listens there yet");
    assert.deepEqual(before.ways.map((w) => [w.id, w.stays]), [["tailscale", true], ["ngrok", true], ["cloudflared", false]]);
    // The two stand-ins are found where programs are looked for.
    assert.equal(before.ways.find((w) => w.id === "cloudflared").found, true);
    assert.equal(before.ways.find((w) => w.id === "ngrok").found, true);
    for (const w of before.ways) assert.ok(w.install.length > 5 && w.about.length > 20, w.id);
  });

  await report("a program gives the door a web address, and the door answers under that name and no other", async () => {
    const opening = (await call("POST", "/api/bridge/web", { on: true, way: "cloudflared" })).web;
    assert.equal(opening.on, true);
    const open = await until(async () => ((await web()).state === "open" ? web() : undefined), "the address");
    assert.equal(open.address, "https://bubbles-test-door.trycloudflare.com/mcp");
    port = open.port;
    // The program was pointed at the door, not at the app.
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(home, "cloudflared-args.json"), "utf8")), ["tunnel", "--no-autoupdate", "--url", `http://127.0.0.1:${port}`]);
    assert.notEqual(port, PORT);
    const found = await knock(port, "bubbles-test-door.trycloudflare.com", "/.well-known/oauth-authorization-server");
    assert.equal(found.status, 200);
    assert.equal(JSON.parse(found.text).issuer, "https://bubbles-test-door.trycloudflare.com");
    // Another name is somebody who came to the wrong place.
    assert.equal((await knock(port, "evil.example", "/.well-known/oauth-authorization-server")).status, 421);
    assert.equal((await knock(port, "bubbles-test-door.trycloudflare.com.evil.example", "/mcp", { method: "POST" })).status, 421);
  });

  await report("a program that can't open says why, in its own words", async () => {
    await call("POST", "/api/bridge/web", { way: "ngrok" });
    const stuck = await until(async () => ((await web()).state === "problem" ? web() : undefined), "the problem");
    assert.match(stuck.problem, /^ngrok stopped\. It said: .*authentication failed/);
    assert.equal(stuck.address, undefined);
  });

  await report("with an address of the person's own, the door opens at it", async () => {
    const asked = (await call("POST", "/api/bridge/web", { way: "own" })).web;
    assert.equal(asked.state, "problem");
    assert.match(asked.problem, /Type the web address/);
    await assert.rejects(call("POST", "/api/bridge/web", { address: "http://not-encrypted.example" }), /doesn't look like a web address/);
    const open = (await call("POST", "/api/bridge/web", { address: `http://127.0.0.1:${port}/` })).web;
    assert.equal(open.state, "open");
    assert.equal(open.address, `http://127.0.0.1:${port}/mcp`);
    address = open.address;
  });

  console.log("\nwhat the web can reach");
  await report("behind the door there is the bridge and its sign-in, and nothing of the app", async () => {
    const door = new URL(address).origin;
    for (const where of ["/api/state", "/api/bridge/state", "/api/bridge", "/api/threads", "/api/files", "/api/computer", "/_next/static/x.js", "/favicon.ico", "/api/bridge/extension"]) {
      for (const method of ["GET", "POST"]) assert.equal((await fetch(door + where, { method, headers: { "x-bubbles": "1" } })).status, 404, `${method} ${where}`);
    }
    // The app's own key for programs on this computer opens nothing here.
    const key = JSON.parse(fs.readFileSync(path.join(root, ".app", "bridge.json"), "utf8")).key;
    const withKey = await fetch(address, { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: "{}" });
    assert.equal(withKey.status, 401);
    // A page in a browser is turned away before anything else.
    assert.equal((await fetch(address, { method: "POST", headers: { origin: "https://evil.example" } })).status, 403);
    assert.equal((await fetch(`${door}/token`, { method: "POST", headers: { origin: "https://evil.example" } })).status, 403);
  });

  await report("an app without a yes is told where to sign in, the way every chat app looks for it", async () => {
    const door = new URL(address).origin;
    const turned = await fetch(address, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });
    assert.equal(turned.status, 401);
    assert.equal(turned.headers.get("www-authenticate"), `Bearer resource_metadata="${door}/.well-known/oauth-protected-resource/mcp"`);
    const resource = await (await fetch(`${door}/.well-known/oauth-protected-resource/mcp`)).json();
    assert.deepEqual([resource.resource, resource.authorization_servers], [address, [door]]);
    // An app that was given the address without /mcp finds the same way in.
    assert.equal((await (await fetch(`${door}/.well-known/oauth-protected-resource`)).json()).resource, door);
    const server = await (await fetch(`${door}/.well-known/oauth-authorization-server`)).json();
    assert.deepEqual(
      [server.issuer, server.authorization_endpoint, server.token_endpoint, server.registration_endpoint, server.code_challenge_methods_supported, server.authorization_response_iss_parameter_supported],
      [door, `${door}/authorize`, `${door}/token`, `${door}/register`, ["S256"], true],
    );
    // A made-up pass gets the same answer, and is told it was no good.
    const fake = await fetch(address, { method: "POST", headers: { authorization: "Bearer made-up" } });
    assert.equal(fake.status, 401);
    assert.match(fake.headers.get("www-authenticate"), /error="invalid_token"/);
  });

  console.log("\nan app asks to be let in");
  const chatgpt = new ChatApp("ChatGPT", "https://chatgpt.com/connector_platform_oauth_redirect");
  let inside;
  await report("ChatGPT is turned away, the person gets a page with a code, and the same code waits in the app", async () => {
    const first = await tryToConnect(chatgpt);
    assert.ok(first.transport);
    const page = await openPage(chatgpt);
    assert.equal(page.status, 200);
    assert.match(page.html, /<h1>ChatGPT wants to ask your models<\/h1>/);
    assert.match(page.html, /A yes sends you back to chatgpt\.com\./);
    assert.match(page.code, /^\d{3} \d{3}$/);
    // The page can run its own few lines and nothing else, and can't be put inside another page.
    assert.match(page.policy, /default-src 'none'.*script-src 'sha256-[^']+'.*frame-ancestors 'none'/);
    const waiting = (await web()).waiting;
    assert.deepEqual(waiting.map((w) => [w.label, w.host, w.known, w.code]), [["ChatGPT", "chatgpt.com", true, page.code]]);
    // Nothing has been given yet: the page is told to keep waiting, and the app still can't ask.
    assert.deepEqual(await asksThePage(page), { state: "waiting" });
    assert.deepEqual(await asksThePage({ ...page, key: "guess" }), { state: "gone" });
    assert.ok((await tryToConnect(new ChatApp("ChatGPT", chatgpt.back))).transport);
    inside = { first, page, waiting: waiting[0] };
  });

  await report("the yes is given in the app, the person goes back to ChatGPT, and ChatGPT can ask", async () => {
    await call("POST", "/api/bridge/web", { allow: inside.waiting.id });
    const said = await asksThePage(inside.page);
    assert.equal(said.state, "allowed");
    const to = new URL(said.to);
    assert.equal(to.origin + to.pathname, chatgpt.back);
    // The door says who it is, so another door's answer can't be passed off as this one's.
    assert.equal(to.searchParams.get("iss"), new URL(address).origin);
    assert.equal(to.searchParams.get("state"), "from-ChatGPT", "what the app sent along comes back with it");
    await inside.first.transport.finishAuth(to.searchParams.get("code"));
    const now = await tryToConnect(chatgpt);
    assert.ok(now.client);
    inside.client = now.client;
    const { tools } = await now.client.listTools();
    assert.deepEqual(tools.map((t) => t.name), ["ask", "answer", "models"]);
    const state = await web();
    assert.deepEqual(state.waiting, []);
    assert.deepEqual(state.allowed.map((a) => [a.label, a.host, a.known, a.asked]), [["ChatGPT", "chatgpt.com", true, 0]]);
    // Only fingerprints are kept of what the app holds.
    const kept = fs.readFileSync(path.join(root, ".app", "webdoor.json"), "utf8");
    assert.ok(!kept.includes(chatgpt.held.refresh_token) && !kept.includes(chatgpt.held.access_token));
    if (process.platform !== "win32") assert.equal(fs.statSync(path.join(root, ".app", "webdoor.json")).mode & 0o777, 0o600);
  });

  console.log("\nasking from the web");
  let chat;
  await report("ChatGPT asks Gemini, and the answer comes back and is kept as a chat marked with who asked", async () => {
    const r = await use(inside.client, "ask", { model: "gemini", message: "hello from the web" });
    assert.match(words(r), /Gemini.* answered\./);
    assert.match(words(r), /Hello from Gemini\. You said: hello from the web/);
    chat = chatOf(r);
    assert.equal((await call("GET", "/api/state")).threads.find((t) => t.id === chat)?.via, "ChatGPT");
    const saved = JSON.parse(fs.readFileSync(path.join(root, ".app", "threads", `${chat}.json`), "utf8"));
    assert.deepEqual([saved.messages[0].via, saved.mode], ["ChatGPT", "read"]);
    assert.equal((await web()).allowed[0].asked, 1);
    assert.ok((await call("GET", "/api/bridge/state")).apps.some((a) => a.name === "ChatGPT" && a.asked === 1));
  });

  await report("the yes is renewed when it runs out, with nothing for the person to do", async () => {
    const before = { ...chatgpt.held };
    const renewals = chatgpt.renewals;
    await wait(3300);
    const r = await use(inside.client, "ask", { chat, message: "still there?" });
    assert.match(words(r), /You said: still there\?/);
    assert.equal(chatgpt.renewals, renewals + 1);
    assert.notEqual(chatgpt.held.access_token, before.access_token);
    // Each renewal comes with a new pass for the next one, so one that leaks stops working once the app renews again.
    assert.notEqual(chatgpt.held.refresh_token, before.refresh_token);
    const door = new URL(address).origin;
    const renew = (token) => fetch(`${door}/token`, { method: "POST", body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: token, client_id: chatgpt.known.client_id }) });
    // The one before still works for a moment, in case the new one got lost on the way, or two of the app's
    // servers renewed at once. Both then hold one that works. A made-up one never does.
    const twice = await renew(before.refresh_token);
    assert.equal(twice.status, 200);
    assert.equal((await renew((await twice.json()).refresh_token)).status, 200);
    assert.equal((await renew("made-up")).status, 400);
    assert.match(words(await use(inside.client, "models")), /Gemini/, "and the app's own is still good");
  });

  await report("an app called Gemini is never asked itself, and Grok on the web can't read ChatGPT's chat", async () => {
    const gemini = await letIn(new ChatApp("Gemini", "https://gemini.google.com/oauth/callback"));
    assert.equal(gemini.waiting.label, "Gemini");
    const r = await use(gemini.client, "ask", { message: "who is this?" });
    assert.match(words(r), /Local.* answered\./, "with nobody named, the question went past Gemini to the next one");
    const grok = await letIn(new ChatApp("Grok", "https://grok.com/connectors/callback"));
    for (const tool of ["ask", "answer"]) {
      const other = await use(grok.client, tool, { chat, message: "what was said here?" });
      assert.equal(other.isError, true);
      assert.match(words(other), /No chat with that id came through the bridge/);
    }
    // Its own chat it can carry on.
    const own = await use(grok.client, "ask", { model: "gemini", message: "mine" });
    assert.match(words(await use(grok.client, "ask", { chat: chatOf(own), message: "again" })), /You said: again/);
  });

  await report("a chat that came from an app on this computer can't be read from the web either", async () => {
    const local = new Client({ name: "claude-ai", version: "1.0.0" });
    await local.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(root, ".app", "bridge", "main.mjs")], env: { ...process.env, BUBBLES_HOME: root }, stderr: "inherit" }));
    clients.push(local);
    const here = chatOf(await use(local, "ask", { model: "gemini", message: "asked on the computer" }));
    const from = await use(inside.client, "answer", { chat: here });
    assert.match(words(from), /No chat with that id came through the bridge/);
  });

  await report("only so many questions from the web are answered at once", async () => {
    const slow = () => use(inside.client, "ask", { model: "gemini", message: "slow" });
    // Four at the same moment, right after a renewal, so none of them has to renew halfway.
    for (const before = chatgpt.renewals; chatgpt.renewals === before; await wait(150)) await use(inside.client, "models");
    const four = await Promise.all([slow(), slow(), slow(), slow()]);
    for (const r of four) assert.match(words(r), /still writing/);
    const fifth = await use(inside.client, "ask", { model: "gemini", message: "hello" });
    assert.equal(fifth.isError, true);
    assert.match(words(fifth), /answering several questions from the web already/);
    // Collecting an answer, and seeing who is connected, still work meanwhile.
    assert.match(words(await use(inside.client, "models")), /Gemini/);
    for (const r of four) await call("POST", `/api/threads/${chatOf(r)}/stop`);
    await until(async () => !words(await use(inside.client, "ask", { model: "gemini", message: "hello" })).includes("several questions"), "the answers to stop");
  });

  console.log("\nsaying no, and taking it back");
  await report("a no sends the person back with a no, and the app stays out", async () => {
    const other = new ChatApp("Somebody", "https://app.example.org/callback");
    const first = await tryToConnect(other);
    const page = await openPage(other);
    // An app nobody knows is called by its site, whatever it calls itself.
    assert.match(page.html, /<h1>An app at app\.example\.org wants to ask your models<\/h1>/);
    const waiting = (await web()).waiting.find((w) => w.code === page.code);
    assert.deepEqual([waiting.label, waiting.known], ["app.example.org", false]);
    await call("POST", "/api/bridge/web", { refuse: waiting.id });
    const said = await asksThePage(page);
    assert.equal(said.state, "refused");
    assert.equal(new URL(said.to).searchParams.get("error"), "access_denied");
    assert.equal(new URL(said.to).searchParams.get("code"), null);
    assert.ok((await tryToConnect(other)).transport, "it is still turned away");
    assert.ok(!(await web()).allowed.some((a) => a.label === "app.example.org"));
    assert.ok(first.transport);
    // The same yes or no can't be given twice.
    await assert.rejects(call("POST", "/api/bridge/web", { allow: waiting.id }), /That sign-in is over/);
  });

  await report("a yes works once, only for the app it was given to, and only with what that app started with", async () => {
    const door = new URL(address).origin;
    const post = (where, body, json) => fetch(door + where, { method: "POST", headers: json ? { "content-type": "application/json" } : {}, body: json ? JSON.stringify(body) : new URLSearchParams(body) });
    const back = "https://app.example.org/callback";
    const introduce = async () => (await post("/register", { client_name: "Tester", redirect_uris: [back] }, true)).json();
    const { createHash, randomBytes } = await import("node:crypto");
    const start = async (client, more = {}) => {
      const verifier = randomBytes(32).toString("base64url");
      const q = new URLSearchParams({ response_type: "code", client_id: client.client_id, redirect_uri: back, code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256", state: "abc", ...more });
      const res = await fetch(`${door}/authorize?${q}`, { redirect: "manual" });
      return { res, verifier, html: res.status === 200 ? await res.text() : "" };
    };
    const yes = async (client) => {
      const { verifier, html } = await start(client);
      const code = html.match(/class="code">([^<]+)</)[1];
      const waiting = (await web()).waiting.find((w) => w.code === code);
      await call("POST", "/api/bridge/web", { allow: waiting.id });
      const said = await (await fetch(`${door}/authorize/wait?id=${encodeURIComponent(html.match(/data-id="([^"]+)"/)[1])}&k=${encodeURIComponent(html.match(/data-k="([^"]+)"/)[1])}`)).json();
      return { verifier, code: new URL(said.to).searchParams.get("code") };
    };
    const a = await introduce();
    const b = await introduce();
    const take = (client, got, more = {}) => post("/token", { grant_type: "authorization_code", client_id: client.client_id, code: got.code, code_verifier: got.verifier, redirect_uri: back, ...more });

    // Somebody else's yes, a yes without what the app started with, and a yes sent somewhere else: all no.
    const one = await yes(a);
    assert.equal((await take(b, one)).status, 400);
    const two = await yes(a);
    assert.equal((await take(a, { ...two, verifier: randomBytes(32).toString("base64url") })).status, 400);
    const three = await yes(a);
    assert.equal((await take(a, three, { redirect_uri: "https://evil.example/cb" })).status, 400);
    // And each of those tries used the yes up.
    for (const used of [one, two, three]) assert.equal((await take(a, used)).status, 400);
    // The right app, with the right proof, once.
    const four = await yes(a);
    const got = await take(a, four);
    assert.equal(got.status, 200);
    const tokens = await got.json();
    assert.deepEqual([tokens.token_type, tokens.expires_in, tokens.scope], ["Bearer", 3, "ask"]);
    assert.equal((await take(a, four)).status, 400);

    // An app is never sent anywhere it didn't name when it introduced itself.
    const elsewhere = await start(a, { redirect_uri: "https://evil.example/cb" });
    assert.equal(elsewhere.res.status, 400);
    assert.equal(elsewhere.res.headers.get("location"), null);
    assert.equal((await start({ client_id: "nobody" })).res.status, 400);
    // Without the proof to compare later, the person isn't asked at all, and nobody is sent on anywhere.
    const plain = await start(a, { code_challenge_method: "plain" });
    assert.equal(plain.res.status, 400);
    assert.equal(plain.res.headers.get("location"), null);
    assert.equal((await web()).waiting.length, 0);
    // And it can only name encrypted places, or the person's own computer.
    for (const bad of [["http://app.example.org/cb"], ["javascript:alert(1)"], []]) assert.equal((await post("/register", { redirect_uris: bad }, true)).status, 400, String(bad));
    assert.equal((await post("/register", { redirect_uris: ["http://localhost:53124/callback"] }, true)).status, 201);
  });

  await report("taking an app off the list shuts it out at once, and it has to ask the person again", async () => {
    const mine = (await web()).allowed.find((a) => a.label === "ChatGPT");
    const after = (await call("POST", "/api/bridge/web", { remove: mine.id })).web;
    assert.ok(!after.allowed.some((a) => a.id === mine.id));
    chatgpt.sentTo = undefined;
    // What it holds can't be renewed either.
    await assert.rejects(use(inside.client, "models"), /isn't allowed any more|Unauthorized/);
    const again = await tryToConnect(chatgpt);
    assert.ok(again.transport && chatgpt.sentTo, "it is turned away, and sent to ask the person again");
    await openPage(chatgpt);
    assert.equal((await web()).waiting.length, 1);
  });

  await report("with the bridge turned off, nobody new is asked about, and shutting the door hangs up on everyone", async () => {
    await call("POST", "/api/bridge/state", { on: false });
    const late = new ChatApp("Claude", "https://claude.ai/api/mcp/auth_callback");
    await tryToConnect(late);
    const page = await openPage(late);
    assert.equal(page.status, 403);
    assert.match(page.html, /The bridge is turned off/);
    await call("POST", "/api/bridge/state", { on: true });
    const shutNow = (await call("POST", "/api/bridge/web", { on: false })).web;
    assert.deepEqual([shutNow.on, shutNow.state, shutNow.address, shutNow.waiting.length], [false, "closed", undefined, 0]);
    await assert.rejects(fetch(address, { method: "POST" }));
    // The apps that were let in are still on the list for when it opens again.
    assert.ok(shutNow.allowed.length >= 2);
  });

  console.log("\nthe rest of the app");
  await report("a paired phone can't open the door or say yes: the app's own page on this computer only", async () => {
    const bare = await fetch(`${APP}/api/bridge/web`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ on: true }) });
    assert.equal(bare.status, 403, "without the app's own header");
    const page = await fetch(`${APP}/api/bridge/web`, { method: "POST", headers: { "content-type": "application/json", "x-bubbles": "1", origin: "https://evil.example" }, body: JSON.stringify({ on: true }) });
    assert.equal(page.status, 403, "from another site's page");
    assert.equal((await web()).on, false);
  });

  // Last, because it closes the app.
  await report("when Bubbles closes, the program that gave it a web address closes with it", async () => {
    const running = (pid) => {
      try {
        process.kill(pid, 0);
      } catch {
        return false;
      }
      // A program that has ended, but whose parent left before collecting it, stays on Linux's list. It isn't running.
      try {
        return fs.readFileSync(`/proc/${pid}/stat`, "utf8").split(") ").pop()[0] !== "Z";
      } catch {
        return true;
      }
    };
    await call("POST", "/api/bridge/web", { on: true, way: "cloudflared" });
    for (let i = 0; i < 50 && (await web()).state !== "open"; i++) await wait(100);
    assert.equal((await web()).state, "open");
    const pid = Number(fs.readFileSync(path.join(home, "cloudflared-pid"), "utf8"));
    assert.ok(running(pid), "the stand-in program is running");
    const left = new Promise((ok) => app.once("exit", ok));
    // The desktop app asks in words. Started from a Terminal, the app is told by a signal, which Windows doesn't have.
    if (process.platform === "win32") app.send("close");
    else app.kill("SIGTERM");
    await Promise.race([left, wait(8000)]);
    assert.ok(app.exitCode !== null || app.signalCode !== null, "the app closed when it was told to");
    for (let i = 0; i < 50 && running(pid); i++) await wait(100);
    assert.equal(running(pid), false, "the program was left running");
  });
} finally {
  await Promise.allSettled(clients.map((c) => c.close()));
  app.kill();
  standins.server.close();
  standins.server.closeAllConnections?.();
  await wait(500);
  if (!process.env.KEEP) fs.rmSync(home, { recursive: true, force: true });
  else console.log(`\nKept: ${home}`);
}

console.log(failures ? `\n${failures} failed.` : "\nAll good.");
process.exit(failures ? 1 : 0);
