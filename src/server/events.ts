import path from "node:path";
import type { Approval, Decision, FormField, FormValues, ProviderId, SpotPicture, Thread, ThreadEvent } from "../shared/types.ts";
import { newId, once, realOf } from "./files.ts";
import { fieldsOf, valuesFor } from "./forms.ts";
import type { Reply } from "./forms.ts";
import { saveThread } from "./store.ts";

// ── Live updates ────────────────────────────────────────────────────────────

type Listener = (event: ThreadEvent) => void;
const listeners = once("listeners", () => new Map<string, Set<Listener>>());

export function listen(threadId: string, fn: Listener): () => void {
  let set = listeners.get(threadId);
  if (!set) listeners.set(threadId, (set = new Set()));
  set.add(fn);
  return () => {
    set.delete(fn);
    if (set.size === 0) listeners.delete(threadId);
  };
}

export function emit(threadId: string, event: ThreadEvent): void {
  for (const fn of listeners.get(threadId) ?? []) fn(event);
}

/** For changes every open window should know about. */
export function emitAll(event: ThreadEvent): void {
  for (const set of listeners.values()) for (const fn of set) fn(event);
}

/** What a phone gets when it may not see the computer: the same, without the pictures of its screen. */
export function withoutComputer(event: ThreadEvent): ThreadEvent {
  const plain = (a: Approval): Approval => {
    if (a.screen?.of !== "computer") return a;
    const { screen: _, ...rest } = a;
    return rest;
  };
  if (event.type === "approval") return { ...event, approval: plain(event.approval) };
  if (event.type === "snapshot") return { ...event, approvals: event.approvals.map(plain) };
  return event;
}

// ── Asking the person first ─────────────────────────────────────────────────

interface Waiting extends Approval {
  key: string;
  settle: (d: Decision, values?: Record<string, unknown>) => void;
}
const waiting = once("approvals", () => new Map<string, Waiting>());
/** Answers in which the person said no to something. */
const refused = once("refused", () => new Set<string>());
export const saidNo = (answer: string): boolean => refused.has(answer);

export interface Ask {
  thread: Thread;
  provider: ProviderId;
  /** The answer that needs it. */
  answer?: string;
  title: string;
  detail?: string;
  /** What "always allow in this chat" covers. Leave out to ask every time. */
  key?: string;
  screen?: SpotPicture;
  signal?: AbortSignal;
}

/**
 * "Always" for one edit covers every edit in the project's folder. Anywhere else
 * on the computer, and in the project's hidden folders, each edit is asked about.
 * So is a file in the folder that is a link to somewhere outside it: what counts
 * is where the file really is.
 */
export function editKey(folder: string, files: (string | undefined)[]): string | undefined {
  const within = (from: string, to: string): boolean => {
    const inside = path.relative(from, to);
    return inside !== "" && !path.isAbsolute(inside) && !/^\.\.?($|[\\/])/.test(inside);
  };
  const ordinary = (file: string | undefined) => {
    if (!file) return false;
    const full = path.resolve(folder, file);
    return within(folder, full) && !/(^|[\\/])\.[^\\/]+[\\/]/.test(path.relative(folder, full)) && within(realOf(folder), realOf(full));
  };
  return files.length > 0 && files.every(ordinary) ? "edit" : undefined;
}

/** Shows a card in the chat and waits for an answer. Stopping the answer means no. */
export async function askPerson(ask: Ask): Promise<boolean> {
  if (ask.key && ask.thread.allowed.includes(ask.key)) return true;
  return (await showCard(ask)) !== undefined;
}

/** A service's own question, with anything it wants filled in. */
export async function askForm(ask: Omit<Ask, "key"> & { from: string; schema?: Record<string, unknown> }): Promise<Reply> {
  const content = await showCard({ ...ask, fields: fieldsOf(ask.schema) });
  return content ? { action: "accept", content } : { action: "decline" };
}

/** What was filled in when the answer is yes, and nothing when it's no. */
function showCard(ask: Ask & { from?: string; fields?: FormField[] }): Promise<FormValues | undefined> {
  const { thread, key, fields } = ask;
  if (ask.signal?.aborted) return Promise.resolve(undefined);

  return new Promise((resolve) => {
    const id = newId("a");
    const approval: Approval = {
      id,
      threadId: thread.id,
      provider: ask.provider,
      ...(ask.answer ? { answer: ask.answer } : {}),
      title: ask.title,
      detail: ask.detail?.slice(0, 4000),
      canRemember: Boolean(key),
      ...(ask.from ? { from: ask.from } : {}),
      ...(fields?.length ? { fields } : {}),
      ...(ask.screen ? { screen: ask.screen } : {}),
    };
    const stop = () => settle("deny");
    const settle = (d: Decision, values: Record<string, unknown> = {}) => {
      if (!waiting.delete(id)) return;
      ask.signal?.removeEventListener("abort", stop);
      if (d === "always" && key) {
        thread.allowed.push(key);
        saveThread(thread);
      }
      emit(thread.id, { type: "approval_done", id });
      resolve(d === "deny" ? undefined : valuesFor(fields ?? [], values));
    };
    waiting.set(id, { ...approval, key: key ?? "", settle });
    ask.signal?.addEventListener("abort", stop, { once: true });
    emit(thread.id, { type: "approval", approval });
  });
}

export function answer(id: string, decision: Decision, values?: Record<string, unknown>): boolean {
  const w = waiting.get(id);
  if (!w) return false;
  if (decision === "deny" && w.answer) refused.add(w.answer);
  w.settle(decision, values);
  // The same thing may be waiting twice when a model asks in parallel, or when a swarm's helpers do.
  if (decision === "always" && w.key) {
    for (const other of [...waiting.values()]) {
      if (other.threadId === w.threadId && other.key === w.key) other.settle("allow");
    }
  }
  return true;
}

export function pendingApprovals(threadId: string): Approval[] {
  return [...waiting.values()]
    .filter((w) => w.threadId === threadId)
    .map(({ key: _key, settle: _settle, ...approval }) => approval);
}
