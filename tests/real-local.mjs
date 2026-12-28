// npm run test:local: a real model on this computer. The built app downloads a
// small one through Ollama, has it answer, lets it use a file tool, and removes
// it again. It needs Ollama installed, the internet, and about 1 GB of disk.
// Nothing is billed: the model runs here.
//
//   LOCAL_MODEL=qwen3:1.7b npm run test:local     another model than the small default
//   KEEP=1 npm run test:local                     leave the model on this computer afterwards
//
// The other tests use a stand-in for Ollama. This one finds out whether the real
// one still speaks the way the stand-in does.
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const MODEL = process.env.LOCAL_MODEL ?? "qwen3:0.6b";
const PORT = 4197;
const APP = `http://127.0.0.1:${PORT}`;
const where = `${{ darwin: "Mac", win32: "Windows", linux: "Linux" }[process.platform] ?? process.platform} ${os.arch()}`;
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

/** On GitHub, what was found is kept as a note on the run. */
const note = async (kind, title, text) => {
  console.log(`${kind === "notice" ? "  " : "! "}${title}: ${text}`);
  if (!process.env.GITHUB_ACTIONS) return;
  const notes = await import("../scripts/notes.mjs");
  notes.note(kind, title, text);
};

/** Runs a program for a moment and gives back what it printed, whatever came of it. */
const peek = (command, args, ms = 5000) =>
  new Promise((ok) => {
    execFile(command, args, { timeout: ms, windowsHide: true }, (error, stdout, stderr) => ok(`${stdout}${stderr}${error && !stdout && !stderr ? error.message : ""}`.trim().split("\n").slice(-6).join(" | ").slice(0, 700)));
  });

/** When Ollama doesn't come up: what this machine has of it, to go with the failure. */
async function whatIsHere() {
  const mac = process.platform === "darwin";
  const places = mac ? ["/Applications/Ollama.app/Contents/Resources/ollama", "/usr/local/bin/ollama", "/opt/homebrew/bin/ollama"] : process.platform === "win32" ? [path.join(process.env.LOCALAPPDATA ?? "", "Programs", "Ollama", "ollama.exe")] : ["/usr/local/bin/ollama", "/usr/bin/ollama"];
  const found = places.filter((p) => fs.existsSync(p));
  const program = found[0] ?? "ollama";
  return [
    `Found: ${found.join(", ") || "nowhere it usually is"}.`,
    `Its version: ${await peek(program, ["--version"])}`,
    `Answering now: ${await fetch("http://127.0.0.1:11434/api/version").then((r) => r.text(), (e) => `no (${e.cause?.code ?? e.message})`)}`,
    process.platform === "win32" ? "" : `Running: ${await peek("pgrep", ["-lf", "-i", "ollama"])}`,
    `Started by hand for 6 s, it said: ${await peek(program, ["serve"], 6000)}`,
  ]
    .filter(Boolean)
    .join("\n");
}

const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "bubbles-real-local-")));
const bundle = path.resolve(".next/standalone/server.js");
const how = fs.existsSync(bundle) ? [bundle] : ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", String(PORT)];
const app = spawn(process.execPath, how, { env: { ...process.env, BUBBLES_HOME: home, PORT: String(PORT), HOSTNAME: "127.0.0.1" }, stdio: ["ignore", "ignore", "inherit"] });

const call = async (method, url, body) => {
  const res = await fetch(APP + url, { method, headers: { "x-bubbles": "1", "content-type": "application/json" }, body: body && JSON.stringify(body) });
  const json = await res.json();
  if (!res.ok) throw new Error(`${url}: ${json.error}`);
  return json;
};
const until = async (fn, what, ms) => {
  for (const end = Date.now() + ms; Date.now() < end; await wait(500)) {
    const value = await fn();
    if (value) return value;
  }
  throw new Error(`Waited too long for ${what}`);
};

/** Sends one message to the local model and waits for its answer. */
async function say(text, { effort, mode = "auto", thread } = {}) {
  const choices = [{ provider: "local", model: MODEL, ...(effort ? { effort } : {}) }];
  thread ??= (await call("POST", "/api/threads", { projectId: "general", how: "one", choices, mode })).id;
  const watching = new AbortController();
  const events = await fetch(`${APP}/api/threads/${thread}/events`, { signal: watching.signal });
  const began = Date.now();
  await call("POST", `/api/threads/${thread}/send`, { text, how: "one", choices, mode });
  let buffer = "";
  for await (const bytes of events.body.pipeThrough(new TextDecoderStream())) {
    buffer += bytes;
    const whole = buffer.split("\n\n");
    buffer = whole.pop();
    for (const line of whole) {
      if (!line.startsWith("data:")) continue;
      const e = JSON.parse(line.slice(5));
      if (e.type !== "finished") continue;
      watching.abort();
      const of = (type) => e.message.parts.filter((p) => p.type === type);
      return {
        thread,
        status: e.message.status,
        error: e.message.error,
        words: of("text").map((p) => p.text).join(""),
        thinking: of("thinking").map((p) => p.text).join(""),
        tools: of("tool"),
        notes: of("note").map((p) => p.text),
        seconds: Math.round((Date.now() - began) / 1000),
      };
    }
  }
  throw new Error("The app hung up before the answer was finished");
}

let failed = "";
let downloaded = false;
let startedByApp = false;
try {
  await until(() => fetch(`${APP}/api/state`).then((r) => r.ok, () => false), "the app to start", 60_000);

  // Installed is enough: the app starts Ollama itself when it isn't running.
  const first = await call("GET", "/api/local");
  if (first.ollama === "missing") throw new Error(`Ollama isn't installed here. Get it at https://ollama.com/download, then run this again.\n\n${await whatIsHere()}`);
  if (first.ollama !== "running") throw new Error(`Ollama is installed, but it didn't start.${first.problem ? ` It said: ${first.problem}` : ""}\n\n${await whatIsHere()}`);
  console.log(`Ollama ${first.version} on ${where}, ${first.memory} GB of memory, ${first.free ?? "?"} GB of disk free.`);
  assert.ok(first.offers.length > 0, "there are models to offer for this computer");
  assert.ok(first.offers.every((o) => o.fit !== "no"), "only ones that fit");

  // Downloading, with the percent moving along the way.
  const had = first.models.some((m) => m.id === MODEL);
  const began = Date.now();
  if (!had) {
    await call("POST", "/api/local", { do: "download", model: MODEL });
    downloaded = true;
    const seen = new Set();
    let said = 0;
    const state = await until(async () => {
      const s = await call("GET", "/api/local");
      const d = s.downloads.find((x) => x.model === MODEL);
      if (d) seen.add(d.percent);
      if (d && Date.now() - said > 10_000) {
        said = Date.now();
        console.log(`  ${d.percent}%  ${d.says}`);
      }
      return (!d || d.state !== "going") && s;
    }, `${MODEL} to download`, 20 * 60_000);
    const d = state.downloads.find((x) => x.model === MODEL);
    assert.ok(!d || d.state === "done", `the download ended as ${d?.state}: ${d?.problem ?? d?.says}`);
    assert.ok(seen.size > 1, `the percent moved along the way (saw ${[...seen].join(", ")})`);
  }
  const model = (await call("GET", "/api/local")).models.find((m) => m.id === MODEL);
  assert.ok(model, `${MODEL} is listed once it's here`);
  const took = Math.round((Date.now() - began) / 1000);
  await note("notice", `A real local model on ${where}`, `Ollama ${first.version}. ${MODEL}${had ? " was already here" : ` came down in ${took} s`}: ${(model.size / 1e9).toFixed(2)} GB, reads ${model.context ?? "?"} tokens at most, ${[model.tools ? "uses tools" : "only chats", model.thinks ? "thinks first" : "", model.sees ? "sees pictures" : ""].filter(Boolean).join(", ")}, fit here: ${model.fit}.`);

  // The rest of the app knows it: the line is ready, and the model can be picked.
  const line = (await call("GET", "/api/accounts")).find((a) => a.id === "local");
  assert.equal(line.state, "ready");
  assert.ok(line.models.some((m) => m.id === MODEL));
  const lines = (await call("GET", "/api/checkup")).lines;
  assert.match(lines.find((l) => l.name === "Local models").says, new RegExp(`Ready: .*${MODEL.replace(/[.]/g, "\\.")}`));

  // An answer, straight away and with thinking first.
  const quick = await say("Answer in one short sentence: what colour is a clear sky at noon?", { effort: "minimal" });
  assert.equal(quick.status, "done", quick.error);
  assert.ok(quick.words.trim().length > 0, "it said something");
  if (model.thinks) assert.equal(quick.thinking, "", "Quickest means it doesn't think first");
  assert.doesNotMatch(quick.words, /<\/?think>/, "no thinking written into the answer");
  console.log(`  Quickest, ${quick.seconds} s: ${quick.words.trim().slice(0, 200)}`);

  const slow = await say("Answer in one short sentence: how many legs does a spider have?");
  assert.equal(slow.status, "done", slow.error);
  assert.ok(slow.words.trim().length > 0, "it said something");
  assert.doesNotMatch(slow.words, /<\/?think>/, "thinking is kept apart from the answer");
  console.log(`  Thinking first, ${slow.seconds} s: ${slow.words.trim().slice(0, 200)}`);
  if (model.thinks && !slow.thinking) await note("warning", `Thinking didn't show on ${where}`, `${MODEL} is listed as one that thinks first, but its answer came with no thinking. Ollama may send it another way now.`);

  // The chat so far goes along with the next message.
  const again = await say("And an ant? Answer in one short sentence.", { thread: slow.thread, effort: "minimal" });
  assert.equal(again.status, "done", again.error);
  console.log(`  With the chat so far, ${again.seconds} s: ${again.words.trim().slice(0, 200)}`);

  // A tool. A model this small doesn't always manage, so that is noted and not failed. What must hold is that the
  // app and Ollama agree on how tools are offered: the answer finishes, without an error.
  if (model.tools) {
    const file = path.join(home, "projects", "general", "files", "hello.txt");
    const tool = await say('Use the write_file tool to create a file called hello.txt whose content is exactly: hi', { effort: "minimal" });
    assert.equal(tool.status, "done", `with tools offered, the answer didn't finish: ${tool.error}`);
    const used = tool.tools.map((t) => `${t.title} (${t.status})`).join(", ");
    if (fs.existsSync(file)) await note("notice", `A real local model used a tool on ${where}`, `${MODEL} wrote hello.txt in ${tool.seconds} s: ${used}.`);
    else await note("warning", `A real local model didn't use its tool on ${where}`, `${MODEL} was asked to write a file and didn't. It ${used ? `did: ${used}` : "used no tool"}, and said: ${tool.words.trim().slice(0, 300)}`);
  }

  // Removing it.
  if (!had && !process.env.KEEP) {
    await call("POST", "/api/local", { do: "remove", model: MODEL });
    downloaded = false;
    assert.ok(!(await call("GET", "/api/local")).models.some((m) => m.id === MODEL), "it's gone after Remove");
    const gone = await say("Hello?", { effort: "minimal" });
    assert.equal(gone.status, "failed");
    assert.match(gone.error, /isn't on this computer any more|no model on this computer yet|no local model/, "and the chat says so in words");
  }
  // On GitHub's machines only, because it stops the Ollama that is running: with none running, the app starts one itself.
  if (process.env.GITHUB_ACTIONS) {
    const answering = () => fetch("http://127.0.0.1:11434/api/version").then((r) => r.ok, () => false);
    const stop = process.platform === "win32" ? [["taskkill", ["/F", "/IM", "ollama app.exe"]], ["taskkill", ["/F", "/IM", "ollama.exe"]]] : process.platform === "darwin" ? [["pkill", ["-x", "Ollama"]], ["pkill", ["-x", "ollama"]]] : [["sudo", ["-n", "systemctl", "stop", "ollama"]], ["pkill", ["-x", "ollama"]]];
    for (const [command, args] of stop) await peek(command, args, 20_000);
    for (let i = 0; i < 20 && (await answering()); i++) await wait(500);
    if (await answering()) {
      await note("warning", `Ollama couldn't be stopped on ${where}`, "So whether the app starts it by itself wasn't tried here.");
    } else {
      const started = await call("GET", "/api/local");
      assert.equal(started.ollama, "running", `with no Ollama running, the app starts one. It said: ${started.problem ?? "nothing"}\n\n${started.ollama === "running" ? "" : await whatIsHere()}`);
      startedByApp = true;
      await note("notice", `The app started Ollama by itself on ${where}`, `Nothing was running, and asking was enough: Ollama ${started.version} came up.`);
    }
  }
  console.log("\nAll good.\n");
} catch (e) {
  failed = e.message;
  console.error(e);
  await note("error", `A real local model failed on ${where}`, e.message.slice(0, 3000));
  // Don't leave half a gigabyte behind on someone's computer.
  if (downloaded && !process.env.KEEP) await call("POST", "/api/local", { do: "remove", model: MODEL }).catch(() => {});
}

app.kill("SIGINT");
await Promise.race([new Promise((r) => (app.exitCode === null ? app.once("exit", r) : r())), wait(8000)]);
// What the app started, it stops when it closes. Windows has no way to ask a program to close from here, so there it is only stopped.
if (startedByApp && !failed && process.platform !== "win32") {
  let up = true;
  for (let i = 0; i < 20 && up; i++) {
    up = await fetch("http://127.0.0.1:11434/api/version").then((r) => r.ok, () => false);
    if (up) await wait(500);
  }
  if (up) {
    failed = "The Ollama that the app started was still running after the app closed.";
    await note("error", `A real local model failed on ${where}`, failed);
  }
}
fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
process.exit(failed ? 1 : 0);
