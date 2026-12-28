import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Mode, ModelInfo, ProviderStatus, ToolPart } from "../../shared/types.ts";
import { VERSION } from "../../shared/version.ts";
import { asRequest } from "../../shared/words.ts";
import { accountKey } from "../accounts.ts";
import type { Job } from "../answers.ts";
import { bareName, describe, isOurs, readable } from "../describe.ts";
import type { Described } from "../describe.ts";
import { askPerson, editKey } from "../events.ts";
import { APP, LimitError, PersonError, ensureDir, once, realOf } from "../files.ts";
import { toolsLoaded, wasOffered } from "../hub.ts";
import { getSettings } from "../store.ts";
import { KEPT_PRIVATE, RpcError, RpcProcess, TERMINAL, findProgram, forAccount, keptPrivate, privatePlaces, reachOfCommand, step, toolEnv, track } from "./common.ts";

// Copilot runs through GitHub's own Copilot CLI, signed in by the person, on
// their Copilot plan. The CLI speaks the Agent Client Protocol, which GitHub
// documents for apps that start it themselves: `copilot --acp`.
//
// What is particular to it, each seen with the real tool:
//  - What a chat may do is partly fixed when the tool starts. So there are two
//    copies: one that only looks, started with writing and commands denied, and
//    one that works. Each account has its own.
//  - Every step it wants a yes for is sent here, in every mode, and this app
//    answers by its own rules. Copilot has a reviewer of its own for working
//    hands-free ("Assisted"), but with it a command that only reads runs
//    without anyone seeing it first, also one that reads a key. So it isn't used.
//  - Its rules for files don't reach its commands, and it has no fence that
//    works on every computer. So a command runs unasked only when it is a plain
//    look inside the project (reach.ts), and one that gets to the sign-ins by
//    any path is refused before anyone is asked.
//  - It shows a command by the command's own text, which is the model's. What a
//    step is called is therefore never taken as proof of what it is.
//  - It takes no instructions apart from the message, so this app's go after
//    the message, and again whenever they change. After, because Copilot names
//    its copy of a chat by how the first message starts.
//  - A request that fails ends as an ordinary answer that says "Error: …".

const HERE = "github.com/copilot";

type Kind = "looks" | "works";
const kindFor = (mode: Mode): Kind => (mode === "read" ? "looks" : "works");

interface Live {
  account: string;
  kind: Kind;
  /** For a swarm's helpers. It does without GitHub's own connections, and says it isn't a person typing. */
  alone: boolean;
  rpc?: RpcProcess;
  opening?: Promise<RpcProcess>;
  jobs: Map<string, Turn>;
  /** The chats this copy has open, by Copilot's id for them. */
  open: Map<string, Open>;
}
interface Open {
  /** The instructions it was last given, as a short mark of them. */
  told?: string;
  /** Its permissions were set to ask about every step, whatever the person's own setting for Copilot is. */
  asks?: boolean;
  model?: string;
  /** Tokens read and written since this copy opened the chat. Copilot counts them up, and never per answer. */
  read: number;
  written: number;
}
interface Turn {
  job: Job;
  calls: Map<string, any>;
  speaking: boolean;
  /** What went wrong, when Copilot said so in the middle of an answer. */
  failed?: string;
  /** Something was refused, and why: by the person, by Read only, or because it is kept private. Copilot ends its answer there. */
  refused?: "no" | "read" | "private";
}

const copies = once("copilot", () => new Map<string, Live>());
/** Which versions an account can pick from, as its last chat said. Kept so that looking doesn't open a chat each time. */
const versions = once("copilot-models", () => new Map<string, ModelInfo[]>());

function copyFor(account: string, kind: Kind, alone = false): Live {
  const key = `${accountKey("copilot", account)} ${kind}${alone ? " alone" : ""}`;
  let live = copies.get(key);
  if (!live) copies.set(key, (live = { account, kind, alone, jobs: new Map(), open: new Map() }));
  return live;
}

// ── Starting it ─────────────────────────────────────────────────────────────

/** A file with no model providers in it. Copilot is pointed at this one, so that only GitHub's own models answer. */
function noProviders(): string {
  const file = path.join(APP, "copilot-providers.json");
  if (!fs.existsSync(file)) {
    ensureDir(APP);
    fs.writeFileSync(file, "{}\n", { mode: 0o600 });
  }
  return file;
}

/** Settings that would have Copilot answer as someone else, or bill a key in place of the plan. */
const notForCopilot = (name: string): boolean =>
  name === "GH_TOKEN" || name === "GITHUB_TOKEN" || name === "COPILOT_ALLOW_ALL" || name === "COPILOT_OFFLINE" || name === "COPILOT_PROVIDERS_CONFIG" || name.startsWith("COPILOT_PROVIDER_");

/**
 * What Copilot is started with. It answers from the account that was signed in
 * with `copilot login`: a GitHub token meant for other tools isn't passed on,
 * nor is a model provider with a key of its own, nor a setting that lets every
 * tool run without asking. What the person put in this app's own settings for
 * it is kept, which is how someone points it at a model server of their own.
 */
export function copilotEnv(account: string, given: Record<string, string> = toolEnv("copilot", account)): Record<string, string> {
  const own = getSettings().tools?.copilot?.env ?? {};
  const env = Object.fromEntries(Object.entries(given).filter(([name]) => name in own || !notForCopilot(name)));
  if (!("COPILOT_PROVIDER_BASE_URL" in own) && !("COPILOT_PROVIDERS_CONFIG" in own)) env.COPILOT_PROVIDERS_CONFIG = noProviders();
  return env;
}

/** A path as one of Copilot's rules names it. Its *, ? and [ would be patterns, so they are bracketed. */
export const rulePattern = (p: string, folder: boolean): string => p.replace(/[*?[]/g, "[$&]") + (folder ? `${path.sep}**` : "");

/** Rules that keep its file tools out of the places where sign-ins and keys are kept. */
function privateDenials(): string[] {
  return privatePlaces().flatMap(({ path: p, folder }) => [`--deny-tool=read(${rulePattern(p, folder)})`, `--deny-tool=write(${rulePattern(p, folder)})`]);
}

/** A copy that only looks can't write files or run commands, whatever the person once allowed in a terminal. */
const LOOKS_ONLY = ["--deny-tool=write", "--deny-tool=shell"];

async function open(live: Live): Promise<RpcProcess> {
  if (live.rpc?.alive) return live.rpc;
  live.opening ??= (async () => {
    const program = findProgram("copilot");
    if (!program) throw new PersonError("Copilot CLI isn't installed yet. Open Accounts to see how to add it.");
    const args = ["--acp", "--stdio", ...(live.kind === "looks" ? LOOKS_ONLY : []), ...privateDenials(), ...(live.alone ? ["--disable-builtin-mcps"] : [])];
    const rpc = track(new RpcProcess("Copilot", program, args, copilotEnv(live.account)));
    rpc.onNotice = (method, p) => notice(live, method, p);
    rpc.onRequest = (method, p) => question(live, method, p);
    rpc.onExit = () => {
      live.rpc = undefined;
      live.open.clear();
    };
    await rpc.request(
      "initialize",
      {
        protocolVersion: 1,
        // A chat here is a person typing. A swarm's helper is the app passing a job on, and says so.
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false, _meta: { [HERE]: { interactive: !live.alone } } },
        clientInfo: { name: "bubbles", title: "Bubbles", version: VERSION },
      },
      30_000,
    );
    live.rpc = rpc;
    return rpc;
  })().finally(() => (live.opening = undefined));
  return live.opening;
}

/** Starts Copilot fresh next time, so it notices what changed: connections, or who is signed in. */
export function restartCopilot(): void {
  for (const live of copies.values()) if (live.jobs.size === 0) live.rpc?.close();
}

/** Signs an account out, the way Copilot's own /logout does. */
export async function copilotSignOut(account: string): Promise<void> {
  if (!findProgram("copilot")) return;
  const live = copyFor(account, "works");
  try {
    const rpc = await open(live);
    await rpc.request("logout", {}, 20_000);
  } catch {
    // Not signed in, or a version without it. The account's folder goes either way.
  }
  // Its folder is about to be removed, so wait until every copy has let go of it.
  await Promise.all([...copies.values()].filter((copy) => copy.account === account).map((copy) => copy.rpc?.close()));
  versions.delete(accountKey("copilot", account));
}

// ── One answer ──────────────────────────────────────────────────────────────

const mark = (text: string): string => crypto.createHash("sha256").update(text).digest("hex").slice(0, 16);

/** Its model list, in this app's terms. "Auto" is Copilot picking for itself. */
function modelsFrom(state: any): ModelInfo[] {
  return ((state?.availableModels ?? []) as any[]).map((m) => ({
    id: String(m.modelId),
    name: String(m.name ?? m.modelId),
    ...(m.description && m.description !== m.name ? { note: String(m.description) } : {}),
    isDefault: m.modelId === state?.currentModelId,
  }));
}

export async function copilot(job: Job): Promise<void> {
  const live = copyFor(job.account, kindFor(job.mode), job.helper);
  const rpc = await open(live);
  const setup = {
    cwd: job.folder,
    mcpServers: [{ type: "http", name: "bubbles", url: job.hub.url, headers: Object.entries(job.hub.headers).map(([name, value]) => ({ name, value })) }],
  };

  const began = Date.now();
  let sessionId: string | undefined;
  let prompt = job.prompt;
  if (job.session && live.open.has(job.session)) sessionId = job.session;
  if (job.session && !sessionId) {
    try {
      // The other copy may still have it open, after a change between Read only and the rest.
      for (const other of copies.values()) {
        if (other === live || !other.open.has(job.session) || !other.rpc?.alive) continue;
        await other.rpc.request("session/close", { sessionId: job.session }, 20_000).catch(() => {});
        other.open.delete(job.session);
      }
      const loaded = await rpc.request("session/load", { sessionId: job.session, ...setup }, 60_000);
      sessionId = job.session;
      live.open.set(sessionId, { model: loaded?.models?.currentModelId, read: 0, written: 0 });
      await toolsLoaded(job.thread.id, job.seat, began);
    } catch (e) {
      console.warn("Copilot couldn't reopen its copy of a chat, so it was given the whole chat again:", (e as Error).message);
      prompt = job.fullPrompt;
    }
  }
  if (!sessionId) {
    const made = await rpc.request("session/new", setup, 60_000).catch((e) => explain(e, live));
    sessionId = made.sessionId as string;
    live.open.set(sessionId, { model: made.models?.currentModelId, read: 0, written: 0 });
    if (made.models?.availableModels?.length) versions.set(accountKey("copilot", job.account), modelsFrom(made.models));
    await toolsLoaded(job.thread.id, job.seat, began);
  }
  const state = live.open.get(sessionId)!;

  if (job.choice.model && job.choice.model !== state.model) {
    await rpc.request("session/set_config_option", { sessionId, configId: "model", value: job.choice.model }, 20_000).catch((e) => {
      throw new PersonError(`Copilot can't use that model: ${(e as Error).message}`);
    });
    state.model = job.choice.model;
  }
  // Every step that needs a yes comes here, also when the person's own Copilot is set to allow everything.
  if (!state.asks) {
    await rpc.request("session/set_config_option", { sessionId, configId: "allow_all", value: "off" }, 20_000).catch(() => {});
    state.asks = true;
  }

  // Its instructions go with the message: at the start of a chat, and again once they have changed.
  const told = mark(job.instructions);
  const text = state.told === told ? prompt : `${prompt}\n\n<bubbles_instructions>\n${job.instructions}\n</bubbles_instructions>`;
  state.told = told;

  const turn: Turn = { job, calls: new Map(), speaking: false };
  live.jobs.set(sessionId, turn);
  job.out.session = sessionId;
  const stop = () => rpc.notify("session/cancel", { sessionId });
  job.signal.addEventListener("abort", stop, { once: true });
  if (job.signal.aborted) stop();

  try {
    const asked = rpc.request("session/prompt", { sessionId, prompt: [{ type: "text", text }] });
    const cancelled = new Promise<{ stopReason: string }>((r) =>
      job.signal.addEventListener("abort", () => setTimeout(() => r({ stopReason: "cancelled" }), 4000).unref?.(), { once: true }),
    );
    const { stopReason, usage } = (await Promise.race([asked, cancelled]).catch((e) => explain(e, live))) as { stopReason: string; usage?: { inputTokens?: number; outputTokens?: number } };
    // Copilot gives a running total for the chat since this copy opened it. What this answer used is how far it moved.
    const [read, written] = [usage?.inputTokens ?? state.read, usage?.outputTokens ?? state.written];
    job.out.used(read - state.read, written - state.written);
    [state.read, state.written] = [Math.max(read, state.read), Math.max(written, state.written)];
    if (job.signal.aborted) return;
    if (turn.failed) explain(new Error(turn.failed), live);
    if (stopReason === "refusal") throw new PersonError("Copilot declined to answer that.");
    if (stopReason === "max_tokens") job.out.note("Copilot reached the end of what it can write in one answer.");
    // After a no, Copilot says nothing more. Without this the answer would just end.
    if (turn.refused && !said(job)) job.out.note(STOPPED[turn.refused]);
  } finally {
    live.jobs.delete(sessionId);
    job.signal.removeEventListener("abort", stop);
  }
}

/** What a step that wasn't allowed says. A rule that said no outside Read only is one that guards a private place. */
const REFUSED = { no: "You said no.", read: "This chat is set to Read only.", private: KEPT_PRIVATE };

const STOPPED = {
  no: "Copilot stopped there. Tell it what you'd like instead.",
  read: "This chat is set to Read only, so Copilot stopped there.",
  private: "That is where sign-ins and keys are kept, which no model here may open. Copilot stopped there.",
};

/** True when the answer ends in words, and not in a step. */
const said = (job: Job): boolean => job.out.message.parts.at(-1)?.type === "text";

function explain(e: unknown, live: Live): never {
  const message = [(e as Error)?.message, typeof (e as RpcError)?.data === "string" ? (e as RpcError).data : ""].filter(Boolean).join(": ");
  if (e instanceof PersonError) throw e;
  if (/authentication required|not signed in|not logged in|no auth|401|unauthorized/i.test(message)) {
    live.rpc?.close(); // So it looks again once the person has signed in.
    throw new PersonError(`This Copilot account isn't signed in. Open Accounts and press Sign in, or run this in ${TERMINAL}: ${forAccount("copilot login", "copilot", live.account)}`);
  }
  if (/rate limit|usage limit|quota|\b429\b|\b402\b|too many requests|limit reached|out of (credits|requests)|additional usage|plan[^.]{0,40}(used|exceeded)/i.test(message)) {
    throw new LimitError("You've used up your Copilot plan's limit for now.");
  }
  throw new PersonError(message.replace(/^Error:\s*/, "") || "Copilot stopped before it finished.");
}

// ── What Copilot says while it works ────────────────────────────────────────

/** A tool from a connection, the way Copilot names it: the connection, a dash, the tool. */
const ofConnection = (name: string): RegExpMatchArray | null => name.match(/^([a-z0-9_.]+)-([a-z0-9_.-]+)$/i);

/**
 * What it is calling. For a connection's tool, the first thing Copilot says of a
 * step is the tool's own name ("bubbles-memory_save"). Later it uses the title
 * the connection gave it ("Save to memory"), so the first one is kept.
 */
const nameOf = (call: any): string => String(call.name ?? call.title ?? "tool");

function fileOf(call: any): string | undefined {
  const diff = (call.content ?? []).find((c: any) => c.type === "diff");
  const input = call.rawInput ?? {};
  return diff?.path ?? call.locations?.[0]?.path ?? input.path ?? input.fileName;
}

function describeCall(call: any, folder: string): Described {
  const name = nameOf(call);
  const input = call.rawInput ?? {};
  // A command is shown by its own text, which could begin like one of this app's tools. Only a connection's tool is one.
  if (call.kind === "other" && isOurs(name)) return describe(name, input, folder);
  const diff = (call.content ?? []).find((c: any) => c.type === "diff");
  const file = fileOf(call);
  switch (call.kind) {
    case "execute":
      if (input.command) return describe("Bash", { command: String(input.command) }, folder);
      break;
    case "read":
      if (file) return describe("Read", { path: file }, folder);
      break;
    case "edit": {
      const isNew = diff ? !diff.oldText : input.file_text !== undefined;
      const new_text = diff?.newText ?? input.new_str ?? input.file_text;
      if (file) return describe(isNew ? "Write" : "Edit", { path: file, old_text: diff?.oldText ?? input.old_str, new_text, content: new_text }, folder);
      break;
    }
    case "search":
      if (input.pattern ?? input.query) return describe("Grep", { pattern: input.pattern ?? input.query }, folder);
      break;
    case "fetch":
      if (input.url) return describe("WebFetch", { url: input.url }, folder);
      break;
  }
  const from = call.kind === "other" || !call.kind ? ofConnection(name) : null;
  if (from) return describe(`mcp__${from[1]}__${from[2]}`, input, folder);
  return { title: String(call.title ?? "Worked on it").replace(/[`]/g, ""), source: call.kind === "execute" ? "command" : "other" };
}

const STATUS: Record<string, ToolPart["status"]> = { pending: "running", in_progress: "running", completed: "done", failed: "failed" };

/** Copilot ends what a command printed with a line about the shell it ran in. */
const SHELL_NOTE = /\n?<shellId: \S+ (?:completed|exited|finished)[^>]*>\s*$/;

function output(call: any): string | undefined {
  // Until a tool has started, its "content" is only a description of it.
  if (!call.status || call.status === "pending") return undefined;
  const raw = call.rawOutput;
  const text = (call.content ?? [])
    .map((c: any) => (c.type === "content" ? (c.content?.type === "text" ? c.content.text : c.content?.type === "image" ? "[picture]" : "") : ""))
    .filter(Boolean)
    .join("\n");
  const words = text || (typeof raw?.content === "string" ? raw.content : typeof raw?.message === "string" ? raw.message : "");
  return words.replace(SHELL_NOTE, "").trim() || undefined;
}

function notice(live: Live, method: string, p: any): void {
  if (method !== "session/update") return;
  const turn = live.jobs.get(p?.sessionId);
  // With nobody waiting, this is an old chat being read back in as it's reopened.
  if (!turn) return;
  const { out, folder } = turn.job;
  const u = p.update;
  switch (u.sessionUpdate) {
    case "agent_message_chunk": {
      if (u.content?.type !== "text") return;
      // The model's words carry the id of its message. Lines without one are the tool's own remarks.
      if (!u.messageId) {
        const remark = String(u.content.text);
        if (/^Error:/i.test(remark)) turn.failed = remark;
        else if (!/^Info:/i.test(remark)) out.note(remark);
        return;
      }
      if (!turn.speaking) out.gap();
      turn.speaking = true;
      out.text(u.content.text);
      return;
    }
    case "agent_thought_chunk":
      if (u.content?.type === "text") out.thinking(u.content.text);
      return;
    case "tool_call":
    case "tool_call_update": {
      turn.speaking = false;
      const before = turn.calls.get(u.toolCallId);
      const call: any = { ...before, ...Object.fromEntries(Object.entries(u).filter(([, v]) => v != null)) };
      call.name = before?.name ?? u.title;
      turn.calls.set(u.toolCallId, call);
      const status = STATUS[call.status] ?? "running";
      const code = call.rawOutput?.code;
      const refused = status === "failed" && (code === "denied" || code === "rejected");
      out.tool({
        id: u.toolCallId,
        // Copilot puts every refusal down to "the user" or to a rule. Here it is said as it was.
        output: refused ? (turn.job.mode === "read" ? REFUSED.read : REFUSED[turn.refused ?? "private"]) : output(call),
        ...describeCall(call, folder),
        status: refused ? "denied" : status,
      });
      return;
    }
  }
}

// ── When Copilot needs a yes ────────────────────────────────────────────────

/**
 * One of this app's own tools, for certain. Copilot calls a connection's tool
 * "<connection>-<tool>" and marks it as neither a command nor a file step. A
 * command's name is its own text, which a model can start with the same
 * letters, so the name alone proves nothing: the kind has to fit, and the tool
 * has to be one the hub gave this very answer.
 */
function isHubTool(job: Job, call: any, name: string): boolean {
  const tool = call.kind === "other" ? name.match(/^bubbles-([\w.-]+)$/)?.[1] : undefined;
  return tool !== undefined && wasOffered(job.thread.id, job.seat, tool);
}

/** True for a file in the folder, or in one of the others this job may read. */
function mayRead(job: Job, file: string | undefined): boolean {
  if (!file) return false;
  const real = realOf(path.resolve(job.folder, file));
  return [job.folder, ...(job.look ?? [])].some((dir) => {
    const inside = path.relative(realOf(dir), real);
    return inside === "" || (!inside.startsWith("..") && !path.isAbsolute(inside));
  });
}

async function question(live: Live, method: string, p: any): Promise<unknown> {
  if (method !== "session/request_permission") throw new RpcError({ code: -32601, message: `${method} isn't supported here` });
  const turn = live.jobs.get(p.sessionId);
  const pick = (kind: string) => p.options?.find((o: any) => o.kind === kind)?.optionId;
  // "Always allow" is never picked: that would save a rule in Copilot's own settings, which is the person's to do.
  const say = (yes: boolean, why: Turn["refused"] = "no") => {
    const optionId = yes ? pick("allow_once") : (pick("reject_once") ?? pick("reject_always"));
    if (!yes && turn) turn.refused = why;
    return { outcome: optionId ? { outcome: "selected", optionId } : { outcome: "cancelled" } };
  };
  if (!turn) return say(false);
  const { job } = turn;

  const known = turn.calls.get(p.toolCall?.toolCallId);
  const call = { ...known, ...p.toolCall, name: known?.name ?? p.toolCall?.title };
  const name = nameOf(call);
  const input = call.rawInput ?? {};
  if (isHubTool(job, call, name)) return say(true); // The hub asks for itself.
  const file = fileOf(call);
  const command = typeof input.command === "string" ? input.command : undefined;
  const reach = command === undefined ? undefined : reachOfCommand(command, job.folder, job.look);
  // Sign-ins and keys stay out of reach in every mode, and nobody is asked: by a file's real place, and by
  // whatever path a command takes to get there.
  if ((file && keptPrivate(path.resolve(job.folder, file))) || reach === "private") return say(false, "private");

  const looksOnly = p._meta?.[HERE]?.readOnly === true;
  if (call.kind === "read" && mayRead(job, file)) return say(true);
  if (job.mode === "read") return say(false, "read");
  if (job.own && call.kind === "edit") return say(editKey(job.folder, [file]) !== undefined);
  // Any other connection is out of bounds for a swarm's helper.
  const connection = call.kind === "other" ? ofConnection(name) : null;
  if (job.helper && connection) return say(false);
  // A plain look inside the project, such as ls or git status, runs without a question, as it does in the other
  // tools. Copilot says which commands only look, and this app that they stay inside. Anything else is asked about.
  if (looksOnly && call.kind === "execute" && reach === "inside") return say(true);
  // Hands-free: files in the project's folder are changed without asking. A command that changes something is still asked about.
  if (job.mode === "auto" && call.kind === "edit" && editKey(job.folder, [file]) !== undefined) return say(true);

  // For a connection's tool, the question is put in the words the connection itself has for it.
  const d = connection && p.toolCall?.title ? { title: `${connection[1]}: ${p.toolCall.title}`, detail: readable(input) } : describeCall({ ...call, title: known?.title ?? call.title }, job.folder);
  const yes = await askPerson({
    thread: job.thread,
    provider: "copilot",
    answer: job.out.message.id,
    title: asRequest(d.title),
    detail: d.detail ?? (command ? undefined : readable(input)),
    key: call.kind === "edit" ? editKey(job.folder, [file]) : command ? `run:${command}` : `copilot:${bareName(name)}`,
    signal: job.signal,
  });
  return say(yes);
}

// ── Is it ready, and what can it run ────────────────────────────────────────

const ABOUT = "Copilot runs on your GitHub Copilot plan, the free one included, through GitHub's own Copilot CLI.";
/**
 * Shown while it's ready. GitHub can bill for use beyond the plan's allowance when the person has turned that on,
 * and that switch is on GitHub's side, where this app can't see it. So the app says so, and links to it.
 */
const BEYOND =
  "Answers count against your Copilot plan's monthly allowance. If you turned on additional usage in your GitHub settings, GitHub charges for what goes over it. Bubbles can't see that setting.";
const SETTINGS = { label: "Your Copilot settings on GitHub", url: "https://github.com/settings/copilot" };

export async function copilotStatus(using: string): Promise<ProviderStatus> {
  if (!findProgram("copilot")) {
    return { id: "copilot", state: "missing", models: [], help: `${ABOUT} Install it, then sign in with your GitHub account.`, commands: [step("copilot", "install"), step("copilot", "signIn", using)] };
  }
  const key = accountKey("copilot", using);
  const own = getSettings().tools?.copilot?.ownServer === true;
  const live = copyFor(using, "works");
  const signedOut = (): ProviderStatus => {
    live.rpc?.close(); // So it looks again once the person has signed in.
    versions.delete(key);
    return { id: "copilot", state: "signed_out", models: [], help: `Sign in with your GitHub account. It opens in ${TERMINAL}, in Copilot CLI itself.`, commands: [step("copilot", "signIn", using)] };
  };
  try {
    const rpc = await open(live);
    // Asking whether it's signed in opens nothing. Its list of models needs a chat, which is opened once and closed again.
    if (!own) {
      const in_ = await rpc.request("authenticate", { methodId: "copilot-login" }, 30_000).then(
        () => true,
        (e) => (/authentication required/i.test(String((e as Error).message)) ? false : Promise.reject(e)),
      );
      if (!in_) return signedOut();
    }
    if (!versions.has(key)) {
      const made = await rpc.request("session/new", { cwd: os.tmpdir(), mcpServers: [] }, 60_000);
      versions.set(key, modelsFrom(made.models));
      await rpc.request("session/close", { sessionId: made.sessionId }, 20_000).catch(() => {});
    }
    // Someone who points it at a server of their own isn't on a GitHub plan at all.
    return { id: "copilot", state: "ready", models: versions.get(key) ?? [], ...(own ? {} : { help: BEYOND, link: SETTINGS }) };
  } catch (e) {
    if (/authentication required/i.test(String((e as Error).message))) return signedOut();
    return { id: "copilot", state: "error", models: [], help: `Copilot didn't start: ${(e as Error).message}` };
  }
}
