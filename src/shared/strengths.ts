import type { ProviderId } from "./types.ts";

// What each model tends to be good at, in a line a planner can go by when it
// hands out the parts of a job. They are rough on purpose: a place for the
// planner to start from. What the person says in their message always wins.

export const STRENGTHS: Record<ProviderId, string> = {
  claude: "careful, long work: code that has to be right, writing, thinking a hard problem through",
  chatgpt: "an all-rounder: code, data, tables, explaining something step by step",
  grok: "quick, and at home with what is new: looking things up on the web, news, what people are saying",
  gemini: "takes in a lot at once: long documents, many files, pictures",
  local: "small, and runs on this computer: short, simple jobs only, such as summing up, rewording, sorting or checking a list",
  copilot: "code in a project: changes across several files, tests, anything to do with GitHub",
};

/** Models that are for small jobs. They don't plan a swarm or put its result together while anyone else can. */
export const SMALL: readonly ProviderId[] = ["local"];

/** The same crew, with the ones for small jobs at the end. */
export function leadsFirst<T extends { provider: ProviderId }>(crew: T[]): T[] {
  return [...crew.filter((c) => !SMALL.includes(c.provider)), ...crew.filter((c) => SMALL.includes(c.provider))];
}

/**
 * Who makes a part, in the order to try them: whoever the plan gave it to, then
 * the others, starting at a different one for each part so the work is spread.
 * The ones for small jobs come last, unless the plan picked one.
 */
export function makersFor<T extends { provider: ProviderId }>(crew: T[], who: ProviderId | undefined, part: number): T[] {
  const rest = leadsFirst(crew);
  const big = rest.filter((c) => !SMALL.includes(c.provider));
  const from = big.length ? part % big.length : 0;
  const turned = [...big.slice(from), ...big.slice(0, from), ...rest.filter((c) => SMALL.includes(c.provider))];
  const picked = turned.find((c) => c.provider === who);
  return picked ? [picked, ...turned.filter((c) => c !== picked)] : turned;
}
