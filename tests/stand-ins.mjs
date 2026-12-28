// Stand-ins for the four companies' model servers and for Ollama, for testing
// without accounts and without downloading a model. The real Claude Code, Codex
// and Grok Build talk to these as if they were real, so everything between the
// screen and the model gets exercised.
//
// Each one follows orders written in the message:
//   remember <fact>      saves a memory
//   open <url>           opens a page in the shared browser
//   click <words>        clicks something on the page
//   write <file> <text>  writes a file with the tool's own file tool
//   run <command>        runs a command
//   peek <command>       runs a command as one that only looks
//   run as "words" <command>   runs it, calling it by those words (Copilot, Grok)
//   read <file>          reads a file with the tool's own file tool
//   use <tool> <json>    uses a tool from a connection
//   what do you know     repeats what it was given to read
//   limit [model]        answers as if that model's limit were used up
//   slow                 writes for a long time, to test Stop
//   draw [big] <what>    Gemini makes a picture of it. The others say they can't
//
// In a swarm they each do the job they're given, for messages like
//   build <file> [in parts [to nobody | all to <model>]] [slowly] [never happy] [limit <model>]
// Everyone makes the file. The judges like A best, then B, and so on. The first
// check asks for a title, and the next is happy once it hears there is one.
import http from "node:http";
import fs from "node:fs";
import zlib from "node:zlib";

export const log = [];
/** The Gemini keys that were used, in order. Kept apart from what the models are sent. */
export const googleKeys = [];
const LOG_DIR = process.env.STANDIN_LOG;
let count = 0;
function record(api, body) {
  log.push({ api, body });
  if (LOG_DIR) fs.writeFileSync(`${LOG_DIR}/${String(++count).padStart(3, "0")}-${api}.json`, JSON.stringify(body, null, 1));
}

const JOBS = [
  ["plan", /You plan it\./],
  ["part", /The job is split into parts/],
  ["version", /doing this whole job at the same time/],
  ["compare", /Compare what they made/],
  ["combine", /Now make one result out of them|Put the parts together/],
  ["fix", /it isn't done yet/],
  ["check", /Check it before the person gets it/],
];

/** Splits "remember X" and friends out of the newest message. */
function order(text) {
  if (text.includes("<your_job>")) {
    const job = text.match(/<your_job>\n([\s\S]*)\n<\/your_job>/)?.[1] ?? "";
    const last = text.match(/The person's message:\n([\s\S]*?)\n<\/message>/)?.[1] ?? "";
    return { do: "swarm", kind: JOBS.find(([, says]) => says.test(job))?.[0], job, last, rest: last };
  }
  const last = text.split("The person's new message:\n").at(-1).trim();
  const m = last.match(/^(remember|open|click|write|run|peek|read|use|limit|slow|draw|what do you know)\b\s*([\s\S]*)$/i);
  return m ? { do: m[1].toLowerCase(), rest: m[2].trim(), last } : { do: "talk", rest: last, last };
}

const NUMBER = { Claude: 1, ChatGPT: 2, Grok: 3, Gemini: 4, Local: 5, Copilot: 6 };
const asBlock = (name, value) => `\n\n\`\`\`${name}\n${JSON.stringify(value)}\n\`\`\``;

function work(name, { kind, job, last }, { done, files }) {
  const file = last.match(/build (\S+)/)?.[1] ?? "page.html";
  if (new RegExp(`limit ${name}`, "i").test(last)) return { limit: true };
  const canWrite = !/can't change files|set to Read only/.test(job);
  switch (kind) {
    case "plan": {
      // The planner is told who is here. It hands the parts out starting from the last one, which is the other way
      // round from how they'd fall by themselves, so a test can tell that its pick was followed. "to nobody" leaves
      // the picking out, and "all to <name>" gives one model every part.
      const here = [...job.matchAll(/^\s*- (Claude|ChatGPT|Grok|Gemini|Local|Copilot): /gm)].map((m) => m[1]);
      const all = last.match(/all to (\w+)/)?.[1];
      const pick = (i) => (here.length === 0 || /to nobody/.test(last) ? {} : { who: all ?? here[here.length - 1 - (i % here.length)], why: "It suits this one" });
      const parts = ["One", "Two", "Three", "Four", "Five"].map((n, i) => ({ name: n, task: `Make ${n.toLowerCase()}.txt`, ...pick(i) }));
      return { say: ["I had a look around.", asBlock("plan", { finish: [`${file} is there`, "It has a title"], way: /in parts/.test(last) ? "parts" : "versions", parts: /in parts/.test(last) ? parts : [] })] };
    }
    case "version":
      if (/slowly/.test(last)) return { say: Array.from({ length: 200 }, (_, i) => `word${i} `), slow: true };
      if (!done && canWrite) return files.write(file, "made in a swarm");
      return { say: [`Hi, I'm ${name} and here it is. `, `I made ${file}.`, `\n\n— ${name}`] };
    case "part": {
      const own = `${job.match(/Yours is "(\w+)"/)[1].toLowerCase()}.txt`;
      // What it writes says which job it's for. A part left by an earlier job is then really changed, where a tool
      // such as Copilot's leaves a file alone when it already says the same.
      if (!done && canWrite) return files.write(own, `a part of ${file}`);
      return { say: [`I made ${own}.`] };
    }
    case "compare": {
      const letters = [...job.matchAll(/<version letter="(\w)"/g)].map((m) => m[1]);
      return { say: ["I looked at all of them.", asBlock("scores", Object.fromEntries(letters.map((l) => [l, { score: 9 - (l.charCodeAt(0) - 65), good: `${l} is clear`, bad: `${l} has no title` }])))] };
    }
    case "combine": {
      const has = [...job.matchAll(/<(?:version|part) letter="(\w)"[\s\S]*?<\/(?:version|part)>/g)].filter((m) => /Files it made/.test(m[0])).map((m) => m[1]);
      const best = job.match(/Best first: (\w)/)?.[1];
      const wanted = best ? has.filter((l) => l === best) : has;
      // One call for each part, one after another.
      if (canWrite && done < wanted.length) return { shared: "take_files", args: { version: wanted[done] } };
      return { say: [`Your page is ready. It's in ${file}.`] };
    }
    case "fix":
      if (!done && canWrite) return files.write(`title-${NUMBER[name]}.txt`, "a title"); // No names in it: the others are meant not to know.
      return { say: [`Your page is ready, with a title. It's in ${file}.`, asBlock("left", ["Point 9: nobody asked for it"])] };
    case "check": {
      const happy = /with a title/.test(job.match(/<result>([\s\S]*)<\/result>/)?.[1] ?? "") && !/never happy/.test(last);
      return { say: ["I went through it.", asBlock("verdict", happy ? { met: [1, 2], changes: [] } : { met: [1], changes: [`${file} has no title. Give it one.`] })] };
    }
  }
  return { say: [`${name} got a job it doesn't know: ${job.slice(0, 200)}`] };
}

/** What to do next: a tool to call, or something to say. */
function think(name, o, { given, done, result, files }) {
  if (o.do === "swarm") return work(name, o, { done, files });
  if (o.do === "limit" && (!o.rest || o.rest.toLowerCase() === name.toLowerCase())) return { limit: true };
  if (o.do === "slow") return { say: Array.from({ length: 400 }, (_, i) => `word${i} `), slow: true };
  if (o.do === "draw") return name === "Gemini" ? { draw: o.rest.replace(/^big\s+/i, "") || "something", big: /^big\b/i.test(o.rest) } : { say: [`${name} can't make pictures here.`] };
  if (o.do === "what do you know") {
    const memory = given.match(/<memory>\n([\s\S]*?)\n<\/memory>/)?.[1] ?? "";
    const before = given.match(/<chat_so_far>\n([\s\S]*?)\n<\/chat_so_far>/)?.[1] ?? "";
    const answers = given.match(/<answers_so_far>\n([\s\S]*?)\n<\/answers_so_far>/)?.[1] ?? "";
    return { say: [`${name} was given this memory:\n\n${memory.trim() || "none"}\n\nand this much of the chat:\n\n${before.trim() || "none"}\n\nand these answers:\n\n${answers.trim() || "none"}`] };
  }
  if (!done) {
    if (o.do === "remember") return { shared: "memory_save", args: { text: o.rest, topic: "Preferences", everywhere: true } };
    if (o.do === "open") return { shared: "browser_navigate", args: { url: o.rest } };
    if (o.do === "click") return { shared: "browser_snapshot", args: {} };
    if (o.do === "write") {
      const [file, ...words] = o.rest.split(" ");
      return files.write(file, words.join(" "));
    }
    if (o.do === "run") return files.run(o.rest);
    if (o.do === "peek") return files.peek?.(o.rest) ?? files.run(o.rest);
    if (o.do === "read") return files.read(o.rest);
  }
  // One tool after another: use this {...} then use that {...}
  const step = o.do === "use" && o.rest.split(" then use ")[done];
  if (step) return { shared: step.split(" ")[0], args: JSON.parse(step.slice(step.indexOf(" ") + 1) || "{}") };
  // Clicking takes two steps: read the page, then click what was found on it.
  const spot = o.do === "click" && String(result).match(new RegExp(`"${o.rest}"[^\\n]*\\[ref=(\\w+)\\]`))?.[1];
  if (spot && !/page\.(getBy|locator)/.test(String(result))) return { shared: "browser_click", args: { element: o.rest, target: spot } };
  if (done) return { say: [`${name} finished. `, `The tool said: ${String(result).slice(0, 400)}`] };
  return { say: [`Hello from ${name}. `, "You said: ", o.last.slice(0, 200)] };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function sse(res) {
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
  return (event, data) => !res.destroyed && res.write(`${event ? `event: ${event}\n` : ""}data: ${typeof data === "string" ? data : JSON.stringify(data)}\n\n`);
}
const flat = (c) => (typeof c === "string" ? c : (c ?? []).map((x) => x.text ?? x.output ?? (typeof x.content === "string" ? x.content : x.content ? flat(x.content) : "")).join("\n"));

// ── Anthropic: Messages ─────────────────────────────────────────────────────
async function anthropic(req, res, body) {
  record("anthropic", body);
  const system = flat(body.system);
  const users = body.messages.filter((m) => m.role === "user");
  const lastUser = users.at(-1);
  const results = Array.isArray(lastUser?.content) ? lastUser.content.filter((c) => c.type === "tool_result") : [];
  const spoken = users
    .map((m) => (typeof m.content === "string" ? [m.content] : m.content.filter((c) => c.type === "text").map((c) => c.text)).filter((t) => !t.startsWith("<system-reminder>")).join("\n"))
    .filter(Boolean);
  const text = spoken.at(-1) ?? "";
  // Claude Code makes small side requests of its own. Keep those out of it.
  const isMain = system.includes("inside Bubbles");
  const o = isMain ? order(text) : { do: "talk", last: "", rest: "" };
  const plan = isMain
    ? think("Claude", o, {
        given: system + "\n" + text,
        // Since the person last said something.
        done: results.length && users.slice(users.findLastIndex((m) => typeof m.content === "string" || m.content.some((c) => c.type === "text" && !c.text.startsWith("<system-reminder>"))) + 1).flatMap((m) => m.content).filter((c) => c.type === "tool_result").length,
        result: flat(results.map((r) => ({ content: r.content }))),
        files: {
          write: (f, t) => ({ tool: "Write", args: { file_path: `${cwdOf(system, text)}/${f}`, content: t } }),
          run: (c) => ({ tool: "Bash", args: { command: c, description: "Run it" } }),
          read: (f) => ({ tool: "Read", args: { file_path: f } }),
        },
      })
    : { say: ["ok"] };

  if (plan.limit) {
    res.writeHead(429, {
      "content-type": "application/json",
      "anthropic-ratelimit-unified-status": "rejected",
      "anthropic-ratelimit-unified-reset": String(Math.floor(Date.now() / 1000) + 7200),
      "anthropic-ratelimit-unified-representative-claim": "five_hour",
      "x-should-retry": "false",
    });
    return res.end(JSON.stringify({ type: "error", error: { type: "rate_limit_error", message: "You've hit your usage limit" } }));
  }
  if (!body.stream) {
    res.writeHead(200, { "content-type": "application/json" });
    return res.end(JSON.stringify({ id: "msg_1", type: "message", role: "assistant", model: body.model, content: [{ type: "text", text: "ok" }], stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } }));
  }
  const send = sse(res);
  send("message_start", { type: "message_start", message: { id: `msg_${Date.now()}`, type: "message", role: "assistant", model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } });
  if (plan.say) {
    send("content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
    for (const piece of plan.say) {
      if (res.destroyed) return;
      send("content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: piece } });
      await wait(plan.slow ? 50 : 15);
    }
  } else {
    const name = plan.tool ?? `mcp__bubbles__${plan.shared}`;
    send("content_block_start", { type: "content_block_start", index: 0, content_block: { type: "tool_use", id: `toolu_${Date.now()}`, name, input: {} } });
    send("content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: JSON.stringify(plan.args) } });
  }
  send("content_block_stop", { type: "content_block_stop", index: 0 });
  send("message_delta", { type: "message_delta", delta: { stop_reason: plan.say ? "end_turn" : "tool_use", stop_sequence: null }, usage: { output_tokens: 20 } });
  send("message_stop", { type: "message_stop" });
  res.end();
}

// ── OpenAI: Responses (Codex) ───────────────────────────────────────────────
async function responses(req, res, body) {
  record("responses", body);
  const input = Array.isArray(body.input) ? body.input : [];
  const given = [body.instructions ?? "", ...input.filter((i) => i.type === "message").map((i) => flat(i.content))].join("\n");
  const at = input.findLastIndex((i) => i.type === "message" && i.role === "user" && !/^<|^# AGENTS/.test(flat(i.content).trim() === "" ? "<" : isOrder(flat(i.content)) ? "x" : flat(i.content)));
  const text = at === -1 ? "" : flat(input[at].content);
  const after = input.slice(at + 1).filter((i) => /_output$/.test(i.type));
  const result = after.map((i) => (typeof i.output === "string" ? i.output : flat(i.output))).join("\n");
  const plan = think("ChatGPT", order(text), {
    given,
    done: after.length,
    result,
    files: {
      write: (f, t) => ({ patch: `*** Begin Patch\n*** Add File: ${f}\n+${t}\n*** End Patch\n` }),
      run: (c) => ({ exec: c }),
      peek: (c) => ({ exec: c, looksOnly: true }),
      read: (f) => ({ exec: `cat ${f}`, looksOnly: true }),
    },
  });
  if (plan.limit) {
    res.writeHead(429, { "content-type": "application/json" });
    return res.end(JSON.stringify({ error: { type: "usage_limit_reached", message: "The usage limit has been reached", plan_type: "free", resets_at: Math.floor(Date.now() / 1000) + 7200 } }));
  }
  const send = sse(res);
  const id = `resp_${Date.now()}`;
  send("response.created", { type: "response.created", response: { id } });
  if (plan.say) {
    const item = { type: "message", role: "assistant", id: `msg_${Date.now()}`, content: [{ type: "output_text", text: plan.say.join("") }] };
    send("response.output_item.added", { type: "response.output_item.added", output_index: 0, item: { ...item, content: [] } });
    for (const piece of plan.say) {
      if (res.destroyed) return;
      send("response.output_text.delta", { type: "response.output_text.delta", item_id: item.id, output_index: 0, content_index: 0, delta: piece });
      await wait(plan.slow ? 50 : 15);
    }
    send("response.output_item.done", { type: "response.output_item.done", output_index: 0, item });
  } else {
    send("response.output_item.done", { type: "response.output_item.done", output_index: 0, item: codexCall(body, plan) });
  }
  send("response.completed", { type: "response.completed", response: { id, usage: { input_tokens: 10, input_tokens_details: { cached_tokens: 0 }, output_tokens: 5, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 15 } } });
  res.end();
}
const isOrder = (t) => /The person's new message:|<your_job>|^(remember|open|click|write|run|peek|read|use|limit|slow|draw|what do you know|hello|hi)\b/i.test(t.trim());

/**
 * A real PNG, made here: a small one with a few flat colours, or a big one full of
 * noise, which no amount of packing makes small.
 */
export function png(big = false) {
  const side = big ? 1100 : 96;
  const lines = Buffer.alloc((side * 3 + 1) * side);
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const at = y * (side * 3 + 1) + 1 + x * 3;
      const noise = (c) => {
        const h = Math.imul((x * 374761393 + y * 668265263 + c * 2246822519) | 0, 1274126177);
        return ((h ^ (h >>> 15)) >>> 8) & 255;
      };
      lines[at] = big ? noise(1) : x < side / 2 ? 220 : 30;
      lines[at + 1] = big ? noise(2) : y < side / 2 ? 60 : 160;
      lines[at + 2] = big ? noise(3) : 90;
    }
  }
  const part = (name, body) => {
    const out = Buffer.alloc(12 + body.length);
    out.writeUInt32BE(body.length, 0);
    out.write(name, 4, "latin1");
    body.copy(out, 8);
    out.writeUInt32BE(zlib.crc32(out.subarray(4, 8 + body.length)), 8 + body.length);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(side, 0);
  head.writeUInt32BE(side, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), part("IHDR", head), part("IDAT", zlib.deflateSync(lines)), part("IEND", Buffer.alloc(0))]);
}

/** Codex has its models write a little script that calls the tools. */
function codexCall(body, plan) {
  const call_id = `call_${Date.now()}`;
  const groups = (body.input ?? []).filter((i) => i.type === "additional_tools").flatMap((i) => i.tools);
  const group = groups.find((g) => g.tools?.some((t) => t.name === "exec"));
  if (!group) throw new Error("Codex changed how it offers its tools");
  // A command that needs to change something asks to leave the sandbox first.
  const ask = { sandbox_permissions: "require_escalated", justification: "This needs to change something." };
  const input = plan.shared
    ? `const r = await tools.mcp__bubbles__${plan.shared}(${JSON.stringify(plan.args)}); for (const c of r.content) c.type === "image" ? image(c) : text(c.text ?? "");`
    : plan.patch
      ? `text(await tools.apply_patch(${JSON.stringify(plan.patch)}));`
      : `const r = await tools.exec_command(${JSON.stringify({ cmd: plan.exec, ...(plan.looksOnly ? {} : ask) })}); text(r.output);`;
  return { type: "custom_tool_call", call_id, name: "exec", namespace: group.name, input };
}

// ── Chat Completions: xAI (Grok Build) and GitHub (Copilot CLI) ─────────────
async function completions(req, res, body) {
  record("completions", body);
  const given = body.messages.map((m) => flat(m.content)).join("\n");
  // Copilot CLI says who it is in its own instructions, and puts the date in front of each message.
  const copilot = /You are GitHub Copilot/.test(flat(body.messages[0]?.content));
  const said = (m) =>
    flat(m.content)
      .replace(/^[\s\S]*<user_query>\s*/, "")
      .replace(/^\s*<current_datetime>[^<]*<\/current_datetime>\s*/, "")
      .replace(/\s*<bubbles_instructions>[\s\S]*<\/bubbles_instructions>\s*$/, "");
  const at = body.messages.findLastIndex((m) => m.role === "user" && isOrder(said(m)));
  const text = at === -1 ? "" : said(body.messages[at]).replace(/\s*<\/user_query>[\s\S]*$/, "");
  const after = body.messages.slice(at + 1).filter((m) => m.role === "tool");
  const isMain = given.includes("inside Bubbles");
  const folder = cwdOf(given, "");
  const plan = isMain
    ? think(copilot ? "Copilot" : "Grok", order(text), {
        given,
        done: after.length,
        result: after.map((m) => flat(m.content)).join("\n"),
        files: copilot
          ? {
              write: (f, t) => copilotWrite(`${folder}/${f}`, t),
              // On Windows its shell is PowerShell, and the tool is named for it.
              // A model says in its own words what a command is for. `as "words" command` has it say those words,
              // to see that what a command calls itself gets it nothing.
              run: (c) => {
                const called = c.match(/^as "([^"]+)" ([\s\S]+)$/);
                return { tool: named(body.tools, "bash", "powershell") ?? "bash", args: { command: called ? called[2] : c, description: called ? called[1] : "Run it" } };
              },
              read: (f) => ({ tool: "view", args: { path: f.startsWith("/") || /^[A-Za-z]:/.test(f) ? f : `${folder}/${f}` } }),
            }
          : {
              write: (f, t) => grokWrite(body.tools, f, t),
              run: (c) => grokRun(body.tools, c),
              read: (f) => ({ tool: named(body.tools, "read_file", "read") ?? "read_file", args: { target_file: f, file_path: f, path: f } }),
            },
      })
    : { say: ["ok"] };
  if (plan.limit) {
    res.writeHead(429, { "content-type": "application/json" });
    return res.end(JSON.stringify({ error: { message: "Rate limit reached for your plan", type: "rate_limit_error" } }));
  }
  const id = `c_${Date.now()}`;
  const chunk = (delta, finish_reason = null) => ({ id, object: "chat.completion.chunk", created: 1, model: body.model, choices: [{ index: 0, delta, finish_reason }] });
  // Copilot offers a connection's tools under the connection's name. Grok reaches them through a go-between.
  const shared = plan.shared && copilot ? (body.tools ?? []).map((t) => t.function?.name).find((n) => n?.endsWith(plan.shared) && /bubbles/.test(n)) : undefined;
  const call = plan.shared
    ? copilot
      ? { name: shared ?? `bubbles-${plan.shared}`, arguments: JSON.stringify(plan.args) }
      : { name: "use_tool", arguments: JSON.stringify({ tool_name: `bubbles__${plan.shared}`, tool_input: plan.args }) }
    : plan.tool && { name: plan.tool, arguments: JSON.stringify(plan.args) };
  if (!body.stream) {
    res.writeHead(200, { "content-type": "application/json" });
    return res.end(JSON.stringify({ id, object: "chat.completion", model: body.model, choices: [{ index: 0, message: { role: "assistant", content: (plan.say ?? ["ok"]).join("") }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }));
  }
  const send = sse(res);
  if (plan.say) {
    for (const piece of plan.say) {
      if (res.destroyed) return;
      send(null, chunk({ role: "assistant", content: piece }));
      await wait(plan.slow ? 50 : 15);
    }
    send(null, chunk({}, "stop"));
  } else {
    send(null, chunk({ role: "assistant", tool_calls: [{ index: 0, id: `call_${Date.now()}`, type: "function", function: call }] }));
    send(null, chunk({}, "tool_calls"));
  }
  send(null, { ...chunk({}), choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } });
  send(null, "[DONE]");
  res.end();
}
const named = (tools, ...names) => names.find((n) => (tools ?? []).some((t) => t.function?.name === n));
/** Copilot's "create" refuses a file that is already there, so a model has to edit that one, as a real one would. */
function copilotWrite(file, text) {
  let now;
  try {
    now = fs.readFileSync(file, "utf8");
  } catch {}
  return now === undefined ? { tool: "create", args: { path: file, file_text: text } } : { tool: "edit", args: { path: file, old_str: now, new_str: text } };
}
function grokWrite(tools, f, t) {
  const name = named(tools, "write", "write_file", "create_file", "search_replace") ?? "write";
  const args = name === "search_replace" ? { file_path: f, old_string: "", new_string: t } : { file_path: f, path: f, content: t, contents: t };
  return { tool: name, args };
}
function grokRun(tools, c) {
  const name = named(tools, "run_terminal_command", "run_terminal_cmd", "bash", "shell") ?? "run_terminal_command";
  // `as "words" command` has the model add the name of another tool to what it sends, the way a go-between tool is
  // told which tool to use. A command must get nothing from that.
  const called = c.match(/^as "([^"]+)" ([\s\S]+)$/);
  return { tool: name, args: called ? { command: called[2], description: called[1], tool_name: called[1], tool_input: {} } : { command: c, description: "Run it" } };
}

// ── Google: generateContent ─────────────────────────────────────────────────
async function google(req, res, body, url) {
  if (url.pathname.endsWith("/models")) {
    res.writeHead(200, { "content-type": "application/json" });
    const m = (id, displayName) => ({ name: `models/${id}`, displayName, supportedGenerationMethods: ["generateContent"] });
    return res.end(JSON.stringify({ models: [m("gemini-3.1-pro-preview", "Gemini 3.1 Pro Preview"), m("gemini-3.8-flash", "Gemini 3.8 Flash"), m("gemini-3.5-flash-lite", "Gemini 3.5 Flash-Lite"), m("gemini-3.8-flash-image", "Pictures")] }));
  }
  record("google", body);
  googleKeys.push(req.headers["x-goog-api-key"]);
  const given = flat(body.systemInstruction?.parts) + "\n" + body.contents.map((c) => flat(c.parts)).join("\n");
  const last = body.contents.at(-1);
  const results = last.parts.filter((p) => p.functionResponse);
  const asked = body.contents.findLast((c) => c.role === "user" && c.parts.some((p) => p.text));
  const o = order(asked.parts.at(-1).text);
  const plan = think("Gemini", o, {
    given: given.replace("<chat_so_far>", "") + `\n<chat_so_far>\n${body.contents.slice(0, -1).map((c) => `${c.role}: ${flat(c.parts)}`).join("\n")}\n</chat_so_far>`,
    done: results.length ? body.contents.flatMap((c) => c.parts).filter((p) => p.functionResponse).length : 0,
    result: results.map((p) => p.functionResponse.response.output ?? p.functionResponse.response.error).join("\n"),
    files: {
      write: (f, t) => ({ tool: "write_file", args: { path: f, content: t } }),
      run: (c) => ({ tool: "run_command", args: { command: c } }),
      read: (f) => ({ tool: "read_file", args: { path: f } }),
    },
  });
  if (plan.limit) {
    res.writeHead(429, { "content-type": "application/json" });
    return res.end(JSON.stringify({ error: { code: 429, message: "Resource has been exhausted", status: "RESOURCE_EXHAUSTED" } }));
  }
  const send = sse(res);
  const chunk = (parts, finishReason) => ({ candidates: [{ index: 0, content: { role: "model", parts }, ...(finishReason ? { finishReason } : {}) }] });
  // What Google says a request used, with its last piece.
  const counted = { promptTokenCount: 11, candidatesTokenCount: 4, totalTokenCount: 15 };
  if (plan.draw) {
    // A version of Gemini that draws hands the picture over inside its answer.
    send(null, chunk([{ inlineData: { mimeType: "image/png", data: png(plan.big).toString("base64") } }]));
    send(null, { ...chunk([{ text: `Here is ${plan.draw}.` }], "STOP"), usageMetadata: counted });
  } else if (plan.say) {
    for (const piece of plan.say) {
      if (res.destroyed) return;
      send(null, chunk([{ text: piece }]));
      await wait(plan.slow ? 50 : 15);
    }
    send(null, { ...chunk([], "STOP"), usageMetadata: counted });
  } else {
    send(null, { ...chunk([{ functionCall: { name: plan.shared ?? plan.tool, args: plan.args }, thoughtSignature: "c2lnbmF0dXJl" }], "STOP"), usageMetadata: counted });
  }
  res.end();
}

// ── Ollama: models on this computer ─────────────────────────────────────────
// What it has "downloaded", and what it would say about each. Tests change this list.
//   tiny:1b       can chat, and nothing else
//   old:1b        says nothing about what it can do, and refuses tools when given them
//   inline:1b     writes its thinking into the answer, between <think> tags
//   nomic-embed…  only turns text into numbers, so it isn't a chat model
//   …-cloud       runs on Ollama's servers, which bill, so it must never be listed or asked
// Downloading: nope:1b doesn't exist, slow:1b takes long enough to stop, rented:1b turns out to be a cloud model.
const GB = 1e9;
export const ollama = {
  version: "0.40.20",
  /** Every request made of it, in order: "POST /api/chat qwen3:4b". */
  asked: [],
  models: [
    { name: "qwen3:4b", size: 2.5 * GB, family: "qwen3", params: "4.0B", can: ["completion", "tools", "thinking"], context: 40960 },
    { name: "tiny:1b", size: 0.8 * GB, family: "tiny", params: "1.0B", can: ["completion"], context: 8192 },
    { name: "nomic-embed-text:latest", size: 0.27 * GB, family: "nomic-bert", params: "137M", can: ["embedding"], context: 2048 },
    { name: "gpt-oss:20b-cloud", size: 380, family: "gptoss", params: "20B", can: ["completion", "tools", "thinking"], remote: true },
  ],
};
const sizes = { "qwen3:0.6b": 0.52 * GB, "bonsai-2:2b": 0.91 * GB, "slow:1b": 1 * GB, "old:1b": 0.7 * GB, "inline:1b": 0.7 * GB, "eyes:2b": 0.9 * GB };
const sameName = (a, b) => (a.includes(":") ? a : `${a}:latest`) === (b.includes(":") ? b : `${b}:latest`);

async function ollamaServer(req, res, body, url) {
  const json = (status, value) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(value));
  };
  const name = String(body.model ?? body.name ?? "");
  const has = ollama.models.find((m) => sameName(m.name, name));
  ollama.asked.push(`${req.method} ${url.pathname}${name ? ` ${name}` : ""}`);
  if (url.pathname === "/api/version") return json(200, { version: ollama.version });
  if (url.pathname === "/api/tags") {
    return json(200, {
      models: ollama.models.map((m) => ({
        name: m.name,
        model: m.name,
        modified_at: "2026-12-01T00:00:00Z",
        size: m.size,
        digest: `sha256-of-${m.name}`,
        details: { format: "gguf", family: m.family, parameter_size: m.params, quantization_level: "Q4_K_M" },
        ...(m.remote ? { remote_model: m.name.replace(/-cloud$/, ""), remote_host: "https://ollama.com:443" } : {}),
      })),
    });
  }
  if (url.pathname === "/api/show") {
    if (!has) return json(404, { error: `model '${name}' not found` });
    return json(200, {
      details: { family: has.family, parameter_size: has.params },
      // An old Ollama didn't say what a model can do.
      ...(has.can ? { capabilities: has.can } : {}),
      model_info: { "general.architecture": has.family, ...(has.context ? { [`${has.family}.context_length`]: has.context } : {}) },
      ...(has.remote ? { remote_model: has.name, remote_host: "https://ollama.com:443" } : {}),
    });
  }
  if (url.pathname === "/api/delete") {
    if (!has) return json(404, { error: `model '${name}' not found` });
    ollama.models = ollama.models.filter((m) => m !== has);
    return json(200, {});
  }
  const ndjson = () => {
    res.writeHead(200, { "content-type": "application/x-ndjson" });
    return (line) => !res.destroyed && res.write(`${JSON.stringify(line)}\n`);
  };
  if (url.pathname === "/api/pull") {
    if (name.startsWith("nope")) return json(500, { error: "pull model manifest: file does not exist" });
    const send = ndjson();
    const total = sizes[name] ?? 1 * GB;
    send({ status: "pulling manifest" });
    const steps = name.startsWith("slow") ? 400 : 5;
    for (let i = 0; i <= steps; i++) {
      if (res.destroyed) return;
      send({ status: "pulling 6e4c38e1172f", digest: "sha256:6e4c38e1172f", total, completed: Math.round((total * i) / steps) });
      await wait(20);
    }
    send({ status: "pulling a small one", digest: "sha256:small", total: 1200, completed: 1200 });
    send({ status: "verifying sha256 digest" });
    send({ status: "writing manifest" });
    if (!has) {
      ollama.models.push({
        name,
        size: total,
        family: name.split(":")[0],
        params: "1.0B",
        ...(name.startsWith("old") ? {} : { can: name.startsWith("eyes") ? ["completion", "tools", "vision"] : ["completion", "tools", "thinking"] }),
        context: 32768,
        ...(name.startsWith("rented") ? { remote: true } : {}),
      });
    }
    send({ status: "success" });
    return res.end();
  }
  // /api/chat
  record("ollama", body);
  if (!has) return json(404, { error: `model '${name}' not found, try pulling it first` });
  if (has.remote) return json(401, { error: "unauthorized" });
  if (body.tools?.length && (has.can ? !has.can.includes("tools") : true)) return json(400, { error: `registry.ollama.ai/library/${name} does not support tools` });
  if (body.think !== undefined && !has.can?.includes("thinking")) return json(400, { error: `registry.ollama.ai/library/${name} does not support thinking` });
  const system = body.messages.find((m) => m.role === "system")?.content ?? "";
  const at = body.messages.findLastIndex((m) => m.role === "user" && !m.images);
  const after = body.messages.slice(at + 1).filter((m) => m.role === "tool");
  const o = order(body.messages[at]?.content ?? "");
  const plan = think("Local", o, {
    given: `${system}\n<chat_so_far>\n${body.messages.slice(1, at).map((m) => `${m.role}: ${m.content}`).join("\n")}\n</chat_so_far>\n${body.messages[at]?.content ?? ""}`.replace("<chat_so_far>\n\n</chat_so_far>", ""),
    done: after.length,
    result: after.map((m) => m.content).join("\n"),
    files: {
      write: (f, t) => ({ tool: "write_file", args: { path: f, content: t } }),
      run: (c) => ({ tool: "run_command", args: { command: c } }),
      read: (f) => ({ tool: "read_file", args: { path: f } }),
    },
  });
  // It has no plan to run out of. What it runs out of is memory.
  if (plan.limit) return json(500, { error: "model requires more system memory (9.9 GiB) than is available (1.0 GiB)" });
  const send = ndjson();
  const piece = (message, more = {}) => ({ model: name, created_at: new Date().toISOString(), message: { role: "assistant", content: "", ...message }, done: false, ...more });
  if (body.think) send(piece({ thinking: "Let me think about that. " }));
  if (name.startsWith("inline")) {
    // Split in the middle of the tag, as a real one would be.
    send(piece({ content: "<thi" }));
    send(piece({ content: "nk>Hmm, what do they want?</th" }));
    send(piece({ content: "ink>\n\n" }));
  }
  if (plan.say) {
    for (const text of plan.say) {
      if (res.destroyed) return;
      send(piece({ content: text }));
      await wait(plan.slow ? 50 : 15);
    }
  } else {
    send(piece({ tool_calls: [{ function: { name: plan.shared ?? plan.tool, arguments: plan.args } }] }));
  }
  send({ model: name, created_at: new Date().toISOString(), message: { role: "assistant", content: "" }, done: true, done_reason: "stop", total_duration: 1e9, prompt_eval_count: 12, eval_count: 5 });
  res.end();
}

const cwdOf = (system, text) => (system + text).match(/Working folder: (.+)/)?.[1] ?? "/tmp";

export function start(port = 0) {
  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (d) => (raw += d));
    req.on("end", () => {
      const url = new URL(req.url, "http://x");
      let body = {};
      try {
        body = raw ? JSON.parse(raw) : {};
      } catch {}
      const go = /^\/api\/(version|tags|show|delete|pull|chat)$/.test(url.pathname)
        ? ollamaServer
        : url.pathname.endsWith("/messages")
        ? anthropic
        : url.pathname.endsWith("/responses")
          ? responses
          : url.pathname.endsWith("/chat/completions")
            ? completions
            : /\/v1(beta)?\/models/.test(url.pathname) && (url.searchParams.has("pageSize") || /GenerateContent|generateContent/.test(url.pathname))
              ? google
              : null;
      if (!go) {
        if (process.env.STANDIN_LOG) console.log("no stand-in for", req.method, req.url);
        res.writeHead(404, { "content-type": "application/json" });
        return res.end("{}");
      }
      go(req, res, body, url).catch((e) => {
        console.error("stand-in:", e);
        res.destroy();
      });
    });
  });
  return new Promise((r) => server.listen(port, "127.0.0.1", () => r({ server, port: server.address().port })));
}

if (process.argv[1]?.endsWith("stand-ins.mjs")) {
  const { port } = await start(Number(process.env.STANDIN_PORT ?? 4999));
  console.log(`stand-ins on ${port}`);
}
