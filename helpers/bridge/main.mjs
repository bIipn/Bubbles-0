#!/usr/bin/env node
// The bridge's other end. Another AI app on this computer (Claude, Codex, Gemini's
// command-line tool, an editor) starts this small program, and talks to it the way
// it talks to any connector: one line of JSON in, one line of JSON out. This
// program passes each line on to Bubbles, which is running on the same computer,
// and passes the answer back.
//
// It needs nothing but Node, and it keeps nothing. Where Bubbles listens, and the
// key that lets it in, are in a file only this computer's user can read:
//
//   ~/Bubbles/.app/bridge.json
//
// While Bubbles is closed it still says which tools there are, so the other app
// can show them, and answers a question with "open Bubbles first".
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TOOLS = JSON.parse(fs.readFileSync(path.join(HERE, "tools.json"), "utf8"));
/** The versions of the protocol this program can answer in by itself, newest first. */
const SPEAKS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

/** The folder Bubbles keeps everything in. It was called Switchboard once. */
function home() {
  if (process.env.BUBBLES_HOME) return path.resolve(process.env.BUBBLES_HOME);
  const [now, before] = [path.join(os.homedir(), "Bubbles"), path.join(os.homedir(), "Switchboard")];
  return fs.existsSync(path.join(now, ".app")) || !fs.existsSync(path.join(before, ".app")) ? now : before;
}

/** Read again for every message: Bubbles may have been opened, closed or moved to another port since. */
function door() {
  try {
    const { key, url } = JSON.parse(fs.readFileSync(path.join(home(), ".app", "bridge.json"), "utf8"));
    // Only ever this computer. A file that says otherwise has been tampered with.
    if (typeof key === "string" && /^http:\/\/127\.0\.0\.1:\d+$/.test(url ?? "")) return { key, url };
  } catch {
    // Bubbles has never been opened here.
  }
  return undefined;
}

/** The app that started this program. It says so when it says hello. */
let from = "";

const write = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);
const result = (id, value) => ({ jsonrpc: "2.0", id, result: value });
const says = (id, text) => result(id, { content: [{ type: "text", text }], isError: true });

const CLOSED = "Bubbles isn't open on this computer. Open Bubbles, then ask again.";
const OTHER_KEY = "This connector couldn't get into Bubbles. Open Bubbles, go to Bridge, and connect this app again.";

/** What to say when Bubbles can't be reached. Nothing, for a message that expects no answer. */
function alone(message, why = CLOSED) {
  if (message.id === undefined || message.id === null) return undefined;
  switch (message.method) {
    case "initialize": {
      const asked = message.params?.protocolVersion;
      return result(message.id, {
        protocolVersion: SPEAKS.includes(asked) ? asked : SPEAKS[0],
        capabilities: { tools: {} },
        serverInfo: { name: "bubbles", title: "Bubbles", version: "0" },
      });
    }
    case "ping":
      return result(message.id, {});
    case "tools/list":
      return result(message.id, { tools: TOOLS });
    case "tools/call":
      return says(message.id, why);
    default:
      return { jsonrpc: "2.0", id: message.id, error: { code: -32601, message: "Bubbles's bridge doesn't do that." } };
  }
}

/** Requests that are on their way, so one can be given up when the other app says to. */
const waiting = new Map();

async function pass(message) {
  if (message.method === "initialize") from = String(message.params?.clientInfo?.title || message.params?.clientInfo?.name || "");
  // The other app stopped waiting for an answer, so Bubbles can stop writing it.
  if (message.method === "notifications/cancelled") {
    waiting.get(message.params?.requestId)?.abort();
    return;
  }
  const to = door();
  if (!to) return alone(message);

  const stop = new AbortController();
  const expectsAnswer = message.id !== undefined && message.id !== null;
  if (expectsAnswer) waiting.set(message.id, stop);
  try {
    const res = await fetch(`${to.url}/api/bridge`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: `Bearer ${to.key}`,
        "x-bubbles-from": from.replace(/[^\x20-\x7e]/g, "").slice(0, 60),
      },
      body: JSON.stringify(message),
      signal: stop.signal,
    });
    if (res.status === 401) return alone(message, OTHER_KEY);
    if (!expectsAnswer) return undefined;
    const text = await res.text();
    // An answer can come as plain JSON, or as a stream of "data:" lines with JSON in them.
    const found = /event-stream/.test(res.headers.get("content-type") ?? "")
      ? text.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).filter(Boolean)
      : [text];
    const messages = found.flatMap((t) => {
      try {
        const m = JSON.parse(t);
        return Array.isArray(m) ? m : [m];
      } catch {
        return [];
      }
    });
    const mine = messages.filter((m) => m && m.jsonrpc === "2.0");
    if (mine.length === 0) return alone(message, "Bubbles gave an answer this connector couldn't read. Update Bubbles, then connect this app again under Bridge.");
    for (const m of mine.slice(0, -1)) write(m);
    return mine.at(-1);
  } catch {
    if (stop.signal.aborted) return undefined;
    return alone(message);
  } finally {
    if (expectsAnswer) waiting.delete(message.id);
  }
}

let open = 0;
let ended = false;
/** Leaves once the last answer is really out: what was written may still be on its way down the pipe. */
const maybeLeave = () => ended && open === 0 && process.stdout.write("", () => process.exit(0));

readline.createInterface({ input: process.stdin, crlfDelay: Infinity }).on("line", (line) => {
  if (!line.trim()) return;
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return write({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "That wasn't JSON." } });
  }
  // Older apps may send several messages in one line.
  for (const one of Array.isArray(message) ? message : [message]) {
    open++;
    pass(one)
      .then((answer) => answer && write(answer))
      .catch((e) => process.stderr.write(`bubbles bridge: ${e?.message ?? e}\n`))
      .finally(() => {
        open--;
        maybeLeave();
      });
  }
});

// The other app closed its end, so there is nobody left to answer.
process.stdin.on("end", () => {
  ended = true;
  for (const stop of waiting.values()) stop.abort();
  maybeLeave();
  setTimeout(() => process.exit(0), 1500).unref();
});
