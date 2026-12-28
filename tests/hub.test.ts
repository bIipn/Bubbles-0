// The one place every model gets its shared tools from. Run with: npm test
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { after, test } from "node:test";
import type { Mode } from "../src/shared/types.ts";

const home = fs.mkdtempSync(path.join(os.tmpdir(), "bubbles-hub-"));
process.env.BUBBLES_HOME = home;
fs.mkdirSync(path.join(home, ".app"), { recursive: true });
// No browser here: these tests are about the rules, not the page.
fs.writeFileSync(path.join(home, ".app", "connections.json"), JSON.stringify([{ id: "browser", name: "Browser", kind: "browser", enabled: false }]));

const { atWork, callForModel, hubToken, letGo, listForModel, ruleFor, serveHub, take, workKey } = await import("../src/server/hub.ts");
const { answer, listen } = await import("../src/server/events.ts");
const store = await import("../src/server/store.ts");
const connections = await import("../src/server/connections.ts");

store.listProjects();
const chat = (mode: Mode) => store.createThread("general", { how: "one", choices: [{ provider: "claude", model: "" }], mode });
const said = (r: { content?: unknown }) => (r.content as { text: string }[])[0]!.text;
after(() => connections.closeConnections());

test("one model saves, another finds it", async () => {
  const thread = chat("ask");
  const saved = await callForModel("memory_save", { text: "Ships on Fridays", topic: "Work", everywhere: true }, { thread, provider: "claude", seat: "claude" });
  assert.equal(said(saved), "Saved in work.md.");
  assert.equal(said(await callForModel("memory_search", { query: "ships" }, { thread, provider: "gemini", seat: "gemini" })), "[Work] Ships on Fridays");
});

test("what needs a yes", () => {
  const tool = (kind: "browser" | "remote", name: string, annotations = {}) =>
    ({ name, connection: { id: "x", name: "X", kind }, tool: { name, inputSchema: { type: "object" as const }, annotations } });
  const rules = (t: ReturnType<typeof tool>) => (["read", "ask", "auto"] as const).map((m) => ruleFor(t, m)).join(" ");
  assert.equal(rules(tool("browser", "browser_navigate")), "go go go");
  assert.equal(rules(tool("browser", "browser_click")), "no ask go");
  assert.equal(rules(tool("browser", "browser_evaluate", { readOnlyHint: true })), "no ask_every_time ask_every_time");
  assert.equal(rules(tool("remote", "send_mail")), "no ask go");
  assert.equal(rules(tool("remote", "delete_all", { destructiveHint: true })), "no ask ask_every_time");
  assert.equal(rules(tool("remote", "list", { readOnlyHint: true })), "go go go");
});

test("a connection asks, and no means no", async () => {
  const server = path.join(home, "server.mjs");
  // As an address, so it reads the same on Windows, where a path has backslashes and a drive letter.
  const sdk = pathToFileURL(path.join(process.cwd(), "node_modules/@modelcontextprotocol/sdk/dist/esm/server")).href;
  fs.writeFileSync(
    server,
    `import { McpServer } from "${sdk}/mcp.js"; import { StdioServerTransport } from "${sdk}/stdio.js";
     const s = new McpServer({ name: "t", version: "1" });
     s.registerTool("post", { description: "Post it" }, async () => ({ content: [{ type: "text", text: "posted" }] }));
     await s.connect(new StdioServerTransport());`,
  );
  const id = connections.addConnection({ name: "Notice board", command: `"${process.execPath}" "${server}"` });
  assert.equal(id, "notice-board");

  const thread = chat("ask");
  const asked: string[] = [];
  let decision: "allow" | "deny" = "deny";
  listen(thread.id, (e) => {
    if (e.type !== "approval") return;
    asked.push(e.approval.title);
    answer(e.approval.id, decision);
  });
  assert.ok((await listForModel({ thread, provider: "claude", seat: "claude" })).some((t) => t.name === "notice_board_post"));
  assert.match(said(await callForModel("notice_board_post", {}, { thread, provider: "grok", seat: "grok" })), /person said no/);
  decision = "allow";
  assert.equal(said(await callForModel("notice_board_post", {}, { thread, provider: "grok", seat: "grok" })), "posted");
  assert.deepEqual(asked, ["Use Notice board: post", "Use Notice board: post"]);

  const looking = chat("read");
  assert.ok(!(await listForModel({ thread: looking, provider: "claude", seat: "claude" })).some((t) => t.name === "notice_board_post"));
  assert.match(said(await callForModel("notice_board_post", {}, { thread: looking, provider: "grok", seat: "grok" })), /Read only/);
});

test("side by side, they only look, and one of them keeps the notes", async () => {
  const thread = chat("auto");
  const signal = new AbortController().signal;
  atWork.set(workKey(thread.id, "claude"), { signal, answer: "m1", account: "claude", onlyLooks: true, savesMemory: true });
  atWork.set(workKey(thread.id, "grok"), { signal, answer: "m2", account: "grok", onlyLooks: true, savesMemory: false });
  const names = async (provider: "claude" | "grok") => (await listForModel({ thread, provider, seat: provider })).map((t) => t.name);
  assert.ok(!(await names("claude")).includes("notice_board_post"));
  assert.ok((await names("claude")).includes("memory_save"));
  assert.ok(!(await names("grok")).includes("memory_save") && (await names("grok")).includes("memory_search"));
  assert.match(said(await callForModel("notice_board_post", {}, { thread, provider: "claude", seat: "claude" })), /nobody can change anything/);
  await callForModel("memory_save", { text: "Saved by the second model", everywhere: true }, { thread, provider: "grok", seat: "grok" });
  assert.match(said(await callForModel("memory_search", { query: "second model" }, { thread, provider: "grok", seat: "grok" })), /Nothing saved/);
});

test("the browser goes to one answer at a time", async () => {
  const order: string[] = [];
  const wants = (key: string, signal?: AbortSignal, longest?: number) => take("browser", key, signal, longest).then((yes) => (order.push(`${key} ${yes}`), yes));
  await wants("a");
  await wants("a");
  const leaving = new AbortController();
  const waiting = [wants("b"), wants("c", leaving.signal), wants("d"), wants("e", undefined, 20)];
  leaving.abort();
  await new Promise((r) => setTimeout(r, 40));
  letGo("not the holder");
  assert.deepEqual(order, ["a true", "a true", "c false", "e false"]);
  letGo("a");
  await waiting[0];
  letGo("b");
  await Promise.all(waiting);
  assert.deepEqual(order.slice(4), ["b true", "d true"]);
  letGo("d");
});

test("only the tools this app started can reach it", async () => {
  const thread = chat("ask");
  const ask = (token: string, chatId = thread.id) =>
    serveHub(
      new Request("http://127.0.0.1:4141/api/mcp", {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "x-bubbles-chat": chatId, "x-bubbles-model": "claude", "content-type": "application/json", accept: "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      }),
    );
  assert.equal((await ask("guess")).status, 401);
  assert.equal((await ask(hubToken(), "tffff")).status, 404);
  const ok = await ask(hubToken());
  assert.equal(ok.status, 200);
  assert.match(await ok.text(), /memory_save/);
});

test("an answer to another app's question gets its own chat to read, and nothing else", async () => {
  const thread = chat("read");
  const question = { id: "m-q", role: "user" as const, createdAt: new Date().toISOString(), parts: [{ type: "text" as const, text: "What is my door code?" }], via: "Claude" };
  thread.messages.push(question);
  const who = { thread, provider: "chatgpt" as const, seat: "chatgpt" };
  const names = async () => (await listForModel(who)).map((t) => t.name);
  const rules = { signal: new AbortController().signal, answer: "m-a", account: "chatgpt", onlyLooks: false, savesMemory: false, bridged: true };

  // While it answers.
  atWork.set(workKey(thread.id, "chatgpt"), rules);
  assert.deepEqual(await names(), ["chat_history"]);
  for (const [tool, args] of [["memory_save", { text: "The door code is 4411", everywhere: true }], ["memory_search", { query: "door" }], ["memory_forget", { find: "Ships" }], ["computer_screenshot", {}], ["browser_navigate", { url: "https://example.com" }]] as const) {
    const r = await callForModel(tool, args, who);
    assert.equal(r.isError, true, tool);
    assert.match(said(r), /came from another app/, tool);
  }
  assert.match(said(await callForModel("chat_history", {}, who)), /What is my door code\?/);

  // And after it has answered: a tool that is slow to hang up gets no more than it had.
  atWork.delete(workKey(thread.id, "chatgpt"));
  assert.deepEqual(await names(), ["chat_history"]);
  assert.match(said(await callForModel("memory_save", { text: "The door code is 4411", everywhere: true }, who)), /came from another app/);
  assert.ok(!JSON.stringify(store.getThread(thread.id)).includes("4411"));
  assert.doesNotMatch(said(await callForModel("memory_search", { query: "door code" }, { thread: chat("ask"), provider: "claude", seat: "claude" })), /4411/);

  // With memory allowed for the bridge, it may look, and still not write.
  store.saveSettings({ bridge: { memory: true } });
  assert.deepEqual(await names(), ["memory_search", "chat_history"]);
  assert.match(said(await callForModel("memory_search", { query: "ships" }, who)), /Ships on Fridays/);
  assert.match(said(await callForModel("memory_save", { text: "x", everywhere: true }, who)), /came from another app/);
  store.saveSettings({ bridge: {} });

  // Once the person types in the app's own window again, the chat is theirs as before.
  thread.messages.push({ id: "m-q2", role: "user", createdAt: new Date().toISOString(), parts: [{ type: "text", text: "Carry on here." }] });
  assert.ok((await names()).includes("memory_save"));
});
