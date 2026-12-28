import os from "node:os";
import { query } from "@anthropic-ai/claude-agent-sdk";
import type { Options, Query, SDKMessage, SDKUserMessage, SpawnedProcess } from "@anthropic-ai/claude-agent-sdk";
import type { ModelInfo, ProviderStatus } from "../../shared/types.ts";
import { accountKey } from "../accounts.ts";
import type { Job } from "../answers.ts";
import { describe } from "../describe.ts";
import { VERSION } from "../../shared/version.ts";
import { asRequest } from "../../shared/words.ts";
import { askForm, askPerson, editKey } from "../events.ts";
import { LimitError, PersonError, once } from "../files.ts";
import { getSettings } from "../store.ts";
import { KEPT_PRIVATE, TERMINAL, findProgram, forAccount, limits, olderThan, payPerUse, paysPerUse, privateRules, reachOfCommand, resetText, runTool, startTool, step, toolEnv } from "./common.ts";

// Claude runs through the person's own copy of Claude Code, signed in by them.
// This app never sees or stores that sign-in.

const signIn = (account: string) =>
  `This Claude account isn't signed in. Open Accounts and press Sign in, or run this in ${TERMINAL}: ${forAccount("claude auth login", "claude", account)}`;

function baseOptions(account: string): Options {
  const program = findProgram("claude");
  if (!program) throw new PersonError("Claude Code isn't installed yet. Open Accounts to see how to add it.");
  return {
    pathToClaudeCodeExecutable: program,
    // Installed with npm on Windows, it can be a script, which has to be started another way.
    ...(/\.(cmd|bat)$/i.test(program) ? { spawnClaudeCodeProcess: (o) => startTool(o.command, o.args, { cwd: o.cwd, env: o.env as NodeJS.ProcessEnv, signal: o.signal, stdio: ["pipe", "pipe", "pipe"] }) as SpawnedProcess } : {}),
    env: { ...toolEnv("claude", account), CLAUDE_AGENT_SDK_CLIENT_APP: `bubbles/${VERSION}` },
  };
}

/** Tools that need Claude Code's own screen. Here, what Claude has to say goes in the chat. */
const NOT_HERE = ["AskUserQuestion", "SendUserMessage", "ScheduleWakeup", "ReportFindings", "EnterPlanMode", "ExitPlanMode"];
/** A swarm's helper does its own work, and leaves nothing running behind it. */
const NOT_FOR_HELPERS = ["Agent", "Task", "Workflow", "CronCreate", "Monitor", "EnterWorktree"];
/** Looking something up changes nothing. */
const LOOKS_UP = ["WebSearch", "WebFetch"];

export async function claude(job: Job): Promise<void> {
  try {
    await run(job, job.session);
  } catch (e) {
    // Its copy of this chat was cleaned up. Start a new one and hand over everything.
    if (job.session && !job.signal.aborted && /no conversation found|session.*not found/i.test(String(e))) {
      job.out.message.parts.length = 0;
      await run(job, undefined);
      return;
    }
    throw e;
  }
}

async function run(job: Job, session: string | undefined): Promise<void> {
  const { out, thread, mode } = job;
  const answer = out.message.id;
  const stop = new AbortController();
  const onStop = () => stop.abort();
  job.signal.addEventListener("abort", onStop, { once: true });

  let lastWords = "";
  const options: Options = {
    ...baseOptions(job.account),
    abortController: stop,
    cwd: job.folder,
    additionalDirectories: job.look,
    persistSession: !job.passing,
    // A helper gets this app's tools and no others, so ten of them can't send the same mail ten times.
    strictMcpConfig: job.helper,
    model: job.choice.model || undefined,
    effort: (job.choice.effort || undefined) as Options["effort"],
    resume: session,
    includePartialMessages: true,
    systemPrompt: { type: "preset", preset: "claude_code", append: job.instructions, snapshot: false },
    // Hands-free still has Claude Code's own safety check, which asks when it isn't sure.
    permissionMode: mode === "auto" ? "auto" : "default",
    disallowedTools: [...NOT_HERE, ...(job.helper ? NOT_FOR_HELPERS : []), ...(mode === "read" ? ["Bash", "Write", "Edit", "NotebookEdit"] : [])],
    // The hub asks for itself, so Claude Code doesn't need to ask first. Sign-ins
    // stay out of reach whatever the mode.
    settings: { permissions: { allow: ["mcp__bubbles"], deny: privateRules("claude") } },
    settingsDelivery: "initialize",
    mcpServers: { bubbles: { type: "http", url: job.hub.url, headers: job.hub.headers } },
    stderr: (d) => (lastWords = (lastWords + d).slice(-2000)),
    // A service connected to the person's own Claude account wants something filled in.
    onElicitation: async (request, o) => {
      if (request.mode === "url") {
        out.note(`${request.serverName} wants you to open this page: ${request.url}`);
        return { action: "decline" };
      }
      return askForm({
        thread,
        provider: "claude",
        answer,
        from: request.displayName ?? request.serverName,
        title: request.message,
        schema: request.requestedSchema,
        signal: o.signal,
      });
    },
    // Claude Code's own rules keep its tools out of the sign-ins. A command that gets there by a roundabout path, such
    // as a link in the project or a pattern, can slip past them, and one that only looks runs without a question. So
    // every command is looked at here before it runs, in every mode, and such a one is refused.
    hooks: {
      PreToolUse: [
        {
          hooks: [
            async (input) => {
              const command = "tool_input" in input ? (input.tool_input as { command?: unknown } | null)?.command : undefined;
              if (typeof command !== "string" || reachOfCommand(command, job.folder, job.look) !== "private") return { continue: true };
              return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: KEPT_PRIVATE } };
            },
          ],
        },
      ],
    },
    canUseTool: async (name, input, o) => {
      const file = (input.file_path ?? input.notebook_path) as string | undefined;
      const inItsCopy = job.own && EDITS.includes(name) && editKey(job.folder, [file]) !== undefined;
      // Claude Code names a connection's tool mcp__<connection>__<tool> itself, so this name is its own and not the model's.
      if (name.startsWith("mcp__bubbles__") || inItsCopy || ((mode === "read" || job.helper) && LOOKS_UP.includes(name))) return { behavior: "allow", updatedInput: input };
      if (mode === "read") return { behavior: "deny", message: "This chat is set to Read only." };
      const d = describe(name, input, job.folder);
      const yes = await askPerson({
        thread,
        provider: "claude",
        answer,
        title: asRequest(d.title),
        detail: [d.detail, o.decisionReason].filter(Boolean).join("\n\n") || undefined,
        key: o.suppressAlwaysAllowRule ? undefined : keyFor(name, input, job.folder),
        signal: o.signal,
      });
      return yes
        ? { behavior: "allow", updatedInput: input }
        : { behavior: "deny", message: "The person said no. Don't try it another way. Ask what they'd like instead." };
    },
  };

  let failure: string | undefined;
  let kind: string | undefined;
  try {
    for await (const m of query({ prompt: session ? job.prompt : job.fullPrompt, options })) {
      const problem = show(m, job);
      if (problem) {
        failure = problem.text;
        kind = problem.kind ?? kind;
      }
    }
  } catch (e) {
    if (job.signal.aborted) return;
    failure ??= lastWords.trim() ? `${(e as Error).message}\n${lastWords.trim()}` : (e as Error).message;
  } finally {
    job.signal.removeEventListener("abort", onStop);
  }
  if (job.signal.aborted || !failure) return;

  if (kind === "authentication_failed" || /not logged in|please run \/login|invalid api key|oauth token/i.test(failure)) {
    throw new PersonError(signIn(job.account));
  }
  if (kind === "rate_limit" || kind === "billing_error" || /usage limit|limit reached|out of extra usage/i.test(failure)) {
    const used = limits.get(accountKey("claude", job.account))?.find((l) => l.usedPercent >= 100);
    throw new LimitError(`You've used up your Claude plan for now.${resetText(used?.resetsAt)}`);
  }
  throw new PersonError(failure);
}

/** Puts one message from Claude Code on the screen. Returns a problem, if it is one. */
function show(m: SDKMessage, job: Job): { text: string; kind?: string } | undefined {
  const { out } = job;
  // A helper's own chatter stays out of the chat. Its result comes back through the tool call.
  if ("parent_tool_use_id" in m && m.parent_tool_use_id) return;

  switch (m.type) {
    case "system":
      if (m.subtype === "init") {
        out.session = m.session_id;
        if (!job.helper) keepConnections(job.account, m.mcp_servers);
      }
      return;

    case "stream_event": {
      const e = m.event;
      if (e.type === "content_block_start" && e.content_block.type === "text") out.gap();
      if (e.type === "content_block_delta") {
        if (e.delta.type === "text_delta") out.text(e.delta.text);
        if (e.delta.type === "thinking_delta") out.thinking(e.delta.thinking);
      }
      return;
    }

    case "assistant":
      for (const block of m.message.content) {
        if (block.type !== "tool_use") continue;
        const d = describe(block.name, block.input, job.folder);
        out.tool({ id: block.id, status: "running", ...d });
      }
      if (m.error) {
        const said = m.message.content.map((b) => (b.type === "text" ? b.text : "")).join(" ").trim();
        return { text: said || m.error, kind: m.error };
      }
      return;

    case "user": {
      const content = m.message.content;
      if (!Array.isArray(content)) return;
      for (const block of content) {
        if (block.type !== "tool_result") continue;
        const text = resultText(block.content);
        out.tool({
          id: block.tool_use_id,
          output: text || undefined,
          status: block.is_error ? (/person said no|read only/i.test(text) ? "denied" : "failed") : "done",
        });
      }
      return;
    }

    case "rate_limit_event": {
      const r = m.rate_limit_info;
      const label = r.rateLimitType === "five_hour" ? "5-hour limit" : "Weekly limit";
      const used = r.status === "rejected" ? 100 : r.utilization === undefined ? undefined : Math.round(r.utilization <= 1 ? r.utilization * 100 : r.utilization);
      if (used === undefined) return;
      const key = accountKey("claude", job.account);
      const rest = (limits.get(key) ?? []).filter((l) => l.label !== label);
      const resetsAt = r.resetsAt ? new Date(r.resetsAt * 1000).toISOString() : undefined;
      limits.set(key, [...rest, { label, usedPercent: used, resetsAt }]);
      return;
    }

    case "result": {
      // What it read counts whether it was read fresh or from Claude's own short-term store.
      const u = m.usage as { input_tokens?: number; cache_creation_input_tokens?: number; cache_read_input_tokens?: number; output_tokens?: number } | undefined;
      out.used((u?.input_tokens ?? 0) + (u?.cache_creation_input_tokens ?? 0) + (u?.cache_read_input_tokens ?? 0), u?.output_tokens);
      if (m.subtype !== "success") return { text: m.errors.join("\n") || "Claude stopped with an error." };
      if (m.is_error) return { text: m.result || "Claude stopped with an error." };
      return;
    }
  }
}

function resultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((c) => (c?.type === "text" ? c.text : c?.type === "image" ? "[picture]" : "")).join("\n").trim();
}

const EDITS = ["Edit", "Write", "NotebookEdit"];

/** What "always allow in this chat" should cover for each kind of tool. */
function keyFor(name: string, input: Record<string, unknown>, folder: string): string | undefined {
  if (EDITS.includes(name)) return editKey(folder, [(input.file_path ?? input.notebook_path) as string]);
  if (name === "Bash") return `run:${String(input.command ?? "")}`;
  return `claude:${name}`;
}

// ── Is it ready, and what can it run ────────────────────────────────────────

type Connected = { name: string; ready: boolean };
/** What each of the person's Claude accounts is connected to, by account. */
const accountConnections = once("claude-connections", () => new Map<string, Connected[]>());

function keepConnections(account: string, servers: { name: string; status: string }[]): Connected[] {
  const list = servers.filter((s) => s.name.startsWith("claude.ai ")).map((s) => ({ name: s.name.replace("claude.ai ", ""), ready: s.status === "connected" }));
  accountConnections.set(account, list);
  return list;
}

/** The first Claude Code that takes its setup privately, off the command line. */
const OLDEST = "2.1.327";

export async function claudeStatus(using: string): Promise<ProviderStatus> {
  const program = findProgram("claude");
  if (!program) {
    return {
      id: "claude",
      state: "missing",
      models: [],
      help: "Install Claude Code, Anthropic's own tool, then sign in with your Claude account. It needs a paid plan, Pro or higher.",
      commands: [step("claude", "install"), step("claude", "signIn", using)],
    };
  }
  const ask = (...args: string[]) => runTool(program, args, toolEnv("claude", using));
  const version = await ask("--version").then((r) => r.stdout.trim().split(" ")[0] ?? "", () => "");
  if (version && olderThan(version, OLDEST)) {
    return { id: "claude", state: "error", models: [], help: `Your Claude Code is version ${version}. This app needs ${OLDEST} or newer.`, commands: [step("claude", "update")] };
  }
  let account: { loggedIn?: boolean; email?: string; subscriptionType?: string; authMethod?: string; apiProvider?: string; apiKeySource?: string } = {};
  try {
    // It exits with an error code when signed out, but still prints the answer.
    account = JSON.parse((await ask("auth", "status")).stdout || "{}");
  } catch (e) {
    return { id: "claude", state: "error", models: [], help: `Claude Code didn't start: ${(e as Error).message.slice(0, 300)}` };
  }
  if (!account.loggedIn && !getSettings().tools?.claude?.ownServer) {
    return { id: "claude", state: "signed_out", models: [], help: `Sign in with your Claude account. It opens in ${TERMINAL}, in Claude Code itself.`, commands: [step("claude", "signIn", using)] };
  }
  const billed =
    /api_key|console/i.test(account.authMethod ?? "") ||
    !["none", "oauth", undefined].includes(account.apiKeySource) ||
    !["firstParty", undefined].includes(account.apiProvider);
  const paying = billed && paysPerUse("claude");
  if (billed && !paying && !getSettings().tools?.claude?.ownServer) {
    return { id: "claude", state: "signed_out", billed: true, models: [], help: payPerUse("Claude Code", "Claude"), commands: [step("claude", "signOut", using), step("claude", "signIn", using)] };
  }
  const models = await lookInside(using);
  return {
    id: "claude",
    state: "ready",
    account: account.email,
    plan: paying ? "Pays per message" : account.subscriptionType ? `Claude ${account.subscriptionType[0]!.toUpperCase()}${account.subscriptionType.slice(1)}` : undefined,
    paying: paying || undefined,
    models,
    limits: limits.get(accountKey("claude", using)),
    accountConnections: accountConnections.get(using) ?? [],
  };
}

/** "Default (recommended)" says little. Its description knows which model that is today. */
function nameOf(name: string, about: string): string {
  const now = about.match(/currently ([^)]+)\)/)?.[1];
  const plain = name.replace(/\s*\(recommended\)/i, "");
  return now ? `${plain}, ${now}` : plain;
}

/** Opens Claude Code without asking it anything, to see its models and what this account is connected to. */
async function lookInside(account: string): Promise<ModelInfo[]> {
  let q: Query | undefined;
  const stop = new AbortController();
  async function* nothing(): AsyncGenerator<SDKUserMessage> {
    await new Promise<void>((r) => stop.signal.addEventListener("abort", () => r(), { once: true }));
  }
  try {
    q = query({ prompt: nothing(), options: { ...baseOptions(account), cwd: os.homedir(), settingSources: [], persistSession: false, abortController: stop } });
    const late = new Promise<never>((_, no) => setTimeout(() => no(new Error("late")), 20_000).unref?.());
    const models = await Promise.race([q.supportedModels(), late]);
    const servers = await Promise.race([q.mcpServerStatus(), late]).catch(() => []);
    if (servers.length) keepConnections(account, servers);
    return models.map((m) => ({
      id: m.value,
      name: nameOf(m.displayName, m.description),
      note: m.description,
      efforts: m.supportsEffort ? m.supportedEffortLevels : undefined,
      isDefault: m.value === "default",
    }));
  } catch {
    return [{ id: "", name: "Your default model", isDefault: true }];
  } finally {
    stop.abort();
    q?.close?.();
  }
}
