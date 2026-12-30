import type { ProviderId } from "./types.ts";
import { PROVIDERS } from "./types.ts";

// The bridge lets another AI app ask the models in this one: Claude, ChatGPT,
// Gemini, Grok, Copilot or any other app that takes connectors. These are the
// rules for it that need no server: what an app is called, which model it is,
// who a question goes to, and how each app is told about the bridge.

/** Who is tried first when the person hasn't said. The models on this computer come last: they are small and slow next to the others. */
export const USUAL_ORDER: readonly ProviderId[] = ["chatgpt", "grok", "gemini", "copilot", "claude", "local"];

/** The order as the person set it, with every model in it exactly once. */
export function wholeOrder(given: unknown): ProviderId[] {
  const picked = Array.isArray(given) ? given.filter((p): p is ProviderId => PROVIDERS.includes(p as ProviderId)) : [];
  return [...new Set([...picked, ...USUAL_ORDER])];
}

/** An app that asks, by what it calls itself, and the model it is when it is one of the six. */
const KNOWN: [RegExp, string, ProviderId?][] = [
  [/claude[ -]?code/i, "Claude Code", "claude"],
  [/claude|anthropic/i, "Claude", "claude"],
  [/codex/i, "Codex", "chatgpt"],
  [/chatgpt|openai/i, "ChatGPT", "chatgpt"],
  [/gemini|google/i, "Gemini", "gemini"],
  [/grok|xai/i, "Grok", "grok"],
  [/copilot/i, "Copilot", "copilot"],
  [/cursor/i, "Cursor"],
  [/vscode|visual studio code/i, "VS Code"],
];

/**
 * What an app that asks is called on the screen. An app says its own name, so
 * the name is cut down to plain letters and never trusted for anything.
 */
export function appName(given: string | null | undefined): string {
  const plain = (given ?? "").replace(/[^\p{L}\p{N} ._-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 40);
  if (!plain) return "another app";
  return KNOWN.find(([like]) => like.test(plain))?.[1] ?? plain;
}

/** The model an app is itself, so that "anyone" never means asking the one who is asking. */
export const sameModel = (app: string): ProviderId | undefined => KNOWN.find(([, name]) => name === app)?.[2];

/** Which model a name means. Nothing for "auto" and for no name at all, and null for a name that is no model here. */
export function modelNamed(given: unknown): ProviderId | undefined | null {
  if (given === undefined || given === null) return undefined;
  const name = String(given).trim().toLowerCase();
  if (!name || name === "auto" || name === "any" || name === "anyone") return undefined;
  if (PROVIDERS.includes(name as ProviderId)) return name as ProviderId;
  if (/chat ?gpt|openai|codex|^gpt/.test(name)) return "chatgpt";
  if (/claude|anthropic/.test(name)) return "claude";
  if (/gemini|google/.test(name)) return "gemini";
  if (/grok|xai/.test(name)) return "grok";
  if (/copilot|github/.test(name)) return "copilot";
  if (/local|ollama|own computer|on this computer/.test(name)) return "local";
  return null;
}

export interface LineUp {
  /** The model that was asked for by name. */
  wanted?: ProviderId;
  order: readonly ProviderId[];
  ready: ReadonlySet<ProviderId>;
  /** Whose plan was used up when they were last asked. */
  limited: ReadonlySet<ProviderId>;
  /** The model the asking app is itself. */
  host?: ProviderId;
  /** Move on to the next model when one is at its limit. */
  passOn: boolean;
}

/**
 * Who gets the question, and who is next if their plan turns out to be used up.
 * A model that was asked for by name goes first whatever its limit says: the
 * person may know better. Nobody is ever in the line twice, so a question can't
 * go round in circles, and the line only ever holds different models: it never
 * reaches for a second account with the same company.
 */
export function lineUp(o: LineUp): ProviderId[] {
  const able = [...new Set(o.order)].filter((p) => o.ready.has(p) && p !== o.host);
  const fresh = able.filter((p) => !o.limited.has(p));
  if (o.wanted) {
    if (!o.ready.has(o.wanted)) return [];
    return [o.wanted, ...(o.passOn ? fresh.filter((p) => p !== o.wanted) : [])];
  }
  // Everyone at their limit: try them anyway, in order. A limit may have lifted since.
  const line = fresh.length ? fresh : able;
  return o.passOn ? line : line.slice(0, 1);
}

// ── Connecting an app ───────────────────────────────────────────────────────

/** What runs the bridge's small program on this computer. */
export interface BridgeRun {
  command: string;
  args: string[];
  env?: Record<string, string>;
}

/** A path or a word as a terminal takes it. */
export function quoted(text: string, windows: boolean): string {
  if (/^[\w./:=@%+-]+$/.test(text)) return text;
  return windows ? `"${text.replaceAll('"', '\\"')}"` : `'${text.replaceAll("'", `'\\''`)}'`;
}

/**
 * The ways an app on this computer is told about the bridge. A "file" is opened
 * like an installer, a "line" is pasted where commands are typed, and a "list"
 * is pasted into the app's own list of connectors.
 */
export const LOCAL_WAYS = [
  { id: "claude", name: "Claude", kind: "file", about: "Claude's desktop app" },
  { id: "claude-code", name: "Claude Code", kind: "line", about: "Claude Code, in Terminal or an editor" },
  { id: "codex", name: "ChatGPT's Codex", kind: "line", about: "Codex: ChatGPT's coding app, its command line and its editor add-on" },
  { id: "gemini-cli", name: "Gemini CLI", kind: "line", about: "Gemini CLI, Google's command line" },
  { id: "grok-build", name: "Grok Build", kind: "line", about: "Grok Build, xAI's command line" },
  { id: "copilot-cli", name: "Copilot CLI", kind: "line", about: "Copilot CLI, GitHub's command line" },
  { id: "vscode", name: "VS Code", kind: "list", about: "Copilot in VS Code" },
  { id: "cursor", name: "Cursor", kind: "list", about: "Cursor" },
  { id: "other", name: "Another app", kind: "list", about: "Any other app that takes connectors" },
] as const;
export type LocalWay = (typeof LOCAL_WAYS)[number]["id"];

/** Where a "list" goes, in the app's own words. */
export const LIST_GOES: Partial<Record<LocalWay, string>> = {
  vscode: "In VS Code, press Ctrl+Shift+P (Cmd+Shift+P on a Mac), run “MCP: Open User Configuration”, and paste this. If the file has servers already, add the bubbles part to them.",
  cursor: "In Cursor, open Settings, then MCP, then “Add new global MCP server”, and paste this. If the file has servers already, add the bubbles part to them.",
  other: "Most editors and chat apps on a computer take a connector this way: LM Studio, Windsurf, Zed, Cline, Goose and others. Theirs may be called an MCP server.",
};

/** What a tool is given to start the bridge's small program. Each has its own way of being told. */
export function lineFor(way: LocalWay, run: BridgeRun, windows: boolean): string {
  const program = [run.command, ...run.args].map((w) => quoted(w, windows)).join(" ");
  const env = Object.entries(run.env ?? {});
  const each = (flag: string) => env.map(([k, v]) => ` ${flag} ${quoted(`${k}=${v}`, windows)}`).join("");
  if (way === "claude-code") return `claude mcp add bubbles --scope user${each("-e")} -- ${program}`;
  if (way === "codex") return `codex mcp add bubbles${each("--env")} -- ${program}`;
  // Gemini's takes what it is told before the name, and the program after it.
  if (way === "gemini-cli") return `gemini mcp add -s user${each("-e")} bubbles ${program}`;
  if (way === "grok-build") return `grok mcp add bubbles${each("-e")} -- ${program}`;
  if (way === "copilot-cli") return `copilot mcp add bubbles${each("--env")} -- ${program}`;
  const entry = { command: run.command, args: run.args, ...(env.length ? { env: run.env } : {}) };
  // VS Code calls its list "servers" and wants to be told how each one is reached.
  if (way === "vscode") return JSON.stringify({ servers: { bubbles: { type: "stdio", ...entry } } }, null, 2);
  return JSON.stringify({ mcpServers: { bubbles: entry } }, null, 2);
}

/**
 * The chat apps that take a connector by its web address, on the web and on a
 * phone, and where each one asks for it. Their own words for the menus, from
 * each company's help pages on 28 December 2026. These move: ChatGPT's was under
 * "Developer mode" earlier in 2026, and is under Plugins now.
 */
export const WEB_APPS = [
  {
    id: "chatgpt",
    name: "ChatGPT",
    steps: ["On chatgpt.com, open Plugins. Press the plus, then Add custom MCP server.", "Give it a name, and paste the address where it asks for the server's URL. Pick OAuth where it asks how to sign in, agree to its warning, and press Create as a plugin.", "Install the plugin it made. Then, in a chat, type @, pick it, and say what you want from whom."],
    note: "ChatGPT has this on its website only, and not on every plan. If the plus has no Add custom MCP server, your plan doesn't have it. ChatGPT's Codex, under On this computer, is the other way in. ChatGPT asks before it uses a plugin it doesn't know. That is its own check.",
  },
  {
    id: "claude",
    name: "Claude",
    steps: ["In Claude, open Customize, then Connectors.", "Press Add, then Add custom connector. Paste the address and press Continue. Under Sign-in method, keep OAuth. If it asks how Claude identifies itself, pick Automatic registration. Then press Add.", "It then works in Claude on the web, on your phone and in its desktop app."],
    note: "Claude's free plan takes one custom connector.",
  },
  {
    id: "gemini",
    name: "Gemini",
    steps: ["On gemini.google.com, open Settings, then Connected Apps. If it isn't there, open Personal Intelligence first.", "Under Custom apps, press Add a custom app. Paste the address and press Next.", "It then works in Gemini on the web and on your phone."],
    note: "Google has this for personal accounts in the US, for people of 18 and over, in English, with History turned on.",
  },
  {
    id: "grok",
    name: "Grok",
    steps: ["Open grok.com/connectors.", "Press New Connector, then Custom. Paste the address and sign in when it asks.", "In a chat, say what you want from whom."],
    note: "",
  },
  {
    id: "lechat",
    name: "Le Chat",
    steps: ["In Le Chat, open the side panel, then Intelligence, then Connectors.", "Press Add Connector, then Custom MCP Connector. Name it bubbles, as one word, and paste the address as the server's URL.", "In a chat, say what you want from whom."],
    note: "In a team, only its administrator can add a connector.",
  },
  {
    id: "other",
    name: "Another app",
    steps: ["Look in its settings for connectors, connected apps or MCP servers.", "Add one of your own, and paste the address. Where it asks how to sign in, pick OAuth.", "In a chat, say what you want from whom."],
    note: "Any app that takes a connector by its web address works this way.",
  },
] as const;
export type WebApp = (typeof WEB_APPS)[number]["id"];
