import type { Fit, LocalOffer } from "./types.ts";

// The short list of models worth downloading, and which of them a computer can
// run. Any other model can still be had by its name.
//
// Sizes and what each one can do are as Ollama's own pages listed them on
// 27 December 2026 (https://ollama.com/library/<name>). When a newer small model
// is worth having, add a line here: the list goes out with the next update.

interface Listed {
  id: string;
  maker: string;
  /** The download, in GB. */
  gb: number;
  tools: boolean;
  thinks: boolean;
  sees: boolean;
}

export const LISTED: Listed[] = [
  { id: "qwen3:0.6b", maker: "Alibaba", gb: 0.52, tools: true, thinks: true, sees: false },
  { id: "bonsai-2:2b", maker: "Prism ML", gb: 0.91, tools: true, thinks: true, sees: true },
  { id: "qwen3:1.7b", maker: "Alibaba", gb: 1.4, tools: true, thinks: true, sees: false },
  { id: "bonsai-2:4b", maker: "Prism ML", gb: 1.6, tools: true, thinks: true, sees: true },
  { id: "qwen3:4b", maker: "Alibaba", gb: 2.5, tools: true, thinks: true, sees: false },
  { id: "bonsai-2:9b", maker: "Prism ML", gb: 3.2, tools: true, thinks: true, sees: true },
  { id: "qwen3:8b", maker: "Alibaba", gb: 5.2, tools: true, thinks: true, sees: false },
  { id: "bonsai-2:27b", maker: "Prism ML", gb: 8.3, tools: true, thinks: true, sees: true },
  { id: "gpt-oss:20b", maker: "OpenAI", gb: 14, tools: true, thinks: true, sees: false },
  { id: "qwen4:35b-a3b", maker: "Alibaba", gb: 37, tools: true, thinks: true, sees: true },
];

/**
 * The one to start with, biggest first: the largest of these that runs well is
 * marked as the pick. They are the ones known to be dependable with tools, which
 * is what a model needs here to open files and use the memory.
 */
const FIRST_PICKS = ["gpt-oss:20b", "qwen3:8b", "qwen3:4b", "qwen3:1.7b", "qwen3:0.6b"];

/**
 * Whether a model of this size runs on a computer with this much memory.
 * A model needs about its own size in memory, a little more for what it is
 * reading, and the rest of the computer needs room too.
 */
export function fit(gb: number, memory: number): Fit {
  const needs = gb * 1.1 + 1;
  if (needs <= memory * 0.6) return "good";
  if (needs <= memory * 0.8) return "slow";
  return "no";
}

/**
 * How much a model reads at once, in tokens: the chat, its tools and its answer
 * all have to fit in it. More takes more memory, so it goes by what is left once
 * the model itself is loaded. Never more than the model can take.
 */
export function contextFor(gb: number, memory: number, most?: number): number {
  const left = memory * 0.7 - gb * 1.1;
  const wanted = left >= 10 ? 32_768 : left >= 5 ? 16_384 : left >= 2 ? 8_192 : 4_096;
  return Math.max(2_048, Math.min(wanted, most ?? wanted));
}

/** The short list for one computer: what fits, the pick first, then the bigger ones before the smaller. */
export function offersFor(memory: number, have: string[]): LocalOffer[] {
  const best = FIRST_PICKS.find((id) => fit(LISTED.find((m) => m.id === id)!.gb, memory) === "good");
  const order: Record<Fit, number> = { good: 0, slow: 1, no: 2 };
  return LISTED.map((m): LocalOffer => ({ ...m, fit: fit(m.gb, memory), have: have.some((h) => sameModel(h, m.id)), ...(m.id === best ? { best: true } : {}) }))
    .filter((m) => m.fit !== "no")
    .sort((a, b) => Number(b.best ?? false) - Number(a.best ?? false) || order[a.fit] - order[b.fit] || b.gb - a.gb);
}

/** Ollama calls "qwen3" and "qwen3:latest" the same model. */
export const sameModel = (a: string, b: string): boolean => withTag(a) === withTag(b);
const withTag = (name: string): string => (name.includes(":") ? name : `${name}:latest`).toLowerCase();

/** A model's name as Ollama takes it: letters, digits and . _ - / : only. Anything else isn't a name. */
export const MODEL_NAME = /^[A-Za-z0-9][\w.\-/:]{0,198}$/;

/** Models that run on Ollama's servers bill for what they use, so this app leaves them out. */
export const isCloud = (name: string): boolean => /[-:]cloud$/i.test(name.trim());

/** "2.5 GB", "523 MB" */
export function sizeWords(bytes: number): string {
  const gb = bytes / 1e9;
  if (gb >= 10) return `${Math.round(gb)} GB`;
  if (gb >= 1) return `${gb.toFixed(1).replace(/\.0$/, "")} GB`;
  return `${Math.max(1, Math.round(bytes / 1e6))} MB`;
}
