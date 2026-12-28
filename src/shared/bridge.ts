import type { ProviderId } from "./types.ts";
import { PROVIDERS } from "./types.ts";

// The bridge lets another AI app ask the models in this one. These are the
// rules for it that need no server: what an app is called, which model it is,
// and who a question goes to.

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
