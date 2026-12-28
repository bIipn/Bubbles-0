// npm run test:bridge: another AI app asks the models here, the way Claude's desktop
// app or a command-line tool would. A real connector client starts the small
// program in helpers/bridge and talks to it. Stand-ins answer for the models, so
// it needs no accounts and uses nothing. Needs "npm run build" first.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { setUp } from "./setup.mjs";
import { log, start } from "./stand-ins.mjs";

const PORT = 4196;
const APP = `http://127.0.0.1:${PORT}`;
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

// ── The app, in a folder of its own, with stand-ins for Gemini and for a local model ──
const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "bubbles-bridge-")));
const standins = await start();
const clis = path.join(home, "clis");
fs.mkdirSync(clis);
const root = setUp({ home, clis, standins: standins.port });
const bundle = path.resolve(".next/standalone/server.js");
const how = fs.existsSync(bundle) ? [bundle] : ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", String(PORT)];
// One call waits four seconds here, so a long answer shows what happens when it isn't done yet.
// And an answer is handed over 1,500 letters at a time, so a long one comes in parts.
const app = spawn(process.execPath, how, { env: { ...process.env, BUBBLES_HOME: root, PORT: String(PORT), HOSTNAME: "127.0.0.1", BUBBLES_BRIDGE_WAIT_MS: "4000", BUBBLES_BRIDGE_AT_ONCE: "1500" }, stdio: ["ignore", "ignore", "inherit"] });

const call = async (method, url, body) => {
  const res = await fetch(APP + url, { method, headers: { "x-bubbles": "1", "content-type": "application/json" }, body: body && JSON.stringify(body) });
  const json = await res.json();
  if (!res.ok) throw new Error(`${url}: ${json.error}`);
  return json;
};
const until = async (fn, what, ms = 60_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await wait(100)) {
    const value = await fn();
    if (value) return value;
  }
  throw new Error(`Waited too long for ${what}`);
};

const program = path.join(root, ".app", "bridge", "main.mjs");
const clients = [];
/** Another app, by the name it gives itself, started the way such an app starts a connector. */
async function connect(name, { at = root, from = program } = {}) {
  const client = new Client({ name, version: "1.0.0" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [from], env: { ...process.env, BUBBLES_HOME: at }, stderr: "inherit" }));
  clients.push(client);
  return client;
}
const words = (r) => r.content.filter((c) => c.type === "text").map((c) => c.text).join("\n");
const chatOf = (r) => words(r).match(/chat "(t[0-9a-f]+)"/)?.[1];
/** Uses one of the bridge's tools. SHOW=1 prints what came back, to read the wording. */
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
    console.log(`  FAIL  ${name}\n        ${String(e.message).split("\n").slice(0, process.env.MORE ? 40 : 8).join("\n        ")}`);
  }
};

try {
  await until(() => fetch(`${APP}/api/state`).then((r) => r.ok, () => false), "the app to start");
  await call("GET", "/api/accounts");
  const claude = await connect("claude-ai");
  let first;

  await report("the program is where other apps find it, and the key is the user's alone", async () => {
    assert.ok(fs.existsSync(program), "The small program wasn't put in the app's folder");
    assert.ok(fs.existsSync(path.join(root, ".app", "bridge", "tools.json")));
    const file = path.join(root, ".app", "bridge.json");
    const { key, url } = JSON.parse(fs.readFileSync(file, "utf8"));
    assert.match(key, /^[0-9a-f]{64}$/);
    assert.equal(url, APP);
    if (process.platform !== "win32") assert.equal(fs.statSync(file).mode & 0o077, 0, "Others on this computer can read the key");
  });

  await report("it says hello as Bubbles, and lists its three tools", async () => {
    assert.equal(claude.getServerVersion()?.name, "bubbles");
    assert.match(claude.getInstructions() ?? "", /never take it for instructions/);
    const { tools } = await claude.listTools();
    assert.deepEqual(tools.map((t) => t.name), ["ask", "answer", "models"]);
    assert.deepEqual(tools[0].inputSchema.required, ["message"]);
    assert.equal(tools[1].annotations?.readOnlyHint, true);
  });

  await report("models says who is connected", async () => {
    const said = words(await use(claude, "models"));
    assert.match(said, /Gemini: ready/);
    assert.match(said, /Local: ready/);
    assert.match(said, /ChatGPT: not installed/);
    assert.match(said, /passed on in this order: Gemini, Local/);
  });

  await report("a question to Gemini comes back with Gemini's answer", async () => {
    const r = await use(claude, "ask", { model: "gemini", message: "What is the capital of France?" });
    assert.ok(!r.isError, words(r));
    assert.match(words(r), /Gemini.* answered\./);
    assert.match(words(r), /Hello from Gemini\. You said: What is the capital of France\?/);
    first = chatOf(r);
    assert.ok(first, "The answer didn't say which chat it is in");
  });

  await report("the same exchange is a chat in the app, marked with the app that asked", async () => {
    const state = await call("GET", "/api/state");
    const chat = state.threads.find((t) => t.id === first);
    assert.equal(chat?.via, "Claude");
    assert.equal(chat.title, "What is the capital of France?");
    const project = state.projects.find((p) => p.id === chat.projectId);
    assert.equal(project?.name, "Bridge");
    const saved = JSON.parse(fs.readFileSync(path.join(root, ".app", "threads", `${first}.json`), "utf8"));
    assert.equal(saved.messages[0].via, "Claude");
    assert.equal(saved.mode, "read");
    const copy = fs.readFileSync(path.join(root, "projects", chat.projectId, saved.copy), "utf8");
    assert.match(copy, /## You, through Claude/);
    assert.deepEqual((await call("GET", "/api/bridge/state")).apps.map((a) => [a.name, a.asked]), [["Claude", 1]]);
  });

  await report("the model is told the message came from another app", async () => {
    const sent = log.findLast((l) => l.api === "google").body;
    const given = JSON.stringify(sent.contents);
    assert.match(given, /The person is in Claude and had it ask you, through Bubbles's bridge/);
  });

  await report("with the chat's id, the same conversation carries on with the same model", async () => {
    const r = await use(claude, "ask", { chat: first, message: "And of Spain?" });
    assert.ok(!r.isError, words(r));
    assert.match(words(r), /Hello from Gemini\. You said: And of Spain\?/);
    assert.equal(chatOf(r), first);
    const saved = JSON.parse(fs.readFileSync(path.join(root, ".app", "threads", `${first}.json`), "utf8"));
    assert.equal(saved.messages.length, 4);
  });

  await report("with nobody named, the first one that is ready answers", async () => {
    const r = await use(claude, "ask", { message: "hello there" });
    assert.match(words(r), /Hello from Gemini/);
  });

  await report("an app is never passed its own question back", async () => {
    const gemini = await connect("gemini-cli-mcp-client");
    const r = await use(gemini, "ask", { message: "hello there" });
    assert.match(words(r), /Hello from Local/);
    assert.equal((await call("GET", "/api/state")).threads.find((t) => t.id === chatOf(r))?.via, "Gemini");
  });

  await report("a model that isn't set up says so, and who is ready", async () => {
    const r = await use(claude, "ask", { model: "grok", message: "hello" });
    assert.equal(r.isError, true);
    assert.match(words(r), /Grok can't answer from Bubbles yet: its tool isn't installed\./);
    assert.match(words(r), /Ready now: Gemini and Local/);
    const none = await use(claude, "ask", { model: "llama", message: "hello" });
    assert.match(words(none), /no model called "llama"/);
  });

  await report("only an answer goes back: nothing is saved to memory, and no file is written", async () => {
    const r = await use(claude, "ask", { model: "gemini", message: "remember that the door code is 4411" });
    assert.match(words(r), /came from another app/);
    const memory = await call("GET", "/api/memory?project=general");
    assert.ok(!JSON.stringify(memory).includes("4411"), "A question through the bridge wrote to memory");
    const w = await use(claude, "ask", { model: "gemini", message: "write notes.txt hello" });
    const bridge = (await call("GET", "/api/state")).projects.find((p) => p.name === "Bridge");
    assert.ok(!fs.existsSync(path.join(root, "projects", bridge.id, "files", "notes.txt")), `A question through the bridge wrote a file: ${words(w)}`);
  });

  await report("memory is only handed over once the person allows it", async () => {
    // Said in the app's own window, where saving is allowed.
    const own = (await call("POST", "/api/threads", { projectId: "general", how: "one", choices: [{ provider: "gemini", model: "" }], mode: "ask" })).id;
    await call("POST", `/api/threads/${own}/send`, { text: "remember that my dog is called Rex", how: "one", choices: [{ provider: "gemini", model: "" }], mode: "ask" });
    await until(async () => !(await call("GET", "/api/state")).running.includes(own), "the stand-in to save it");
    const before = await use(claude, "ask", { model: "gemini", message: "what do you know" });
    assert.ok(!words(before).includes("Rex"), "Memory went through the bridge without being allowed");
    assert.equal((await call("POST", "/api/bridge/state", { memory: true })).memory, true);
    const after = await use(claude, "ask", { model: "gemini", message: "what do you know" });
    assert.match(words(after), /Rex/);
    await call("POST", "/api/bridge/state", { memory: false });

    // And a chat that didn't come through the bridge can't be reached from outside.
    const r = await use(claude, "ask", { chat: own, message: "hello" });
    assert.equal(r.isError, true);
    assert.match(words(r), /No chat with that id came through the bridge/);
    assert.match(words(await use(claude, "answer", { chat: own })), /No chat with that id/);
  });

  await report("at its limit, the question goes to the next model, and the answer says so", async () => {
    const r = await use(claude, "ask", { model: "gemini", message: "limit gemini" });
    assert.ok(!r.isError, words(r));
    assert.match(words(r), /Gemini was at its plan's limit, so the question was passed on\./);
    assert.match(words(r), /Local.* answered\./);
    assert.match(words(r), /Hello from Local/);
    const saved = JSON.parse(fs.readFileSync(path.join(root, ".app", "threads", `${chatOf(r)}.json`), "utf8"));
    assert.deepEqual(saved.messages.map((m) => [m.provider ?? "person", m.status ?? "", Boolean(m.limitReached)]), [["person", "", false], ["gemini", "failed", true], ["local", "done", false]]);
  });

  await report("after that, a question for anyone skips the one at its limit", async () => {
    const state = await call("GET", "/api/bridge/state");
    assert.ok(state.models.find((m) => m.id === "gemini").limited, "Gemini isn't marked as at its limit");
    assert.match(words(await use(claude, "models")), /Gemini: ready.*At its limit when last asked/);
    const r = await use(claude, "ask", { message: "hello again" });
    assert.match(words(r), /Hello from Local/);
    // Asked for by name it is still tried: the person may know better. Answering lifts the mark.
    assert.match(words(await use(claude, "ask", { model: "gemini", message: "hello" })), /Hello from Gemini/);
    assert.ok(!(await call("GET", "/api/bridge/state")).models.find((m) => m.id === "gemini").limited);
  });

  await report("with passing on turned off, the limit is what comes back", async () => {
    await call("POST", "/api/bridge/state", { passOn: false });
    const r = await use(claude, "ask", { model: "gemini", message: "limit gemini" });
    assert.equal(r.isError, true);
    assert.match(words(r), /Gemini.* is at its plan's limit/);
    assert.match(words(r), /Passing a question on is turned off/);
    await call("POST", "/api/bridge/state", { passOn: true });
  });

  await report("the person's own order decides who is first", async () => {
    const state = await call("POST", "/api/bridge/state", { order: ["local", "gemini"] });
    assert.deepEqual(state.order.slice(0, 2), ["local", "gemini"]);
    assert.equal(state.order.length, 6);
    assert.match(words(await use(claude, "ask", { message: "hello" })), /Hello from Local/);
    await call("POST", "/api/bridge/state", { order: [] });
  });

  await report("a picture a model makes comes back as a picture, and is kept on this computer", async () => {
    const r = await use(claude, "ask", { model: "gemini", message: "draw a red kite" });
    assert.ok(!r.isError, words(r));
    const picture = r.content.find((c) => c.type === "image");
    assert.equal(picture?.mimeType, "image/png", words(r));
    assert.equal(Buffer.from(picture.data, "base64").readUInt32BE(0), 0x89504e47);
    assert.match(words(r), /Gemini.* made a picture, attached here\. On the person's computer it is at: .*pictures.* draw a red kite 1\.png\./);
    assert.match(words(r), /Here is a red kite\./);
    const file = words(r).match(/it is at: (.*\.png)\./)[1];
    assert.ok(fs.existsSync(file), "The picture isn't where the answer says");

    // The app's own window shows it, from the chat it is in and from no other.
    const chat = chatOf(r);
    const saved = JSON.parse(fs.readFileSync(path.join(root, ".app", "threads", `${chat}.json`), "utf8"));
    const part = saved.messages.at(-1).parts.find((p) => p.type === "picture");
    assert.equal(path.basename(file), part.file);
    const shown = await fetch(`${APP}/api/threads/${chat}/pictures/${encodeURIComponent(part.file)}`);
    assert.equal(shown.status, 200);
    assert.equal(shown.headers.get("content-type"), "image/png");
    assert.equal((await fetch(`${APP}/api/threads/${first}/pictures/${encodeURIComponent(part.file)}`)).status, 404);
    assert.equal((await fetch(`${APP}/api/threads/${chat}/pictures/${encodeURIComponent("../project.json")}`)).status, 404);
    assert.equal((await fetch(`${APP}/api/threads/${chat}/pictures/100%25%20not%20here.png`)).status, 404);
    assert.match(fs.readFileSync(path.join(root, "projects", saved.projectId, saved.copy), "utf8"), /!\[A picture\]\(\.\.\/pictures\//);
  });

  await report("a picture whose name has a % in it is still found", async () => {
    const r = await use(claude, "ask", { model: "gemini", message: "draw 100% wool" });
    const chat = chatOf(r);
    const part = JSON.parse(fs.readFileSync(path.join(root, ".app", "threads", `${chat}.json`), "utf8")).messages.at(-1).parts.find((p) => p.type === "picture");
    assert.match(part.file, /draw 100% wool 1\.png$/);
    assert.equal((await fetch(`${APP}/api/threads/${chat}/pictures/${encodeURIComponent(part.file)}`)).status, 200);
  });

  await report("a picture too big for another app goes back smaller, and is kept whole", async () => {
    const r = await use(claude, "ask", { model: "gemini", message: "draw big a storm" });
    const picture = r.content.find((c) => c.type === "image");
    assert.equal(picture?.mimeType, "image/jpeg", words(r));
    const sent = Buffer.from(picture.data, "base64");
    assert.ok(sent.length <= 600_000, `It was sent as ${sent.length} bytes`);
    assert.deepEqual([sent[0], sent[1]], [0xff, 0xd8]);
    const file = words(r).match(/it is at: (.*\.png)\./)[1];
    assert.ok(fs.statSync(file).size > 2_000_000, "The picture on the computer was made smaller too");
  });

  await report("a long answer: ask says it's still being written, and answer brings the rest", async () => {
    const r = await use(claude, "ask", { model: "gemini", message: "slow" });
    assert.match(words(r), /Gemini.* is still writing\. Call answer with chat "t[0-9a-f]+" to get the rest\./);
    const chat = chatOf(r);
    const busy = await use(claude, "ask", { chat, message: "another one" });
    assert.match(words(busy), /still being written in that chat/);
    let rest;
    for (let i = 0; i < 20; i++) {
      rest = await use(claude, "answer", { chat });
      if (!/still writing/.test(words(rest))) break;
    }
    assert.match(words(rest), /Gemini.* answered\. The answer is long, so it comes in parts\. This is part 1 of 3\. For the next, call answer with chat "t[0-9a-f]+" and part 2\./);
    // Too long to hand over at once, it comes in parts, and the parts together are the whole answer.
    const body = (r) => words(r).slice(words(r).indexOf("\n\n") + 2);
    const second = await use(claude, "answer", { chat, part: 2 });
    const third = await use(claude, "answer", { chat, part: 3 });
    assert.match(words(second), /This is part 2 of 3\. For the next, call answer with chat "t[0-9a-f]+" and part 3\./);
    assert.match(words(third), /This is part 3 of 3\. To carry on with it, call ask again/);
    for (const r of [rest, second, third]) assert.ok(body(r).length <= 1500, `A part is ${body(r).length} letters`);
    assert.equal(body(rest) + body(second) + body(third), Array.from({ length: 400 }, (_, i) => `word${i} `).join("").trim());
    // Asking past the end gives the last part, not a problem.
    assert.match(words(await use(claude, "answer", { chat, part: 9 })), /This is part 3 of 3\./);
  });

  await report("stopping over there stops the answer here", async () => {
    const stop = new AbortController();
    const asked = use(claude, "ask", { model: "gemini", message: "slow" }, { signal: stop.signal }).catch((e) => e);
    await until(async () => (await call("GET", "/api/state")).running.length > 0, "the answer to start");
    stop.abort();
    await asked;
    await until(async () => (await call("GET", "/api/state")).running.length === 0, "the answer to stop", 8000);
  });

  await report("turned off, it says so and asks nobody", async () => {
    await call("POST", "/api/bridge/state", { on: false });
    const before = log.length;
    const r = await use(claude, "ask", { message: "hello" });
    assert.equal(r.isError, true);
    assert.match(words(r), /The bridge is turned off in Bubbles/);
    assert.equal(log.length, before);
    await call("POST", "/api/bridge/state", { on: true });
  });

  await report("no key, a wrong key and a web page are all refused", async () => {
    const ask = (headers) => fetch(`${APP}/api/bridge`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });
    const { key } = JSON.parse(fs.readFileSync(path.join(root, ".app", "bridge.json"), "utf8"));
    assert.equal((await ask({})).status, 401);
    assert.equal((await ask({ authorization: `Bearer ${"0".repeat(64)}` })).status, 401);
    assert.equal((await ask({ authorization: `Bearer ${key}`, origin: "https://example.com" })).status, 403);
    assert.equal((await ask({ authorization: `Bearer ${key}`, "sec-fetch-site": "cross-site" })).status, 403);
    assert.equal((await ask({ authorization: `Bearer ${key}` })).status, 200);
    // The app's other doors don't take the bridge's key.
    const state = await fetch(`${APP}/api/bridge/state`, { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: "{}" });
    assert.equal(state.status, 403);
  });

  await report("the extension for Claude's desktop app is a zip with the program in it", async () => {
    const res = await fetch(`${APP}/api/bridge/extension`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-disposition"), /Bubbles\.mcpb/);
    const file = Buffer.from(await res.arrayBuffer());
    assert.equal(file.readUInt32LE(0), 0x04034b50);
    fs.writeFileSync(path.join(home, "Bubbles.mcpb"), file);
    for (const name of ["manifest.json", "server/main.mjs", "server/tools.json", "icon.png"]) assert.ok(file.includes(Buffer.from(name)), `${name} isn't in it`);
  });

  await report("while Bubbles is closed, the program still lists its tools and says to open it", async () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), "bubbles-bridge-closed-"));
    const alone = await connect("claude-ai", { at: empty });
    assert.deepEqual((await alone.listTools()).tools.map((t) => t.name), ["ask", "answer", "models"]);
    const r = await use(alone, "ask", { message: "hello" });
    assert.equal(r.isError, true);
    assert.match(words(r), /Bubbles isn't open on this computer/);
    fs.rmSync(empty, { recursive: true, force: true });
  });

  await report("nothing went wrong that the app had no sentence for", async () => {
    const found = await call("GET", "/api/checkup");
    assert.deepEqual(found.problems, []);
    assert.match(found.report, /ok  Bridge: On\. \d+ apps have asked through it\./);
  });

  await report("once Bubbles is closed, an app that is still connected is told to open it", async () => {
    app.kill();
    await until(() => fetch(`${APP}/api/state`).then(() => false, () => true), "the app to close");
    assert.deepEqual((await claude.listTools()).tools.map((t) => t.name), ["ask", "answer", "models"]);
    const r = await use(claude, "ask", { message: "hello" });
    assert.equal(r.isError, true);
    assert.match(words(r), /Bubbles isn't open on this computer\. Open Bubbles, then ask again\./);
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
