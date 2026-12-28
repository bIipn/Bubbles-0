import type { ProviderId, Score, SwarmPart, Verdict } from "./types.ts";
import { PROVIDER_NAME } from "./types.ts";

// The parts of a swarm that are plain rules: reading what planners, judges and
// checkers send back, and counting votes so that nobody can vote for itself.

// ── Reading a model's answer ────────────────────────────────────────────────

/**
 * A plan, a judgement or a verdict comes as JSON in a block at the end of an
 * answer. Models get the wrapping wrong now and then, so if the block isn't
 * there, the last thing in the answer that reads as JSON will do.
 */
export function readBlock(text: string, name: string): unknown {
  const fenced = [...text.matchAll(new RegExp("```[ \\t]*(\\w*)[^\\n]*\\n([\\s\\S]*?)```", "g"))].reverse();
  for (const wanted of [name, "json", ""]) {
    for (const [, label, body] of fenced) {
      if ((label ?? "").toLowerCase() !== wanted) continue;
      const value = parse(body!);
      if (value !== undefined) return value;
    }
  }
  for (let at = text.lastIndexOf("}"); at !== -1; at = text.lastIndexOf("}", at - 1)) {
    for (let from = text.lastIndexOf("{", at), tries = 0; from !== -1 && tries < 200; from = text.lastIndexOf("{", from - 1), tries++) {
      const value = parse(text.slice(from, at + 1));
      // The innermost braces come first. Keep going out while what's around them still reads.
      if (value === undefined) continue;
      let best = value;
      for (let wider = text.lastIndexOf("{", from - 1); wider !== -1 && tries < 200; wider = text.lastIndexOf("{", wider - 1), tries++) {
        best = parse(text.slice(wider, at + 1)) ?? best;
        if (wider === 0) break;
      }
      return best;
    }
    if (at === 0) break;
  }
  return undefined;
}

function parse(text: string): unknown {
  try {
    const value: unknown = JSON.parse(text.trim().replace(/,\s*([}\]])/g, "$1"));
    return value && typeof value === "object" ? value : undefined;
  } catch {
    return undefined;
  }
}

/** An answer without the block that was meant for the app, also while it's still being written. */
export const withoutBlock = (text: string): string => text.replace(/\n*```[ \t]*(plan|scores|verdict|left)\b[^\n]*(\n[\s\S]*?(```|$)|$)/g, "").trimEnd();

const words = (v: unknown, most = 600): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, most) : "");
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

export interface Plan {
  finish: string[];
  way: "versions" | "parts";
  parts: SwarmPart[];
}

/** Who a plan means by a name. Only someone who is in the swarm counts. */
function whoIs(said: unknown, crew: readonly ProviderId[]): ProviderId | undefined {
  const name = words(said, 40).toLowerCase();
  return name ? crew.find((id) => id === name || PROVIDER_NAME[id].toLowerCase() === name) : undefined;
}

export function readPlan(text: string, mostParts: number, crew: readonly ProviderId[] = []): Plan | undefined {
  const p = readBlock(text, "plan") as { finish?: unknown; way?: unknown; parts?: unknown } | undefined;
  if (!p) return undefined;
  const finish = list(p.finish).map((f) => words(f)).filter(Boolean).slice(0, 8);
  const parts = list(p.parts)
    .map((x): SwarmPart => {
      const given = (x ?? {}) as { name?: unknown; task?: unknown; who?: unknown; why?: unknown };
      const who = whoIs(given.who, crew);
      const why = words(given.why, 160);
      // A reason without someone it's for says nothing.
      return { name: words(given.name, 60), task: words(given.task, 4000), ...(who ? { who, ...(why ? { why } : {}) } : {}) };
    })
    .filter((x) => x.task)
    .map((x, i) => ({ ...x, name: x.name || `Part ${i + 1}` }))
    .slice(0, mostParts);
  if (finish.length === 0 && parts.length === 0) return undefined;
  // One part is the whole job, so that's a version.
  return { finish, way: p.way === "parts" && parts.length > 1 ? "parts" : "versions", parts: p.way === "parts" && parts.length > 1 ? parts : [] };
}

export function readScores(text: string, letters: string[]): Record<string, Score> | undefined {
  const raw = readBlock(text, "scores") as Record<string, unknown> | undefined;
  if (!raw) return undefined;
  const given = (raw.versions && typeof raw.versions === "object" ? raw.versions : raw) as Record<string, { score?: unknown; good?: unknown; bad?: unknown } | undefined>;
  const out: Record<string, Score> = {};
  for (const letter of letters) {
    const v = given[letter] ?? given[letter.toLowerCase()] ?? given[`Version ${letter}`];
    const score = Number(v?.score);
    if (v?.score === undefined || v.score === null || !Number.isFinite(score)) continue;
    out[letter] = { score: Math.min(10, Math.max(0, score)), good: words(v.good) || undefined, bad: words(v.bad) || undefined };
  }
  // With fewer than two there was nothing to compare.
  return Object.keys(out).length > 1 ? out : undefined;
}

export function readVerdict(text: string, finish: string[]): Verdict | undefined {
  const v = readBlock(text, "verdict") as { met?: unknown; changes?: unknown } | undefined;
  if (!v || (v.met === undefined && v.changes === undefined)) return undefined;
  const changes = list(v.changes).map((c) => words(c, 1500)).filter(Boolean).slice(0, 12);
  const met = [...new Set(list(v.met).map(Number))].filter((n) => Number.isInteger(n) && n >= 1 && n <= finish.length).sort((a, b) => a - b);
  // A point that isn't met needs a change, also when the checker forgot to ask for one.
  if (changes.length === 0) for (const [i, f] of finish.entries()) if (!met.includes(i + 1)) changes.push(`This isn't true yet: ${f}`);
  return { done: changes.length === 0, met, changes };
}

export function readLeft(text: string): string[] {
  const at = text.lastIndexOf("```left");
  if (at === -1) return [];
  const body = text.slice(at).split("\n").slice(1).join("\n").split("```")[0]!;
  try {
    return list(JSON.parse(body.trim())).map((l) => words(l)).filter(Boolean);
  } catch {
    return body.trim() ? [words(body)] : [];
  }
}

// ── Keeping it fair ─────────────────────────────────────────────────────────

/**
 * Lines and phrases that give away who wrote something. Judges get to see the work without them.
 * A model on this computer goes by "Local" here, and may sign with its own name, so the best
 * known of those are taken out too.
 */
export function unsigned(text: string): string {
  const who = "(?:GitHub )?(?:Claude|ChatGPT|Codex|Grok|Gemini|Copilot|Qwen|Gemma|Llama|Mistral|DeepSeek)(?: Code| Build| CLI)?";
  // "Local" is also an ordinary word, so it only counts where it can't be anything but a name.
  const any = `(?:${who}|Local)`;
  return text
    .split("\n")
    .filter((l) => !new RegExp(`^\\s*(?:[-–—*_]+\\s*${who}[*_]*\\s*$|(?:[–—]|--)\\s*Local\\s*$|(?:.{0,3}\\s*)?Generated (?:with|by) .*${who}|Co-Authored-By:)`, "i").test(l))
    .join("\n")
    .replace(new RegExp(`\\b(?:As|I'm|I am) ${any}(?:,| here[,.]?| and)\\s*(\\w)`, "g"), (_, next: string) => next.toUpperCase())
    .trim();
}

/** A swarm that was asked to be bigger than usual makes more versions than one each. Usual is two helpers for every model. */
export const isBig = (size: number, models: number): boolean => size > Math.max(8, models * 2);

/** Each judge reads the versions in another order, so that being first helps nobody. */
export const orderFor = (letters: string[], judge: number): string[] => letters.map((_, i) => letters[(i + judge) % letters.length]!);

/** Letters in a random order, so that a letter doesn't say who made what. */
export function shuffled<T>(items: T[], random: () => number = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

export interface Ballot {
  judge: ProviderId;
  scores: Record<string, Score>;
}

/**
 * Who came out on top. Every ballot is read as a set of duels: of each two
 * versions, which one did this judge like better? That way a strict judge and a
 * generous one weigh the same.
 *
 * Models lean towards their own work, even without a name on it. So a judge that
 * prefers its own version is ignored, and one that prefers another's is believed.
 */
export function rank(makers: Record<string, ProviderId>, ballots: Ballot[]): string[] {
  const letters = Object.keys(makers).sort();
  // When one model made everything there are no sides to take.
  const rivals = new Set(Object.values(makers)).size > 1;
  const points = Object.fromEntries(letters.map((l) => [l, 0]));
  const others: Record<string, number[]> = Object.fromEntries(letters.map((l) => [l, []]));
  for (const { judge, scores } of ballots) {
    for (const a of letters) {
      if (scores[a] && !(rivals && makers[a] === judge)) others[a]!.push(scores[a].score);
      for (const b of letters) {
        if (!scores[a] || !scores[b] || scores[a].score <= scores[b].score) continue;
        if (rivals && makers[a] === judge && makers[b] !== judge) continue;
        points[a]!++;
        points[b]!--;
      }
    }
  }
  const average = (l: string) => (others[l]!.length ? others[l]!.reduce((x, y) => x + y, 0) / others[l]!.length : 0);
  return letters.sort((a, b) => points[b]! - points[a]! || average(b) - average(a) || a.localeCompare(b));
}
