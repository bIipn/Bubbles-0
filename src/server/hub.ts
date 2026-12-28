import { randomBytes, timingSafeEqual } from "node:crypto";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import type { CallToolResult, Tool } from "@modelcontextprotocol/sdk/types.js";
import type { Mode, ProviderId, Thread } from "../shared/types.ts";
import { PROVIDERS, PROVIDER_NAME } from "../shared/types.ts";
import { VERSION } from "../shared/version.ts";
import { browserFree, doneWithBrowser, spotOnPage } from "./browser.ts";
import { computerTools, doneWithComputer, isComputerTool, onlyLooksAtComputer, spotOf, useComputer } from "./computer.ts";
import { callTool, connectedTools, toolTitle } from "./connections.ts";
import type { ConnectedTool } from "./connections.ts";
import { describe, moreAboutPage, readable } from "./describe.ts";
import { asRequest } from "../shared/words.ts";
import { bringOver, pick } from "./benches.ts";
import { askPerson, editKey, emitAll } from "./events.ts";
import { PersonError, once } from "./files.ts";
import { changeFact, forgetFact, saveFact, searchMemory } from "./memory.ts";
import { bridgeReadsMemory, getThread, heard, plainText } from "./store.ts";

// The hub is the one place every model reaches for shared tools: memory, the
// browser and every connection. Each command-line tool is pointed at it, so the
// person sets a thing up once and says yes or no in one place.

/** Made fresh each time the app starts, and only handed to the tools it starts. */
const secret = once("hub-secret", () => randomBytes(32).toString("hex"));
export const hubToken = () => secret;

export interface Caller {
  thread: Thread;
  provider: ProviderId;
  /** Which of that model's jobs this is. In a normal chat there's one, and it goes by the model's own name. */
  seat: string;
  signal?: AbortSignal;
}

// ── Memory tools ────────────────────────────────────────────────────────────

const text = (description: string) => ({ type: "string", description });
const loadFirst = { "anthropic/alwaysLoad": true };

const MEMORY_TOOLS: Tool[] = [
  {
    name: "memory_save",
    description:
      "Save one lasting fact to the memory every model in this app shares: who the person is, how they like things done, a decision, a deadline, how something is set up. One fact per call, in a full sentence that will make sense months from now. Never passwords, keys, card numbers or ID numbers.",
    inputSchema: {
      type: "object",
      properties: {
        text: text("The fact."),
        topic: text("Which file it belongs in, such as About me, Preferences, People, or a subject. Reuse a topic that exists."),
        everywhere: {
          type: "boolean",
          description: "True for facts about the person that matter in any project. False for this project only.",
        },
      },
      required: ["text", "everywhere"],
    },
    annotations: { title: "Save to memory", readOnlyHint: false, destructiveHint: false },
    _meta: loadFirst,
  },
  {
    name: "memory_search",
    description: "Look something up in shared memory before asking the person for it.",
    inputSchema: { type: "object", properties: { query: text("What to look for.") }, required: ["query"] },
    annotations: { title: "Search memory", readOnlyHint: true },
    _meta: loadFirst,
  },
  {
    name: "memory_update",
    description: "Correct a saved fact that has changed or was wrong.",
    inputSchema: {
      type: "object",
      properties: { find: text("Words from the saved fact."), to: text("What it should say now, as a full sentence.") },
      required: ["find", "to"],
    },
    annotations: { title: "Update memory", readOnlyHint: false, destructiveHint: false },
    _meta: loadFirst,
  },
  {
    name: "memory_forget",
    description: "Remove a saved fact. Use it when the person asks to forget something.",
    inputSchema: { type: "object", properties: { find: text("Words from the saved fact.") }, required: ["find"] },
    annotations: { title: "Forget", readOnlyHint: false, destructiveHint: false },
    _meta: loadFirst,
  },
  {
    name: "chat_history",
    description:
      "Read earlier messages of this chat in full, including ones written by other models. Use it when the part you were given was shortened.",
    inputSchema: {
      type: "object",
      properties: {
        contains: text("Only messages with these words."),
        last: { type: "number", description: "How many of the latest messages to return. 20 if left out." },
      },
    },
    annotations: { title: "Read this chat", readOnlyHint: true },
    _meta: loadFirst,
  },
];

function say(message: string, isError = false): CallToolResult {
  return { content: [{ type: "text", text: message }], isError };
}

const WRITES_MEMORY = new Set(["memory_save", "memory_update", "memory_forget"]);

function memoryTool(name: string, args: Record<string, unknown>, who: Caller): CallToolResult {
  if (WRITES_MEMORY.has(name) && !savesMemory(who)) return say("Another model is taking care of memory this time. Leave it out.");
  const by = PROVIDER_NAME[who.provider];
  const { projectId } = who.thread;
  switch (name) {
    case "memory_save": {
      const { file, already } = saveFact({
        text: String(args.text ?? ""),
        topic: typeof args.topic === "string" ? args.topic : undefined,
        scope: args.everywhere === false ? "project" : "everywhere",
        projectId,
        by,
      });
      emitAll({ type: "memory" });
      return say(already ? "That was already saved." : `Saved in ${file}.`);
    }
    case "memory_search": {
      const hits = searchMemory(String(args.query ?? ""), projectId);
      return say(hits.length ? hits.join("\n") : "Nothing saved about that.");
    }
    case "memory_update":
      changeFact(String(args.find ?? ""), String(args.to ?? ""), projectId, by);
      emitAll({ type: "memory" });
      return say("Updated.");
    case "memory_forget": {
      const gone = forgetFact(String(args.find ?? ""), projectId);
      emitAll({ type: "memory" });
      return say(`Forgotten: ${gone}`);
    }
    default: {
      const contains = String(args.contains ?? "").toLowerCase();
      const last = Math.min(Math.max(Number(args.last) || 20, 1), 100);
      // A swarm's helpers see the talk up to the message they work on. What the others make stays out of their sight.
      const upTo = workOf(who)?.upTo;
      const lines = heard(upTo === undefined ? who.thread.messages : who.thread.messages.slice(0, upTo))
        .map((m) => ({ who: m.role === "user" ? "Person" : PROVIDER_NAME[m.provider!], text: plainText(m) }))
        .filter((m) => m.text && (!contains || m.text.toLowerCase().includes(contains)))
        .slice(-last)
        .map((m) => `${m.who}: ${m.text}`);
      return say(lines.join("\n\n") || "No messages like that.");
    }
  }
}

// ── Who is at work ──────────────────────────────────────────────────────────

export interface AtWork {
  /** A stopped answer also stops what it was waiting on. */
  signal: AbortSignal;
  /** The answer being written, so a question to the person can be shown with it. */
  answer: string;
  /** Whose plan it runs on, the way accountKey() names it. */
  account: string;
  /** One of several at the same time, so it may look but change nothing out there. */
  onlyLooks: boolean;
  savesMemory: boolean;
  /** It answers a message that another app passed on through the bridge. Then it only answers. */
  bridged?: boolean;
  /** How far into the chat it may read. Everything, when left out. */
  upTo?: number;
  /** What a swarm's helpers made, for the one that puts it together. */
  versions?: Versions;
}
/** Files that were made apart from the project, by the letter they go by. */
export interface Versions {
  folder: string;
  made: Record<string, { dir: string; files: string[] }>;
}
/** Every answer being written right now. Kept by answers.ts. */
export const atWork = once("at-work", () => new Map<string, AtWork>());
export const workKey = (threadId: string, seat: string): string => `${threadId} ${seat}`;

type Who = Pick<Caller, "thread" | "provider" | "seat">;
const workOf = (who: Who) => atWork.get(workKey(who.thread.id, who.seat));
/** A helper that's done, or was stopped, has nothing left to change. */
const isOver = (who: Who): boolean => who.seat !== who.provider && !workOf(who);
const modeOf = (who: Who): Mode => (isOver(who) || workOf(who)?.onlyLooks ? "read" : who.thread.mode);
const savesMemory = (who: Who): boolean => !isOver(who) && (workOf(who)?.savesMemory ?? true);

// The browser shows one page at a time, and there's one mouse. An answer that starts
// using either keeps it until it's done, and any other that needs it waits its turn.

interface InLine {
  key: string;
  go: (yes: boolean) => void;
}
type Shared = "browser" | "computer";
const lines = once("shared-lines", () => ({ browser: { holder: "", line: [] as InLine[] }, computer: { holder: "", line: [] as InLine[] } }));

export function take(what: Shared, key: string, signal?: AbortSignal, longest = 5 * 60_000): Promise<boolean> {
  const it = lines[what];
  if (!it.holder || it.holder === key) {
    it.holder = key;
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    const giveUp = () => me.go(false);
    const timer = setTimeout(giveUp, longest);
    const me: InLine = {
      key,
      go: (yes) => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", giveUp);
        it.line = it.line.filter((x) => x !== me);
        resolve(yes);
      },
    };
    it.line.push(me);
    signal?.addEventListener("abort", giveUp, { once: true });
    if (signal?.aborted) giveUp();
  });
}

/** For when an answer is over: whoever is next in line gets what it had. */
export function letGo(key: string, answer?: string): void {
  if (answer) {
    doneWithComputer(answer);
    doneWithBrowser(answer);
  }
  for (const it of Object.values(lines)) {
    if (it.holder !== key) continue;
    it.holder = it.line[0]?.key ?? "";
    for (const x of it.line.filter((y) => y.key === it.holder)) x.go(true);
  }
}

// ── Putting versions together ───────────────────────────────────────────────

const TAKE_FILES: Tool = {
  name: "take_files",
  description: "Copy files from one of the versions into the project's folder, exactly as they are. Files with the same name are replaced. Use this instead of writing them out again.",
  inputSchema: {
    type: "object",
    properties: {
      version: text("The letter of the version or part."),
      files: { type: "array", items: { type: "string" }, description: "Which of its files or folders, as they were listed. Leave out for all of them." },
    },
    required: ["version"],
  },
  annotations: { title: "Copy files from a version", readOnlyHint: false, destructiveHint: false },
  _meta: loadFirst,
};

async function takeFiles(args: Record<string, unknown>, who: Caller): Promise<CallToolResult> {
  const versions = workOf(who)?.versions;
  if (!versions) return say("There are no versions to copy from.", true);
  if (modeOf(who) === "read") return say("This chat is set to Read only, so that isn't allowed. Say what you would do instead.", true);
  const letter = String(args.version ?? "").trim().replace(/^(version|part)\s+/i, "").toUpperCase();
  const made = versions.made[letter];
  if (!made) return say(`There's no version called ${letter || "that"}. There is: ${Object.keys(versions.made).join(", ")}.`, true);
  const files = pick(made.files, Array.isArray(args.files) ? args.files.map(String) : []);
  if (files.length === 0) return say("That version has no files. Its answer is all there is.", true);
  if (modeOf(who) === "ask") {
    const yes = await askPerson({
      thread: who.thread,
      provider: who.provider,
      answer: workOf(who)?.answer,
      title: `Put ${files.length === 1 ? files[0] : `${files.length} files`} in the project`,
      detail: files.join("\n"),
      key: editKey(versions.folder, files),
      signal: who.signal,
    });
    if (!yes) return say("The person said no. Don't try it another way. Ask what they'd like instead.", true);
  }
  await bringOver(made.dir, versions.folder, files);
  return say(`Copied into the project: ${files.join(", ")}`);
}

// ── What needs a yes ────────────────────────────────────────────────────────

const LOOKING = new Set([
  "browser_navigate",
  "browser_navigate_back",
  "browser_tabs",
  "browser_hover",
  "browser_resize",
  "browser_close",
  "browser_emulate_media",
]);
/** These can take anything on the page or this computer, so each one is shown. */
const EVERY_TIME = new Set(["browser_evaluate", "browser_file_upload", "browser_drop"]);

export type Rule = "go" | "ask" | "ask_every_time" | "no";

export function ruleFor(t: ConnectedTool, mode: Mode): Rule {
  const isBrowser = t.connection.kind === "browser";
  if (isBrowser && EVERY_TIME.has(t.tool.name)) return mode === "read" ? "no" : "ask_every_time";
  const onlyLooks = t.tool.annotations?.readOnlyHint === true || (isBrowser && LOOKING.has(t.tool.name));
  if (onlyLooks) return "go";
  if (mode === "read") return "no";
  if (mode === "ask") return "ask";
  // Hands-free: go ahead, unless a service itself marks the action as destructive.
  return !isBrowser && t.tool.annotations?.destructiveHint === true ? "ask_every_time" : "go";
}

// ── The two things a model can do ───────────────────────────────────────────

/** Saving a page to a file would go around what's hidden from it, so that choice isn't offered. */
function withoutFilename(schema: Tool["inputSchema"]): Tool["inputSchema"] {
  const { filename: _, ...properties } = schema.properties ?? {};
  return { ...schema, properties };
}

/** Several at once can't share one mouse, so then nobody gets it. */
const mayUseComputer = (who: Who): boolean => who.thread.hands?.includes("computer") === true && !isOver(who) && !workOf(who)?.onlyLooks;

/** All that an answer to another app's question may use here: it can read back its own chat, and look in memory when the person allows that. */
const forBridge = (name: string): boolean => name === "chat_history" || (name === "memory_search" && bridgeReadsMemory());
/**
 * True while a chat's newest question is one that another app passed on. It holds
 * after the answer is over too, so a tool that is slow to hang up gets no more
 * then than it had while it was answering.
 */
const bridged = (who: Who): boolean => workOf(who)?.bridged ?? Boolean(who.thread.messages.findLast((m) => m.role === "user")?.via);

export async function listForModel(who: Who): Promise<Tool[]> {
  if (bridged(who)) return MEMORY_TOOLS.filter((t) => forBridge(t.name));
  const shared = await connectedTools();
  return [
    ...MEMORY_TOOLS.filter((t) => savesMemory(who) || !WRITES_MEMORY.has(t.name)),
    ...(workOf(who)?.versions && modeOf(who) !== "read" ? [TAKE_FILES] : []),
    ...(mayUseComputer(who) ? computerTools(modeOf(who) !== "read") : []),
    ...shared
      .filter((t) => ruleFor(t, modeOf(who)) !== "no")
      .map((t) => ({
        name: t.name,
        title: t.tool.title ?? t.tool.annotations?.title,
        description: t.connection.kind === "browser" ? t.tool.description : `${t.connection.name}: ${t.tool.description ?? t.tool.name}`,
        inputSchema: t.connection.kind === "browser" ? withoutFilename(t.tool.inputSchema) : t.tool.inputSchema,
        annotations: t.tool.annotations,
      })),
  ];
}

async function computerFor(name: string, args: Record<string, unknown>, who: Caller): Promise<CallToolResult> {
  if (!mayUseComputer(who)) return say("The person hasn't turned computer access on for this chat. They can, under the message box.", true);
  const mode = modeOf(who);
  const asks = mode === "ask" && !onlyLooksAtComputer(name) && !who.thread.allowed.includes("computer");
  if (!onlyLooksAtComputer(name)) {
    if (mode === "read") return say("This chat is set to Read only, so you can look at the screen but not touch it.", true);
    if (asks) {
      const d = describe(name, args);
      const yes = await askPerson({
        thread: who.thread,
        provider: who.provider,
        answer: workOf(who)?.answer,
        title: asRequest(d.title),
        detail: d.detail,
        key: "computer",
        screen: spotOf(args),
        signal: who.signal,
      });
      if (!yes) return say("The person said no. Don't try it another way. Ask what they'd like instead.", true);
    }
  }
  if (!(await take("computer", workKey(who.thread.id, who.seat), who.signal))) return say("Another answer is still using the computer. Carry on without it, and say so.", true);
  return useComputer(name, args, { thread: who.thread, provider: who.provider, answer: workOf(who)?.answer ?? "", signal: who.signal, answered: asks });
}

export async function callForModel(name: string, args: Record<string, unknown>, who: Caller): Promise<CallToolResult> {
  try {
    // Asked for by name without being offered: the answer is still no.
    if (bridged(who) && !forBridge(name)) return say("This question came from another app, so all that goes back is your answer. Say what you would have done.", true);
    if (MEMORY_TOOLS.some((t) => t.name === name)) return memoryTool(name, args, who);
    if (name === TAKE_FILES.name) return await takeFiles(args, who);
    if (isComputerTool(name)) return await computerFor(name, args, who);

    const t = (await connectedTools()).find((x) => x.name === name);
    if (!t) return say(`There's no tool called ${name}. The connection may be off.`, true);

    const rule = ruleFor(t, modeOf(who));
    if (rule === "no") {
      return who.thread.mode === "read"
        ? say("This chat is set to Read only, so that isn't allowed. Say what you would do instead.", true)
        : say("Several models are at work at once, so nobody can change anything out there right now. Say what you would do instead.", true);
    }
    if (rule !== "go") {
      const d = describe(t.name, args);
      const isBrowser = t.connection.kind === "browser";
      const key = rule === "ask_every_time" ? undefined : isBrowser ? "browser" : `tool:${t.name}`;
      const spot = isBrowser && !(key && who.thread.allowed.includes(key)) ? await spotOnPage(args) : undefined;
      const yes = await askPerson({
        thread: who.thread,
        provider: who.provider,
        answer: workOf(who)?.answer,
        title: isBrowser ? asRequest(d.title) : `Use ${t.connection.name}: ${toolTitle(t.tool)}`,
        detail: [d.detail ?? (isBrowser ? moreAboutPage(args) : readable(args)), spot?.says].filter(Boolean).join("\n\n") || undefined,
        key,
        screen: spot?.screen,
        signal: who.signal,
      });
      if (!yes) return say("The person said no. Don't try it another way. Ask what they'd like instead.", true);
    }
    const { filename: _, ...rest } = args;
    const isBrowser = t.connection.kind === "browser";
    // Only an answer that will be over at some point can be given the browser to keep.
    if (isBrowser && workOf(who) && !(await take("browser", workKey(who.thread.id, who.seat), who.signal))) {
      return say("Another answer is still using the browser. Carry on without it, and say so.", true);
    }
    const answer = workOf(who)?.answer;
    const waited = isBrowser && answer ? await browserFree({ thread: who.thread, provider: who.provider, answer }, who.signal) : false;
    const forModel = { thread: who.thread, provider: who.provider, answer, signal: who.signal };
    const result = await callTool(t.connection.id, t.tool.name, isBrowser ? rest : args, { signal: who.signal, forModel });
    if (waited) result.content = [{ type: "text", text: "The person took over the browser for a while just before this, so the page may not be the one you remember." }, ...(result.content ?? [])];
    return result;
  } catch (e) {
    return say(e instanceof Error ? e.message : String(e), true);
  }
}

// ── The address the command-line tools connect to ───────────────────────────

function sameSecret(given: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(`Bearer ${secret}`);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** When each seat last asked what tools a chat has. */
const lastListed = once("tools-listed", () => new Map<string, number>());
/** The names of the tools each seat was given then. */
const lastOffered = once("tools-offered", () => new Map<string, Set<string>>());

/**
 * True when a tool by this name is one this chat's hub gave that seat. A model's
 * own tool says in its own words what a step is, and some of those words are the
 * model's. That a name is on this list is the one thing a model can't make up.
 */
export const wasOffered = (threadId: string, seat: string, tool: string): boolean => lastOffered.get(workKey(threadId, seat))?.has(tool) === true;

/** Waits until a model has loaded the tools here, so its first move can already use them. */
export async function toolsLoaded(threadId: string, seat: string, since: number, longest = 4000): Promise<void> {
  const until = Date.now() + longest;
  while (Date.now() < until && (lastListed.get(workKey(threadId, seat)) ?? 0) < since) {
    await new Promise((r) => setTimeout(r, 40));
  }
}

export async function serveHub(req: Request): Promise<Response> {
  if (!sameSecret(req.headers.get("authorization") ?? "")) return new Response("Not allowed", { status: 401 });
  if (req.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });

  const provider = req.headers.get("x-bubbles-model") as ProviderId;
  if (!PROVIDERS.includes(provider)) return new Response("Unknown model", { status: 400 });
  let thread: Thread;
  try {
    thread = getThread(req.headers.get("x-bubbles-chat") ?? "");
  } catch (e) {
    return new Response(e instanceof PersonError ? e.message : "Unknown chat", { status: 404 });
  }

  const seat = req.headers.get("x-bubbles-seat") ?? provider;
  if (seat !== provider && !seat.startsWith(`${provider}:`)) return new Response("Unknown seat", { status: 400 });

  const server = new Server({ name: "bubbles", version: VERSION }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    const tools = await listForModel({ thread, provider, seat });
    lastOffered.set(workKey(thread.id, seat), new Set(tools.map((t) => t.name)));
    lastListed.set(workKey(thread.id, seat), Date.now());
    return { tools };
  });
  server.setRequestHandler(CallToolRequestSchema, async (r, extra) => {
    const stopped = atWork.get(workKey(thread.id, seat))?.signal;
    const signal = stopped ? AbortSignal.any([stopped, extra.signal]) : extra.signal;
    return callForModel(r.params.name, r.params.arguments ?? {}, { thread, provider, seat, signal });
  });
  // One short-lived server per request: nothing to keep in step between them.
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  await server.connect(transport);
  return transport.handleRequest(req);
}
