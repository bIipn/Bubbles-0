// Models that run on this computer, through Ollama. A stand-in plays Ollama, so
// nothing is downloaded. Run with: npm test
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import type { Message, Mode, Part } from "../src/shared/types.ts";
import { log, ollama, start } from "./stand-ins.mjs";

const home = fs.mkdtempSync(path.join(os.tmpdir(), "bubbles-local-"));
process.env.BUBBLES_HOME = home;
// Whatever this machine has set must not decide where the tests look.
delete process.env.OLLAMA_HOST;
fs.mkdirSync(path.join(home, ".app"), { recursive: true });
fs.writeFileSync(path.join(home, ".app", "connections.json"), JSON.stringify([{ id: "browser", name: "Browser", kind: "browser", enabled: false }]));

const standin = await start();
const settings = (local: object) => fs.writeFileSync(path.join(home, ".app", "settings.json"), JSON.stringify({ tools: { local } }));
const here = { env: { OLLAMA_HOST: `127.0.0.1:${standin.port}` }, config: { memory: 16 } };
settings(here);

const models = await import("../src/shared/localmodels.ts");
const local = await import("../src/server/providers/local.ts");
const { Answer } = await import("../src/server/answers.ts");
const events = await import("../src/server/events.ts");
const store = await import("../src/server/store.ts");
const connections = await import("../src/server/connections.ts");
const { instructions } = await import("../src/server/prompt.ts");

const [project] = store.listProjects();
const folder = store.workFolder(project!);
after(async () => {
  await connections.closeConnections();
  standin.server.close();
  standin.server.closeAllConnections();
});

/** Has a local model answer one message, the way a chat would. */
async function say(text: string, o: { model?: string; mode?: Mode; effort?: string; history?: Message[]; hands?: ("browser" | "computer")[] } = {}) {
  const mode = o.mode ?? "auto";
  const thread = store.createThread("general", { how: "one", choices: [{ provider: "local", model: o.model ?? "" }], mode });
  if (o.hands) thread.hands = o.hands;
  const message: Message = { id: `m${Math.random().toString(16).slice(2)}`, role: "assistant", createdAt: new Date().toISOString(), parts: [], provider: "local", status: "running" };
  const out = new Answer(thread, message);
  let failed = "";
  await local
    .local({
      thread,
      choice: { provider: "local", model: o.model ?? "", ...(o.effort ? { effort: o.effort } : {}) },
      account: "main",
      mode,
      folder,
      instructions: instructions({ provider: "local", project: project!, mode, folder, memory: "- Likes short answers", hands: o.hands }),
      prompt: text,
      fullPrompt: text,
      history: o.history ?? [],
      question: text,
      text,
      hub: { url: "", headers: {} },
      signal: new AbortController().signal,
      seat: "local",
      out,
    })
    .catch((e: Error) => (failed = e.message));
  const of = <T extends Part["type"]>(type: T) => message.parts.filter((p): p is Extract<Part, { type: T }> => p.type === type);
  return { thread, failed, text: of("text").map((p) => p.text).join(""), thinking: of("thinking").map((p) => p.text).join(""), tools: of("tool"), notes: of("note").map((p) => p.text) };
}
const lastAsked = () => (log as { api: string; body: any }[]).findLast((l) => l.api === "ollama")!.body;

test("where Ollama is, as OLLAMA_HOST says it", () => {
  assert.equal(local.addressFrom(undefined), "http://127.0.0.1:11434");
  assert.equal(local.addressFrom("0.0.0.0"), "http://127.0.0.1:11434", "listening to everyone is still reached on this computer");
  assert.equal(local.addressFrom(":8080"), "http://127.0.0.1:8080");
  assert.equal(local.addressFrom("192.168.1.20:11434"), "http://192.168.1.20:11434");
  assert.equal(local.addressFrom("https://box.example"), "https://box.example:443");
  assert.equal(local.addressFrom("http://box.example"), "http://box.example:80");
  assert.equal(local.addressFrom("[::1]:11434"), "http://[::1]:11434");
});

test("which models fit which computer", () => {
  assert.equal(models.fit(2.5, 8), "good", "a 4B model on an 8 GB laptop");
  assert.equal(models.fit(5.2, 8), "no");
  assert.equal(models.fit(5.2, 16), "good");
  assert.equal(models.fit(14, 16), "no");
  assert.equal(models.fit(14, 24), "slow");
  assert.equal(models.fit(14, 32), "good");

  const on8 = models.offersFor(8, []);
  assert.equal(on8[0]!.id, "qwen3:4b", "the biggest that runs well comes first");
  assert.equal(on8[0]!.best, true);
  assert.ok(on8.every((m) => m.fit !== "no"), "what can't run isn't offered");
  assert.ok(!on8.some((m) => m.id === "qwen3:8b"));
  assert.equal(models.offersFor(16, [])[0]!.id, "qwen3:8b");
  assert.equal(models.offersFor(32, [])[0]!.id, "gpt-oss:20b");
  assert.equal(models.offersFor(16, ["qwen3:8b"]).find((m) => m.id === "qwen3:8b")!.have, true);
  assert.equal(models.offersFor(4, [])[0]!.id, "qwen3:0.6b");

  assert.equal(models.contextFor(2.5, 8), 8192, "little memory left, so it reads less at once");
  assert.equal(models.contextFor(2.5, 16), 16384);
  assert.equal(models.contextFor(5.2, 32), 32768);
  assert.equal(models.contextFor(0.8, 32, 8192), 8192, "never more than the model itself can take");
  assert.equal(models.contextFor(5.2, 8), 4096);

  assert.ok(models.sameModel("qwen3", "qwen3:latest"));
  assert.ok(!models.sameModel("qwen3:4b", "qwen3:8b"));
  assert.ok(models.isCloud("gpt-oss:20b-cloud") && models.isCloud("glm-5.4:cloud") && !models.isCloud("cloudy:1b"));
  assert.equal(models.sizeWords(523e6), "523 MB");
  assert.equal(models.sizeWords(2.5e9), "2.5 GB");
  assert.equal(models.sizeWords(14e9), "14 GB");
});

test("thinking written into the answer is kept apart from it", () => {
  const t = new local.Thoughts();
  const got = ["Hi <th", "ink>one ", "two</thi", "nk> there", " <b>bold</b> a < b"].map((p) => t.take(p));
  const end = t.rest();
  assert.equal(got.map((g) => g.text).join("") + end.text, "Hi  there <b>bold</b> a < b");
  assert.equal(got.map((g) => g.thinking).join("") + end.thinking, "one two");
  const open = new local.Thoughts();
  assert.deepEqual(open.take("<think>never closed"), { text: "", thinking: "never closed" });
});

test("a chat that is too long keeps its newest part", () => {
  const long = "word ".repeat(400);
  const turns = Array.from({ length: 12 }, (_, i) => ({ role: i % 2 ? ("assistant" as const) : ("user" as const), content: `${i}: ${long}` }));
  const sent = local.fitChat(`Rules.\n\n<memory>\n${"- a fact\n".repeat(3000)}</memory>`, turns, "And now?", 4000);
  const size = sent.reduce((n, m) => n + local.tokens(m.content), 0);
  assert.ok(size <= 4000, `fits (${size})`);
  assert.equal(sent[0]!.role, "system");
  assert.match(sent[0]!.content, /<memory>[\s\S]*left out to fit[\s\S]*<\/memory>$/, "the memory gives way first, and says so");
  assert.equal(sent.at(-1)!.content, "And now?");
  assert.match(sent[1]!.content, /^\[Earlier messages in this chat are left out/);
  assert.equal(sent[1]!.role, "user");
  assert.match(sent.at(-2)!.content, /^11: /, "the newest turn is still there");

  const short = local.fitChat("Rules.", [{ role: "assistant", content: "Hello" }], "Hi", 4000);
  assert.deepEqual(short.map((m) => m.role), ["system", "user", "assistant", "user"], "it always opens with the person");
});

test("lists what is on this computer, and nothing that would bill or can't chat", async () => {
  const list = await local.localModels();
  assert.deepEqual(list.map((m) => m.id), ["qwen3:4b", "tiny:1b"]);
  const [qwen, tiny] = list;
  assert.deepEqual({ tools: qwen!.tools, thinks: qwen!.thinks, sees: qwen!.sees, context: qwen!.context, fit: qwen!.fit, params: qwen!.params }, { tools: true, thinks: true, sees: false, context: 40960, fit: "good", params: "4.0B" });
  assert.equal(tiny!.tools, false);

  const status = await local.localStatus();
  assert.equal(status.state, "ready");
  assert.equal(status.plan, "On this computer");
  assert.deepEqual(status.models.map((m) => [m.id, m.isDefault ?? false, m.efforts ?? []]), [["qwen3:4b", true, ["minimal", "high"]], ["tiny:1b", false, []]]);
  assert.match(status.models[1]!.note!, /Only chats/);
});

test("says what to do when Ollama isn't there, or has nothing yet", async () => {
  settings({ env: { OLLAMA_HOST: "127.0.0.1:9" }, path: path.join(home, "no-such-program") });
  const missing = await local.localStatus();
  assert.equal(missing.state, "missing");
  assert.match(missing.commands![0]!.command, /ollama\.com\/install\.(sh|ps1)/);
  assert.equal(missing.commands![0]!.id, "local:install");
  assert.equal((await local.localState()).ollama, "missing");

  settings({ env: { OLLAMA_HOST: "https://ollama.com" } });
  const theirs = await local.localStatus();
  assert.equal(theirs.state, "error");
  assert.match(theirs.help!, /bill/, "Ollama's own servers are never used");

  settings(here);
  const kept = ollama.models;
  ollama.models = kept.filter((m: { remote?: boolean }) => m.remote);
  assert.equal((await local.localStatus()).state, "needs_model", "a cloud model alone is as good as none");
  ollama.models = kept;
});

// On Windows a script can't be started as a program, and the real Ollama is tried there by tests/real-local.mjs.
test("starts Ollama when it's installed but not running, and stops what it started", { skip: process.platform === "win32" }, async () => {
  const program = path.resolve("tests/fake-ollama-program.mjs");
  fs.chmodSync(program, 0o755);
  const probe = net.createServer().listen(0, "127.0.0.1");
  await new Promise((r) => probe.once("listening", r));
  const port = (probe.address() as net.AddressInfo).port;
  await new Promise((r) => probe.close(r));
  const answers = () => fetch(`http://127.0.0.1:${port}/api/version`).then((r) => r.ok, () => false);

  settings({ env: { OLLAMA_HOST: `127.0.0.1:${port}` }, path: program, config: { memory: 16 } });
  assert.equal(await answers(), false, "nothing is running yet");
  const state = await local.localState();
  assert.deepEqual([state.ollama, state.version], ["running", "9.9.9"], "asking is enough to have it started");
  assert.equal((await local.localStatus()).state, "needs_model");
  local.stopOllama();
  for (let i = 0; i < 50 && (await answers()); i++) await new Promise((r) => setTimeout(r, 50));
  assert.equal(await answers(), false, "what the app started, it stops");

  // One that can't start: the reason it gave is passed on.
  settings({ env: { OLLAMA_HOST: `127.0.0.1:${port}`, FAKE_OLLAMA_FAILS: "1" }, path: program });
  const status = await local.localStatus();
  assert.equal(status.state, "error");
  assert.match(status.help!, /isn't running[\s\S]*it said: Error: listen tcp 127\.0\.0\.1:11434: bind: address already in use/);
  assert.deepEqual([(await local.localState()).ollama, (await local.localState()).problem], ["stopped", "Error: listen tcp 127.0.0.1:11434: bind: address already in use"]);
  settings(here);
});

test("answers in a chat, thinking first", async () => {
  const r = await say("Hello there");
  assert.equal(r.failed, "");
  assert.equal(r.text, "Hello from Local. You said: Hello there");
  assert.equal(r.thinking, "Let me think about that. ");
  const sent = lastAsked();
  assert.equal(sent.model, "qwen3:4b", "the one that runs best here, when none is picked");
  assert.equal(sent.think, true);
  assert.equal(sent.options.num_ctx, 16384);
  assert.equal(sent.stream, true);
  assert.match(sent.messages[0].content, /your answers are marked "Local"/);
  assert.match(sent.messages[0].content, /- Likes short answers/);
  const names = sent.tools.map((t: { function: { name: string } }) => t.function.name);
  for (const n of ["read_file", "write_file", "run_command", "memory_save", "memory_search"]) assert.ok(names.includes(n), n);
  assert.ok(!names.some((n: string) => n.startsWith("browser_")), "no browser unless the person turned Browser on");

  const quick = await say("Hello again", { effort: "minimal" });
  assert.equal(quick.thinking, "");
  assert.equal(lastAsked().think, false);
});

test("reads and writes the project's files, and saves to memory", async () => {
  const wrote = await say("write notes.txt made by a local model");
  assert.equal(wrote.failed, "");
  assert.equal(fs.readFileSync(path.join(folder, "notes.txt"), "utf8"), "made by a local model");
  assert.deepEqual(wrote.tools.map((t) => [t.title, t.status]), [["Wrote notes.txt", "done"]]);
  assert.match(wrote.text, /Local finished\. The tool said: Written\./);
  const back = lastAsked().messages.at(-1);
  assert.deepEqual([back.role, back.tool_name, back.content], ["tool", "write_file", "Written."]);

  const read = await say("read notes.txt");
  assert.match(read.text, /made by a local model/);

  const saved = await say("remember The plant runs two shifts");
  assert.match(saved.text, /Saved in preferences\.md/);
  assert.equal(saved.tools[0]!.source, "memory");
});

test("asks before it changes anything, and takes no for an answer", async () => {
  let asked = "";
  // Whichever chat asks, say no.
  const timer = setInterval(() => {
    for (const t of store.listThreads()) {
      for (const a of events.pendingApprovals(t.id)) {
        asked = `${a.provider}: ${a.title}`;
        events.answer(a.id, "deny");
      }
    }
  }, 20);
  const r = await say("write secret.txt nope", { mode: "ask" });
  clearInterval(timer);
  assert.equal(asked, "local: Write secret.txt");
  assert.equal(fs.existsSync(path.join(folder, "secret.txt")), false);
  assert.equal(r.tools[0]!.status, "denied");

  const looking = await say("write other.txt nope", { mode: "read" });
  assert.equal(fs.existsSync(path.join(folder, "other.txt")), false);
  const names = lastAsked().tools.map((t: { function: { name: string } }) => t.function.name);
  assert.ok(!names.includes("write_file") && names.includes("read_file"), "read only: it isn't even offered the tools that change things");
  assert.equal(looking.failed, "");
});

test("its file tools and the memory come first, and only as many tools as fit", async () => {
  const thread = store.createThread("general", { how: "one", choices: [{ provider: "local", model: "" }], mode: "auto" });
  const names = async (mode: Mode, room: number) => (await local.toolsFor({ thread, mode, seat: "local" }, room)).tools.map((t) => t.function.name);
  const all = await names("auto", 5000);
  assert.deepEqual(all.slice(0, 6), ["list_files", "read_file", "search_files", "write_file", "edit_file", "run_command"]);
  assert.deepEqual(all.slice(6), ["memory_save", "memory_search", "memory_update", "memory_forget", "chat_history"]);
  const few = await names("auto", 400);
  assert.ok(few.length > 0 && few.length < all.length, `with little room it gets fewer (${few.length})`);
  assert.deepEqual(few, all.slice(0, few.length), "the most useful ones stay");
  const looking = await names("read", 5000);
  assert.ok(!looking.includes("write_file") && !looking.includes("run_command") && looking.includes("read_file"));
});

test("a model that only chats is given no tools, and told so", async () => {
  const r = await say("Hello", { model: "tiny:1b" });
  assert.equal(r.failed, "");
  assert.equal(r.text, "Hello from Local. You said: Hello");
  const sent = lastAsked();
  assert.equal(sent.tools, undefined);
  assert.equal(sent.think, undefined);
  assert.equal(sent.options.num_ctx, 8192, "never more than the model can take");
  assert.match(sent.messages[0].content, /You have no tools in this chat/);
});

/** Downloads a model and waits until it's here. */
async function get(model: string): Promise<void> {
  await local.download(model);
  for (let i = 0; i < 200 && (await local.localState()).downloads.some((d) => d.state === "going"); i++) await new Promise((r) => setTimeout(r, 20));
  local.forgetDownload(model);
}

test("a model that turns out not to take tools goes on without them", async () => {
  await get("old:1b");
  const r = await say("Hello", { model: "old:1b" });
  assert.equal(r.failed, "");
  assert.equal(r.text, "Hello from Local. You said: Hello");
  assert.equal(lastAsked().tools, undefined);
  assert.equal((await local.localModels()).find((m) => m.id === "old:1b")!.tools, false, "and that is remembered");
});

test("thinking that comes inside the answer is shown as thinking", async () => {
  await get("inline:1b");
  const r = await say("Hello", { model: "inline:1b", effort: "minimal" });
  assert.equal(r.thinking, "Hmm, what do they want?");
  assert.equal(r.text, "Hello from Local. You said: Hello");
});

test("what goes wrong is said in words", async () => {
  const gone = await say("Hello", { model: "never-had:9b" });
  assert.match(gone.failed, /never-had:9b isn't on this computer any more/);
  const full = await say("limit");
  assert.match(full.failed, /needs more memory than this computer has free/);
  const cloud = await say("Hello", { model: "gpt-oss:20b-cloud" });
  assert.match(cloud.failed, /isn't on this computer/, "a cloud model is never asked, even by name");
  assert.ok(!ollama.asked.some((a: string) => a === "POST /api/chat gpt-oss:20b-cloud"));
});

test("the rest of the chat goes along, marked with who wrote what", async () => {
  const history: Message[] = [
    { id: "a", role: "user", createdAt: "", parts: [{ type: "text", text: "What's 2 + 2?" }] },
    { id: "b", role: "assistant", createdAt: "", provider: "claude", parts: [{ type: "text", text: "4." }] },
    { id: "c", role: "user", createdAt: "", parts: [{ type: "text", text: "And 3 + 3?" }] },
    { id: "d", role: "assistant", createdAt: "", provider: "local", parts: [{ type: "text", text: "6." }] },
  ];
  await say("Thanks", { history });
  assert.deepEqual(
    lastAsked().messages.slice(1).map((m: { role: string; content: string }) => [m.role, m.content]),
    [["user", "What's 2 + 2?"], ["assistant", "[Written by Claude]\n4."], ["user", "And 3 + 3?"], ["assistant", "6."], ["user", "Thanks"]],
  );
});

test("downloads a model, shows how far it is, and removes it again", async () => {
  await local.download("qwen3:0.6b");
  const seen = new Set<number>();
  let state = await local.localState();
  for (let i = 0; i < 200 && state.downloads.some((d) => d.state === "going"); i++) {
    seen.add(state.downloads[0]!.percent);
    await new Promise((r) => setTimeout(r, 15));
    state = await local.localState();
  }
  assert.deepEqual(state.downloads.map((d) => [d.model, d.state, d.percent]), [["qwen3:0.6b", "done", 100]]);
  assert.ok(seen.size > 1, "it moved along the way");
  assert.ok(state.models.some((m) => m.id === "qwen3:0.6b"));
  assert.equal(state.offers.find((o) => o.id === "qwen3:0.6b")!.have, true);
  assert.equal(state.ollama, "running");
  assert.equal(state.version, "0.40.20");
  assert.equal(state.memory, 16);

  await local.remove("qwen3:0.6b");
  assert.ok(!(await local.localModels()).some((m) => m.id === "qwen3:0.6b"));
  await local.remove("qwen3:0.6b"); // Already gone: that's fine.
});

test("a download that can't work says why, and a cloud model never stays", async () => {
  const wait = async (model: string) => {
    for (let i = 0; i < 400; i++) {
      const d = (await local.localState()).downloads.find((x) => x.model === model);
      if (d && d.state !== "going") return d;
      await new Promise((r) => setTimeout(r, 15));
    }
    throw new Error("still going");
  };
  await local.download("nope:1b");
  assert.match((await wait("nope:1b")).problem!, /Ollama has no model called nope:1b/);
  local.forgetDownload("nope:1b");
  assert.equal((await local.localState()).downloads.length, 0);

  await local.download("rented:1b");
  assert.match((await wait("rented:1b")).problem!, /bills for what it uses/);
  assert.ok(!ollama.models.some((m: { name: string }) => m.name === "rented:1b"), "it was taken off again");
  local.forgetDownload("rented:1b");

  await assert.rejects(local.download("gpt-oss:120b-cloud"), /bills for what it uses/);
  await assert.rejects(local.download("rm -rf /"), /isn't a model's name/);

  await local.download("slow:1b");
  await new Promise((r) => setTimeout(r, 120));
  local.stopDownload("slow:1b");
  const stopped = await wait("slow:1b");
  assert.equal(stopped.state, "stopped");
  assert.ok(stopped.percent < 100);
});
