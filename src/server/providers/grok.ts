import type { Mode, ModelInfo, ProviderStatus, ToolPart } from "../../shared/types.ts";
import { accountKey } from "../accounts.ts";
import type { Job } from "../answers.ts";
import { bareName, describe, isOurs, readable } from "../describe.ts";
import { VERSION } from "../../shared/version.ts";
import { asRequest } from "../../shared/words.ts";
import type { Described } from "../describe.ts";
import { askPerson, editKey } from "../events.ts";
import { LimitError, PersonError, once } from "../files.ts";
import { toolsLoaded, wasOffered } from "../hub.ts";
import { getSettings } from "../store.ts";
import { KEPT_PRIVATE, RpcError, RpcProcess, TERMINAL, findProgram, forAccount, payPerUse, paysPerUse, privateRules, reachOfCommand, step, toolEnv, track } from "./common.ts";

// Grok runs through Grok Build, xAI's own tool, signed in by the person. It
// speaks the Agent Client Protocol, which xAI made it speak for apps like this.

interface Live {
  account: string;
  kind: Kind;
  /** For a swarm's helpers. It does without other helpers, and without services it could act through. */
  alone: boolean;
  rpc?: RpcProcess;
  opening?: Promise<RpcProcess>;
  hello?: any;
  jobs: Map<string, Turn>;
  /** Chats this copy has open, with their tools loaded. */
  open?: Set<string>;
}
interface Turn {
  job: Job;
  calls: Map<string, any>;
  speaking: boolean;
  /** Steps that were refused because they reach the sign-ins. */
  kept: Set<string>;
}
/**
 * Left to itself, Grok makes empty files and folders without asking, so the
 * careful copy is started with those commands blocked. Read only and Ask first
 * use it. Hands-free uses the other. Each account has copies of its own.
 */
type Kind = "careful" | "free";
const copies = once("grok", () => new Map<string, Live>());
const BLOCKED = ["Bash(touch *)", "Bash(mkdir *)"];
const kindFor = (mode: Mode): Kind => (mode === "auto" ? "free" : "careful");
const ALONE = { GROK_SUBAGENTS: "0", GROK_MANAGED_MCPS_ENABLED: "0", GROK_CLAUDE_MCPS_ENABLED: "0", GROK_CURSOR_MCPS_ENABLED: "0" };

function copyFor(account: string, kind: Kind, alone = false): Live {
  const key = `${accountKey("grok", account)} ${kind}${alone ? " alone" : ""}`;
  let live = copies.get(key);
  if (!live) copies.set(key, (live = { account, kind, alone, jobs: new Map() }));
  return live;
}

async function open(live: Live): Promise<RpcProcess> {
  if (live.rpc?.alive) return live.rpc;
  live.opening ??= (async () => {
    const program = findProgram("grok");
    if (!program) throw new PersonError("Grok Build isn't installed yet. Open Accounts to see how to add it.");
    const deny = [...privateRules("grok"), ...(live.kind === "careful" ? BLOCKED : [])].flatMap((rule) => ["--deny", rule]);
    const env = { ...toolEnv("grok", live.account), ...(live.alone ? ALONE : {}) };
    // The hub asks for itself, so Grok's own reviewer in Hands-free doesn't have to look at those as well.
    const rpc = track(new RpcProcess("Grok", program, ["--allow", "MCPTool(bubbles__*)", ...deny, "agent", "--no-leader", "stdio"], env));
    rpc.onNotice = (method, p) => notice(live, method, p);
    rpc.onRequest = (method, p) => question(live, method, p);
    rpc.onExit = () => (live.rpc = undefined);
    live.open = new Set();
    live.hello = await rpc.request(
      "initialize",
      {
        protocolVersion: 1,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
        clientInfo: { name: "bubbles", title: "Bubbles", version: VERSION },
      },
      30_000,
    );
    const method = signedIn(live);
    if (method) await rpc.request("authenticate", { methodId: method }, 30_000);
    live.rpc = rpc;
    return rpc;
  })().finally(() => (live.opening = undefined));
  return live.opening;
}

/** The sign-in Grok already has on this computer, if there is one. */
const signedIn = (live: Live): string | undefined => live.hello?._meta?.defaultAuthMethodId ?? undefined;

/** Starts Grok fresh next time, so it notices what changed: connections, or who is signed in. */
export function restartGrok(): void {
  for (const live of copies.values()) if (live.jobs.size === 0) live.rpc?.close();
}

export async function grok(job: Job): Promise<void> {
  const live = copyFor(job.account, kindFor(job.mode), job.helper);
  const rpc = await open(live);
  const setup = {
    cwd: job.folder,
    mcpServers: [
      {
        type: "http",
        name: "bubbles",
        url: job.hub.url,
        headers: Object.entries(job.hub.headers).map(([name, value]) => ({ name, value })),
      },
    ],
    _meta: {
      rules: job.instructions + (live.kind === "careful" ? "\n\nThe commands touch and mkdir are blocked here. Writing a file makes its folders." : ""),
      yoloMode: false,
      autoMode: job.mode === "auto",
    },
  };

  const began = Date.now();
  let sessionId: string | undefined;
  let prompt = job.prompt;
  if (job.session) {
    try {
      await rpc.request("session/resume", { sessionId: job.session, ...setup }, 60_000);
      sessionId = job.session;
    } catch (e) {
      console.warn("Grok couldn't reopen its copy of a chat, so it was given the whole chat again:", (e as Error).message);
      prompt = job.fullPrompt;
    }
  }
  if (!sessionId) {
    const made = await rpc.request("session/new", setup, 60_000).catch((e) => explain(e, live));
    sessionId = made.sessionId as string;
  }
  if (!live.open?.has(sessionId)) {
    await toolsLoaded(job.thread.id, job.seat, began);
    live.open?.add(sessionId);
  }
  await choose(rpc, sessionId, "model", job.choice.model);
  await choose(rpc, sessionId, "reasoning_effort", job.choice.effort);

  const turn: Turn = { job, calls: new Map(), speaking: false, kept: new Set() };
  live.jobs.set(sessionId, turn);
  job.out.session = sessionId;
  const stop = () => rpc.notify("session/cancel", { sessionId });
  job.signal.addEventListener("abort", stop, { once: true });
  if (job.signal.aborted) stop();

  try {
    const asked = rpc.request("session/prompt", { sessionId, prompt: [{ type: "text", text: prompt }] });
    const cancelled = new Promise<{ stopReason: string }>((r) =>
      job.signal.addEventListener("abort", () => setTimeout(() => r({ stopReason: "cancelled" }), 4000).unref?.(), { once: true }),
    );
    type Counted = { inputTokens?: number; outputTokens?: number };
    const { stopReason, usage, _meta } = (await Promise.race([asked, cancelled]).catch((e) => explain(e, live))) as { stopReason: string; usage?: Counted; _meta?: { usage?: Counted } };
    // Grok Build says what the whole turn used in a note of its own that comes with the result.
    job.out.used((_meta?.usage ?? usage)?.inputTokens, (_meta?.usage ?? usage)?.outputTokens);
    if (job.signal.aborted) return;
    if (stopReason === "cancelled") job.out.note("Grok stopped there. Tell it what you'd like instead.");
    if (stopReason === "refusal") throw new PersonError("Grok declined to answer that.");
    if (stopReason === "max_tokens") job.out.note("Grok reached the end of what it can write in one answer.");
  } finally {
    live.jobs.delete(sessionId);
    job.signal.removeEventListener("abort", stop);
  }
}

async function choose(rpc: RpcProcess, sessionId: string, configId: string, value: string | undefined): Promise<void> {
  if (!value) return;
  await rpc.request("session/set_config_option", { sessionId, configId, value }, 20_000).catch((e) => {
    if (configId === "model") throw new PersonError(`Grok can't use that model: ${(e as Error).message}`);
  });
}

function explain(e: unknown, live: Live): never {
  const message = [(e as Error)?.message, typeof (e as RpcError)?.data === "string" ? (e as RpcError).data : ""].filter(Boolean).join(": ");
  if (e instanceof PersonError) throw e;
  if (/authentication required|not signed in|no auth|401|unauthorized/i.test(message)) {
    throw new PersonError(`This Grok account isn't signed in. Open Accounts and press Sign in, or run this in ${TERMINAL}: ${forAccount("grok login", "grok", live.account)}`);
  }
  if (/rate limit|usage limit|quota|429|out of (tokens|credits)|limit reached/i.test(message)) {
    throw new LimitError("You've used up your Grok plan's limit for now.");
  }
  throw new PersonError(message || "Grok stopped before it finished.");
}

// ── What Grok says while it works ───────────────────────────────────────────

/** Grok reaches connections through a go-between tool. Show what it's really calling. */
function unwrap(call: any): { name: string; input: any } {
  const input = call.rawInput ?? {};
  if (typeof input.tool_name === "string") return { name: input.tool_name, input: input.tool_input ?? {} };
  return { name: toolName(call), input };
}
const toolName = (call: any): string => String(call._meta?.["x.ai/tool"]?.name ?? call.title ?? "tool");

function fileOf(call: any, input: any): string | undefined {
  const diff = (call.content ?? []).find((c: any) => c.type === "diff");
  return diff?.path ?? call.locations?.[0]?.path ?? input.path ?? input.file_path ?? input.target_file;
}

function describeCall(call: any, folder: string): Described {
  const { name, input } = unwrap(call);
  if (isOurs(name)) return describe(name, input, folder);
  if (/^[a-z0-9_-]+__[a-z0-9_-]+$/i.test(name)) return describe(`mcp__${name}`, input, folder);

  const diff = (call.content ?? []).find((c: any) => c.type === "diff");
  const file = fileOf(call, input);
  switch (call.kind) {
    case "execute":
      if (input.command) return describe("Bash", { command: String(input.command) }, folder);
      break;
    case "read":
      if (file) return describe("Read", { path: file }, folder);
      break;
    case "edit": {
      const isNew = call._meta?.["x.ai/tool"]?.kind === "write" || (diff && !diff.oldText);
      const old_text = diff?.oldText ?? input.old_string;
      const new_text = diff?.newText ?? input.new_string ?? input.content;
      if (file) return describe(isNew ? "Write" : "Edit", { path: file, old_text, new_text, content: new_text }, folder);
      break;
    }
    case "search":
      if (input.pattern ?? input.query) return describe("Grep", { pattern: input.pattern ?? input.query }, folder);
      break;
    case "fetch":
      if (input.url) return describe("WebFetch", { url: input.url }, folder);
      break;
  }
  return { title: String(call.title ?? "Worked on it").replace(/[`]/g, ""), source: call.kind === "execute" ? "command" : "other" };
}

const STATUS: Record<string, ToolPart["status"]> = { pending: "running", in_progress: "running", completed: "done", failed: "failed" };

function output(call: any): string | undefined {
  // Until a tool has started, its "content" is only a description of it.
  if (!call.status) return undefined;
  const fromConnection = call.rawOutput?.type === "MCP" ? call.rawOutput.output : undefined;
  if (fromConnection) {
    const value = Object.values(fromConnection)[0];
    return typeof value === "string" ? value : JSON.stringify(value);
  }
  const text = (call.content ?? [])
    .map((c: any) => (c.type === "content" ? (c.content?.type === "text" ? c.content.text : c.content?.type === "image" ? "[picture]" : "") : ""))
    .filter(Boolean)
    .join("\n");
  return text || undefined;
}

function notice(live: Live, method: string, p: any): void {
  if (method !== "session/update") return;
  const turn = live.jobs.get(p?.sessionId);
  if (!turn) return;
  const { out, folder } = turn.job;
  const u = p.update;
  switch (u.sessionUpdate) {
    case "agent_message_chunk":
      if (!turn.speaking) out.gap();
      turn.speaking = true;
      if (u.content?.type === "text") out.text(u.content.text);
      return;
    case "agent_thought_chunk":
      if (u.content?.type === "text") out.thinking(u.content.text);
      return;
    case "tool_call":
    case "tool_call_update": {
      turn.speaking = false;
      const before = turn.calls.get(u.toolCallId);
      const call: any = { ...before, ...Object.fromEntries(Object.entries(u).filter(([, v]) => v != null)) };
      call._meta = { ...before?._meta, ...u._meta };
      turn.calls.set(u.toolCallId, call);
      // Looking up which connections exist isn't worth a line of its own.
      if (toolName(call) === "search_tool") return;
      const text = output(call);
      const status = STATUS[call.status] ?? "running";
      const refused = status === "failed" && /person said no|user rejected|read only/i.test(text ?? "");
      out.tool({
        id: u.toolCallId,
        // Grok puts every refusal down to "the user". In Read only it was the setting, and a step that reaches the
        // sign-ins was refused by this app.
        output: refused && turn.kept.has(u.toolCallId) ? KEPT_PRIVATE : refused && turn.job.mode === "read" ? "This chat is set to Read only." : text,
        ...describeCall(call, folder),
        status: refused ? "denied" : status,
      });
      return;
    }
  }
}

// ── When Grok needs a yes ───────────────────────────────────────────────────

/**
 * One of this app's own tools, for certain: Grok's go-between tool, by the name
 * Grok Build itself gives the step, asked for a tool the hub gave this very
 * answer. What a step's input says alone proves nothing, since a model writes it.
 */
function isHubTool(job: Job, call: any): boolean {
  const asked = call._meta?.["x.ai/tool"]?.name === "use_tool" ? call.rawInput?.tool_name : undefined;
  const tool = typeof asked === "string" ? asked.match(/^bubbles__(.+)$/)?.[1] : undefined;
  return tool !== undefined && wasOffered(job.thread.id, job.seat, tool);
}

async function question(live: Live, method: string, p: any): Promise<unknown> {
  if (method !== "session/request_permission") throw new RpcError({ code: -32601, message: `${method} isn't supported here` });
  const turn = live.jobs.get(p.sessionId);
  const pick = (kind: string) => p.options?.find((o: any) => o.kind === kind)?.optionId;
  const say = (yes: boolean) => {
    const optionId = yes ? (pick("allow_once") ?? pick("allow_always")) : (pick("reject_once") ?? pick("reject_always"));
    return { outcome: optionId ? { outcome: "selected", optionId } : { outcome: "cancelled" } };
  };
  if (!turn) return say(false);

  const call = { ...turn.calls.get(p.toolCall?.toolCallId), ...p.toolCall };
  const { name, input } = unwrap(call);
  if (isHubTool(turn.job, call)) return say(true); // The hub asks for itself.
  // Grok's own rules keep its tools out of the sign-ins. A command that gets there by a roundabout path can slip
  // past them and end up here as a question, and it is refused before anyone is asked.
  if (call.kind === "execute" && typeof input.command === "string" && reachOfCommand(input.command, turn.job.folder, turn.job.look) === "private") {
    turn.kept.add(String(p.toolCall?.toolCallId));
    return say(false);
  }
  if (turn.job.mode === "read") return say(false);
  const file = fileOf(call, input);
  if (turn.job.own && call.kind === "edit") return say(editKey(turn.job.folder, [file]) !== undefined);
  // Any other connection is out of bounds for a swarm's helper.
  if (turn.job.helper && /^[a-z0-9_-]+__[a-z0-9_-]+$/i.test(name)) return say(false);

  const d = describeCall(call, turn.job.folder);
  const yes = await askPerson({
    thread: turn.job.thread,
    provider: "grok",
    answer: turn.job.out.message.id,
    title: asRequest(d.title),
    detail: d.detail ?? readable(input),
    key: call.kind === "edit" ? editKey(turn.job.folder, [file]) : call.kind === "execute" ? `run:${input.command ?? d.title}` : `grok:${bareName(name)}`,
    signal: turn.job.signal,
  });
  return say(yes);
}

// ── Is it ready, and what can it run ────────────────────────────────────────

export async function grokStatus(using: string): Promise<ProviderStatus> {
  if (!findProgram("grok")) {
    return {
      id: "grok",
      state: "missing",
      models: [],
      help: "Install Grok Build, xAI's own tool, then sign in with your Grok or X account. The free plan works too, with a small allowance.",
      commands: [step("grok", "install"), step("grok", "signIn", using)],
    };
  }
  try {
    const live = copyFor(using, "careful");
    await open(live);
    if (!signedIn(live) && !getSettings().tools?.grok?.ownServer) {
      live.rpc?.close(); // So it looks again once the person has signed in.
      return { id: "grok", state: "signed_out", models: [], help: `Sign in with your Grok or X account. It opens in ${TERMINAL}, in Grok Build itself.`, commands: [step("grok", "signIn", using)] };
    }
    const paying = signedIn(live) === "xai.api_key" && paysPerUse("grok");
    if (signedIn(live) === "xai.api_key" && !paying && !getSettings().tools?.grok?.ownServer) {
      live.rpc?.close();
      return { id: "grok", state: "signed_out", billed: true, models: [], help: payPerUse("Grok Build", "Grok or X"), commands: [step("grok", "signIn", using)] };
    }
    const state = live.hello?._meta?.modelState;
    const models: ModelInfo[] = (state?.availableModels ?? []).map((m: any) => ({
      id: m.modelId,
      name: m.name,
      note: m.description,
      efforts: m._meta?.reasoningEfforts?.map((e: any) => e.id).reverse(),
      defaultEffort: m._meta?.reasoningEffort,
      isDefault: m.modelId === state.currentModelId,
    }));
    return { id: "grok", state: "ready", models, ...(paying ? { plan: "Pays per message", paying } : {}) };
  } catch (e) {
    return { id: "grok", state: "error", models: [], help: `Grok didn't start: ${(e as Error).message}` };
  }
}
