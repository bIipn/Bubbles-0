import type { Choice, Message, Mode, NotePart, PicturePart, ProviderId, TextPart, ThinkingPart, Thread, ToolPart } from "../shared/types.ts";
import { PROVIDER_NAME } from "../shared/types.ts";
import { accountKey, inUse } from "./accounts.ts";
import { connectedTools } from "./connections.ts";
import { emit } from "./events.ts";
import { LimitError, PersonError } from "./files.ts";
import { atWork, hubToken, letGo, workKey } from "./hub.ts";
import type { AtWork } from "./hub.ts";
import { claude } from "./providers/claude.ts";
import { codex } from "./providers/codex.ts";
import { copilot } from "./providers/copilot.ts";
import { gemini } from "./providers/gemini.ts";
import { grok } from "./providers/grok.ts";
import { local } from "./providers/local.ts";
import { statusOf } from "./status.ts";
import { saveThreadSoon } from "./store.ts";
import { noteUsage } from "./usage.ts";

// One answer from one model, from its first word to its last. runs.ts decides who
// answers a message, and swarm.ts who does what in a swarm. Both get it done here.

/** A model that was picked, with the name the screen shows for its version. */
export type Asked = Choice & { modelName?: string };

/** Everything a model needs to give one answer. */
export interface Job {
  thread: Thread;
  choice: Choice;
  /** Which of the person's accounts with that company it runs on. */
  account: string;
  mode: Mode;
  folder: string;
  /** The folder is its own copy, so files in it can be changed without asking. */
  own?: boolean;
  /** Other folders it may read. */
  look?: string[];
  instructions: string;
  /** The new message, with whatever this model missed in front of it. */
  prompt: string;
  /** The same, with the whole chat in front: for when its own copy is gone. */
  fullPrompt: string;
  /** This model's id for the conversation, if it has been here before. */
  session?: string;
  /** Nobody will pick this up again, so the tool needn't keep a copy. */
  passing?: boolean;
  /**
   * One of several at work at the same time. It gets the person's files and this
   * app's tools, but not what is connected to their own account, and it can't
   * start helpers of its own.
   */
  helper?: boolean;
  hub: { url: string; headers: Record<string, string> };
  /** Messages before the new one. For a model that keeps no copy of its own. */
  history: Message[];
  /** The new message for that model, with other answers to it in front. */
  question: string;
  /** Just what the person typed. */
  text: string;
  signal: AbortSignal;
  /** Its place at the hub. In a swarm one model can have several jobs going at once. */
  seat: string;
  out: Answer;
}

export type Adapter = (job: Job) => Promise<void>;

const ADAPTERS: Record<ProviderId, Adapter> = { claude, chatgpt: codex, grok, gemini, local, copilot };

/** Collects an answer as it arrives, and shows it as it grows. */
export class Answer {
  readonly thread: Thread;
  readonly message: Message;
  session?: string;
  /** Tokens it read and wrote so far, where its company says. */
  read?: number;
  written?: number;

  /** Adds what one step of the answer used. An answer that uses tools asks its model several times. */
  used(read: number | undefined, written: number | undefined): void {
    if (Number.isFinite(read) && read! > 0) this.read = (this.read ?? 0) + read!;
    if (Number.isFinite(written) && written! > 0) this.written = (this.written ?? 0) + written!;
  }

  constructor(thread: Thread, message: Message) {
    this.thread = thread;
    this.message = message;
  }

  text(piece: string): void {
    this.grow("text", piece);
  }
  thinking(piece: string): void {
    this.grow("thinking", piece);
  }

  private grow(kind: "text" | "thinking", piece: string): void {
    if (!piece) return;
    const { parts } = this.message;
    const last = parts.at(-1);
    if (last?.type === kind) {
      (last as TextPart | ThinkingPart).text += piece;
      emit(this.thread.id, { type: "delta", messageId: this.message.id, index: parts.length - 1, kind, text: piece });
    } else {
      this.push({ type: kind, text: piece } as TextPart | ThinkingPart);
    }
    saveThreadSoon(this.thread);
  }

  /** Starts a new paragraph, so two separate remarks don't run together. */
  gap(): void {
    const last = this.message.parts.at(-1);
    if (last?.type === "text" && last.text && !last.text.endsWith("\n\n")) this.text("\n\n");
  }

  tool(update: Partial<ToolPart> & { id: string }): void {
    const { parts } = this.message;
    const change = clean(update, this.message.work ? 4_000 : 20_000);
    const index = parts.findIndex((p) => p.type === "tool" && p.id === update.id);
    if (index === -1) {
      this.push({ type: "tool", title: "Working", status: "running", source: "other", ...change });
    } else {
      Object.assign(parts[index]!, change);
      emit(this.thread.id, { type: "part", messageId: this.message.id, index, part: parts[index]! });
    }
    saveThreadSoon(this.thread);
  }

  note(text: string): void {
    this.push({ type: "note", text } satisfies NotePart);
  }

  /** A picture the model made, already kept as a file. */
  picture(part: PicturePart): void {
    if (this.message.parts.some((p) => p.type === "picture" && p.id === part.id)) return;
    this.push(part);
    saveThreadSoon(this.thread);
  }

  private push(part: Message["parts"][number]): void {
    this.message.parts.push(part);
    emit(this.thread.id, { type: "part", messageId: this.message.id, index: this.message.parts.length - 1, part });
  }
}

function clean(update: Partial<ToolPart> & { id: string }, most: number): Partial<ToolPart> & { id: string } {
  const out = Object.fromEntries(Object.entries(update).filter(([, v]) => v !== undefined)) as typeof update;
  if (out.output) out.output = out.output.slice(0, most);
  if (out.detail) out.detail = out.detail.slice(0, most);
  return out;
}

export interface Task {
  thread: Thread;
  asked: Asked;
  /** The empty answer, already in the chat. */
  reply: Message;
  /** One model has one seat in a chat, and more only in a swarm. */
  seat: string;
  /** Where the tools reach this app. */
  origin: string;
  signal: AbortSignal;
  rules: Omit<AtWork, "signal" | "answer" | "account">;
  /** Put together once the account is known to work. */
  job: (account: string) => Omit<Job, "thread" | "choice" | "account" | "hub" | "signal" | "seat" | "out">;
}

/** What came of it. The answer itself is in the message. */
export interface Outcome {
  account: string;
  /** The model's own id for the talk. Only there when it really has the talk, up to and including this answer. */
  session?: string;
}

/** True while an account is writing an answer, in any chat. */
export const isAnswering = (provider: ProviderId, account: string): boolean => [...atWork.values()].some((w) => w.account === accountKey(provider, account));

/** Sees one answer through to its end. Whatever goes wrong on the way ends up in the message, in words. */
export async function perform(t: Task): Promise<Outcome> {
  const { thread, asked, reply, seat, signal } = t;
  const { provider } = asked;
  const out = new Answer(thread, reply);
  const key = workKey(thread.id, seat);
  // The account it starts with is the one it finishes with, also when the person switches meanwhile.
  const account = inUse(provider);
  let session: string | undefined;
  /** When its model was first asked. Not set for one that wasn't ready, which used nothing. */
  let began = 0;
  atWork.set(key, { ...t.rules, signal, answer: reply.id, account: accountKey(provider, account) });
  try {
    // Never start one that isn't signed in, or that would bill by the message.
    const status = await statusOf(provider, account);
    if (status.state !== "ready") throw new PersonError(status.help ?? `${PROVIDER_NAME[provider]} isn't set up yet. Open Accounts.`);
    // Have the browser and connections ready, so the first message can already use them.
    await connectedTools();
    began = Date.now();
    await ADAPTERS[provider]({
      ...t.job(account),
      thread,
      choice: asked,
      account,
      hub: {
        url: `${t.origin}/api/mcp`,
        headers: {
          Authorization: `Bearer ${hubToken()}`,
          "x-bubbles-chat": thread.id,
          "x-bubbles-model": provider,
          "x-bubbles-seat": seat,
        },
      },
      signal,
      seat,
      out,
    });
    if (!signal.aborted && reply.parts.length === 0) throw new PersonError(`${PROVIDER_NAME[provider]} finished without saying anything. Send it again, or ask another model.`);
    reply.status = signal.aborted ? "stopped" : "done";
    session = out.session;
  } catch (e) {
    if (signal.aborted) {
      reply.status = "stopped";
    } else {
      reply.status = "failed";
      reply.error = e instanceof Error ? e.message : String(e);
      reply.limitReached = e instanceof LimitError || undefined;
      if (!(e instanceof PersonError)) console.error(`[${provider}]`, e);
    }
  } finally {
    for (const p of reply.parts) {
      if (p.type === "tool" && p.status === "running") p.status = reply.status === "done" ? "done" : "failed";
    }
    atWork.delete(key);
    letGo(key, reply.id);
    if (began) {
      noteUsage({
        at: new Date().toISOString(),
        provider,
        account: accountKey(provider, account),
        model: asked.modelName || asked.model || undefined,
        thread: thread.id,
        ms: Date.now() - began,
        status: reply.status === "done" || reply.status === "stopped" ? reply.status : "failed",
        ...(reply.limitReached ? { limit: true } : {}),
        tools: reply.parts.filter((p) => p.type === "tool").length,
        ...(out.read === undefined ? {} : { read: out.read }),
        ...(out.written === undefined ? {} : { written: out.written }),
        ...(reply.work ? { job: { stage: reply.work.stage, round: reply.work.round, ...(reply.work.version ? { version: reply.work.version } : {}), ...(reply.work.part ? { part: reply.work.part } : {}) } } : {}),
      });
    }
  }
  return { account, session };
}
