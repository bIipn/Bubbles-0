import type { Limit, Mode, ProviderStatus, ToolPart } from "../../shared/types.ts";
import { accountKey } from "../accounts.ts";
import type { Job } from "../answers.ts";
import { describe } from "../describe.ts";
import { VERSION } from "../../shared/version.ts";
import { asRequest } from "../../shared/words.ts";
import type { Described } from "../describe.ts";
import { askForm, askPerson, editKey } from "../events.ts";
import { LimitError, PersonError, once } from "../files.ts";
import { keepPicture } from "../pictures.ts";
import { getSettings } from "../store.ts";
import { WINDOWS } from "../system.ts";
import { COMMANDS, KEPT_PRIVATE, RpcError, RpcProcess, TERMINAL, findProgram, forAccount, limits, olderThan, payPerUse, paysPerUse, privatePlaces, reachOfCommand, resetText, step, toolEnv, track, windowName } from "./common.ts";

// ChatGPT runs through Codex, OpenAI's own tool, signed in with a ChatGPT
// account. One copy stays open for each account, and holds every chat.

interface Live {
  account: string;
  rpc?: RpcProcess;
  opening?: Promise<RpcProcess>;
  /** The answers in progress, by Codex's own id for the chat. */
  jobs: Map<string, Turn>;
  apps?: { at: number; list: App[] };
}
interface App {
  id: string;
  name: string;
  isAccessible: boolean;
  isEnabled: boolean;
}
const copies = once("codex", () => new Map<string, Live>());
function copyFor(account: string): Live {
  let live = copies.get(account);
  if (!live) copies.set(account, (live = { account, jobs: new Map() }));
  return live;
}

/** Tokens, as Codex counts them. What came from its cache is part of the input, and its thinking part of the output. */
interface Counted {
  inputTokens: number;
  outputTokens: number;
}

interface Turn {
  job: Job;
  turnId?: string;
  /** The chat's running total of tokens when Codex last said, in this turn. */
  counted?: Counted;
  items: Map<string, any>;
  speaking?: string;
  error?: { message: string; codexErrorInfo?: unknown; additionalDetails?: string | null };
  finish: (status: string) => void;
}

async function open(live: Live): Promise<RpcProcess> {
  if (live.rpc?.alive) return live.rpc;
  live.opening ??= (async () => {
    const program = findProgram("chatgpt");
    if (!program) throw new PersonError("Codex isn't installed yet. Open Accounts to see how to add it.");
    const rpc = track(new RpcProcess("Codex", program, ["app-server"], toolEnv("chatgpt", live.account)));
    rpc.onNotice = (method, p) => notice(live, method, p);
    rpc.onRequest = (method, p) => question(live, method, p);
    rpc.onExit = () => {
      for (const t of live.jobs.values()) t.finish("failed");
      live.rpc = undefined;
    };
    const hello = await rpc.request(
      "initialize",
      {
        clientInfo: { name: "bubbles", title: "Bubbles", version: VERSION },
        capabilities: { experimentalApi: true },
      },
      30_000,
    );
    const version = String(hello?.userAgent ?? "").match(/\/(\d+\.\d+\.\d+)/)?.[1];
    if (version && olderThan(version, OLDEST)) {
      rpc.close();
      throw new PersonError(`Your Codex is version ${version}. This app needs ${OLDEST} or newer. Open Accounts to update it, or run this in ${TERMINAL}: ${COMMANDS.chatgpt.update}`);
    }
    rpc.notify("initialized");
    live.rpc = rpc;
    return rpc;
  })().finally(() => (live.opening = undefined));
  return live.opening;
}

/** Starts Codex fresh next time, so it notices what changed: connections, or who is signed in. */
export function restartCodex(): void {
  for (const live of copies.values()) if (live.jobs.size === 0) live.rpc?.close();
}

/** The first Codex this app was tested with. Older ones can't keep a folder out of sight. */
const OLDEST = "0.180.0";

// What each setting means to Codex. "Ask first" starts from a sandbox that can't
// write, so every change has to come through the person.
const ACCESS: Record<Mode, { approvalPolicy: string; permissions: "bubbles-look" | "bubbles-work" }> = {
  read: { approvalPolicy: "never", permissions: "bubbles-look" },
  ask: { approvalPolicy: "on-request", permissions: "bubbles-look" },
  auto: { approvalPolicy: "on-request", permissions: "bubbles-work" },
};

/** Codex's own two starting points, with the places that hold sign-ins taken out of view. */
function profiles(): Record<string, unknown> {
  const filesystem = Object.fromEntries(privatePlaces().map((p) => [p.path, "deny"]));
  return {
    "permissions.bubbles-look": { extends: ":read-only", filesystem },
    "permissions.bubbles-work": { extends: ":workspace", filesystem },
  };
}

/** A swarm's helper may write in its own copy of the project, and nowhere else. */
const IN_ITS_COPY = { approvalPolicy: "on-request", permissions: "bubbles-work" } as const;

/** Everything a swarm's helper does without: other helpers, and services it could act through. */
async function onItsOwn(rpc: RpcProcess, folder: string): Promise<Record<string, unknown>> {
  const { config } = await rpc.request("config/read", { cwd: folder }, 20_000).catch(() => ({ config: undefined }));
  const servers = Object.keys(config?.mcp_servers ?? {}).filter((name) => /^[\w-]+$/.test(name));
  return {
    "features.apps": false,
    "features.multi_agent": false,
    ...Object.fromEntries(servers.map((name) => [`mcp_servers.${name}.enabled`, false])),
  };
}

export async function codex(job: Job): Promise<void> {
  const live = copyFor(job.account);
  const rpc = await open(live);
  const access = job.own && job.mode !== "read" ? IN_ITS_COPY : ACCESS[job.mode];
  const setup = {
    cwd: job.folder,
    model: job.choice.model || undefined,
    approvalPolicy: access.approvalPolicy,
    permissions: access.permissions,
    developerInstructions: job.instructions,
    config: {
      ...getSettings().tools?.chatgpt?.config,
      ...(job.helper ? await onItsOwn(rpc, job.folder) : {}),
      ...profiles(),
      "mcp_servers.bubbles": {
        url: job.hub.url,
        http_headers: job.hub.headers,
        // The hub asks for itself, and may wait a while for an answer.
        default_tools_approval_mode: "approve",
        tool_timeout_sec: 3600,
        startup_timeout_sec: 30,
      },
    },
  };

  let threadId: string | undefined;
  let prompt = job.prompt;
  if (job.session) {
    try {
      await resume(rpc, { threadId: job.session, excludeTurns: true, ...setup });
      threadId = job.session;
    } catch (e) {
      console.warn("ChatGPT couldn't reopen its copy of a chat, so it was given the whole chat again:", (e as Error).message);
      prompt = job.fullPrompt;
    }
  }
  if (!threadId) {
    const started = await rpc.request("thread/start", { ...setup, ephemeral: job.passing }, 60_000).catch((e) => explain(e, live));
    threadId = started.thread.id as string;
  }

  const input: unknown[] = [{ type: "text", text: prompt, text_elements: [] }, ...(job.helper ? [] : await mentions(live, rpc, job.text))];
  let finish!: (status: string) => void;
  const finished = new Promise<string>((r) => (finish = r));
  const turn: Turn = { job, items: new Map(), finish };
  live.jobs.set(threadId, turn);

  const stop = () => {
    if (turn.turnId) void rpc.request("turn/interrupt", { threadId, turnId: turn.turnId }, 10_000).catch(() => {});
    setTimeout(() => finish("interrupted"), 4000).unref?.();
  };
  job.signal.addEventListener("abort", stop, { once: true });

  try {
    const started = await rpc
      .request(
        "turn/start",
        {
          threadId,
          input,
          cwd: job.folder,
          model: setup.model,
          effort: job.choice.effort || undefined,
          approvalPolicy: access.approvalPolicy,
          permissions: access.permissions,
          summary: "auto",
        },
        60_000,
      )
      .catch((e) => explain(e, live));
    turn.turnId = started.turn?.id;
    job.out.session = threadId;
    if (job.signal.aborted) stop();

    const status = await finished;
    if (job.signal.aborted || status === "interrupted") return;
    if (turn.error || status !== "completed") {
      explain(turn.error ?? new Error("Codex stopped before it finished."), live);
    }
  } finally {
    live.jobs.delete(threadId);
    job.signal.removeEventListener("abort", stop);
    // Nobody comes back to this one, so Codex can put it away.
    if (job.passing) void rpc.request("thread/unsubscribe", { threadId }, 10_000).catch(() => {});
  }
}

/** Right after the app restarts, the last Codex may still be letting go of a chat. */
async function resume(rpc: RpcProcess, params: Record<string, unknown>): Promise<void> {
  for (let tries = 0; ; tries++) {
    try {
      await rpc.request("thread/resume", params, 60_000);
      return;
    } catch (e) {
      if (tries >= 7 || !/active writer/i.test((e as Error).message)) throw e;
      await new Promise((r) => setTimeout(r, 700));
    }
  }
}

/** Says what went wrong in words that lead somewhere. */
function explain(e: unknown, live: Live): never {
  const message = (e as Error)?.message ?? String(e);
  const kind = (e as { codexErrorInfo?: unknown }).codexErrorInfo;
  if (kind === "unauthorized" || /not logged in|authentication required|401|unauthorized/i.test(message)) {
    throw new PersonError(`This ChatGPT account isn't signed in. Open Accounts and press Sign in, or run this in ${TERMINAL}: ${forAccount(COMMANDS.chatgpt.signIn, "chatgpt", live.account)}`);
  }
  if (kind === "usageLimitExceeded" || kind === "rateLimitExceeded" || /usage limit/i.test(message)) {
    const full = limits.get(accountKey("chatgpt", live.account))?.find((l) => l.usedPercent >= 100);
    throw new LimitError(`You've used up your ChatGPT plan's Codex limit for now.${resetText(full?.resetsAt)}`);
  }
  // Codex won't start on Windows unless it can keep the places that hold sign-ins out of view.
  if (WINDOWS && /sandbox|deny|elevat/i.test(message)) {
    throw new PersonError(`Codex's Windows sandbox isn't fully set up, so ChatGPT can't work here yet. Run codex once in PowerShell and choose the sandbox it recommends, then try again. Codex said: ${message.slice(0, 300)}`);
  }
  if (kind === "modelNotFound") throw new PersonError("Your ChatGPT plan can't use that model. Pick another one.");
  if (e instanceof PersonError) throw e;
  throw new PersonError(message);
}

/** "@Gmail" points ChatGPT at something connected to the person's own account. */
async function mentions(live: Live, rpc: RpcProcess, text: string): Promise<unknown[]> {
  if (!text.includes("@")) return [];
  const said = text.toLowerCase();
  return (await apps(live, rpc))
    .filter((a) => a.isAccessible && a.isEnabled && said.includes(`@${a.name.toLowerCase()}`))
    .map((a) => ({ type: "mention", name: a.name, path: `app://${a.id}` }));
}

async function apps(live: Live, rpc: RpcProcess): Promise<App[]> {
  if (live.apps && Date.now() - live.apps.at < 5 * 60_000) return live.apps.list;
  try {
    const { data } = await rpc.request<{ data: App[] }>("app/list", { limit: 200 }, 20_000);
    live.apps = { at: Date.now(), list: data };
    return data;
  } catch {
    return live.apps?.list ?? [];
  }
}

// ── What Codex says while it works ──────────────────────────────────────────

function notice(live: Live, method: string, p: any): void {
  if (method === "account/rateLimits/updated") return keepLimits(live, p?.rateLimits);
  const turn = live.jobs.get(p?.threadId);
  if (!turn) return;
  const { out } = turn.job;
  switch (method) {
    // After each time it asks its model: what that request read and wrote. Within a turn that is how far
    // the chat's running total moved, so the same notice coming twice adds nothing.
    case "thread/tokenUsage/updated": {
      const { total, last } = (p.tokenUsage ?? {}) as { total?: Counted; last?: Counted };
      const before = turn.counted;
      if (before && total) out.used(total.inputTokens - before.inputTokens, total.outputTokens - before.outputTokens);
      else out.used(last?.inputTokens, last?.outputTokens);
      if (total) turn.counted = total;
      return;
    }
    case "turn/started":
      turn.turnId ??= p.turn?.id;
      return;
    case "item/agentMessage/delta":
      if (turn.speaking !== p.itemId) out.gap();
      turn.speaking = p.itemId;
      out.text(p.delta);
      return;
    case "item/reasoning/summaryTextDelta":
      out.thinking(p.delta);
      return;
    case "item/reasoning/summaryPartAdded":
      if (p.summaryIndex > 0) out.thinking("\n\n");
      return;
    case "item/started":
    case "item/completed": {
      turn.items.set(p.item.id, p.item);
      if (p.item.type === "imageGeneration") return picture(turn, p.item, method === "item/completed");
      const line = asTool(p.item, turn.job.folder, method === "item/completed");
      if (line) out.tool(line);
      // Some answers arrive whole, without having been streamed.
      else if (method === "item/completed" && p.item.type === "agentMessage" && turn.speaking !== p.item.id && p.item.text) {
        out.gap();
        out.text(p.item.text);
      }
      return;
    }
    case "error":
      if (!p.willRetry) turn.error = p.error;
      return;
    case "turn/completed":
      if (p.turn?.error) turn.error = p.turn.error;
      turn.finish(p.turn?.status ?? "completed");
      return;
  }
}

/**
 * ChatGPT made a picture. Codex keeps it in its own folder and says where, or
 * hands it over as it is. Either way a copy goes in the project's pictures,
 * and the answer shows it.
 */
export function picture(turn: { job: Pick<Job, "out" | "thread"> }, item: any, finished: boolean): void {
  const { out } = turn.job;
  const step = { id: item.id, source: "other" as const, detail: typeof item.revisedPrompt === "string" ? item.revisedPrompt : undefined };
  if (!finished) return out.tool({ ...step, title: "Making a picture", status: "running" });
  if (item.failure?.type === "usageLimitExceeded") {
    const resets = Number.isFinite(item.failure.resetsAt) ? new Date(item.failure.resetsAt * 1000).toISOString() : undefined;
    return out.tool({ ...step, title: "Making a picture", status: "failed", output: `Your ChatGPT plan's pictures are used up for now.${resetText(resets)}` });
  }
  try {
    const from = typeof item.savedPath === "string" && item.savedPath ? { file: item.savedPath } : typeof item.result === "string" && item.result ? { data: Buffer.from(item.result, "base64") } : undefined;
    if (!from) return out.tool({ ...step, title: "Making a picture", status: "failed", output: "ChatGPT made a picture, and Codex didn't say where it put it." });
    out.picture(keepPicture(turn.job.thread, from, step.detail));
    out.tool({ ...step, title: "Made a picture", status: "done" });
  } catch (e) {
    out.tool({ ...step, title: "Making a picture", status: "failed", output: e instanceof PersonError ? e.message : "The picture couldn't be kept." });
    if (!(e instanceof PersonError)) console.error("[chatgpt] picture:", e);
  }
}

const STATUS: Record<string, ToolPart["status"]> = {
  inProgress: "running",
  completed: "done",
  failed: "failed",
  declined: "denied",
};

/** `/bin/zsh -lc 'npm test'` is just `npm test` to a person. So is `powershell.exe -Command "npm test"`. */
export function bareCommand(command: string): string {
  const m =
    command.match(/^\S*\/?(?:ba|z|da)?sh\s+-l?c\s+([\s\S]+)$/) ??
    command.match(/^"?[^"\s]*(?:powershell|pwsh)(?:\.exe)?"?(?:\s+-(?:NoProfile|NoLogo|NonInteractive|ExecutionPolicy\s+\S+))*\s+-(?:Command|c)\s+([\s\S]+)$/i) ??
    command.match(/^"?[^"\s]*cmd(?:\.exe)?"?\s+\/(?:d\s+\/)?(?:s\s+\/)?c\s+([\s\S]+)$/i);
  if (!m) return command;
  const inner = m[1]!.trim();
  const quote = inner[0];
  if ((quote === "'" || quote === '"') && inner.at(-1) === quote) {
    return inner.slice(1, -1).replaceAll(`'"'"'`, "'").replaceAll(`'\\''`, "'");
  }
  return inner;
}

interface Change {
  path: string;
  kind: { type: "add" | "delete" | "update" };
  diff: string;
}

function describeChanges(changes: Change[], folder: string): Described {
  const verb = { add: "Wrote", delete: "Deleted", update: "Edited" };
  const name = (c: Change) => describe("Edit", { path: c.path }, folder).title.replace("Edited ", "");
  const detail = changes.map((c) => (changes.length > 1 ? `${name(c)}\n${c.diff}` : c.diff)).join("\n\n");
  const title = changes.length === 1 ? `${verb[changes[0]!.kind.type]} ${name(changes[0]!)}` : `Edited ${changes.length} files`;
  return { title, detail, source: "files" };
}

function asTool(item: any, folder: string, finished: boolean): (Partial<ToolPart> & { id: string }) | undefined {
  const status = STATUS[item.status] ?? (finished ? "done" : "running");
  switch (item.type) {
    case "commandExecution":
      return {
        id: item.id,
        status,
        output: item.aggregatedOutput ?? undefined,
        ...describe("Bash", { command: bareCommand(item.command) }, folder),
      };
    case "fileChange":
      return { id: item.id, status, ...describeChanges(item.changes, folder) };
    case "mcpToolCall": {
      const name = item.server === "bubbles" ? item.tool : `mcp__${item.server}__${item.tool}`;
      const output = (item.result?.content ?? [])
        .map((c: any) => (c.type === "text" ? c.text : c.type === "image" ? "[picture]" : ""))
        .join("\n");
      return {
        id: item.id,
        status: item.error ? "failed" : status,
        output: item.error?.message ?? (output || undefined),
        ...describe(name, item.arguments, folder),
      };
    }
    case "webSearch":
      return { id: item.id, status, ...describe("WebSearch", { query: item.query }, folder) };
    default:
      return undefined;
  }
}

// ── When Codex needs a yes ──────────────────────────────────────────────────

async function question(live: Live, method: string, p: any): Promise<unknown> {
  const turn = live.jobs.get(p?.threadId);
  const answer = turn?.job.out.message.id;
  const ask = (title: string, detail?: string, key?: string) =>
    turn
      ? askPerson({ thread: turn.job.thread, provider: "chatgpt", answer, title, detail, key, signal: turn.job.signal })
      : Promise.resolve(false);

  switch (method) {
    case "item/commandExecution/requestApproval": {
      const command = bareCommand(p.command ?? "");
      const net = p.networkApprovalContext?.host ? `Connect to ${p.networkApprovalContext.host}` : undefined;
      // Codex's own fence keeps a command out of the sign-ins. When it asks to run one outside that fence, a command
      // that gets there by any path is refused before anyone is asked.
      if (turn && !net && reachOfCommand(command, turn.job.folder, turn.job.look, typeof p.cwd === "string" ? p.cwd : undefined) === "private") {
        turn.job.out.note(KEPT_PRIVATE);
        return { decision: "decline" };
      }
      const yes = await ask(
        net ?? asRequest(describe("Bash", { command }).title),
        [command, p.reason].filter(Boolean).join("\n\n"),
        net ? `net:${p.networkApprovalContext.host}` : `run:${command}`,
      );
      return { decision: yes ? "accept" : "decline" };
    }
    case "item/fileChange/requestApproval": {
      const item = turn?.items.get(p.itemId);
      const d = item ? describeChanges(item.changes, turn!.job.folder) : { title: "Edited files", detail: p.reason };
      const files = ((item?.changes ?? []) as Change[]).map((c) => c.path);
      if (turn?.job.own && editKey(turn.job.folder, files)) return { decision: "accept" };
      const yes = await ask(asRequest(d.title), d.detail || p.reason, turn && editKey(turn.job.folder, files));
      return { decision: yes ? "accept" : "decline" };
    }
    case "item/permissions/requestApproval": {
      const yes = await ask("Work outside its usual limits", [p.reason, JSON.stringify(p.permissions, null, 2)].filter(Boolean).join("\n\n"));
      return { permissions: yes ? p.permissions : {}, scope: "turn" };
    }
    case "mcpServer/elicitation/request": {
      if (p.serverName === "bubbles") return { action: "accept", content: null, _meta: null };
      if (p.mode === "url") {
        turn?.job.out.note(`${p.serverName} wants you to open this page: ${p.url}`);
        return { action: "decline", content: null, _meta: null };
      }
      const needsAnswers = Object.keys(p.requestedSchema?.properties ?? {}).length > 0;
      if (needsAnswers) {
        if (!turn) return { action: "decline", content: null, _meta: null };
        const { job } = turn;
        const reply = await askForm({ thread: job.thread, provider: "chatgpt", answer, from: p.serverName, title: p.message, schema: p.requestedSchema, signal: job.signal });
        return { action: reply.action, content: reply.action === "accept" ? reply.content : null, _meta: null };
      }
      const yes = await ask(p.message, undefined, `app:${p.serverName}`);
      return { action: yes ? "accept" : "decline", content: yes ? {} : null, _meta: null };
    }
    case "item/tool/requestUserInput":
      return { answers: {} };
  }
  throw new RpcError({ code: -32601, message: `${method} isn't supported here` });
}

// ── Is it ready, and what can it run ────────────────────────────────────────

function keepLimits(live: Live, r: any): void {
  const list: Limit[] = [];
  for (const w of [r?.primary, r?.secondary]) {
    if (!w) continue;
    list.push({
      label: windowName(w.windowDurationMins),
      usedPercent: Math.round(w.usedPercent),
      resetsAt: w.resetsAt ? new Date(w.resetsAt * 1000).toISOString() : undefined,
    });
  }
  if (list.length) limits.set(accountKey("chatgpt", live.account), list);
}

export async function codexStatus(using: string): Promise<ProviderStatus> {
  if (!findProgram("chatgpt")) {
    return {
      id: "chatgpt",
      state: "missing",
      models: [],
      help: "Install Codex, OpenAI's own tool, then sign in with your ChatGPT account. The free plan works too.",
      commands: [step("chatgpt", "install"), step("chatgpt", "signIn", using)],
    };
  }
  const live = copyFor(using);
  try {
    const rpc = await open(live);
    const [{ account, requiresOpenaiAuth }, { data: models }] = await Promise.all([
      rpc.request("account/read", { refreshToken: false }, 20_000),
      rpc.request("model/list", { includeHidden: false }, 20_000),
    ]);
    if (!account && requiresOpenaiAuth && !getSettings().tools?.chatgpt?.ownServer) {
      return {
        id: "chatgpt",
        state: "signed_out",
        models: [],
        help: `Sign in and choose your ChatGPT account. It opens in ${TERMINAL}, in Codex itself.`,
        commands: [step("chatgpt", "signIn", using)],
      };
    }
    const paying = Boolean(account && account.type !== "chatgpt" && paysPerUse("chatgpt"));
    if (account && account.type !== "chatgpt" && !paying && !getSettings().tools?.chatgpt?.ownServer) {
      return { id: "chatgpt", state: "signed_out", billed: true, models: [], help: payPerUse("Codex", "ChatGPT"), commands: [step("chatgpt", "signOut", using), step("chatgpt", "signIn", using)] };
    }
    if (account) await rpc.request("account/rateLimits/read", undefined, 10_000).then((r) => keepLimits(live, r.rateLimits), () => {});
    return {
      id: "chatgpt",
      state: "ready",
      account: account?.email ?? undefined,
      plan: paying ? "Pays per message" : account?.planType ? `ChatGPT ${account.planType[0].toUpperCase()}${account.planType.slice(1)}` : undefined,
      paying: paying || undefined,
      models: models.map((m: any) => ({
        id: m.model,
        name: m.displayName,
        note: m.description,
        efforts: m.supportedReasoningEfforts?.map((e: any) => e.reasoningEffort),
        defaultEffort: m.defaultReasoningEffort,
        isDefault: m.isDefault,
      })),
      limits: limits.get(accountKey("chatgpt", using)),
      accountConnections: account
        ? (await apps(live, rpc)).filter((a) => a.isAccessible).map((a) => ({ name: a.name, ready: a.isEnabled }))
        : [],
    };
  } catch (e) {
    return { id: "chatgpt", state: "error", models: [], help: `Codex didn't start: ${(e as Error).message}` };
  }
}
