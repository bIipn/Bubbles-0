import { execFileSync } from "node:child_process";
import type { ChildProcess, SpawnOptions } from "node:child_process";
import { spawn as crossSpawn } from "cross-spawn";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import type { Limit, ProviderId, Step } from "../../shared/types.ts";
import { HOME_VARIABLE, MAIN, accountsOf, homeFor, inUse } from "../accounts.ts";
import { APP, isPrivate, once, realOf } from "../files.ts";
import { reachOf } from "../reach.ts";
import type { Reach } from "../reach.ts";
import { getSettings } from "../store.ts";
import { WINDOWS, plainEnv } from "../system.ts";

// ── Finding and starting the command-line tools ─────────────────────────────

type Tool = "claude" | "chatgpt" | "grok" | "copilot";
const home = os.homedir();
const local = process.env.LOCALAPPDATA;
const LOOK_IN = [
  path.join(home, ".local", "bin"),
  path.join(home, ".claude", "local"),
  path.join(home, ".grok", "bin"),
  path.join(home, ".codex", "bin"),
  path.join(home, ".npm-global", "bin"),
  path.join(home, ".bun", "bin"),
  path.join(home, ".volta", "bin"),
  ...(WINDOWS
    ? [
        process.env.APPDATA && path.join(process.env.APPDATA, "npm"),
        local && path.join(local, "Microsoft", "WinGet", "Links"),
        local && path.join(local, "Programs", "OpenAI", "Codex", "bin"),
        // Where winget's installer for Copilot CLI puts it, as seen on GitHub's Windows machine.
        local && path.join(local, "GitHubCopilotCLI"),
      ]
    : ["/opt/homebrew/bin", "/usr/local/bin", "/home/linuxbrew/.linuxbrew/bin", "/snap/bin"]),
].filter((d): d is string => Boolean(d));

const PROGRAM: Record<Tool, string> = { claude: "claude", chatgpt: "codex", grok: "grok", copilot: "copilot" };

/** Installed with npm on Windows, a tool is a small script that starts the real program. Find that program. */
const BEHIND_SCRIPT: Record<Tool, string[]> = {
  claude: ["@anthropic-ai/claude-code/bin/claude.exe"],
  chatgpt: ["x64", "arm64"].map((cpu) => `@openai/codex/node_modules/@openai/codex-win32-${cpu}/vendor/${cpu === "x64" ? "x86_64" : "aarch64"}-pc-windows-msvc/bin/codex.exe`),
  grok: ["@xai-official/grok/bin/grok-native.exe", "@xai-official/grok/bin/grok.exe"],
  copilot: ["x64", "arm64"].flatMap((cpu) => [`@github/copilot/node_modules/@github/copilot-win32-${cpu}/copilot.exe`, `@github/copilot-win32-${cpu}/copilot.exe`]),
};

/**
 * On Windows, the folders programs are looked for in as the system has them
 * now. An installer adds its folder there, but a program that is already
 * running, this app included, keeps the list it started with. So a tool
 * installed a minute ago with the app's own Install button is found here.
 */
const addedSince = once("path-now", () => ({ at: 0, dirs: [] as string[] }));
function pathNow(): string[] {
  if (!WINDOWS) return [];
  if (Date.now() - addedSince.at < 15_000) return addedSince.dirs;
  const dirs: string[] = [];
  for (const key of ["HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment", "HKCU\\Environment"]) {
    try {
      const said = execFileSync("reg", ["query", key, "/v", "Path"], { encoding: "utf8", windowsHide: true, timeout: 5000, stdio: ["ignore", "pipe", "ignore"] });
      const list = said.match(/^\s*Path\s+REG_(?:EXPAND_)?SZ\s+(.*)$/im)?.[1] ?? "";
      // %USERPROFILE% and the like stand for folders of this computer.
      for (const dir of list.split(";")) if (dir.trim()) dirs.push(dir.trim().replace(/%([^%]+)%/g, (whole, name: string) => process.env[name] ?? process.env[name.toUpperCase()] ?? whole));
    } catch {
      // No such list, or the system wouldn't say. The usual places are still looked in.
    }
  }
  Object.assign(addedSince, { at: Date.now(), dirs });
  return dirs;
}

function lookIn(provider: Tool, dirs: string[]): string | undefined {
  const name = PROGRAM[provider];
  const names = WINDOWS ? [`${name}.exe`, `${name}.cmd`] : [name];
  for (const n of names) {
    for (const dir of dirs) {
      const full = path.join(/*turbopackIgnore: true*/ dir, n);
      if (!fs.existsSync(/*turbopackIgnore: true*/ full)) continue;
      if (!n.endsWith(".cmd")) return full;
      const real = BEHIND_SCRIPT[provider].map((p) => path.join(/*turbopackIgnore: true*/ dir, "node_modules", p)).find((p) => fs.existsSync(/*turbopackIgnore: true*/ p));
      return real ?? full;
    }
  }
  return undefined;
}

export function findProgram(provider: Tool): string | undefined {
  const custom = getSettings().tools?.[provider]?.path;
  if (custom) return fs.existsSync(custom) ? custom : undefined;
  const dirs = [...(process.env.PATH ?? "").split(path.delimiter), ...LOOK_IN].filter(Boolean);
  // Only when it isn't in any of the usual places is the system asked, which takes a moment.
  return lookIn(provider, dirs) ?? lookIn(provider, pathNow());
}

/** Any other program by its name: in a few places of its own first, then where the tools are looked for. */
export function findNamed(name: string, also: string[] = []): string | undefined {
  const names = WINDOWS ? [`${name}.exe`, `${name}.cmd`] : [name];
  const look = (dirs: string[]): string | undefined => {
    for (const n of names) {
      for (const dir of dirs) {
        const full = path.join(/*turbopackIgnore: true*/ dir, n);
        if (fs.existsSync(/*turbopackIgnore: true*/ full)) return full;
      }
    }
    return undefined;
  };
  for (const full of also) if (fs.existsSync(/*turbopackIgnore: true*/ full)) return full;
  return look([...(process.env.PATH ?? "").split(path.delimiter), ...LOOK_IN].filter(Boolean)) ?? look(pathNow());
}

/** Starts a tool. On Windows this also copes with the ones that are scripts. */
export function startTool(command: string, args: string[], options: SpawnOptions): ChildProcess {
  return crossSpawn(command, args, { windowsHide: true, ...options });
}

/** Runs a tool to the end and gives back what it printed, also when it ends with an error code. */
export function runTool(command: string, args: string[], env: Record<string, string>, timeout = 15_000): Promise<{ stdout: string; code: number | null }> {
  return new Promise((resolve, reject) => {
    const child = startTool(command, args, { env: env as NodeJS.ProcessEnv, stdio: ["ignore", "pipe", "ignore"], timeout });
    let stdout = "";
    child.stdout!.on("data", (d: Buffer) => (stdout += d.toString()));
    child.on("error", reject);
    child.on("close", (code) => resolve({ stdout, code }));
  });
}

/** What each system calls the window where commands are typed. */
export const TERMINAL = WINDOWS ? "PowerShell" : "Terminal";

/** The companies' own ways to install and sign in to their tools, word for word. */
export const COMMANDS: Record<Tool, { install: string; signIn: string; signOut?: string; update: string }> = {
  claude: {
    install: WINDOWS ? "irm https://claude.ai/install.ps1 | iex" : "curl -fsSL https://claude.ai/install.sh | bash",
    signIn: "claude auth login",
    signOut: "claude auth logout",
    update: "claude update",
  },
  chatgpt: {
    install: WINDOWS ? 'powershell -ExecutionPolicy ByPass -c "irm https://chatgpt.com/codex/install.ps1 | iex"' : "curl -fsSL https://chatgpt.com/codex/install.sh | sh",
    signIn: "codex login",
    signOut: "codex logout",
    update: WINDOWS ? 'powershell -ExecutionPolicy ByPass -c "irm https://chatgpt.com/codex/install.ps1 | iex"' : "curl -fsSL https://chatgpt.com/codex/install.sh | sh",
  },
  grok: {
    install: WINDOWS ? "irm https://x.ai/cli/install.ps1 | iex" : "curl -fsSL https://x.ai/cli/install.sh | bash",
    signIn: "grok login",
    signOut: "grok logout",
    update: "grok update",
  },
  // From GitHub's page "Installing GitHub Copilot CLI". It has no command that signs out: that is /logout inside it.
  copilot: {
    install: WINDOWS ? "winget install GitHub.Copilot" : "curl -fsSL https://gh.io/copilot-install | bash",
    signIn: "copilot login",
    update: "copilot update",
  },
};

const TOOL_NAME: Record<Tool, string> = { claude: "Claude Code", chatgpt: "Codex", grok: "Grok Build", copilot: "Copilot CLI" };
const LABEL = { install: "Install", signIn: "Sign in", signOut: "Sign out", update: "Update" };
type What = keyof typeof LABEL;

/** A command as it has to be typed for an extra account: with its folder in front, so the usual one is left alone. */
export function forAccount(command: string, tool: Tool, account: string, windows = WINDOWS): string {
  const folder = homeFor(tool, account);
  if (!folder) return command;
  const name = HOME_VARIABLE[tool]!;
  // PowerShell keeps such a setting until its window closes, so there it's taken away again.
  return windows
    ? `$env:${name} = '${folder.replaceAll("'", "''")}'; ${command}; Remove-Item Env:${name}`
    : `${name}='${folder.replaceAll("'", `'\\''`)}' ${command}`;
}

const aboutAccount = (what: What) => what === "signIn" || what === "signOut";
const stepId = (tool: Tool, what: What, account: string) => (account === MAIN || !aboutAccount(what) ? `${tool}:${what}` : `${tool}:${what}:${account}`);
const commandFor = (tool: Tool, what: What, account: string) => (aboutAccount(what) ? forAccount(COMMANDS[tool][what] ?? "", tool, account) : (COMMANDS[tool][what] ?? ""));

export function step(tool: Tool, what: What, account = inUse(tool)): Step {
  return { id: stepId(tool, what, account), label: aboutAccount(what) ? LABEL[what] : `${LABEL[what]} ${TOOL_NAME[tool]}`, command: commandFor(tool, what, account) };
}

/** Ollama's own way to install it, word for word, from ollama.com/download. It runs the models that live on this computer. */
export const OLLAMA_INSTALL = WINDOWS ? "irm https://ollama.com/install.ps1 | iex" : "curl -fsSL https://ollama.com/install.sh | sh";

/** Every command the desktop app may run for the person, by id. Nothing else can be run that way. */
export function allSteps(): Record<string, string> {
  const tools = Object.keys(COMMANDS) as Tool[];
  const whats = Object.keys(LABEL) as What[];
  return {
    ...Object.fromEntries(tools.flatMap((t) => accountsOf(t).flatMap((a) => whats.filter((w) => COMMANDS[t][w]).map((w) => [stepId(t, w, a.id), commandFor(t, w, a.id)])))),
    "local:install": OLLAMA_INSTALL,
  };
}

/** Signs an account out with its tool's own command, so that nothing of it stays behind, not even in a Mac's keychain. */
export async function signOut(tool: Tool, account: string): Promise<void> {
  const program = findProgram(tool);
  const command = COMMANDS[tool].signOut;
  if (program && command) await runTool(program, command.split(" ").slice(1), toolEnv(tool, account)).catch(() => {});
}

/**
 * Keys that would make a tool bill an API account in place of the plan the
 * person signed in with. They are taken out before anything starts, unless the
 * person has chosen to pay per message with that tool.
 */
const BILLS_SEPARATELY: Record<ProviderId, string[]> = {
  claude: ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL", "ANTHROPIC_PROFILE", "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX", "CLAUDE_CODE_USE_FOUNDRY"],
  chatgpt: ["OPENAI_API_KEY", "OPENAI_BASE_URL", "CODEX_API_KEY"],
  grok: ["XAI_API_KEY", "GROK_CODE_XAI_API_KEY"],
  gemini: [],
  // Ollama's servers bill for what they use. This app only uses Ollama on the person's own computers.
  local: ["OLLAMA_API_KEY"],
  // A model provider of the person's own, with its own key. copilot.ts keeps the whole family of these out.
  copilot: ["COPILOT_PROVIDER_API_KEY", "COPILOT_PROVIDER_BEARER_TOKEN", "COPILOT_PROVIDER_API_KEY_COMMAND"],
};
const EVERY_KEY = Object.values(BILLS_SEPARATELY).flat();

/** True when the person chose to let this tool use a key that bills per message. */
export const paysPerUse = (provider: ProviderId): boolean => getSettings().tools?.[provider]?.payPerUse === true;

/** For a tool that is signed in, but with a key that costs money for every message. */
export const payPerUse = (tool: string, plan: string): string =>
  `${tool} is signed in with a pay-per-use key, which bills for every message. Sign in with your ${plan} account to use your plan, or choose below to use the key.`;

/** Sign-ins handed over by a setting. They'd win over the account that was picked. */
const SIGN_IN_SETTINGS = ["CLAUDE_CODE_OAUTH_TOKEN", "CODEX_ACCESS_TOKEN", "COPILOT_GITHUB_TOKEN"];

/** What a tool is started with: this computer's own settings, less what it shouldn't get, and the folder of the account to use. */
export function toolEnv(provider: ProviderId, account = inUse(provider)): Record<string, string> {
  const allowed = paysPerUse(provider) ? BILLS_SEPARATELY[provider] : [];
  const folder = homeFor(provider, account);
  const env = Object.fromEntries(
    Object.entries(plainEnv()).filter(([k]) => (!EVERY_KEY.includes(k) || allowed.includes(k)) && !(folder && SIGN_IN_SETTINGS.includes(k))),
  );
  return { ...env, ...(getSettings().tools?.[provider]?.env ?? {}), ...(folder ? { [HOME_VARIABLE[provider]!]: folder } : {}) };
}

/** The files in each tool's folder that hold a sign-in. */
const SIGN_IN_FILES: Record<Tool, string[]> = {
  claude: [".credentials.json"],
  chatgpt: ["auth.json"],
  grok: ["auth.json", "auth-xai-subscription-token.json", "mcp_credentials.json"],
  // Where Copilot CLI keeps a sign-in when the computer has no keychain for it, and the services it was connected to
  // with their sign-ins.
  copilot: ["config.json", "mcp-config.json", "mcp-oauth-config"],
};
const USUAL: Record<Tool, string> = { claude: ".claude", chatgpt: ".codex", grok: ".grok", copilot: ".copilot" };

/** Every folder a tool keeps an account in: the usual one, one set for this computer, and the extra ones. */
function toolFolders(tool: Tool): string[] {
  const set = toolEnv(tool, MAIN)[HOME_VARIABLE[tool]!];
  return [path.join(/*turbopackIgnore: true*/ home, USUAL[tool]), ...(set ? [set] : []), ...accountsOf(tool).flatMap((a) => homeFor(tool, a.id) ?? [])];
}

/**
 * Where sign-ins and keys are kept: this app's, and each tool's own. Every tool
 * is told to keep its model out of these, in every mode.
 */
export function privatePlaces(): { path: string; folder: boolean }[] {
  const real = secretPaths().filter((p) => fs.existsSync(/*turbopackIgnore: true*/ p)).flatMap((p) => [p, fs.realpathSync.native(/*turbopackIgnore: true*/ p)]);
  return [...new Set(real)].map((p) => ({ path: p, folder: fs.statSync(/*turbopackIgnore: true*/ p).isDirectory() }));
}

const secretPaths = (): string[] => [
  APP,
  path.join(home, ".ssh"),
  ...(Object.keys(SIGN_IN_FILES) as Tool[]).flatMap((tool) => toolFolders(tool).flatMap((dir) => SIGN_IN_FILES[tool].map((f) => path.join(dir, f)))),
];

/** A rule for one path: true when it is in one of the places where sign-ins and keys are kept, by its real location too. */
function keeper(): (full: string) => boolean {
  const places = privatePlaces().map((p) => p.path);
  return (full) => {
    if (isPrivate(full)) return true;
    const real = realOf(full);
    return [full, real].some((f) => places.some((p) => f === p || f.startsWith(p + path.sep)));
  };
}

/** True for a file in one of the places where sign-ins and keys are kept: this app's, and each tool's own. */
export const keptPrivate = (full: string): boolean => keeper()(full);

/** True when a command spells out one of those places. */
function namesPrivate(command: string): boolean {
  const places = privatePlaces().map((p) => p.path);
  return places.some((p) => command.includes(p) || (p.startsWith(home) && command.includes(`~${p.slice(home.length)}`)));
}

/**
 * What a command could reach, from its words: see reach.ts. "private" is for a
 * command that gets to the sign-ins and keys by any path. Every model's
 * commands are put through this before anyone is asked, so that a yes to
 * `cat link.json` can't hand over a key the person never saw named.
 */
export function reachOfCommand(command: string, folder: string, look?: string[], from?: string): Reach {
  try {
    if (namesPrivate(command)) return "private";
    return reachOf(command, { folder, look, from, kept: keeper(), windows: WINDOWS });
  } catch (e) {
    // A command this can't make sense of is for the person to judge, like any other it isn't sure about.
    console.warn("A command couldn't be looked through:", (e as Error).message);
    return "unsure";
  }
}

/** What a model is told when its command was refused for that. */
export const KEPT_PRIVATE = "That is where sign-ins and keys are kept. No model here may open it.";

/**
 * How a rule names a full path. Claude Code wants a leading // and, on Windows,
 * the drive as a folder: //c/Users/ev. Grok takes the path as it is, with
 * forward slashes: C:/Users/ev.
 */
export function rulePath(p: string, style: "claude" | "grok", windows = WINDOWS): string {
  const forward = p.replaceAll("\\", "/");
  if (style === "grok") return forward;
  return windows ? `//${forward.replace(/^([A-Za-z]):/, (_, drive: string) => drive.toLowerCase())}` : `/${forward}`;
}

/**
 * The same places as "Read(…)" and "Edit(…)" rules, the way Claude Code and Grok
 * write them. A sign-in that isn't there yet is named too: it may be by tomorrow,
 * and Grok only reads its rules when it starts.
 */
export function privateRules(style: "claude" | "grok"): string[] {
  const there = privatePlaces();
  const notYet = secretPaths().filter((p) => !there.some((x) => x.path === p)).map((p) => ({ path: p, folder: false }));
  return [...there, ...notYet].flatMap(({ path: p, folder }) => {
    const pattern = rulePath(p, style) + (folder ? "/**" : "");
    return [`Read(${pattern})`, `Edit(${pattern})`];
  });
}

export function olderThan(a: string, b: string): boolean {
  const [x, y] = [a, b].map((v) => v.split(".").map((n) => Number.parseInt(n, 10) || 0));
  for (let i = 0; i < 3; i++) if ((x![i] ?? 0) !== (y![i] ?? 0)) return (x![i] ?? 0) < (y![i] ?? 0);
  return false;
}

// ── Talking to a tool that stays open ───────────────────────────────────────

type Params = Record<string, unknown>;
export type RpcHandler = (method: string, params: any) => Promise<unknown>;

export class RpcError extends Error {
  code?: number;
  data?: unknown;
  constructor(e: { message?: string; code?: number; data?: unknown }) {
    super(e.message ?? "It answered with an error.");
    this.code = e.code;
    this.data = e.data;
  }
}

/** Sends and receives JSON-RPC, one message per line, with a running program. */
export class RpcProcess {
  alive = true;
  onNotice: (method: string, params: any) => void = () => {};
  onRequest: RpcHandler = async (method) => {
    throw new RpcError({ code: -32601, message: `${method} isn't supported here` });
  };
  onExit: () => void = () => {};
  private child: ChildProcess;
  private next = 1;
  private waiting = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  private lastWords = "";
  private name: string;
  /** Done once the program has really gone, which is a moment after it is told to. */
  private gone: Promise<void>;

  constructor(name: string, command: string, args: string[], env: Record<string, string>) {
    this.name = name;
    this.child = startTool(command, args, { env: env as NodeJS.ProcessEnv, stdio: ["pipe", "pipe", "pipe"] });
    this.gone = new Promise((done) => {
      this.child.once("exit", () => done());
      this.child.once("error", () => done());
    });
    this.child.stderr!.on("data", (d: Buffer) => {
      this.lastWords = (this.lastWords + d.toString()).slice(-3000);
    });
    this.child.stdin!.on("error", () => {});
    this.child.on("error", (e) => this.end(e.message));
    this.child.on("exit", () => this.end());
    readline.createInterface({ input: this.child.stdout! }).on("line", (line) => this.receive(line));
  }

  private end(reason?: string): void {
    if (!this.alive) return;
    this.alive = false;
    const words = reason ?? this.lastWords.replace(/\u001b\[[0-9;]*m/g, "").trim().split("\n").at(-1) ?? "";
    const error = new Error(`${this.name} closed unexpectedly.${words ? ` It said: ${words.slice(0, 400)}` : ""}`);
    for (const w of this.waiting.values()) w.reject(error);
    this.waiting.clear();
    this.onExit();
  }

  private write(message: Params): void {
    if (this.alive) this.child.stdin!.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");
  }

  private receive(line: string): void {
    let m: any;
    try {
      m = JSON.parse(line);
    } catch {
      return; // A stray log line.
    }
    if (m.method && m.id !== undefined) {
      this.onRequest(m.method, m.params).then(
        (result) => this.write({ id: m.id, result: result ?? {} }),
        (e) => this.write({ id: m.id, error: { code: e?.code ?? -32000, message: String(e?.message ?? e) } }),
      );
    } else if (m.method) {
      this.onNotice(m.method, m.params);
    } else {
      const w = this.waiting.get(m.id);
      if (!w) return;
      this.waiting.delete(m.id);
      if (m.error) w.reject(new RpcError(m.error));
      else w.resolve(m.result);
    }
  }

  request<T = any>(method: string, params?: unknown, timeoutMs?: number): Promise<T> {
    if (!this.alive) return Promise.reject(new Error(`${this.name} isn't running.`));
    const id = this.next++;
    return new Promise<T>((resolve, reject) => {
      const timer =
        timeoutMs &&
        setTimeout(() => {
          this.waiting.delete(id);
          reject(new Error(`${this.name} took too long to answer.`));
        }, timeoutMs);
      const finish = <A,>(fn: (a: A) => void) => (a: A) => {
        if (timer) clearTimeout(timer);
        fn(a);
      };
      this.waiting.set(id, { resolve: finish(resolve), reject: finish(reject) });
      this.write({ id, method, ...(params === undefined ? {} : { params }) });
    });
  }

  notify(method: string, params: unknown = {}): void {
    this.write({ method, params });
  }

  /** Stops the program. For whoever is about to remove its files: the answer comes once it has gone, or after three seconds. */
  close(): Promise<void> {
    this.child.kill();
    this.end("closed");
    return Promise.race([this.gone, new Promise<void>((done) => setTimeout(done, 3000).unref?.())]);
  }
}

// Programs left running would outlive the app.
const children = once("children", () => new Set<RpcProcess>());
export function track(p: RpcProcess): RpcProcess {
  children.add(p);
  return p;
}
export function closePrograms(): void {
  for (const p of children) p.close();
  children.clear();
}

// ── How much of a plan is used ──────────────────────────────────────────────

/** By account, the way accountKey() names them. */
export const limits = once("limits", () => new Map<string, Limit[]>());

export function windowName(minutes: number | null | undefined): string {
  if (!minutes) return "Current limit";
  if (minutes <= 60 * 24) return `${Math.round(minutes / 60)}-hour limit`;
  if (Math.round(minutes / 1440) === 7) return "Weekly limit";
  return `${Math.round(minutes / 1440)}-day limit`;
}

export function resetText(when: string | undefined): string {
  if (!when) return "";
  const d = new Date(when);
  const sameDay = d.toDateString() === new Date().toDateString();
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return ` It resets ${sameDay ? `at ${time}` : `${d.toLocaleDateString([], { weekday: "long" })} at ${time}`}.`;
}
