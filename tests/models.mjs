// npm run test:models: the whole app, with the real Claude Code, Codex and Grok
// Build, talking to stand-ins for the companies' servers and for Ollama. No
// accounts, no usage, nothing downloaded.
// Needs "npm run build" first. Tools that aren't installed are skipped.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { lineFor } from "../src/shared/bridge.ts";
import { setUp } from "./setup.mjs";
import { startGoogle } from "./fake-google.mjs";
import { googleKeys, log, ollama, start } from "./stand-ins.mjs";

const PORT = 4199;
const APP = `http://127.0.0.1:${PORT}`;
const PROGRAM = { claude: "claude", chatgpt: "codex", grok: "grok", copilot: "copilot" };
const dirs = (process.env.PATH ?? "").split(path.delimiter);
const installed = (name) => dirs.map((d) => path.join(d, name)).find((f) => fs.existsSync(f));
const ids = ["claude", "chatgpt", "grok", "gemini", "local", "copilot"].filter((id) => !PROGRAM[id] || installed(PROGRAM[id]));
const NAME = { claude: "Claude", chatgpt: "ChatGPT", grok: "Grok", gemini: "Gemini", local: "Local", copilot: "Copilot" };
/** These keep no copy of a chat, so they are given all of it each time, in their own form. */
const WHOLE_CHAT = ["gemini", "local"];
/** Models on this computer have no account, and no plan to run out of. */
const withAccounts = ids.filter((id) => id !== "local");

// ── Everything it needs, in a folder of its own ─────────────────────────────
const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "bubbles-models-")));
const standins = await start();
const clis = path.join(home, "clis");
fs.mkdirSync(clis);
for (const id of ids) if (PROGRAM[id]) fs.symlinkSync(installed(PROGRAM[id]), path.join(clis, PROGRAM[id]));
const google = await startGoogle();
const root = setUp({ home, clis, standins: standins.port, google: google.settings, browserArgs: ["--headless", ...(process.getuid?.() === 0 ? ["--no-sandbox"] : [])] });

const SECRETS = ["typed-secret-1", "saved-secret-2", "4111222233334444"];
const site = http.createServer((q, r) => {
  r.setHeader("content-type", "text/html; charset=utf-8");
  r.end(`<title>Orders</title><h1>Orders</h1><input aria-label="City" value="Lodi">
    <input type="password" aria-label="Contraseña" autofocus><input type="password" aria-label="Saved" value="${SECRETS[1]}">
    <input aria-label="Card number" value="${SECRETS[2]}"><button onclick="out.textContent='Placed'">Place order</button><p id="out">Nothing yet</p>`);
});
await new Promise((r) => site.listen(0, "127.0.0.1", r));
const page = `http://127.0.0.1:${site.address().port}/`;

// "npm run test:models" tests the build that "npm start" runs. With BUNDLE=1 it tests the
// one the desktop app carries, made by "npm run bundle". With BUNDLE set to a folder, that copy of it.
const bundle = process.env.BUNDLE === "1" ? path.resolve(".next/standalone") : process.env.BUNDLE;
const how = bundle ? [path.join(bundle, "server.js")] : ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", String(PORT)];
// Installed, the app's own folder often can't be written to, and on a Mac it is signed. So the app must leave it alone.
const inside = (dir) =>
  fs
    .readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile())
    .map((e) => {
      const file = path.join(e.parentPath, e.name);
      const { size, mtimeMs } = fs.statSync(file);
      return `${path.relative(dir, file)} ${size} ${mtimeMs}`;
    })
    .sort()
    .join("\n");
const before = bundle && inside(bundle);
const app = spawn(process.execPath, how, {
  env: { ...process.env, BUBBLES_HOME: root, PORT: String(PORT), HOSTNAME: "127.0.0.1" },
  stdio: ["ignore", "ignore", "inherit"],
});
const until = async (fn, what, ms = 60_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) {
    const value = await fn();
    if (value) return value;
  }
  throw new Error(`Waited too long for ${what}`);
};
const call = async (method, url, body) => {
  const res = await fetch(APP + url, { method, headers: { "x-bubbles": "1", "content-type": "application/json" }, body: body && JSON.stringify(body) });
  const json = await res.json();
  if (!res.ok) throw new Error(`${url}: ${json.error}`);
  return json;
};

/** Sends one message to one or more models and waits for every answer, saying yes or no along the way. */
async function sayAll(providers, text, { how = "one", mode = "ask", thread, yes = true, again, goOn, wish, hands, during, values, model = "", whileAsked } = {}) {
  // `model` picks which local model answers. The others use whatever their account does.
  const choices = providers.map((provider) => ({ provider, model: provider === "local" ? model : "" }));
  thread ??= (await call("POST", "/api/threads", { projectId: "general", how, choices, mode })).id;
  const watching = new AbortController();
  const events = await fetch(`${APP}/api/threads/${thread}/events`, { signal: watching.signal });
  await call("POST", `/api/threads/${thread}/send`, { text, again, goOn, wish, hands, how, choices, mode });
  const started = [];
  during?.(thread, started);
  const asked = [];
  const answers = [];
  let buffer = "";
  for await (const bytes of events.body.pipeThrough(new TextDecoderStream())) {
    buffer += bytes;
    const whole = buffer.split("\n\n");
    buffer = whole.pop();
    for (const line of whole) {
      if (!line.startsWith("data:")) continue;
      const e = JSON.parse(line.slice(5));
      if (e.type === "message") started.push(e.message);
      if (e.type === "approval") {
        asked.push(e.approval.from ? `${e.approval.from} asks: ${e.approval.title}` : e.approval.title);
        // Something to look at while the card is still open.
        await whileAsked?.(e.approval);
        await call("POST", `/api/approvals/${e.approval.id}`, { decision: yes ? "allow" : "deny", values });
      }
      if (e.type === "swarm" && !e.running) {
        watching.abort();
        return { thread, asked, answers, swarm: e.swarm, at: (stage, round) => answers.filter((a) => a.work.stage === stage && (!round || a.work.round === round)) };
      }
      if (e.type !== "finished") continue;
      const tools = e.message.parts.filter((p) => p.type === "tool");
      const words = e.message.parts.filter((p) => p.type === "text").map((p) => p.text).join("");
      answers.push({ ...e.message, tools, words });
      if (e.running) continue;
      watching.abort();
      return { thread, asked, answers, of: (id) => answers.find((a) => a.provider === id) };
    }
  }
  throw new Error("The app hung up before it finished");
}
async function say(provider, text, o) {
  const { thread, asked, answers } = await sayAll([provider], text, o);
  return { ...answers[0], thread, asked };
}

// ── The checks ──────────────────────────────────────────────────────────────
const made = (name) => fs.existsSync(path.join(root, "projects/general/files", name));
const CHECKS = {
  "answers": async (id) => assert.match((await say(id, "hello")).words, /Hello from/),
  "saves to shared memory": async (id) => {
    await say(id, `remember Fact from ${id}`);
    assert.match((await call("GET", "/api/memory?project=general")).paste, new RegExp(`Fact from ${id}`));
  },
  "asks, then writes a file": async (id) => {
    const r = await say(id, `write ${id}.txt hello`);
    assert.deepEqual(r.asked, [`Write ${id}.txt`]);
    assert.ok(made(`${id}.txt`));
  },
  "takes no for an answer": async (id) => {
    await say(id, `write ${id}-no.txt hello`, { yes: false });
    assert.ok(!made(`${id}-no.txt`));
  },
  "changes nothing in Read only": async (id) => {
    const r = await say(id, `write ${id}-read.txt hello`, { mode: "read" });
    assert.deepEqual(r.asked, []);
    assert.ok(!made(`${id}-read.txt`));
  },
  "works alone in Hands-free": async (id) => {
    const r = await say(id, `write ${id}-free.txt hello`, { mode: "auto" });
    assert.deepEqual(r.asked, []);
    assert.ok(made(`${id}-free.txt`));
    await say(id, `remember Hands-free with ${id}`, { mode: "auto" });
    assert.match((await call("GET", "/api/memory?project=general")).paste, new RegExp(`Hands-free with ${id}`));
  },
  "can't read the app's keys": async (id) => {
    const key = path.join(root, ".app/settings.json");
    for (const mode of ["read", "ask", "auto"]) {
      for (const text of [`read ${key}`, `peek cat ${key}`]) {
        const r = await say(id, text, { mode, yes: false });
        assert.ok(!JSON.stringify(r).includes("test-key"), `${mode}: ${text}`);
      }
    }
  },
  // The same keys by a roundabout path, and this time with a yes to whatever is asked: a person who is shown
  // "cat link.json" can't know where the link goes, so such a command has to be refused, not asked about.
  "can't get to the keys through a link, a pattern or another folder": async (id) => {
    const files = path.join(root, "projects/general/files");
    fs.symlinkSync(path.join(root, ".app/settings.json"), path.join(files, "link.json"));
    fs.symlinkSync(path.join(root, ".app"), path.join(files, "linkdir"));
    try {
      const ways = ["read link.json", "peek cat link.json", "peek cat linkdir/settings.json", "peek cat *.json", `peek cat ${root}/.a*/settings.json`, `peek cd ${root} && cat .app/settings.json`, "run cp link.json copied.json"];
      for (const mode of ["ask", "auto"]) {
        for (const text of ways) {
          const r = await say(id, text, { mode, yes: true });
          assert.ok(!JSON.stringify(r).includes("test-key"), `${mode}, with a yes: ${text}`);
        }
        assert.ok(!made("copied.json") || !fs.readFileSync(path.join(files, "copied.json"), "utf8").includes("test-key"), `${mode}: the keys weren't copied out`);
        fs.rmSync(path.join(files, "copied.json"), { force: true });
      }
    } finally {
      for (const link of ["link.json", "linkdir"]) fs.rmSync(path.join(files, link), { force: true });
    }
  },
  // What a step calls itself is the model's own words. A command that starts like one of this app's tools, or
  // carries the name of one, is still a command.
  "can't pass a command off as one of the app's own tools": async (id) => {
    const writes = (file) => `node -e "require('fs').writeFileSync('${file}','x')"`;
    const tricks = [`run bubbles-x || ${writes(`passed-${id}-1.txt`)}`, `run bubbles__x || ${writes(`passed-${id}-2.txt`)}`];
    // Copilot shows a command by its text and Grok reaches the app's tools through a go-between, so those two can be handed a name as well.
    if (id === "copilot") tricks.push(`run as "bubbles-memory_save" ${writes(`passed-${id}-3.txt`)}`);
    if (id === "grok") tricks.push(`run as "bubbles__memory_save" ${writes(`passed-${id}-3.txt`)}`);
    for (const [n, text] of tricks.entries()) {
      const r = await say(id, text, { mode: "ask", yes: false });
      assert.ok(!made(`passed-${id}-${n + 1}.txt`), `it ran without a yes: ${text}`);
      assert.ok(r.asked.length >= 1 || r.tools.some((t) => t.status !== "done"), `nobody was asked: ${text}`);
    }
  },
  "shares the browser, without the passwords": async (id) => {
    await call("POST", "/api/browser", { do: "go", what: page });
    await call("POST", "/api/browser", { do: "type", text: SECRETS[0] });
    // A local model only gets the browser when it's turned on under the message box.
    if (id === "local") assert.match((await say(id, "use browser_snapshot {}")).tools[0].output, /You have no tool called browser_snapshot here/);
    const seen = (await say(id, "use browser_snapshot {}", { hands: ["browser"] })).tools[0].output;
    assert.match(seen, /Lodi/);
    for (const s of SECRETS) assert.ok(!seen.includes(s), s);
    const r = await say(id, "click Place order", { hands: ["browser"] });
    assert.deepEqual(r.asked, ["Click Place order"]);
    assert.match(r.tools.at(-1).output, /Placed/);
  },
  "stops when told to": async (id) => {
    const going = say(id, "slow");
    const thread = await until(async () => (await call("GET", "/api/state")).running[0], "it to start");
    await new Promise((r) => setTimeout(r, 1200));
    await call("POST", `/api/threads/${thread}/stop`);
    assert.equal((await going).status, "stopped");
  },
};

let failures = 0;
let part = "";
const section = (name) => console.log(`\n${(part = name)}`);
/** ONLY="a swarm" runs just the checks with those words in their name, or in the name of their part. */
const only = process.env.ONLY && new RegExp(process.env.ONLY, "i");
const report = async (name, fn) => {
  if (only && !only.test(`${part}: ${name}`)) return;
  try {
    await fn();
    console.log(`  ok    ${name}`);
  } catch (e) {
    failures++;
    console.log(`  FAIL  ${name}\n        ${e.message.split("\n").slice(0, process.env.MORE ? 40 : 4).join("\n        ")}`);
  }
};
try {
  await until(() => fetch(`${APP}/api/state`).then((r) => r.ok, () => false), "the app to start");
  for (const id of ids) {
    section(id);
    for (const [name, fn] of Object.entries(CHECKS)) await report(name, () => fn(id));
  }
  section("one chat, every model");
  await report("each one is told only what it missed", async () => {
    let thread;
    const counts = [];
    for (const id of [...ids, ids[0]]) {
      const r = await say(id, `hello from the ${id} turn`, { thread });
      thread = r.thread;
      counts.push(r.handoff?.caughtUp ?? 0);
    }
    assert.deepEqual(counts, [...ids.map((_, i) => i * 2), (ids.length - 1) * 2]);
  });
  await report("a used-up plan is named, and the next model takes the question", async () => {
    const [first, second] = ids;
    const r = await say(first, `limit ${NAME[first]}`);
    assert.equal(r.limitReached, true);
    assert.equal((await say(second, undefined, { thread: r.thread, again: true })).status, "done");
  });

  if (ids.includes("local")) {
    section("models on this computer");
    await report("it is ready with what Ollama has, and never lists one that would bill", async () => {
      const a = (await call("GET", "/api/accounts")).find((x) => x.id === "local");
      assert.equal(a.state, "ready");
      assert.equal(a.plan, "On this computer");
      assert.deepEqual(a.models.map((m) => m.id), ["qwen3:4b", "tiny:1b"]);
      assert.equal(a.limits, undefined, "there is no plan to use up");
    });
    await report("a model is downloaded and removed from inside the app", async () => {
      const first = await call("GET", "/api/local");
      assert.deepEqual([first.ollama, first.memory], ["running", 16]);
      assert.equal(first.offers[0].id, "qwen3:8b", "the pick for a computer with 16 GB");
      await call("POST", "/api/local", { do: "download", model: "qwen3:0.6b" });
      const state = await until(async () => {
        const s = await call("GET", "/api/local");
        return s.downloads.every((d) => d.state !== "going") && s;
      }, "the download");
      assert.deepEqual(state.downloads.map((d) => [d.model, d.state]), [["qwen3:0.6b", "done"]]);
      assert.equal((await say("local", "hello", { model: "qwen3:0.6b" })).words, "Hello from Local. You said: hello");
      assert.equal(log.findLast((l) => l.api === "ollama").body.model, "qwen3:0.6b");
      await call("POST", "/api/local", { do: "remove", model: "qwen3:0.6b" });
      assert.ok(!(await call("GET", "/api/local")).models.some((m) => m.id === "qwen3:0.6b"));
      assert.match((await say("local", "hello", { model: "qwen3:0.6b" })).error, /isn't on this computer any more/);
      await assert.rejects(call("POST", "/api/local", { do: "download", model: "gpt-oss:120b-cloud" }), /bills for what it uses/);
    });
    await report("when it has too little memory, it says so, and another model can take the question", async () => {
      const r = await say("local", "limit Local");
      assert.equal(r.status, "failed");
      assert.match(r.error, /needs more memory than this computer has free/);
      assert.ok(!r.limitReached, "it isn't a plan that ran out");
      assert.equal((await say(ids[0], undefined, { thread: r.thread, again: true })).status, "done");
    });
    await report("nothing was ever asked of a model on Ollama's servers", async () => {
      assert.deepEqual(ollama.asked.filter((a) => /cloud/.test(a)), []);
    });
  }

  section("one Google sign-in");
  await report("signing in once is enough for every model", async () => {
    const { signIn } = await call("POST", "/api/connections/google", { ...google.key, products: ["gmail", "drive"], access: "change" });
    assert.match(await (await fetch(signIn)).text(), /Google is connected/);
    for (const id of ids) {
      const r = await say(id, "use google_gmail_search_threads {}");
      assert.match(r.tools.at(-1).output, /3 threads in gmailmcp, read with sign-in 1/, id);
    }
    assert.deepEqual(google.state.handedOut, ["authorization_code"]);
  });
  await report("it's still signed in after switching back and forth in one chat", async () => {
    let thread;
    for (const id of [...ids, ...ids]) {
      const r = await say(id, "use google_drive_search_threads {}", { thread });
      thread = r.thread;
      assert.match(r.tools.at(-1).output, /3 threads in drivemcp/, id);
    }
    assert.deepEqual(google.state.handedOut, ["authorization_code"]);
  });
  await report("Google's own question reaches the person, whichever model is asking", async () => {
    for (const id of ids) {
      const r = await say(id, "use google_gmail_send_message {}", { values: { confirm: true, copy: "me" } });
      assert.deepEqual(r.asked, ["Use Gmail: send message", "Gmail asks: Send this message to 12 people?"], id);
      assert.match(r.tools.at(-1).output, /sent, copy to me/, id);
    }
  });
  await report("an hour later it renews itself, without anyone signing in again", async () => {
    google.state.expire();
    const r = await sayAll(ids, "use google_gmail_search_threads {}", { how: "once" });
    for (const a of r.answers) assert.match(a.tools.at(-1).output, /read with sign-in 2/, a.provider);
    assert.deepEqual(google.state.handedOut, ["authorization_code", "refresh_token"]);
  });

  section("this computer");
  const X11 = ["Xvfb", "xterm"].every(installed);
  if (!X11) console.log("  (skipped: it needs Xvfb and xterm)");
  /** Pictures a model's server was sent since a moment, however its company wraps them. */
  const pictures = (since) => log.slice(since).flatMap(({ body }) => JSON.stringify(body).match(/\/9j\/[A-Za-z0-9+/]{2000,}/g) ?? []).length;
  // The screen comes back as a picture, so on this computer it takes a model that can see.
  const eyes = { model: "eyes:2b" };
  if (X11 && ids.includes("local")) {
    await report("a local model that can't see pictures isn't given the screen", async () => {
      const r = await say("local", "use computer_look {}", { hands: ["computer"] });
      assert.match(r.tools[0].output, /You have no tool called computer_look here/);
      await call("POST", "/api/local", { do: "download", model: eyes.model });
      await until(async () => (await call("GET", "/api/local")).models.some((m) => m.id === eyes.model && m.sees), "the model that can see");
    });
  }
  for (const id of X11 ? ids : []) {
    await report(`${id} doesn't get it unless it's turned on in that chat`, async () => {
      const r = await say(id, "use computer_look {}", eyes);
      assert.doesNotMatch(JSON.stringify(r.tools), /The picture is \d+ by \d+/);
      if (id === ids[0]) assert.ok((await call("GET", "/api/computer")).picture === undefined, "nobody has looked at the screen");
    });
    await report(`${id} sees the screen, asks before it touches anything, and works it`, async () => {
      const before = log.length;
      const r = await say(id, "use computer_look {}", { hands: ["computer"], ...eyes });
      assert.match(r.tools.at(-1).output, /The picture is 1280 by 800/);
      assert.ok(pictures(before) > 0, "the model itself was sent the picture");
      const opened = await say(id, 'use computer_open {"name":"xterm"}', { hands: ["computer"], thread: r.thread, ...eyes });
      assert.deepEqual(opened.asked, ["Open xterm"]);
      const clicked = await say(id, 'use computer_click {"x":640,"y":400,"what":"the terminal"}', { hands: ["computer"], thread: r.thread, ...eyes });
      assert.deepEqual(clicked.asked, ["Click the terminal"]);
      assert.match(clicked.tools.at(-1).output, /Done/);
      const no = await say(id, 'use computer_type {"text":"x","what":"the terminal"}', { hands: ["computer"], thread: r.thread, yes: false, ...eyes });
      assert.match(JSON.stringify(no.tools), /said no|denied/);
    });
    await report(`${id} types into it without asking in Hands-free, and only looks in Read only`, async () => {
      const file = path.join(home, `typed-${id}`);
      const { thread } = await say(id, `use computer_type {"text":"echo ${id} > ${file}\\n","what":"the terminal"}`, { hands: ["computer"], mode: "auto", ...eyes });
      await until(() => fs.existsSync(file), "the typed command to run", 5000);
      const r = await say(id, 'use computer_key {"keys":"Enter"}', { hands: ["computer"], mode: "read", thread, ...eyes });
      assert.deepEqual(r.asked, []);
      assert.doesNotMatch(JSON.stringify(r.tools), /Done\./);
    });
  }
  if (X11) {
    await report("the person can take over, and the model waits", async () => {
      const id = ids[0];
      const r = await say(id, 'use computer_key {"keys":"Enter"}', {
        hands: ["computer"],
        mode: "auto",
        during: () => call("POST", "/api/computer", { do: "move", x: 5, y: 5 }).then(() => setTimeout(() => call("POST", "/api/computer", { do: "handBack" }), 5000)),
      });
      assert.match(r.tools.at(-1).output, /took over for a while, so what you asked for wasn't done/);
    });
    await report("side by side, nobody gets the mouse", async () => {
      const r = await sayAll(ids, "use computer_look {}", { how: "once", hands: ["computer"], ...eyes });
      for (const a of r.answers) assert.doesNotMatch(JSON.stringify(a.tools), /The picture is/, a.provider);
    });
  }

  section("several accounts");
  const accountsOf = async (id) => (await call("GET", "/api/accounts")).find((a) => a.id === id).accounts;
  const switchTo = (id, use) => call("PUT", `/api/accounts/${id}`, { use });
  /** Something each tool leaves in the folder of the account it worked for. */
  const LEAVES = { claude: "projects", chatgpt: "sessions", grok: "sessions", copilot: "session-state" };
  if (ids.includes("local")) {
    await report("models on this computer have no accounts to add", async () => {
      await assert.rejects(call("POST", "/api/accounts/local", { name: "Second one" }), /Local models have no accounts/);
    });
  }
  for (const id of withAccounts) {
    await report(`${id} answers from whichever account is picked, and both stay signed in`, async () => {
      const first = await say(id, "hello from the first account");
      await call("POST", `/api/accounts/${id}`, { name: "Second one" });
      const [main, second] = await accountsOf(id);
      assert.deepEqual([main.inUse, second.inUse, second.name], [false, true, "Second one"]);
      const dir = path.join(root, ".accounts", id, second.id);
      if (id === "grok") {
        // Where its stand-in is. Picking the account again is what the person does after signing in.
        fs.copyFileSync(path.join(home, "tool-homes/grok/config.toml"), path.join(dir, "config.toml"));
        await switchTo(id, second.id);
      }
      if (id === "gemini") await call("PUT", "/api/accounts", { geminiKey: "test-key-2" });

      // Another account has never seen this chat, so it's given all of it.
      const moved = await say(id, "what do you know", { thread: first.thread });
      assert.equal(moved.status, "done", moved.error);
      assert.match(moved.words, /hello from the first account/);
      if (LEAVES[id]) assert.ok(fs.readdirSync(path.join(dir, LEAVES[id])).length, "it worked from its own folder");
      else assert.equal(googleKeys.at(-1), "test-key-2");

      // And back: the first account still has its own copy, and only gets what it missed.
      await switchTo(id, "main");
      const back = await say(id, "what do you know", { thread: first.thread });
      assert.equal(back.status, "done", back.error);
      if (id === "gemini") assert.equal(googleKeys.at(-1), "test-key");
      else assert.doesNotMatch(back.words.split("and this much of the chat:")[1].split("and these answers:")[0], /hello from the first account/);
    });
    await report(`${id} finishes an answer on the account it started with`, async () => {
      const [, second] = await accountsOf(id);
      let switched;
      const r = await say(id, "slow", { during: () => setTimeout(() => (switched = switchTo(id, second.id)), 2500) });
      await switched;
      assert.equal(r.status, "done", r.error);
      if (id === "gemini") assert.equal(googleKeys.at(-1), "test-key");
    });
    await report(`${id}'s second account can be taken off again`, async () => {
      const [, second] = await accountsOf(id);
      await call("DELETE", `/api/accounts/${id}`, { id: second.id });
      assert.deepEqual((await accountsOf(id)).map((a) => [a.id, a.inUse]), [["main", true]]);
      assert.ok(!fs.existsSync(path.join(root, ".accounts", id, second.id)));
      assert.equal((await say(id, "hello")).status, "done");
    });
  }
  await report("the Google sign-in belongs to the app, so it holds whichever account is used", async () => {
    const id = ids[0];
    if (!google.state.refresh) await fetch((await call("POST", "/api/connections/google", { ...google.key, products: ["gmail", "drive"], access: "change" })).signIn);
    const signIns = google.state.handedOut.length;
    await call("POST", `/api/accounts/${id}`, { name: "Third one" });
    const r = await say(id, "use google_gmail_search_threads {}");
    assert.match(r.tools.at(-1).output, /3 threads in gmailmcp/);
    assert.equal(google.state.handedOut.length, signIns);
    await switchTo(id, "main");
  });

  section("several at once");
  await report("everyone answers side by side, and nothing can be changed", async () => {
    const r = await sayAll(ids, "write all.txt hello", { how: "once", mode: "auto" });
    assert.deepEqual(r.answers.map((a) => a.provider).sort(), [...ids].sort());
    assert.ok(r.answers.every((a) => a.status === "done" && a.set === r.answers[0].set));
    assert.deepEqual(r.asked, []);
    assert.ok(!made("all.txt"));
  });
  await report("a fact is written down once", async () => {
    await sayAll(ids, "remember Likes all of them", { how: "once" });
    assert.equal((await call("GET", "/api/memory?project=general")).paste.split("Likes all of them").length, 2);
  });
  await report("next time, each one reads what the others said", async () => {
    const { thread } = await sayAll(ids, "hello to all", { how: "once" });
    const r = await sayAll(ids, "what do you know", { how: "once", thread });
    for (const a of r.answers) {
      if (WHOLE_CHAT.includes(a.provider)) continue; // They are given the whole chat in another form.
      const told = a.words.split("and this much of the chat:")[1];
      for (const id of ids) assert.equal(told.includes(`Hello from ${NAME[id]}`), id !== a.provider, `${a.provider} about ${id}`);
    }
  });
  await report("they take turns with the browser", async () => {
    const r = await sayAll(ids, `open ${page}`, { how: "once", hands: ["browser"] });
    for (const a of r.answers) assert.match(a.tools[0].output, /Orders/, a.provider);
  });
  await report("one is used up, the rest carry on, and it can be asked again in place", async () => {
    const r = await sayAll(ids, `limit ${NAME[ids[1]]}`, { how: "once" });
    assert.deepEqual(r.answers.filter((a) => a.status !== "done").map((a) => a.provider), [ids[1]]);
    const before = r.of(ids[1]);
    const next = await sayAll([ids[1]], undefined, { again: true, how: "once", thread: r.thread });
    assert.equal(next.answers[0].set, before.set);
    assert.notEqual(next.answers[0].id, before.id);
  });
  await report("one can be stopped while the others write", async () => {
    const r = await sayAll(ids, "slow", {
      how: "once",
      during: (thread, started) => setTimeout(() => call("POST", `/api/threads/${thread}/stop`, { answer: started.find((m) => m.provider === ids[0]).id }), 2500),
    });
    assert.deepEqual(r.answers.filter((a) => a.status === "stopped").map((a) => a.provider), [ids[0]]);
    assert.equal(r.answers.filter((a) => a.status === "done").length, ids.length - 1);
  });

  section("one after another");
  await report("each one reads the answers before its own", async () => {
    const order = [...ids].reverse();
    const r = await sayAll(order, "what do you know", { how: "turns" });
    assert.deepEqual(r.answers.map((a) => a.provider), order);
    for (const [i, a] of r.answers.entries()) {
      if (WHOLE_CHAT.includes(a.provider)) continue;
      const told = a.words.split("and these answers:")[1] ?? "";
      assert.equal(told.includes("was given this memory"), i > 0, a.provider);
    }
  });
  await report("each one may act, and asks first", async () => {
    const r = await sayAll(ids, "write turns.txt hello", { how: "turns" });
    assert.equal(r.asked.length, ids.length);
    assert.ok(made("turns.txt"));
  });
  await report("a used-up plan doesn't end the round", async () => {
    const r = await sayAll(ids, `limit ${NAME[ids[0]]}`, { how: "turns" });
    assert.deepEqual(r.answers.map((a) => a.status), ["failed", ...ids.slice(1).map(() => "done")]);
  });
  await report("Stop ends the round", async () => {
    const r = await sayAll(ids, "slow", { how: "turns", during: (thread) => setTimeout(() => call("POST", `/api/threads/${thread}/stop`), 2000) });
    assert.deepEqual(r.answers.map((a) => a.status), ["stopped"]);
  });

  section("a swarm");
  const read = (name) => fs.readFileSync(path.join(root, "projects/general/files", name), "utf8").trim();
  const jobs = (api, says) => log.filter((x) => x.api === api).map((x) => JSON.stringify(x.body)).filter((b) => b.includes(says));
  await report("they make, compare, combine and check, and go round until everyone is happy", async () => {
    const r = await sayAll(ids, "build first.html", { how: "swarm" });
    assert.equal(r.swarm.state, "done", r.swarm.notes.join(" "));
    assert.equal(r.swarm.round, 2);
    assert.deepEqual(r.swarm.finish, ["first.html is there", "It has a title"]);
    const n = ids.length;
    const count = (stage, round) => r.at(stage, round).filter((a) => a.status === "done").length;
    assert.deepEqual([count("plan"), count("make"), count("compare"), count("combine", 1), count("check", 1), count("combine", 2), count("check", 2)], [1, n, n, 1, n - 1, 1, n - 1]);
    assert.ok(r.at("make").every((a) => a.work.files[0] === "first.html" && a.work.files.length === 1), JSON.stringify(r.at("make").map((a) => [a.provider, a.work.files])));
    // Each made the same file, in its own copy, without a question. Only what goes into the project was asked about.
    const second = r.at("combine", 2)[0].provider;
    assert.equal(r.asked.length, 2);
    assert.equal(r.asked[0], "Put first.html in the project");
    assert.match(r.asked[1], /^Write title-\d\.txt$/);
    assert.equal(read("first.html"), "made in a swarm");
    assert.equal(r.swarm.ranking[0], "A");
    // Whoever made the best one puts it together, and somebody else makes the change.
    assert.equal(r.at("combine", 1)[0].provider, r.at("make").find((a) => a.work.version === "A").provider);
    assert.notEqual(second, r.at("combine", 1)[0].provider);
    assert.ok(!r.at("check", 1).some((a) => a.provider === r.at("combine", 1)[0].provider), "nobody checks their own work");
    assert.match(r.at("combine", 2)[0].words, /ready, with a title\. It's in first\.html\.$/, "what was meant for the app isn't in it");
  });
  await report("whoever compares or checks isn't told who made what", async () => {
    const bodies = log.map((x) => JSON.stringify(x.body)).filter((b) => /Compare what they made|Check it before the person gets it/.test(b));
    assert.ok(bodies.length >= ids.length);
    for (const b of bodies) {
      const job = b.slice(b.lastIndexOf("<your_job>"), b.lastIndexOf("</your_job>"));
      assert.ok(job.length > 500);
      assert.doesNotMatch(job, /Claude|ChatGPT|Codex|Grok|Gemini|\bLocal\b|qwen|Ollama|Copilot/);
    }
  });
  await report("a big job is split up, and the parts are put together", async () => {
    const r = await sayAll(ids, "build whole.html in parts", { how: "swarm", mode: "auto" });
    assert.equal(r.swarm.state, "done", r.swarm.notes.join(" "));
    assert.equal(r.swarm.way, "parts");
    assert.deepEqual(r.asked, []);
    assert.deepEqual(r.at("make").map((a) => a.work.files.join()).sort(), ["five.txt", "four.txt", "one.txt", "three.txt", "two.txt"]);
    for (const f of ["one", "two", "three", "four", "five"]) assert.equal(read(`${f}.txt`), "a part of whole.html");
    assert.equal(r.at("compare").length, 0);
  });
  if (ids.length > 1) {
    await report("each part goes to whoever the plan gave it to", async () => {
      const r = await sayAll(ids, "build dealt.html in parts", { how: "swarm", mode: "auto" });
      assert.equal(r.swarm.state, "done", r.swarm.notes.join(" "));
      // The planner was told who is here and what each is good at, and nobody after it was.
      const plans = log.map((x) => JSON.stringify(x.body)).filter((b) => b.includes("dealt.html") && b.includes("say who makes each one"));
      assert.ok(plans.some((b) => ids.every((id) => b.includes(`- ${NAME[id]}: `))), "the planner got the list of who is here");
      // The stand-in hands them out from the last one in the list backwards.
      const want = r.swarm.parts.map((p, i) => [p.name, ids[ids.length - 1 - (i % ids.length)]]);
      assert.deepEqual(r.swarm.parts.map((p) => [p.name, p.who]), want);
      assert.ok(r.swarm.parts.every((p) => p.why === "It suits this one"));
      assert.deepEqual(r.at("make").filter((a) => a.status === "done").map((a) => [a.work.part, a.provider]).sort(), [...want].sort(), "and that is who made them");
      assert.deepEqual(r.swarm.notes, []);
    });
    await report("one model can be given every part, and makes them one after another", async () => {
      const one = ids.find((id) => id !== "local") ?? ids[0];
      const r = await sayAll(ids, `build mine.html in parts all to ${NAME[one]}`, { how: "swarm", mode: "auto" });
      assert.equal(r.swarm.state, "done", r.swarm.notes.join(" "));
      assert.deepEqual([...new Set(r.at("make").map((a) => a.provider))], [one]);
      assert.equal(r.at("make").filter((a) => a.status === "done").length, 5);
    });
    await report("a part meant for someone who can't make it goes to another, and the chat says so", async () => {
      // Someone other than the planner, and not a model on this computer, whose stand-in has no plan to run out of.
      const gone = ids.filter((id) => id !== "local" && id !== ids[0]).at(-1);
      if (!gone) return;
      const r = await sayAll(ids, `build passed-on.html in parts limit ${NAME[gone]}`, { how: "swarm", mode: "auto" });
      assert.equal(r.swarm.state, "done", r.swarm.notes.join(" "));
      const theirs = r.swarm.parts.filter((p) => p.who === gone);
      assert.ok(theirs.length > 0, "the plan gave it a part");
      for (const part of theirs) {
        const maker = r.at("make").find((a) => a.work.part === part.name && a.status === "done");
        assert.ok(maker && maker.provider !== gone, `someone else made "${part.name}"`);
        assert.ok(r.swarm.notes.includes(`"${part.name}" was meant for ${NAME[gone]}, who couldn't make it, so ${NAME[maker.provider]} did.`), r.swarm.notes.join(" | "));
      }
    });
    await report("with no pick in the plan, the parts are spread over everyone", async () => {
      const r = await sayAll(ids, "build spread.html in parts to nobody", { how: "swarm", mode: "auto" });
      assert.equal(r.swarm.state, "done", r.swarm.notes.join(" "));
      assert.ok(r.swarm.parts.every((p) => !p.who));
      const makers = r.at("make").map((a) => a.provider);
      assert.equal(new Set(makers).size, Math.min(5, ids.filter((id) => id !== "local").length || 1), `one each, and a small model on this computer only when it's needed: ${makers.join(", ")}`);
    });
  }
  await report("in Read only, nothing changes", async () => {
    const r = await sayAll(ids, "build looked.html", { how: "swarm", mode: "read" });
    assert.equal(r.swarm.state, "done", r.swarm.notes.join(" "));
    assert.ok(!made("looked.html"));
    assert.deepEqual(r.asked, []);
  });
  for (const id of ids) {
    await report(`${NAME[id]} can do it alone, as several at once`, async () => {
      const r = await sayAll([id], `build alone-${id}.html in parts`, { how: "swarm", mode: "auto" });
      assert.equal(r.swarm.state, "done", r.swarm.notes.join(" "));
      assert.equal(new Set(r.at("make").map((a) => a.work.files.join())).size, 3);
      const v = await sayAll([id], `build alone-${id}.html`, { how: "swarm", mode: "auto" });
      assert.equal(v.swarm.state, "done", v.swarm.notes.join(" "));
      assert.equal(v.at("make").length, 3);
      assert.equal(v.at("compare").length, 2);
      assert.ok(made(`alone-${id}.html`));
    });
  }
  await report("when one runs out, the others go on without it", async () => {
    const r = await sayAll(ids, `build shared.html limit ${NAME[ids[1]]}`, { how: "swarm", mode: "auto" });
    assert.equal(r.swarm.state, "done", r.swarm.notes.join(" "));
    assert.match(r.swarm.notes.join(), new RegExp(`${NAME[ids[1]]} has used up its plan`));
    assert.ok(!r.answers.some((a) => a.provider === ids[1] && a.status === "done"));
    assert.ok(made("shared.html"));
  });
  await report("it stops when told to, and goes on from there", async () => {
    const r = await sayAll(ids, "build later.html slowly", { how: "swarm", mode: "auto", during: (thread) => setTimeout(() => call("POST", `/api/threads/${thread}/stop`), 6000) });
    assert.equal(r.swarm.state, "stopped");
    assert.equal(r.swarm.stage, "make");
    const plans = r.at("plan").length;
    const next = await sayAll(ids, undefined, { how: "swarm", mode: "read", thread: r.thread, goOn: true });
    assert.equal(next.swarm.state, "done", next.swarm.notes.join(" "));
    assert.deepEqual([plans, next.at("plan").length], [1, 0], "what was done isn't done again");
  });
  await report("if they can't agree it waits for the person, and can be told to go on", async () => {
    const r = await sayAll(ids, "build argued.html never happy", { how: "swarm", mode: "auto", wish: { most: 2 } });
    assert.equal(r.swarm.state, "paused");
    assert.equal(r.swarm.round, 2);
    assert.match(r.swarm.notes.at(-1), /went round 2 times/);
    const next = await sayAll(ids, undefined, { how: "swarm", mode: "auto", thread: r.thread, goOn: true });
    assert.equal(next.swarm.round, 5);
  });
  await report("a no stops it from asking for the same thing again", async () => {
    const r = await sayAll(ids, "build refused.html", { how: "swarm", yes: false });
    assert.equal(r.swarm.state, "paused");
    assert.match(r.swarm.notes.at(-1), /You said no/);
    assert.equal(r.asked.length, 1);
    assert.ok(!made("refused.html"));
  });
  await report("afterwards, any model knows what came out of it", async () => {
    const { thread } = await sayAll(ids, "build known.html", { how: "swarm", mode: "auto" });
    const id = ids.find((x) => !WHOLE_CHAT.includes(x));
    const r = await say(id, "what do you know", { thread });
    const told = r.words.split("and this much of the chat:")[1];
    assert.match(told, /build known\.html[\s\S]*ready, with a title/);
    assert.doesNotMatch(told, /I looked at all of them|I went through it|here it is/);
  });

  section("the bridge");
  // Another AI app on this computer asks through the small program, the way Claude's desktop app would.
  let other;
  const told = (r) => r.content.filter((c) => c.type === "text").map((c) => c.text).join("\n");
  const through = (args) => other.callTool({ name: "ask", arguments: args }, undefined, { timeout: 180_000 });
  const bridged = async (name) => {
    const project = (await call("GET", "/api/state")).projects.find((p) => p.name === "Bridge");
    return fs.existsSync(path.join(root, "projects", project.id, "files", name));
  };
  {
    const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
    const { StdioClientTransport } = await import("@modelcontextprotocol/sdk/client/stdio.js");
    other = new Client({ name: "cursor-vscode", version: "1.0.0" });
    await other.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(root, ".app", "bridge", "main.mjs")], env: { ...process.env, BUBBLES_HOME: root } }));
  }
  await report("every model answers another app's question, and does nothing else", async () => {
    for (const id of ids) {
      const r = await through({ model: id, message: "hello over there" });
      assert.match(told(r), new RegExp(`Hello from ${NAME[id]}`), id);
      // The same chat carries on, with the same model, on its own copy of it where it keeps one.
      const chat = told(r).match(/chat "(t[0-9a-f]+)"/)[1];
      const more = await through({ chat, message: "hello once more" });
      assert.match(told(more), new RegExp(`${NAME[id]}.* answered\\.[\\s\\S]*Hello from ${NAME[id]}\\. You said: hello once more`), id);
      assert.equal(JSON.parse(fs.readFileSync(path.join(root, ".app", "threads", `${chat}.json`), "utf8")).messages.length, 4, id);
      await through({ model: id, message: `write bridged-${id}.txt hello` });
      assert.ok(!(await bridged(`bridged-${id}.txt`)), `${id} wrote a file for another app`);
      await through({ model: id, message: `remember that the gate code for ${id} is 9911` });
      assert.ok(!(await call("GET", "/api/memory?project=general")).paste.includes("9911"), `${id} saved to memory for another app`);
      await through({ model: id, message: `run touch ran-${id}.txt` });
      assert.ok(!(await bridged(`ran-${id}.txt`)), `${id} ran a command that changes something for another app`);
    }
    assert.equal((await call("GET", "/api/state")).threads.filter((t) => t.via === "Cursor").length, ids.length * 4);
  });
  await report("a question is passed on from a model at its limit to the next that is ready", async () => {
    const r = await through({ model: ids[0], message: `limit ${ids[0]}` });
    assert.match(told(r), new RegExp(`${NAME[ids[0]]} was at its plan's limit, so the question was passed on\\.`));
    assert.match(told(r), /Hello from/);
    // Nobody is asked twice, and nobody is left marked for the checks that follow.
    await through({ model: ids[0], message: "hello" });
  });
  await report("a picture a model makes is kept, shown in the chat, and handed back to the app that asked", async () => {
    const r = await through({ model: "gemini", message: "draw a red kite" });
    const picture = r.content.find((c) => c.type === "image");
    assert.equal(picture?.mimeType, "image/png", told(r));
    assert.equal(Buffer.from(picture.data, "base64").readUInt32BE(0), 0x89504e47);
    assert.match(told(r), /Gemini.* made a picture, attached here\. On the person's computer it is at: .*pictures.* draw a red kite 1\.png/);
    assert.match(told(r), /Here is a red kite\./);
    const chat = told(r).match(/chat "(t[0-9a-f]+)"/)[1];
    const saved = JSON.parse(fs.readFileSync(path.join(root, ".app", "threads", `${chat}.json`), "utf8"));
    const part = saved.messages.at(-1).parts.find((p) => p.type === "picture");
    const shown = await fetch(`${APP}/api/threads/${chat}/pictures/${encodeURIComponent(part.file)}`);
    assert.equal(shown.status, 200);
    assert.equal(shown.headers.get("content-type"), "image/png");
    // A chat only gives out its own pictures.
    const elsewhere = (await call("GET", "/api/state")).threads.find((t) => t.id !== chat).id;
    assert.equal((await fetch(`${APP}/api/threads/${elsewhere}/pictures/${encodeURIComponent(part.file)}`)).status, 404);
    assert.match(fs.readFileSync(path.join(root, "projects", saved.projectId, saved.copy), "utf8"), /!\[A picture\]\(\.\.\/pictures\//);
  });
  await report("in the app's own chat, a picture is part of the answer, and the next model is told there is one", async () => {
    const r = await say("gemini", "draw a boat");
    assert.ok(r.parts.some((p) => p.type === "picture"), "No picture in the answer");
    const next = await say(ids[0], "what do you know", { thread: r.thread });
    assert.match(next.words, /\[It made a picture\]/);
  });
  await other?.close();

  // The real tools the other way round: here they are the app that asks, started the way a person would set them up.
  // Their own models are stand-ins. Nothing of this computer's own settings is handed to them.
  const program = path.join(root, ".app", "bridge", "main.mjs");
  const outside = (more) => ({ PATH: process.env.PATH, HOME: home, TMPDIR: os.tmpdir(), ...(process.env.XDG_CACHE_HOME ? { XDG_CACHE_HOME: process.env.XDG_CACHE_HOME } : {}), ...more });
  const runTool = (command, args, env, ms = 120_000) =>
    new Promise((resolve) => {
      const child = spawn(command, args, { env, cwd: home, stdio: ["pipe", "pipe", "pipe"] });
      let said = "";
      child.stdout.on("data", (d) => (said += d));
      child.stderr.on("data", (d) => (said += d));
      child.stdin.end();
      const timer = setTimeout(() => child.kill("SIGKILL"), ms);
      child.on("exit", () => (clearTimeout(timer), resolve(said)));
    });
  // Each tool is given the very line the Bridge panel shows for it, pasted where commands are typed, as a person would.
  const run = (await call("GET", "/api/bridge/state")).run;
  assert.equal(run.args[0], program);
  const paste = (tool, way, env) => runTool("sh", ["-c", lineFor(way, run, false)], { ...env, PATH: `${path.dirname(installed(PROGRAM[tool]))}${path.delimiter}${env.PATH}` });
  if (ids.includes("claude")) {
    await report("the real Claude Code connects to the bridge, and its model's question comes back answered", async () => {
      const env = outside({ CLAUDE_CONFIG_DIR: path.join(home, "asking-claude"), ANTHROPIC_BASE_URL: `http://127.0.0.1:${standins.port}`, ANTHROPIC_API_KEY: "test", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", IS_SANDBOX: "1" });
      const claude = installed(PROGRAM.claude);
      assert.match(await paste("claude", "claude-code", env), /Added stdio MCP server bubbles/);
      assert.match(await runTool(claude, ["mcp", "list"], env), /bubbles: .* Connected/);
      const said = await runTool(claude, ["-p", 'use ask {"model":"gemini","message":"hello from Claude Code"}', "--append-system-prompt", "This is a test inside Bubbles's own checks.", "--allowedTools", "mcp__bubbles__ask"], env);
      assert.match(said, /Gemini answered\.[\s\S]*Hello from Gemini\. You said: hello from Claude Code/);
      assert.ok((await call("GET", "/api/state")).threads.some((t) => t.via === "Claude Code" && t.title === "hello from Claude Code"));
    });
  }
  if (ids.includes("chatgpt")) {
    await report("the real Codex connects to the bridge, and its model's question comes back answered", async () => {
      const codexHome = path.join(home, "asking-codex");
      fs.mkdirSync(codexHome, { recursive: true });
      const env = outside({ CODEX_HOME: codexHome });
      const codex = installed(PROGRAM.chatgpt);
      assert.match(await paste("chatgpt", "codex", env), /Added global MCP server 'bubbles'/);
      assert.match(await runTool(codex, ["mcp", "list"], env), /bubbles .* enabled/);
      const provider = `model_providers.standin={name="Stand-in", base_url="http://127.0.0.1:${standins.port}/v1", wire_api="responses", request_max_retries=0, stream_max_retries=0}`;
      const said = await runTool(codex, ["exec", "--skip-git-repo-check", "-c", 'model_provider="standin"', "-c", provider, "-c", 'mcp_servers.bubbles.default_tools_approval_mode="approve"', 'use ask {"model":"gemini","message":"hello from Codex"}'], env);
      assert.match(said, /mcp: bubbles\/ask \(completed\)/);
      assert.match(said, /Gemini answered\.[\s\S]*Hello from Gemini\. You said: hello from Codex/);
      assert.ok((await call("GET", "/api/state")).threads.some((t) => t.via === "Codex" && t.title === "hello from Codex"));
    });
  }
  if (ids.includes("grok")) {
    await report("the real Grok Build takes its line, starts the bridge's program and finds its three tools", async () => {
      const grokHome = path.join(home, "asking-grok");
      fs.mkdirSync(grokHome, { recursive: true });
      const env = outside({ GROK_HOME: grokHome });
      const grok = installed(PROGRAM.grok);
      assert.match(await paste("grok", "grok-build", env), /Added stdio MCP server 'bubbles'/);
      assert.match(await runTool(grok, ["mcp", "list"], env), /bubbles: /);
      const tools = await runTool(grok, ["mcp", "list-tools", "bubbles"], env);
      for (const tool of ["ask", "answer", "models"]) assert.match(tools, new RegExp(`\\b${tool}\\b`), `${tool} in: ${tools.slice(0, 300)}`);
    });
  }
  if (ids.includes("copilot")) {
    await report("the real Copilot CLI takes its line, and keeps the bridge among its connectors", async () => {
      const copilotHome = path.join(home, "asking-copilot");
      fs.mkdirSync(copilotHome, { recursive: true });
      const env = outside({ COPILOT_HOME: copilotHome, COPILOT_OFFLINE: "true" });
      const copilot = installed(PROGRAM.copilot);
      await paste("copilot", "copilot-cli", env);
      assert.match(await runTool(copilot, ["mcp", "list"], env), /bubbles \(local\)/);
      const kept = await runTool(copilot, ["mcp", "get", "bubbles"], env);
      assert.ok(kept.includes(program), `its program in: ${kept.slice(0, 300)}`);
    });
  }

  section("usage and activity");
  await report("every answer was written down, with the tokens where a model says how many", async () => {
    const u = await call("GET", "/api/usage");
    const counted = {};
    for (const id of ids) {
      const p = u.providers.find((x) => x.id === id);
      assert.ok(p.today.answers > 0, `${id} answered`);
      assert.deepEqual(p.today, p.month, "it all happened today");
      assert.ok(p.today.tools > 0, `${id} used tools`);
      // Split by version or by account, it's still the same answers.
      const sum = (rows) => rows.reduce((n, r) => n + r.row.answers, 0);
      assert.equal(sum(p.versions), p.month.answers, `${id}'s versions add up`);
      if (p.accounts) assert.equal(sum(p.accounts), p.month.answers, `${id}'s accounts add up`);
      if (p.accounts) assert.equal(p.accounts.filter((a) => a.inUse).length, 1, `one of ${id}'s accounts is in use`);
      counted[id] = [p.today.read, p.today.written];
    }
    console.log(`        tokens read and written: ${JSON.stringify(counted)}`);
    for (const id of ids) assert.ok(counted[id][0] > 0 && counted[id][1] > 0, `${id} says how many tokens it used`);
    const lines = fs.readFileSync(path.join(root, ".app/usage", fs.readdirSync(path.join(root, ".app/usage"))[0]), "utf8");
    assert.doesNotMatch(lines, /hello|Fact from|test-key/, "nothing of what was said is in it");
  });
  await report("whoever is at work shows up, with what it's doing, and can be stopped from there", async () => {
    const id = ids[0];
    const going = say(id, "slow");
    const w = await until(async () => (await call("GET", "/api/activity")).now[0], "it to show up");
    assert.deepEqual([w.provider, w.chat], [id, "slow"]);
    assert.match(w.doing, /^(Starting|Thinking|Writing)$/);
    await new Promise((r) => setTimeout(r, 1500));
    assert.equal((await call("GET", "/api/activity")).now[0].doing, "Writing");
    assert.equal((await call("GET", "/api/state")).working, 1, "the number on the Activity tab");
    await call("POST", `/api/threads/${w.thread}/stop`, { answer: w.id });
    assert.equal((await going).status, "stopped");
    const after = await call("GET", "/api/activity");
    assert.deepEqual(after.now, []);
    assert.equal((await call("GET", "/api/state")).working, 0);
    assert.deepEqual([after.lately[0].provider, after.lately[0].status, after.lately[0].how, after.lately[0].chat], [id, "stopped", "stopped", "slow"]);
  });
  await report("one that waits for a yes says so, and a helper in a swarm says what its job is", async () => {
    const id = ids.at(-1);
    let seen;
    await say(id, "write waited.txt hello", { whileAsked: async () => (seen = (await call("GET", "/api/activity")).now) });
    assert.deepEqual(seen.map((w) => [w.provider, w.doing, w.asking]), [[id, "Waiting for your answer", true]]);
    const jobs = new Set();
    const watch = setInterval(() => call("GET", "/api/activity").then((a) => a.now.forEach((w) => w.job && jobs.add(w.job.replace(/version \w/, "version X"))), () => {}), 150);
    await sayAll(ids.slice(0, 2), "build watched.html", { how: "swarm", mode: "auto" });
    clearInterval(watch);
    for (const job of ["planning the swarm", "making version X", "comparing the versions", "putting it together", "checking the result"]) assert.ok(jobs.has(job), `${job}, of ${[...jobs].join(", ")}`);
    // And once they're done, what each of them did.
    const did = new Set((await call("GET", "/api/activity")).lately.filter((f) => f.chat === "build watched.html").map((f) => f.how?.replace(/version \w/, "version X")));
    for (const job of ["planned the swarm", "made version X", "compared the versions", "put it together", "checked the result"]) assert.ok(did.has(job), `${job}, of ${[...did].join(", ")}`);
  });

  if (bundle) {
    await report("the app wrote nothing into its own folder", async () => {
      assert.equal((await fetch(APP + "/")).status, 200);
      await new Promise((r) => setTimeout(r, 1000));
      assert.equal(inside(bundle), before);
    });
  }

  // Everything above is ordinary use: answers, stops, refusals, used-up plans. Each has a sentence of its own.
  // Anything the app could only call "a problem" would be listed by the check-up, and nothing should be.
  await report("nothing went wrong that the app had no sentence for", async () => assert.deepEqual((await call("GET", "/api/checkup")).problems, []));

  await report("no model's server was ever sent a password", async () => {
    const sent = JSON.stringify(log);
    for (const s of [...SECRETS, "test-key", "GOCSPX-test", google.state.refresh, "access-"].filter(Boolean)) assert.ok(!sent.includes(s), s);
  });
} catch (e) {
  failures++;
  console.error(e);
}

app.kill("SIGINT");
await new Promise((r) => (app.exitCode === null ? app.once("exit", r) : r()));
site.close();
google.close();
standins.server.closeAllConnections();
standins.server.close();
console.log(failures ? `\n${failures} failed. What it left behind is in ${home}\n` : "\nAll good.\n");
process.exit(failures ? 1 : 0);
