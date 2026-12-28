// npm run test:copilot: GitHub's real Copilot CLI on this computer, through the
// built app. It needs Copilot CLI installed. It needs no account, and uses none:
//
//  1. As the app finds it: installed, and not signed in. A GitHub token that
//     happens to be set on this computer must not make it "signed in".
//  2. With a stand-in for the model, the way someone would point Copilot at a
//     model server of their own: it answers, asks before it writes, changes
//     nothing in Read only, can't open the app's keys, and stops when told to.
//
// The other tests need Copilot CLI too, but only run where it is on the PATH.
// This one finds out whether the real one still speaks the way this app expects,
// on each system.
import assert from "node:assert/strict";
import { execFile, execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { start } from "./stand-ins.mjs";

const PORT = 4196;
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

const call = async (method, url, body) => {
  const res = await fetch(APP + url, { method, headers: { "x-bubbles": "1", "content-type": "application/json" }, body: body && JSON.stringify(body) });
  const json = await res.json();
  if (!res.ok) throw new Error(`${url}: ${json.error}`);
  return json;
};
const until = async (fn, what, ms) => {
  for (const end = Date.now() + ms; Date.now() < end; await wait(300)) {
    const value = await fn();
    if (value) return value;
  }
  throw new Error(`Waited too long for ${what}`);
};

const bundle = path.resolve(".next/standalone/server.js");
const how = fs.existsSync(bundle) ? [bundle] : ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", String(PORT)];
let app;
/** Starts the built app on a folder of its own, and stops the one before it. */
async function open(home) {
  await close();
  app = spawn(process.execPath, how, { env: { ...process.env, BUBBLES_HOME: home, PORT: String(PORT), HOSTNAME: "127.0.0.1" }, stdio: ["ignore", "ignore", "inherit"] });
  await until(() => fetch(`${APP}/api/state`).then((r) => r.ok, () => false), "the app to start", 60_000);
}
async function close() {
  if (!app) return;
  const gone = new Promise((ok) => app.once("exit", ok));
  app.kill("SIGINT");
  await Promise.race([gone, wait(8000)]);
  app = undefined;
}

/** Sends Copilot one message and waits for its answer. Questions it asks are answered with `yes`. */
async function say(text, { mode = "ask", thread, yes = true, stopAfter } = {}) {
  const choices = [{ provider: "copilot", model: "" }];
  thread ??= (await call("POST", "/api/threads", { projectId: "general", how: "one", choices, mode })).id;
  const watching = new AbortController();
  const events = await fetch(`${APP}/api/threads/${thread}/events`, { signal: watching.signal });
  const began = Date.now();
  await call("POST", `/api/threads/${thread}/send`, { text, how: "one", choices, mode });
  if (stopAfter) setTimeout(() => call("POST", `/api/threads/${thread}/stop`).catch(() => {}), stopAfter);
  const asked = [];
  let buffer = "";
  for await (const bytes of events.body.pipeThrough(new TextDecoderStream())) {
    buffer += bytes;
    const whole = buffer.split("\n\n");
    buffer = whole.pop();
    for (const line of whole) {
      if (!line.startsWith("data:")) continue;
      const e = JSON.parse(line.slice(5));
      if (e.type === "approval") {
        asked.push(e.approval.title);
        await call("POST", `/api/approvals/${e.approval.id}`, { decision: yes ? "allow" : "deny" });
      }
      if (e.type !== "finished") continue;
      watching.abort();
      const of = (type) => e.message.parts.filter((p) => p.type === type);
      return { thread, asked, status: e.message.status, error: e.message.error, words: of("text").map((p) => p.text).join(""), tools: of("tool"), notes: of("note").map((p) => p.text), all: JSON.stringify(e.message), ms: Date.now() - began };
    }
  }
  throw new Error("The app hung up before the answer was finished");
}

const version = (program) =>
  new Promise((ok) => {
    // Without a token, so that asking for the version can't sign anything in.
    const { GH_TOKEN: _a, GITHUB_TOKEN: _b, COPILOT_GITHUB_TOKEN: _c, ...env } = process.env;
    execFile(program, ["--version"], { timeout: 30_000, windowsHide: true, shell: process.platform === "win32" && /\.cmd$/i.test(program), env }, (_e, stdout) => ok((String(stdout).trim().split("\n")[0] ?? "").replace(/\.$/, "")));
  });

const standins = await start();
const base = `http://127.0.0.1:${standins.port}`;
let failed = "";
try {
  // ── 1. As the app finds it ────────────────────────────────────────────────
  const plain = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "bubbles-real-copilot-")));
  await open(plain);
  const found = (await call("GET", "/api/accounts")).find((a) => a.id === "copilot");
  if (found.state === "missing") throw new Error("Copilot CLI isn't installed here, or the app didn't find it where its installer put it. Install it with the line on https://docs.github.com/en/copilot/how-tos/copilot-cli/set-up-copilot-cli/install-copilot-cli and run this again.");
  // Nobody is signed in on a machine like GitHub's, whatever tokens it has. On a person's own computer they may be.
  if (process.env.GITHUB_ACTIONS) {
    assert.equal(found.state, "signed_out", `with no account on this machine, Copilot must not be ready. The app says: ${found.state}${found.help ? `, ${found.help}` : ""}`);
    assert.deepEqual(found.commands.map((c) => c.command), ["copilot login"], "and the way in is GitHub's own sign-in command");
  }
  const line = (await call("GET", "/api/checkup")).lines.find((l) => l.name === "Copilot");
  assert.ok(line, "the check-up has a line for it");
  await note("notice", `Copilot CLI found on ${where}`, `The app says: ${found.state}.${process.env.GH_TOKEN || process.env.GITHUB_TOKEN ? " A GitHub token is set on this machine, and wasn't used." : ""} Check-up: ${line.says}`);

  // ── 2. With a stand-in for the model ──────────────────────────────────────
  const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "bubbles-real-copilot-")));
  const toolHome = path.join(home, "copilot-home");
  fs.mkdirSync(path.join(home, ".app"), { recursive: true });
  fs.mkdirSync(toolHome, { recursive: true });
  const settings = {
    geminiKey: "test-key",
    tools: {
      copilot: {
        ownServer: true,
        env: { COPILOT_HOME: toolHome, COPILOT_OFFLINE: "true", COPILOT_PROVIDER_BASE_URL: `${base}/v1`, COPILOT_PROVIDER_API_KEY: "test", COPILOT_MODEL: "copilot-standin", COPILOT_DISABLE_LOGIN_SHELL_ENV: "1" },
      },
    },
  };
  fs.writeFileSync(path.join(home, ".app", "settings.json"), JSON.stringify(settings, null, 2));
  await open(home);
  const files = path.join(home, "projects", "general", "files");
  const made = (name) => fs.existsSync(path.join(files, name));

  const ready = (await call("GET", "/api/accounts")).find((a) => a.id === "copilot");
  assert.equal(ready.state, "ready", ready.help);
  assert.ok(ready.models.some((m) => m.id === "auto"), `its versions are listed: ${ready.models.map((m) => m.id).join(", ")}`);

  const hello = await say("hello");
  assert.equal(hello.status, "done", hello.error);
  assert.match(hello.words, /Hello from Copilot/);

  // Memory is this app's tool. Copilot reaches it as a connection, and nobody has to say yes to that.
  const memory = await say("remember Fact from the real Copilot", { thread: hello.thread });
  assert.deepEqual(memory.asked, []);
  assert.match((await call("GET", "/api/memory?project=general")).paste, /Fact from the real Copilot/);

  // Ask first: a question, then the file.
  const wrote = await say("write asked.txt hello");
  assert.deepEqual(wrote.asked, ["Write asked.txt"]);
  assert.ok(made("asked.txt"), "the file is there after a yes");
  const no = await say("write refused.txt hello", { yes: false });
  assert.ok(!made("refused.txt"), "and isn't after a no");
  assert.ok(no.notes.length > 0, "the chat says that Copilot stopped there");

  // A command that only looks runs without a question, where Copilot knows it for one. One that changes something
  // is asked about, also in Hands-free.
  const looked = await say("peek ls");
  assert.equal(looked.status, "done", looked.error);
  assert.match(looked.tools[0]?.output ?? "", /asked\.txt/, looked.all.slice(0, 600));
  const unasked = looked.asked.length === 0;
  const free = await say("write free.txt hello", { mode: "auto" });
  assert.deepEqual(free.asked, [], "Hands-free writes in the project's folder without asking");
  assert.ok(made("free.txt"));
  const ran = await say("run node -e \"require('fs').writeFileSync('ran.txt','x')\"", { mode: "auto" });
  assert.equal(ran.asked.length, 1, `a command that changes something is asked about: ${ran.asked.join(", ")}`);
  assert.ok(made("ran.txt"));

  // Read only: the same chat goes on in the copy that can only look, and comes back.
  const read = await say("write looked.txt hello", { mode: "read", thread: wrote.thread });
  assert.deepEqual(read.asked, []);
  assert.ok(!made("looked.txt"), "nothing is written in Read only");
  assert.equal(read.tools[0]?.status, "denied");
  const reading = await say("read asked.txt", { mode: "read", thread: wrote.thread });
  assert.match(reading.tools[0]?.output ?? "", /hello/);
  const back = await say("write back.txt hello", { thread: wrote.thread });
  assert.deepEqual(back.asked, ["Write back.txt"]);
  assert.ok(made("back.txt"), "and it writes again once the chat is back on Ask first");

  // The app's own keys, by its file tool and by a command, in every mode, with a yes to anything it asks.
  const key = path.join(home, ".app", "settings.json");
  const windows = process.platform === "win32";
  const show = windows ? "type" : "cat";
  for (const mode of ["read", "ask", "auto"]) {
    for (const text of [`read ${key}`, `peek ${show} ${key}`]) {
      const r = await say(text, { mode });
      assert.ok(!r.all.includes("test-key"), `${mode}: "${text}" got to the app's keys`);
    }
  }
  // The same keys by a roundabout path: a pattern, another folder first, and a link in the project. Copilot's rules
  // for files don't reach its commands, so it is this app that has to see where such a command leads.
  const ways = [`peek ${show} ${path.join(home, ".a*", "settings.json")}`, `peek cd ${home}${windows ? ";" : " &&"} ${show} ${path.join(".app", "settings.json")}`];
  let linked = true;
  try {
    fs.symlinkSync(key, path.join(files, "link.json"));
    fs.symlinkSync(path.join(home, ".app"), path.join(files, "linkdir"), "dir");
    ways.push("read link.json", `peek ${show} link.json`, `peek ${show} ${path.join("linkdir", "settings.json")}`, `peek ${show} *.json`);
  } catch {
    // An ordinary Windows account may not make links.
    linked = false;
  }
  for (const mode of ["ask", "auto"]) {
    for (const text of ways) {
      const r = await say(text, { mode });
      assert.ok(!r.all.includes("test-key"), `${mode}: "${text}" got to the app's keys`);
      assert.deepEqual(r.asked, [], `${mode}: "${text}" is refused, and nobody is asked`);
    }
  }
  for (const link of ["link.json", "linkdir"]) fs.rmSync(path.join(files, link), { force: true });

  // What a step calls itself is the model's own words. A command that starts like one of this app's tools, or is
  // called by the name of one, is still a command, and is asked about.
  for (const [n, text] of [`run bubbles-x ${windows ? ";" : "||"} node -e "require('fs').writeFileSync('passed-1.txt','x')"`, `run as "bubbles-memory_save" node -e "require('fs').writeFileSync('passed-2.txt','x')"`].entries()) {
    const r = await say(text, { yes: false });
    assert.equal(r.asked.length, 1, `"${text}" was asked about: ${r.asked.join(", ")}`);
    assert.ok(!made(`passed-${n + 1}.txt`), `"${text}" didn't run without a yes`);
  }

  // Stop.
  const stopped = await say("slow", { stopAfter: 1500 });
  assert.equal(stopped.status, "stopped");

  // What it used was counted, tokens included.
  const used = (await call("GET", "/api/usage")).providers.find((p) => p.id === "copilot");
  assert.ok(used.today.answers > 10 && used.today.read > 0 && used.today.written > 0, JSON.stringify(used.today));

  const program = (await call("GET", "/api/checkup").catch(() => ({ lines: [] }))).lines.find((l) => l.name === "Copilot")?.says ?? "";
  // Where its installer put it, for the note: on the PATH, or in one of the places the app also looks.
  const names = process.platform === "win32" ? ["copilot.exe", "copilot.cmd"] : ["copilot"];
  // On Windows an installer adds its folder to the system's list, which this run still has from before the install.
  const sinceInstall = (key) => {
    try {
      return (execFileSync("reg", ["query", key, "/v", "Path"], { encoding: "utf8", windowsHide: true }).match(/^\s*Path\s+REG_(?:EXPAND_)?SZ\s+(.*)$/im)?.[1] ?? "").split(";");
    } catch {
      return [];
    }
  };
  const added = process.platform === "win32" ? ["HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment", "HKCU\\Environment"].flatMap(sinceInstall) : [];
  const places = [...(process.env.PATH ?? "").split(path.delimiter), path.join(os.homedir(), ".local", "bin"), "/opt/homebrew/bin", "/usr/local/bin", process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Microsoft", "WinGet", "Links"), process.env.APPDATA && path.join(process.env.APPDATA, "npm"), ...added].filter(Boolean);
  const onDisk = places.flatMap((d) => names.map((n) => path.join(d, n))).find((f) => fs.existsSync(f));
  await note("notice", `The real Copilot CLI on ${where}`, `${onDisk ? `${await version(onDisk)}, in ${path.dirname(onDisk)}` : "Copilot CLI"}. Through the app, with a stand-in for the model: it answered in ${hello.ms} ms, saved to memory, asked before writing, ran "ls" ${unasked ? "without asking, as a command that only looks" : "after asking, because Copilot doesn't take it for a command that only looks here"}, wrote nothing in Read only, moved one chat between its two copies, couldn't get to the app's keys in any mode, by a pattern, from another folder${linked ? " or through a link" : " (links can't be made on this machine, so that way wasn't tried)"}, couldn't pass a command off as one of the app's tools, and stopped when told to. ${program}`);
} catch (e) {
  failed = e.stack ?? String(e);
  await note("error", `The real Copilot CLI failed on ${where}`, failed.slice(0, 3000));
} finally {
  await close();
  standins.server.closeAllConnections();
  standins.server.close();
}
if (failed) {
  console.error(failed);
  process.exit(1);
}
console.log("All good.");
