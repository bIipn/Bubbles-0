import { once } from "./files.ts";

// When something goes wrong that nobody wrote a sentence for, the screen only says
// "The app ran into a problem", so nothing from inside the app ends up in front of
// whoever is looking. The real reason is kept here, for the check-up's report, where
// the person can read it and pass it on.
//
// That report can be posted where anyone reads it, so what is kept is the kind of
// problem and where it happened, not what the person was working on. It is kept in
// memory only, and starts empty each time the app starts.

export interface Problem {
  /** When it last happened. */
  at: string;
  /** What was being done, such as "GET /api/usage" or "a swarm". */
  where: string;
  says: string;
  /** How often it has happened since the app started. */
  times: number;
}

// Few enough that the report still fits where it is written up.
const MOST = 12;
const kept = once("problems", () => [] as Problem[]);

/**
 * An error's own words, with whatever may be the person's taken out: a quoted file name or
 * piece of text, the rest of a web address, and anything long enough to be a key.
 * A quoted name from the code itself, such as 'title', says what went wrong and is kept.
 */
export function wordsOf(e: unknown): string {
  if (!(e instanceof Error)) return "Something was thrown that isn't an error.";
  const code = (e as NodeJS.ErrnoException).code;
  const first = (e.message.split("\n")[0] ?? "")
    .replace(/https?:\/\/[^\s"'`)]+/g, (address) => {
      try {
        return `${new URL(address).origin}/…`;
      } catch {
        return "(a web address)";
      }
    })
    // An apostrophe inside a word, as in "couldn't", doesn't open a quote.
    .replace(/"([^"]*)"|(?<![A-Za-z])'([^']*)'|`([^`]*)`/g, (whole, a?: string, b?: string, c?: string) => (/^[A-Za-z_$][\w$.-]{0,30}$/.test(a ?? b ?? c ?? "") ? whole : "(…)"))
    .replace(/[A-Za-z0-9_+=-]{24,}/g, "(a long code)")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
  const kind = e.name && e.name !== "Error" ? e.name : "";
  return [kind, typeof code === "string" && !first.includes(code) ? code : "", first || "(it said nothing)"].filter(Boolean).join(": ");
}

/** Keeps what went wrong, for the check-up. Only the last few. */
export function keepProblem(where: string, e: unknown): void {
  const says = wordsOf(e);
  // A panel asks again every second or so. The same problem from the same place is counted, not listed again.
  const same = kept.findIndex((p) => p.where === where && p.says === says);
  const times = same < 0 ? 1 : kept.splice(same, 1)[0]!.times + 1;
  kept.push({ at: new Date().toISOString(), where, says, times });
  if (kept.length > MOST) kept.splice(0, kept.length - MOST);
}

export const recentProblems = (): Problem[] => [...kept];

/** For tests. */
export const forgetProblems = (): void => void kept.splice(0);
