import type { ChildProcess } from "node:child_process";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import { MODEL_NAME, contextFor, fit, isCloud, offersFor, sameModel, sizeWords } from "../../shared/localmodels.ts";
import type { LocalDownload, LocalModel, LocalState, Message, ModelInfo, ProviderStatus, Step } from "../../shared/types.ts";
import { PROVIDER_NAME } from "../../shared/types.ts";
import type { Job } from "../answers.ts";
import { describe } from "../describe.ts";
import { PersonError, once } from "../files.ts";
import { callForModel, listForModel } from "../hub.ts";
import { LOCAL_TOOLS, useLocalTool } from "../localtools.ts";
import { getSettings, plainText } from "../store.ts";
import { MAC, WINDOWS, plainEnv } from "../system.ts";
import { OLLAMA_INSTALL } from "./common.ts";

// Models that run on this computer, through Ollama: a free program that
// downloads open models and runs them. No account, no key, no bill, and nothing
// that is written leaves the computer.
//
// Ollama answers on an address of its own (127.0.0.1:11434 unless OLLAMA_HOST
// says otherwise). This file finds it, starts it when it's installed but not
// running, lists and downloads models, and has one of them answer in a chat.
//
// Ollama can also pass a question on to models on its own servers ("cloud"
// models). Those bill for what they use, so they are never listed, downloaded
// or asked here.

// ── Where Ollama is ─────────────────────────────────────────────────────────

const setup = () => getSettings().tools?.local;

/** OLLAMA_HOST as Ollama itself reads it: any of the scheme, the name and the port may be left out. */
export function addressFrom(value: string | undefined): string {
  const m = (value ?? "").trim().match(/^(?:(https?):\/\/)?(\[[^\]]+\]|[^:/]*)(?::(\d+))?/);
  const scheme = m?.[1] ?? "http";
  let name = m?.[2] || "127.0.0.1";
  // Those mean "listen to everyone". To talk to it, this computer's own address will do.
  if (name === "0.0.0.0" || name === "[::]") name = "127.0.0.1";
  const port = m?.[3] ?? (m?.[1] ? (scheme === "https" ? "443" : "80") : "11434");
  return `${scheme}://${name}:${port}`;
}

const address = (): string => addressFrom(setup()?.env?.OLLAMA_HOST ?? process.env.OLLAMA_HOST);
const onThisComputer = (): boolean => /^(127\.|localhost$|\[::1\]$)/.test(new URL(address()).hostname);
/** Ollama's own servers. Asking them costs money, so they are never asked. */
const isTheirs = (): boolean => /(^|\.)ollama\.com$/i.test(new URL(address()).hostname);

const home = os.homedir();
const appData = process.env.LOCALAPPDATA;

export function findOllama(): string | undefined {
  const custom = setup()?.path;
  if (custom) return fs.existsSync(/*turbopackIgnore: true*/ custom) ? custom : undefined;
  const name = WINDOWS ? "ollama.exe" : "ollama";
  const dirs = [
    ...(process.env.PATH ?? "").split(path.delimiter),
    ...(WINDOWS
      ? [appData && path.join(appData, "Programs", "Ollama")]
      : MAC
        ? ["/usr/local/bin", "/opt/homebrew/bin", "/Applications/Ollama.app/Contents/Resources", path.join(home, "Applications", "Ollama.app", "Contents", "Resources")]
        : ["/usr/local/bin", "/usr/bin", "/home/linuxbrew/.linuxbrew/bin", "/snap/bin"]),
  ].filter((d): d is string => Boolean(d));
  return dirs.map((dir) => path.join(/*turbopackIgnore: true*/ dir, name)).find((full) => fs.existsSync(/*turbopackIgnore: true*/ full));
}

// ── Talking to it ───────────────────────────────────────────────────────────

/** It didn't pick up at all. */
class NotThere extends Error {}

/** It answered with an error. */
class Refused extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

interface Options {
  signal?: AbortSignal;
  /** Give up after this long without a word, in ms. A model that is thinking can take as long as it likes, so chats set none. */
  wait?: number;
}

/**
 * Plain http and not fetch: fetch gives up when nothing has come for five
 * minutes, and a small computer can take longer than that to read a long chat
 * before its first word.
 */
function send(method: string, pathname: string, data?: unknown, o: Options = {}): Promise<http.IncomingMessage> {
  const url = new URL(pathname, address());
  const lib = url.protocol === "https:" ? https : http;
  const body = data === undefined ? undefined : JSON.stringify(data);
  // The length is said outright: left to itself, Node sends a DELETE's body without saying where it ends.
  const headers = body === undefined ? {} : { "content-type": "application/json", "content-length": Buffer.byteLength(body) };
  return new Promise((resolve, reject) => {
    const req = lib.request(url, { method, signal: o.signal, headers }, resolve);
    req.on("error", (e) => reject(o.signal?.aborted ? e : new NotThere(e.message)));
    if (o.wait) req.setTimeout(o.wait, () => req.destroy(new Error("It took too long to answer.")));
    req.end(body);
  });
}

async function whole(res: http.IncomingMessage): Promise<string> {
  let text = "";
  res.setEncoding("utf8");
  for await (const piece of res) text += piece;
  return text;
}

/** Which model a request is about. Ollama called this "name" before it called it "model", and an older one only knows the first. */
const named = (model: string): { model: string; name: string } => ({ model, name: model });

/** Ollama's errors come as {"error": "…"}. */
function errorIn(text: string): string {
  try {
    return String((JSON.parse(text) as { error?: unknown }).error ?? text).slice(0, 600);
  } catch {
    return text.slice(0, 600);
  }
}

async function ask<T>(method: string, pathname: string, data?: unknown, o: Options = {}): Promise<T> {
  const res = await send(method, pathname, data, o);
  const text = await whole(res);
  if ((res.statusCode ?? 500) >= 400) throw new Refused(res.statusCode ?? 500, errorIn(text));
  try {
    return (text ? JSON.parse(text) : {}) as T;
  } catch {
    throw new Refused(502, "It answered with something that isn't Ollama's.");
  }
}

/** An answer that comes a line at a time, each line a piece of JSON. */
async function* lines(res: http.IncomingMessage): AsyncGenerator<Record<string, any>> {
  let rest = "";
  const read = (line: string): Record<string, any> | undefined => {
    try {
      return line.trim() ? (JSON.parse(line) as Record<string, any>) : undefined;
    } catch {
      return undefined;
    }
  };
  res.setEncoding("utf8");
  for await (const piece of res) {
    rest += piece;
    for (let at = rest.indexOf("\n"); at !== -1; at = rest.indexOf("\n")) {
      const line = read(rest.slice(0, at));
      rest = rest.slice(at + 1);
      if (line) yield line;
    }
  }
  const last = read(rest);
  if (last) yield last;
}

// ── Starting it, and stopping what was started ──────────────────────────────

const mine = once("ollama", () => ({
  child: undefined as ChildProcess | undefined,
  starting: undefined as Promise<void> | undefined,
  /** The last of what an Ollama started here printed, for when it doesn't come up. */
  said: "",
  /** When starting it last didn't work. It isn't tried again straight away: every look at the accounts would wait for it. */
  failed: 0,
}));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function version(wait = 1500): Promise<string | undefined> {
  try {
    return (await ask<{ version?: string }>("GET", "/api/version", undefined, { wait })).version ?? "?";
  } catch {
    return undefined;
  }
}

async function start(program: string): Promise<void> {
  const { hostname, port } = new URL(address());
  const env: Record<string, string> = { ...plainEnv(), ...(setup()?.env ?? {}), OLLAMA_HOST: `${hostname}:${port}` };
  const child: ChildProcess = spawn(program, ["serve"], { env: env as NodeJS.ProcessEnv, stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
  mine.child = child;
  mine.said = "";
  // It writes a line for everything it does. That has to be read or it would stall, and the end of it says why when it doesn't start.
  child.stderr?.on("data", (d: Buffer) => (mine.said = (mine.said + d.toString()).slice(-4000)));
  const gone = (e?: unknown) => {
    if (e instanceof Error) mine.said += `\n${e.message}`;
    if (mine.child === child) mine.child = undefined;
  };
  child.on("exit", () => gone());
  child.on("error", gone);
  // Up to fifteen seconds for it to answer. If it stops straight away, another may be on its way up, because the
  // Ollama app starts its own. That one gets five seconds.
  const began = Date.now();
  let stopped = 0;
  while (Date.now() - began < 15_000) {
    if (await version(500)) return;
    if (mine.child !== child) stopped ||= Date.now();
    if (stopped && Date.now() - stopped > 5000) return;
    await sleep(250);
  }
}

/** Why the Ollama that was started here didn't come up, in its own words. Empty when it did, or when none was started. */
function lastWords(): string {
  const lines = mine.said
    .replace(/\u001b\[[0-9;]*m/g, "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  // The line that says what went wrong, when there is one.
  const line = lines.findLast((l) => /error|failed|denied|in use|cannot|unable|panic/i.test(l)) ?? lines.at(-1) ?? "";
  return line.replace(/^time=\S+\s+level=\w+\s+(source=\S+\s+)?/, "").slice(0, 300);
}

/** Ollama's version when it's answering. When it's installed on this computer but not running, it is started first. */
export async function running(): Promise<string | undefined> {
  if (isTheirs()) return undefined;
  const now = await version();
  if (now || !onThisComputer()) return now;
  const program = findOllama();
  if (!program || Date.now() - mine.failed < 30_000) return undefined;
  mine.starting ??= start(program).finally(() => (mine.starting = undefined));
  await mine.starting;
  const up = await version();
  if (!up) mine.failed = Date.now();
  return up;
}

/** Stops Ollama again, if this app was the one that started it. One the person had running is left alone. */
export function stopOllama(): void {
  mine.child?.kill();
  mine.child = undefined;
}

// ── The models that are on this computer ────────────────────────────────────

interface Tag {
  name: string;
  size: number;
  digest: string;
  details?: { family?: string; parameter_size?: string };
  remote_model?: string;
  remote_host?: string;
}

interface Shown {
  capabilities?: string[];
  model_info?: Record<string, unknown>;
  remote_model?: string;
  remote_host?: string;
}

const shown = once("ollama-shown", () => new Map<string, Shown>());
/** Models that turned out not to take tools, or thinking, though nothing said so beforehand. */
const cant = once("ollama-cant", () => ({ tools: new Set<string>(), think: new Set<string>() }));

/** This computer's memory in GB. `memory` in the settings says otherwise, for someone whose graphics card has more to give. */
export const memoryGb = (): number => Number(setup()?.config?.memory) || Math.round(os.totalmem() / 2 ** 30);

async function about(tag: Tag): Promise<Shown> {
  const key = `${tag.name} ${tag.digest}`;
  const known = shown.get(key);
  if (known) return known;
  const found = await ask<Shown>("POST", "/api/show", named(tag.name), { wait: 15_000 }).catch((): Shown => ({}));
  if (found.capabilities || found.model_info) shown.set(key, found);
  return found;
}

/** The most a model can read at once, as its own file says. */
function mostContext(s: Shown): number | undefined {
  const found = Object.entries(s.model_info ?? {}).find(([k]) => k.endsWith(".context_length"))?.[1];
  return typeof found === "number" && found > 0 ? found : undefined;
}

/** Only for turning text into numbers to search by. They can't hold a conversation. */
const ONLY_EMBEDS = /^(bert|nomic-bert)$/i;

export async function localModels(): Promise<LocalModel[]> {
  const { models = [] } = await ask<{ models?: Tag[] }>("GET", "/api/tags", undefined, { wait: 15_000 });
  const memory = memoryGb();
  const found = await Promise.all(
    models
      .filter((t) => !t.remote_model && !t.remote_host && !isCloud(t.name) && !ONLY_EMBEDS.test(t.details?.family ?? ""))
      .map(async (t): Promise<LocalModel | undefined> => {
        const s = await about(t);
        const can = s.capabilities;
        if (s.remote_model || s.remote_host || (can && !can.includes("completion"))) return undefined;
        return {
          id: t.name,
          size: t.size,
          ...(t.details?.parameter_size ? { params: t.details.parameter_size } : {}),
          // An older Ollama doesn't say what a model can do. Then tools are tried, and dropped if it says no.
          tools: (can ? can.includes("tools") : true) && !cant.tools.has(t.name),
          thinks: (can?.includes("thinking") ?? false) && !cant.think.has(t.name),
          sees: can?.includes("vision") ?? false,
          ...(mostContext(s) ? { context: mostContext(s) } : {}),
          fit: fit(t.size / 1e9, memory),
        };
      }),
  );
  return found.filter((m): m is LocalModel => Boolean(m)).sort((a, b) => a.id.localeCompare(b.id));
}

/** The one to use when none is picked: the biggest that runs well here and can use tools. */
export function usual(models: LocalModel[]): LocalModel | undefined {
  const bySize = [...models].sort((a, b) => b.size - a.size);
  return bySize.find((m) => m.tools && m.fit === "good") ?? bySize.find((m) => m.fit === "good") ?? bySize.findLast((m) => m.tools) ?? bySize.at(-1);
}

const asInfo = (m: LocalModel, isDefault: boolean): ModelInfo => ({
  id: m.id,
  name: m.id,
  note: [sizeWords(m.size), m.tools ? "" : "Only chats: it can't use files, memory or connections", m.fit === "slow" ? "Slow on this computer" : m.fit === "no" ? "Too big for this computer's memory" : ""].filter(Boolean).join(". "),
  // Quickest answers straight away. Thorough thinks first, which is also what it does when nothing is picked.
  ...(m.thinks ? { efforts: ["minimal", "high"] } : {}),
  ...(isDefault ? { isDefault } : {}),
});

// ── Is it ready ─────────────────────────────────────────────────────────────

const WHAT = "Local runs AI models on this computer itself: no account, no bill, and nothing you write leaves it. They're much smaller than Claude, ChatGPT, Grok and Gemini, so expect simpler answers.";
const NOT_RUNNING = "Ollama, the program that runs local models, isn't running. Open the Ollama app, or run \"ollama serve\" in Terminal, then try again.";

export const installStep = (): Step => ({ id: "local:install", label: "Install Ollama", command: OLLAMA_INSTALL });

export async function localStatus(): Promise<ProviderStatus> {
  if (isTheirs()) {
    return { id: "local", state: "error", models: [], help: "OLLAMA_HOST points at Ollama's own servers, which bill for what they use. Local only uses Ollama on your own computers. Take that setting away, or point it at one of yours." };
  }
  const v = await running();
  if (!v) {
    if (!onThisComputer()) return { id: "local", state: "error", models: [], help: `Ollama isn't answering at ${address()}. Check that the computer it's on is awake, and that Ollama is running there.` };
    if (findOllama()) return { id: "local", state: "error", models: [], help: `${NOT_RUNNING}${lastWords() ? ` When Bubbles tried to start it, it said: ${lastWords()}` : ""}` };
    return {
      id: "local",
      state: "missing",
      models: [],
      help: `${WHAT} It needs Ollama, a free program that downloads and runs them.`,
      commands: [installStep()],
      link: { label: "Or get it from ollama.com", url: "https://ollama.com/download" },
    };
  }
  try {
    const models = await localModels();
    if (models.length === 0) return { id: "local", state: "needs_model", models: [], help: "Ollama is ready, but there's no model on this computer yet. Download one under Accounts." };
    const first = usual(models);
    return { id: "local", state: "ready", plan: "On this computer", models: models.map((m) => asInfo(m, m === first)) };
  } catch (e) {
    return { id: "local", state: "error", models: [], help: inWords(e).message };
  }
}

// ── Answering in a chat ─────────────────────────────────────────────────────

const MOST_STEPS = 30;

/** Roughly how many tokens a text takes. On the careful side, because code and JSON take more than prose. */
export const tokens = (text: string): number => Math.ceil(text.length / 3.2);

interface Said {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  thinking?: string;
  tool_calls?: { function: { name: string; arguments: Record<string, unknown> } }[];
  tool_name?: string;
  images?: string[];
}

interface Offered {
  type: "function";
  function: { name: string; description: string; parameters: unknown };
}

/**
 * The browser tools a local model gets, most needed first. The shared browser has three times as
 * many, and a small model picks worse the more it has to pick from.
 */
const BROWSER = ["browser_navigate", "browser_snapshot", "browser_click", "browser_type", "browser_press_key", "browser_wait_for", "browser_navigate_back", "browser_tabs", "browser_select_option", "browser_fill_form", "browser_handle_dialog"];
/** Never more tools than this, however much room there is. */
const MOST_TOOLS = 32;

/** Which of the app's tools go to a local model, most useful first. */
function rank(name: string): number {
  if (name.startsWith("memory_")) return 0;
  if (name === "take_files" || name === "chat_history") return 1;
  if (name.startsWith("computer_")) return 2;
  if (name.startsWith("browser_")) return 3 + (BROWSER.includes(name) ? BROWSER.indexOf(name) : 99) / 100;
  return 5;
}

/**
 * The tools a local model is given. Every tool has to be described to it, and
 * that takes room it then doesn't have for the chat. So it gets its files and
 * the memory first, the browser only when the person turned Browser on, the
 * screen only if it can see pictures, and connections for as long as there is
 * room. A connection none of whose tools fit is named, so the model can say
 * who else to ask.
 */
export async function toolsFor(job: Pick<Job, "thread" | "mode" | "seat">, room: number, sees = false): Promise<{ tools: Offered[]; left: string[] }> {
  const { thread, mode, seat } = job;
  const browser = thread.hands?.includes("browser") === true;
  const own = LOCAL_TOOLS.filter((t) => mode !== "read" || !t.changes).map(({ name, description, parametersJsonSchema }) => ({ name, description, parameters: parametersJsonSchema as unknown, from: "" }));
  const shared = (await listForModel({ thread, provider: "local", seat }))
    // A screenshot of a page is no use to a model that can't see. It reads the page as text.
    .filter((t) => !t.name.startsWith("browser_") || (browser && (BROWSER.includes(t.name) || (sees && t.name === "browser_take_screenshot"))))
    .map((t) => ({
      name: t.name,
      description: (t.description ?? t.name).slice(0, 400),
      parameters: t.inputSchema as unknown,
      // "Google: Search your mail" says which connection a tool belongs to.
      from: t.name.startsWith("browser_")
        ? "the shared browser"
        : t.name.startsWith("computer_")
          ? "the computer's screen"
          : rank(t.name) === 5
            ? ((t.description ?? "").match(/^([^:]{2,30}): /)?.[1] ?? "a connection")
            : "",
    }))
    .sort((a, b) => rank(a.name) - rank(b.name));

  const tools: Offered[] = [];
  /** For each connection: how many of its tools were given. */
  const given = new Map<string, number>();
  const left = new Set<string>();
  let used = 0;
  for (const t of [...own, ...shared]) {
    const { from, ...rest } = t;
    if (from && !given.has(from)) given.set(from, 0);
    // The screen comes back as a picture. One that can't see pictures would be working blind.
    if (t.name.startsWith("computer_") && !sees) {
      left.add("the computer's screen, which takes a model that can see pictures");
      given.delete(from);
      continue;
    }
    const cost = tokens(JSON.stringify(rest));
    if (used + cost > room || tools.length >= MOST_TOOLS) continue;
    used += cost;
    tools.push({ type: "function", function: rest });
    if (from) given.set(from, given.get(from)! + 1);
  }
  for (const [from, count] of given) if (count === 0) left.add(from);
  return { tools, left: [...left] };
}

/** The chat as two voices taking turns. Answers by other models are marked with who wrote them. */
function pastTurns(history: Message[]): Said[] {
  const out: Said[] = [];
  for (const m of history) {
    let content = plainText(m);
    if (!content) continue;
    if (m.role === "assistant" && m.provider !== "local") content = `[Written by ${PROVIDER_NAME[m.provider!]}]\n${content}`;
    const role = m.role === "user" ? "user" : "assistant";
    const last = out.at(-1);
    if (last?.role === role) last.content += `\n\n${content}`;
    else out.push({ role, content });
  }
  return out;
}

const cut = (text: string, most: number, why: string): string => (tokens(text) <= most ? text : `${text.slice(0, Math.max(0, Math.floor(most * 3.2) - why.length - 2))}\n${why}`);

/** Makes the instructions fit by shortening the memory at their end, which is the part that grows. */
export function squeeze(system: string, most: number): string {
  if (tokens(system) <= most) return system;
  const at = system.lastIndexOf("<memory>");
  const end = system.lastIndexOf("</memory>");
  if (at === -1 || end < at) return cut(system, most, "[The rest is left out to fit.]");
  const before = system.slice(0, at + "<memory>".length);
  const after = system.slice(end);
  const room = Math.max(0, most - tokens(before) - tokens(after));
  return `${before}\n${cut(system.slice(at + "<memory>".length, end).trim(), room, "[The rest of the memory is left out to fit. Look things up with memory_search.]")}\n${after}`;
}

/**
 * What is sent: the instructions, as much of the chat as fits counting back
 * from now, and the new message. A local model can only read so much at once,
 * and what doesn't fit would be cut off at the wrong end.
 */
export function fitChat(system: string, history: Said[], question: string, room: number): Said[] {
  const first: Said = { role: "system", content: squeeze(system, Math.floor(room * 0.5)) };
  let left = room - tokens(first.content);
  const asked: Said = { role: "user", content: cut(question, Math.max(256, Math.floor(left * 0.7)), "[The rest of this message is left out to fit.]") };
  left -= tokens(asked.content);
  const kept: Said[] = [];
  for (let i = history.length - 1; i >= 0; i--) {
    const turn = { ...history[i]!, content: cut(history[i]!.content, Math.floor(room * 0.25), "[The rest of this message is left out to fit.]") };
    const cost = tokens(turn.content);
    if (cost > left) break;
    left -= cost;
    kept.unshift(turn);
  }
  // It has to open with the person, and it should know that there was more.
  if (kept.length < history.length) {
    const note = "[Earlier messages in this chat are left out, because they don't fit in what this model can read at once.]";
    if (kept.length === 0) asked.content = `${note}\n\n${asked.content}`;
    else if (kept[0]!.role === "user") kept[0] = { ...kept[0]!, content: `${note}\n\n${kept[0]!.content}` };
    else kept.unshift({ role: "user", content: note });
  } else if (kept[0]?.role === "assistant") {
    kept.unshift({ role: "user", content: "(start of the chat)" });
  }
  return [first, ...kept, asked];
}

/** Once tools have been used, their results count too. The oldest of them make way first. */
function makeRoom(messages: Said[], from: number, room: number): void {
  const size = () => messages.reduce((n, m) => n + tokens(m.content) + tokens(m.thinking ?? "") + (m.images?.length ?? 0) * 800, 0);
  for (let i = from; i < messages.length - 2 && size() > room; i++) {
    const m = messages[i]!;
    if (m.role === "tool" && m.content.length > 200) m.content = "[This result was left out to make room. Use the tool again if you need it.]";
    delete m.images;
    delete m.thinking;
  }
}

/** Some models write their thinking into the answer, between <think> and </think>. This keeps the two apart. */
export class Thoughts {
  private inside = false;
  private held = "";

  /** Takes a piece of the answer and gives back what is thinking and what is not. */
  take(piece: string): { text: string; thinking: string } {
    let rest = this.held + piece;
    this.held = "";
    let text = "";
    let thinking = "";
    for (;;) {
      const tag = this.inside ? "</think>" : "<think>";
      const at = rest.indexOf(tag);
      if (at === -1) {
        // The end of this piece may be the beginning of a tag. Keep that much back.
        let keep = 0;
        for (let n = Math.min(tag.length - 1, rest.length); n > 0; n--) {
          if (tag.startsWith(rest.slice(-n))) {
            keep = n;
            break;
          }
        }
        const now = rest.slice(0, rest.length - keep);
        this.held = rest.slice(rest.length - keep);
        if (this.inside) thinking += now;
        else text += now;
        return { text, thinking };
      }
      if (this.inside) thinking += rest.slice(0, at);
      else text += rest.slice(0, at);
      rest = rest.slice(at + tag.length);
      this.inside = !this.inside;
    }
  }

  /** Whatever was kept back, at the end. */
  rest(): { text: string; thinking: string } {
    const held = this.held;
    this.held = "";
    return this.inside ? { text: "", thinking: held } : { text: held, thinking: "" };
  }
}

export async function local(job: Job): Promise<void> {
  const { out, thread, mode, folder, signal, seat } = job;
  out.session = "whole-chat"; // It keeps nothing between messages, so it is given the chat every time.

  if (!(await running())) throw new PersonError(NOT_RUNNING);
  const models = await localModels().catch((e) => {
    throw inWords(e);
  });
  const model = job.choice.model ? models.find((m) => sameModel(m.id, job.choice.model)) : usual(models);
  if (!model) {
    throw new PersonError(job.choice.model ? `${job.choice.model} isn't on this computer any more. Pick another model, or download it again under Accounts.` : "There's no local model on this computer yet. Download one under Accounts.");
  }

  const window = Number(setup()?.config?.context) || contextFor(model.size / 1e9, memoryGb(), model.context);
  // Room it keeps for its own answer.
  const answer = Math.min(4096, Math.floor(window / 4));
  let offered = model.tools ? await toolsFor(job, Math.floor(window * 0.3), model.sees) : { tools: [], left: [] };
  let thinks = model.thinks;

  const system = () =>
    [
      job.instructions,
      model.tools
        ? ""
        : "You have no tools in this chat: you can't open files, search, use the browser or save to memory. If the person asks for that, say that one of the other models can do it, or a bigger local model.",
      offered.left.length ? `These are here, but not for you, because they take more than you have: ${offered.left.join("; ")}. If the person asks for one of them, say that Claude, ChatGPT, Grok or Gemini can do it.` : "",
      model.tools && !thread.hands?.includes("browser") ? "You can't use the shared browser unless the person turns on Browser under the message box." : "",
    ]
      .filter(Boolean)
      .join("\n\n");
  const toolRoom = () => tokens(JSON.stringify(offered.tools));
  let messages = fitChat(system(), pastTurns(job.history), job.question, window - answer - toolRoom());
  /** Where this answer's own steps begin. */
  let chain = messages.length;

  let before = "";
  let same = 0;
  for (let step = 0; step < MOST_STEPS; step++) {
    makeRoom(messages, chain, window - answer - toolRoom());
    const split = new Thoughts();
    const now: Said = { role: "assistant", content: "" };
    let ended = "";
    try {
      const res = await send(
        "POST",
        "/api/chat",
        { model: model.id, messages, stream: true, options: { num_ctx: window }, ...(offered.tools.length ? { tools: offered.tools } : {}), ...(thinks ? { think: job.choice.effort !== "minimal" } : {}) },
        { signal },
      );
      if ((res.statusCode ?? 500) >= 400) throw new Refused(res.statusCode ?? 500, errorIn(await whole(res)));
      const show = ({ text, thinking }: { text: string; thinking: string }) => {
        if (thinking) {
          out.thinking(thinking);
          now.thinking = (now.thinking ?? "") + thinking;
        }
        if (text) {
          // Nothing but blank lines before the first word isn't an answer yet.
          const piece = now.content ? text : text.trimStart();
          out.text(piece);
          now.content += piece;
        }
      };
      for await (const line of lines(res)) {
        if (line.error) throw new Refused(500, String(line.error));
        const m = line.message as { content?: string; thinking?: string; tool_calls?: { function?: { name?: string; arguments?: unknown } }[] } | undefined;
        if (m?.thinking) show({ text: "", thinking: m.thinking });
        if (m?.content) show(split.take(m.content));
        for (const call of m?.tool_calls ?? []) {
          const name = call.function?.name;
          if (name) (now.tool_calls ??= []).push({ function: { name, arguments: argsOf(call.function?.arguments) } });
        }
        if (line.done) {
          ended = String(line.done_reason ?? "");
          out.used(Number(line.prompt_eval_count), Number(line.eval_count));
        }
      }
      show(split.rest());
    } catch (e) {
      if (signal.aborted) return;
      // Nothing said beforehand that it can't use tools, or can't think first. So it goes without, and that is remembered.
      const text = e instanceof Refused ? e.message : "";
      if (/does not support tools/i.test(text) && offered.tools.length) {
        cant.tools.add(model.id);
        offered = { tools: [], left: [] };
        model.tools = false;
        messages = fitChat(system(), pastTurns(job.history), job.question, window - answer);
        chain = messages.length;
        continue;
      }
      if (/does not support thinking/i.test(text) && thinks) {
        cant.think.add(model.id);
        thinks = false;
        continue;
      }
      throw inWords(e, model);
    }
    if (signal.aborted) return;

    const calls = now.tool_calls ?? [];
    if (calls.length === 0) {
      if (ended === "length") out.note("It ran out of room to write. Tell it to go on, or pick a model that can hold more.");
      return;
    }
    // A small model can get stuck asking for the same thing over and over.
    const asking = JSON.stringify(calls);
    same = asking === before ? same + 1 : 0;
    before = asking;
    if (same >= 2) return void out.note("It kept asking for the same step, so it was stopped. A bigger model may manage this.");

    messages.push(now);
    for (const [i, call] of calls.entries()) {
      const { name, arguments: args } = call.function;
      const id = `${out.message.id}-${step}-${i}`;
      out.tool({ id, status: "running", ...describe(name, args, folder) });

      let output = "";
      let failed = false;
      const pictures: string[] = [];
      if (!offered.tools.some((t) => t.function.name === name)) {
        // A small model sometimes makes one up, or reaches for one it wasn't given.
        output = `You have no tool called ${name} here. The ones you have: ${offered.tools.map((t) => t.function.name).join(", ")}.`;
        failed = true;
      } else if (LOCAL_TOOLS.some((t) => t.name === name)) {
        try {
          output = await useLocalTool(name, args, { thread, provider: "local", mode, folder, own: job.own, look: job.look, answer: out.message.id, signal });
        } catch (e) {
          output = (e as Error).message;
          failed = true;
        }
      } else {
        const result = await callForModel(name, args, { thread, provider: "local", seat, signal });
        failed = result.isError === true;
        for (const c of result.content ?? []) {
          if (c.type === "text") output += (output ? "\n" : "") + c.text;
          if (c.type === "image") pictures.push(c.data);
        }
      }
      if (signal.aborted) return;
      out.tool({ id, output, status: failed ? (/person said no|read only/i.test(output) ? "denied" : "failed") : "done" });
      const told = cut(output || "Done.", Math.floor(window * 0.25), "[The rest is left out to fit. Ask for less at a time: fewer lines, or a narrower search.]");
      messages.push({ role: "tool", tool_name: name, content: pictures.length && !model.sees ? `${told}\n(A picture came back too, which you can't see.)` : told });
      if (pictures.length && model.sees) messages.push({ role: "user", content: `(The picture that ${name} gave back.)`, images: pictures.slice(0, 2) });
    }
    out.gap();
  }
  out.note(`It stopped after ${MOST_STEPS} steps. Tell it to keep going if it isn't done.`);
}

/** What a tool is asked to do. It should be an object, but a small model sometimes sends it as text. */
function argsOf(given: unknown): Record<string, unknown> {
  if (given && typeof given === "object") return given as Record<string, unknown>;
  if (typeof given === "string") {
    try {
      const read: unknown = JSON.parse(given);
      if (read && typeof read === "object") return read as Record<string, unknown>;
    } catch {}
  }
  return {};
}

/** What went wrong, in words that lead somewhere. */
function inWords(e: unknown, model?: LocalModel): PersonError {
  if (e instanceof PersonError) return e;
  if (e instanceof NotThere) return new PersonError(NOT_RUNNING);
  const text = e instanceof Error ? e.message : String(e);
  const name = model?.id ?? "That model";
  if (e instanceof Refused && e.status === 404) return new PersonError(`${name} isn't on this computer any more. Pick another model, or download it again under Accounts.`);
  if (/more system memory|out of memory|insufficient memory|cannot allocate|CUDA error|failed to load model|llama runner process has terminated/i.test(text)) {
    return new PersonError(`${name} needs more memory than this computer has free right now. Close other apps and try again, or pick a smaller model.`);
  }
  return new PersonError(`${name} couldn't answer: ${text.slice(0, 300)}`);
}

// ── Downloading and removing models ─────────────────────────────────────────

interface Going {
  model: string;
  state: LocalDownload["state"];
  /** Each piece of the download, by its fingerprint: how big it is, and how much is here. */
  pieces: Map<string, { total: number; done: number }>;
  percent: number;
  status: string;
  problem?: string;
  endedAt?: number;
  stop: AbortController;
}

const downloads = once("ollama-downloads", () => new Map<string, Going>());

const CLOUD = "That one runs on Ollama's servers and bills for what it uses, so it's left out here. Pick one that runs on this computer.";

function typed(given: unknown): string {
  const name = String(given ?? "").trim();
  if (!MODEL_NAME.test(name)) throw new PersonError("That isn't a model's name. They look like qwen3:4b. Ollama lists them at ollama.com/library.");
  if (isCloud(name)) throw new PersonError(CLOUD);
  return name;
}

/** Starts downloading a model. It carries on by itself: ask localState() how far it is. */
export async function download(given: unknown): Promise<void> {
  const model = typed(given);
  if (downloads.get(model)?.state === "going") return;
  if (!(await running())) throw new PersonError(NOT_RUNNING);
  const d: Going = { model, state: "going", pieces: new Map(), percent: 0, status: "Starting", stop: new AbortController() };
  downloads.set(model, d);
  void pull(d);
}

async function pull(d: Going): Promise<void> {
  try {
    const res = await send("POST", "/api/pull", { ...named(d.model), stream: true }, { signal: d.stop.signal });
    if ((res.statusCode ?? 500) >= 400) throw new Refused(res.statusCode ?? 500, errorIn(await whole(res)));
    let done = false;
    for await (const line of lines(res)) {
      if (line.error) throw new Refused(500, String(line.error));
      if (typeof line.digest === "string" && typeof line.total === "number") d.pieces.set(line.digest, { total: line.total, done: Number(line.completed) || 0 });
      const all = [...d.pieces.values()];
      const total = all.reduce((n, p) => n + p.total, 0);
      const here = all.reduce((n, p) => n + p.done, 0);
      // Smaller pieces turn up after the big one, so it never counts backwards.
      if (total) d.percent = Math.max(d.percent, Math.min(99, Math.floor((here / total) * 100)));
      const status = String(line.status ?? "");
      d.status = /^pulling manifest/.test(status) ? "Starting" : /^(verifying|writing|removing)/.test(status) ? "Checking it" : total ? `${sizeWords(here)} of ${sizeWords(total)}` : d.status;
      done ||= status === "success";
    }
    if (!done) throw new Error("It stopped before it was finished.");
    // What it really is only shows once it's here. One that runs on their servers goes again.
    const s = await ask<Shown>("POST", "/api/show", named(d.model), { wait: 15_000 }).catch((): Shown => ({}));
    if (s.remote_host || s.remote_model) {
      await ask("DELETE", "/api/delete", named(d.model)).catch(() => {});
      throw new PersonError(CLOUD);
    }
    Object.assign(d, { state: "done", percent: 100, status: "Ready" });
  } catch (e) {
    const stopped = d.stop.signal.aborted;
    d.state = stopped ? "stopped" : "failed";
    d.status = stopped ? "Stopped. What is here is kept, so it goes on from there next time." : "It didn't work";
    if (!stopped) d.problem = whyNot(e, d.model);
  }
  d.endedAt = Date.now();
}

function whyNot(e: unknown, model: string): string {
  if (e instanceof PersonError) return e.message;
  if (e instanceof NotThere) return NOT_RUNNING;
  const text = e instanceof Error ? e.message : String(e);
  if (/file does not exist|manifest unknown|not found|invalid model name/i.test(text)) return `Ollama has no model called ${model}. Check the name at ollama.com/library.`;
  if (/no space left/i.test(text)) return "The disk is full. Free some space, or pick a smaller model.";
  if (/requires a newer version|newer version of Ollama/i.test(text)) return `${model} needs a newer Ollama. Update Ollama, then try again.`;
  if (/dial tcp|no such host|timeout|connection (refused|reset)|TLS|EOF/i.test(text)) return "The download was cut off. Check the internet connection and try again: it goes on from where it was.";
  return `It couldn't be downloaded: ${text.slice(0, 300)}`;
}

/** Stops a download. What has arrived is kept by Ollama, and the next try goes on from there. */
export function stopDownload(given: unknown): void {
  downloads.get(String(given ?? ""))?.stop.abort();
}

/** Takes a finished, stopped or failed download off the list. */
export function forgetDownload(given: unknown): void {
  const d = downloads.get(String(given ?? ""));
  if (d && d.state !== "going") downloads.delete(d.model);
}

/** Deletes a model from this computer. */
export async function remove(given: unknown): Promise<void> {
  const model = String(given ?? "").trim();
  if (!MODEL_NAME.test(model)) throw new PersonError("That isn't a model's name.");
  stopDownload(model);
  downloads.delete(model);
  try {
    await ask("DELETE", "/api/delete", named(model), { wait: 60_000 });
  } catch (e) {
    if (e instanceof Refused && e.status === 404) return;
    throw inWords(e);
  }
}

/** Free space on the disk models are kept on, in GB. */
function freeGb(): number | undefined {
  const kept = process.env.OLLAMA_MODELS ?? path.join(home, ".ollama");
  for (const dir of [kept, home]) {
    try {
      const { bavail, bsize } = fs.statfsSync(/*turbopackIgnore: true*/ dir);
      return Math.round((bavail * bsize) / 1e9);
    } catch {}
  }
  return undefined;
}

/** Everything the Local part of the Accounts panel shows. */
export async function localState(): Promise<LocalState> {
  const v = await running();
  const models = v ? await localModels().catch((): LocalModel[] => []) : [];
  const memory = memoryGb();
  // One that finished is shown as done for a little while, then it's simply one of the models.
  for (const d of downloads.values()) if (d.state === "done" && Date.now() - (d.endedAt ?? 0) > 20_000) downloads.delete(d.model);
  return {
    ollama: v ? "running" : findOllama() ? "stopped" : "missing",
    ...(v ? { version: v } : lastWords() ? { problem: lastWords() } : {}),
    memory,
    ...(freeGb() === undefined ? {} : { free: freeGb() }),
    models,
    offers: offersFor(memory, models.map((m) => m.id)),
    downloads: [...downloads.values()].map(({ model, state, percent, status, problem }) => ({ model, state, percent, says: status, ...(problem ? { problem } : {}) })),
  };
}
