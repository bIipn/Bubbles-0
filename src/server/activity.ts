import type { Activity, Finished, Message, ProviderId, ProviderUsage, UsageReport, UsageRow, Work, Working } from "../shared/types.ts";
import { PROVIDERS } from "../shared/types.ts";
import { asNow } from "../shared/words.ts";
import { accountKey, accountsOf, inUse } from "./accounts.ts";
import { pendingApprovals } from "./events.ts";
import { limits } from "./providers/common.ts";
import { runningIds } from "./runs.ts";
import { getThread, listThreads } from "./store.ts";
import type { Used } from "./usage.ts";
import { addTo, daysBack, emptyRow, firstDay, usedSince, whole } from "./usage.ts";

// Two looks at the same thing: what every model has used (the Usage panel), and
// who is at work right now in any chat (the Activity panel).

/** Rows by some name, the busiest first. */
function byName(used: Used[], nameOf: (u: Used) => string): { name: string; row: UsageRow }[] {
  const rows = new Map<string, UsageRow>();
  for (const u of used) {
    const name = nameOf(u);
    if (!rows.has(name)) rows.set(name, emptyRow());
    addTo(rows.get(name)!, u);
  }
  return [...rows].map(([name, row]) => ({ name, row: whole(row) })).sort((a, b) => b.row.answers - a.row.answers);
}

/** What each of a model's accounts did, when it has more than one or another one was used before. */
function byAccount(id: ProviderId, used: Used[]): ProviderUsage["accounts"] {
  const kept = accountsOf(id);
  const using = accountKey(id, inUse(id));
  const names = new Map(kept.map((a) => [accountKey(id, a.id), a.name]));
  const rows = byName(used, (u) => u.account);
  if (kept.length < 2 && rows.every((r) => r.name === using)) return undefined;
  // Every account that is still here is shown, also one that did nothing yet.
  for (const key of names.keys()) if (!rows.some((r) => r.name === key)) rows.push({ name: key, row: emptyRow() });
  return rows.map((r) => ({ name: names.get(r.name) ?? "An account that was removed", inUse: r.name === using, row: r.row }));
}

/** What one model did today, in the last 7 days and in the last 30, and the 30 days by version and by account. */
export function usedBy(id: ProviderId, now = new Date()): Pick<ProviderUsage, "today" | "week" | "month" | "versions" | "accounts"> {
  const [today, week, month] = [daysBack(0, now), daysBack(6, now), daysBack(29, now)];
  const mine = usedSince(month, now).filter((u) => u.provider === id);
  const rows = { today: emptyRow(), week: emptyRow(), month: emptyRow() };
  for (const u of mine) {
    const at = new Date(u.at);
    addTo(rows.month, u);
    if (at >= week) addTo(rows.week, u);
    if (at >= today) addTo(rows.today, u);
  }
  const accounts = byAccount(id, mine);
  return {
    today: whole(rows.today),
    week: whole(rows.week),
    month: whole(rows.month),
    // A version with no name is the one the model picks itself.
    versions: byName(mine, (u) => u.model ?? ""),
    ...(accounts ? { accounts } : {}),
  };
}

/**
 * What every model did, with how much of its plan is used as its company last said.
 * Nothing is looked up for this: the page asks every few seconds while the panel is open.
 */
export function usageReport(now = new Date()): UsageReport {
  const providers = PROVIDERS.map((id): ProviderUsage => {
    const bars = limits.get(accountKey(id, inUse(id)));
    return { id, ...usedBy(id, now), ...(bars?.length ? { limits: bars } : {}) };
  });
  const since = firstDay();
  return { at: now.toISOString(), ...(since ? { since } : {}), providers };
}

/** What an answer that is still being written is busy with, in a few words. */
function doing(m: Message): string {
  const last = m.parts.at(-1);
  if (!last) return "Starting";
  if (last.type === "tool") return last.status === "running" ? asNow(last.title) : "Reading what came back";
  if (last.type === "thinking") return "Thinking";
  if (last.type === "text") return "Writing";
  return "Working";
}

type Job = Pick<Work, "stage" | "round" | "version" | "part">;

/** A job in a swarm while it is being done ("making version B"), and once it is ("made version B"). */
function job(w: Job, done = false): string {
  if (w.stage === "plan") return done ? "planned the swarm" : "planning the swarm";
  if (w.stage === "make") return `${done ? "made" : "making"} ${w.part ? `"${w.part}"` : `version ${w.version ?? "?"}`}`;
  if (w.stage === "compare") return done ? "compared the versions" : "comparing the versions";
  if (w.stage === "combine") return w.round > 1 ? (done ? "made the changes" : "making the changes") : done ? "put it together" : "putting it together";
  return done ? "checked the result" : "checking the result";
}

/** How an answer ended, when there's more to say than that it is done. */
function how(u: Used): string | undefined {
  if (u.status === "done") return u.job && job(u.job, true);
  const ended = u.status === "stopped" ? "stopped" : u.limit ? "its plan's limit was reached" : "went wrong";
  return u.job ? `${ended} while ${job(u.job)}` : ended;
}

/** Every answer that is being written right now, in any chat, the one that started first at the top. */
export function atWork(): Working[] {
  const working: Working[] = [];
  for (const id of runningIds()) {
    let thread;
    try {
      thread = getThread(id);
    } catch {
      continue;
    }
    const asking = new Set(pendingApprovals(id).map((a) => a.answer));
    for (const m of thread.messages) {
      if (m.role !== "assistant" || m.status !== "running" || !m.provider) continue;
      working.push({
        id: m.id,
        thread: id,
        chat: thread.title,
        provider: m.provider,
        ...(m.modelName ? { modelName: m.modelName } : {}),
        startedAt: m.createdAt,
        doing: asking.has(m.id) ? "Waiting for your answer" : doing(m),
        ...(asking.has(m.id) ? { asking: true } : {}),
        ...(m.work ? { job: job(m.work) } : {}),
      });
    }
  }
  return working.sort((a, b) => a.startedAt.localeCompare(b.startedAt));
}

/** The last few answers that were finished, the newest first. */
export function finishedLately(now = new Date()): Finished[] {
  const titles = new Map(listThreads().map((t) => [t.id, t.title]));
  const lately: Finished[] = [];
  for (const u of usedSince(daysBack(1, now), now).reverse()) {
    if (lately.length >= 12) break;
    const chat = titles.get(u.thread);
    // A chat that was deleted since has nothing left to go back to.
    if (chat === undefined) continue;
    const ended = how(u);
    lately.push({
      thread: u.thread,
      chat,
      provider: u.provider,
      ...(u.model ? { modelName: u.model } : {}),
      at: u.at,
      seconds: Math.round(u.ms / 1000),
      status: u.status,
      ...(ended ? { how: ended } : {}),
    });
  }
  return lately;
}

/** Who is at work, and what was finished lately. */
export const activity = (now = new Date()): Activity => ({ now: atWork(), lately: finishedLately(now) });
