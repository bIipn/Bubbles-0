import fs from "node:fs";
import path from "node:path";
import type { ProviderId, UsageRow, Work } from "../shared/types.ts";
import { APP, ensureDir, once } from "./files.ts";

// A line is written down each time a model finishes an answer: who, when, how
// long, how many tools, and how many tokens where its company says. Nothing of
// what was said. The Usage and Activity panels are read from these lines.
//
// One file per month, in .app/usage, a line of JSON per answer.

const DIR = path.join(APP, "usage");
const fileFor = (day: Date): string => path.join(DIR, `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}.jsonl`);

export interface Used {
  /** When the answer ended. */
  at: string;
  provider: ProviderId;
  /** Which account, the way accountKey() names it. */
  account: string;
  /** The version that answered, by the name the screen shows. */
  model?: string;
  thread: string;
  ms: number;
  status: "done" | "stopped" | "failed";
  /** It failed because a plan's limit was reached. */
  limit?: boolean;
  tools: number;
  read?: number;
  written?: number;
  /** Its job, when it was part of a swarm. */
  job?: Pick<Work, "stage" | "round" | "version" | "part">;
}

export function noteUsage(u: Used): void {
  try {
    ensureDir(DIR);
    fs.appendFileSync(fileFor(new Date(u.at)), `${JSON.stringify(u)}\n`, { mode: 0o600 });
  } catch (e) {
    // Counting is never worth losing an answer over.
    console.error("Couldn't write down what was used:", e);
  }
}

/** A month's lines as they were last read, so a panel that asks every second doesn't read the file every second. */
const read = once("usage", () => new Map<string, { size: number; changed: number; lines: Used[] }>());

function linesOf(file: string): Used[] {
  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    return [];
  }
  const last = read.get(file);
  if (last && last.size === stat.size && last.changed === stat.mtimeMs) return last.lines;
  const lines: Used[] = [];
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    if (!line) continue;
    try {
      lines.push(JSON.parse(line) as Used);
    } catch {} // A line cut short when the computer went off.
  }
  read.set(file, { size: stat.size, changed: stat.mtimeMs, lines });
  return lines;
}

/** Everything written down since a moment, oldest first. */
export function usedSince(since: Date, now = new Date()): Used[] {
  const out: Used[] = [];
  for (const month = new Date(since.getFullYear(), since.getMonth(), 1); month <= now; month.setMonth(month.getMonth() + 1)) {
    for (const u of linesOf(fileFor(month))) if (new Date(u.at) >= since) out.push(u);
  }
  return out;
}

/** The day of the oldest record there is. */
export function firstDay(): string | undefined {
  try {
    const first = fs.readdirSync(DIR).filter((f) => /^\d{4}-\d{2}\.jsonl$/.test(f)).sort()[0];
    return first ? linesOf(path.join(DIR, first))[0]?.at : undefined;
  } catch {
    return undefined;
  }
}

export const emptyRow = (): UsageRow => ({ answers: 0, failed: 0, limited: 0, seconds: 0, tools: 0 });

/** Adds one answer to a row. The seconds are kept exact here; whole() rounds them once everything is in. */
export function addTo(row: UsageRow, u: Used): void {
  row.answers++;
  if (u.status === "failed") row.failed++;
  if (u.limit) row.limited++;
  row.seconds += u.ms / 1000;
  row.tools += u.tools;
  if (u.read !== undefined) row.read = (row.read ?? 0) + u.read;
  if (u.written !== undefined) row.written = (row.written ?? 0) + u.written;
}

/** A row with its seconds rounded, for showing. */
export const whole = (row: UsageRow): UsageRow => ({ ...row, seconds: Math.round(row.seconds) });

/** Midnight at the start of a day, so many days back. */
export function daysBack(days: number, now = new Date()): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - days);
}
