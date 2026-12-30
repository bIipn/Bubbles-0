import { rolesOf, saidWith } from "../shared/plays.ts";
import type { Choice, Hands, How, Message, Mode, PlayRun, ProviderId, Seen, Swarm, SwarmWish, Thread, Usual } from "../shared/types.ts";
import { PROVIDER_NAME } from "../shared/types.ts";
import { accountKey, inUse } from "./accounts.ts";
import { perform } from "./answers.ts";
import type { Asked } from "./answers.ts";
import { wordsOf } from "./commands.ts";
import { handBackBrowser } from "./browser.ts";
import { handBackComputer, otherComputer } from "./computer.ts";
import { emit } from "./events.ts";
import { PersonError, newId, once } from "./files.ts";
import { memoryForModel } from "./memory.ts";
import { payloadsForModel } from "./payloads.ts";
import { NO_PAYLOADS, instructions, turnPrompt } from "./prompt.ts";
import { bridgeReadsMemory, getProject, getThread, heard, plainText, saveThread, workFolder, writeReadableCopy } from "./store.ts";
import { newSwarm, runSwarm, tidyVersions } from "./swarm.ts";
import type { Going } from "./swarm.ts";

// Who answers a message, and when: one model, several at once, one after another,
// or a swarm. How an answer gets written is in answers.ts.

/** What a chat is busy with: the answers being written, and whose turn is next. */
interface Round {
  /** By the id of the answer. */
  answers: Map<string, Going>;
  next: Asked[];
  swarm?: { stop: AbortController; done: Promise<void> };
}
const rounds = once("rounds", () => new Map<string, Round>());

export const runningIds = () => [...rounds.keys()];
export const isRunning = (id: string) => rounds.has(id);

/** Stops one answer, or everything the chat is doing when none is named. */
export async function stopAnswer(threadId: string, answer?: string): Promise<void> {
  const round = rounds.get(threadId);
  if (!round) return;
  if (!answer) {
    round.next = [];
    round.swarm?.stop.abort();
  }
  const going = answer ? [round.answers.get(answer)] : [...round.answers.values()];
  for (const a of going) a?.stop.abort();
  await Promise.allSettled(going.map((a) => a?.done));
  if (!answer) await round.swarm?.done;
}

/** For when the app closes: every answer is stopped and saved as it stands. */
export async function stopEverything(): Promise<void> {
  await Promise.all(runningIds().map((id) => stopAnswer(id)));
}

export interface SendInput {
  threadId: string;
  /** What the models are given. */
  text?: string;
  /** What the person typed, when that's something else. */
  typed?: string;
  /** The app that asks, when the message comes through the bridge and wasn't typed here. */
  via?: string;
  /** One of the person's own commands. `text` is what came after it. */
  own?: string;
  /** Ask the last question again, after a limit or a bad answer. */
  again?: boolean;
  /** Let the last swarm go on from where it is. */
  goOn?: boolean;
  how: How;
  choices: Asked[];
  mode: Mode;
  /** What to go back to, when a command picked something else for this message. */
  usual?: Usual;
  /** Think this hard for this message only. */
  efforts?: Partial<Record<ProviderId, string>>;
  hands: Hands[];
  wish?: SwarmWish;
  /** The play it's sent with: words around the message, and a role for each model. */
  play?: PlayRun;
  origin: string;
}

const BUSY = "Wait for this answer to finish, or stop it first.";

export function send(input: SendInput): void {
  const thread = getThread(input.threadId);
  const { messages } = thread;
  const [first] = input.choices;
  if (!first) throw new PersonError("Pick a model first.");
  // Checked here, so a project whose folder has gone says so before anything is written.
  workFolder(getProject(thread.projectId));

  // Asking for something is as good as pressing Hand back.
  handBackBrowser();
  handBackComputer();
  const going = rounds.get(thread.id);
  if (!going) thread.hands = input.hands;
  if (input.goOn) {
    if (going) throw new PersonError(BUSY, 409);
    const at = messages.findLastIndex((m) => m.role === "user");
    const swarm = thread.swarms?.findLast((w) => w.question === messages[at]?.id);
    if (!swarm || swarm.state === "done") throw new PersonError("There's no swarm to go on with here.");
    // It keeps what it was given when it started. The chat around it doesn't.
    thread.usual = swarm.mode ? { how: input.how, choices: input.choices.map(bare), mode: input.mode } : undefined;
    thread.mode = swarm.mode ?? input.mode;
    startSwarm(thread, open(thread), swarm, messages[at]!, input.choices, input.origin);
    return;
  }
  if (input.again) {
    const at = messages.findLastIndex((m) => m.role === "user");
    if (at === -1) throw new PersonError("There's nothing to ask again yet.");
    const set = messages.slice(at).findLast((m) => m.set)?.set;
    const answering = [...(going?.answers.values() ?? [])].some((a) => a.provider === first.provider);
    // Side by side, one can be asked again while the others are still writing.
    if (going && (!set || answering)) throw new PersonError(BUSY, 409);
    if (thread.how === "one") thread.choices = [bare(first)];
    thread.usual = undefined;
    thread.mode = input.mode;
    const round = going ?? open(thread);
    const names = set ? messages.filter((m) => m.set === set).map((m) => m.provider!) : thread.choices.map((c) => c.provider);
    const how = set ? "once" : thread.how === "turns" ? "turns" : "one";
    begin(thread, round, first, { at, how, set, names, origin: input.origin });
    return;
  }

  if (going) throw new PersonError(BUSY, 409);
  const given = input.text?.trim() ?? "";
  const said = input.own ? wordsOf(getProject(thread.projectId), input.own, given) : given;
  if (!said) throw new PersonError("Type a message first.");
  const text = saidWith(input.play?.prompt, said);
  const how = input.how === "swarm" || input.choices.length > 1 ? input.how : "one";
  const choices = how === "one" ? [first] : input.choices;

  const now = new Date().toISOString();
  // With a play's words around it, the chat still shows what the person wrote.
  const typed = input.typed?.trim() || (text !== said ? given : undefined);
  const question: Message = { id: newId("m"), role: "user", createdAt: now, parts: [{ type: "text", text }], ...(typed && typed !== text ? { typed } : {}), ...(input.via ? { via: input.via } : {}), ...(input.play ? { play: { name: input.play.name, roles: input.play.roles } } : {}) };
  messages.push(question);
  Object.assign(thread, { how, choices: choices.map(bare), mode: input.mode, usual: input.usual, updatedAt: now });
  const asked = choices.map((c) => ({ ...c, effort: input.efforts?.[c.provider] ?? c.effort }));
  if (thread.title === "New chat") {
    thread.title = (input.own ? (typed ?? text) : said).split("\n")[0]!.replace(/[*_`#]/g, "").trim().slice(0, 60) || "New chat";
    emit(thread.id, { type: "title", title: thread.title });
  }
  emit(thread.id, { type: "message", message: question });

  const round = open(thread);
  if (how === "swarm") {
    const swarm = newSwarm(question, asked, input.wish ?? {});
    if (input.usual && input.usual.mode !== input.mode) swarm.mode = input.mode;
    (thread.swarms ??= []).push(swarm);
    startSwarm(thread, round, swarm, question, asked, input.origin);
    return;
  }
  const where = { at: messages.length - 1, how, names: choices.map((c) => c.provider), origin: input.origin };
  if (how === "once") {
    const set = newId("s");
    for (const one of asked) begin(thread, round, one, { ...where, set });
  } else {
    round.next = asked.slice(1);
    begin(thread, round, asked[0]!, where);
  }
}

const bare = ({ provider, model, effort }: Asked): Choice => ({ provider, model, ...(effort ? { effort } : {}) });

function open(thread: Thread): Round {
  const round: Round = { answers: new Map(), next: [] };
  rounds.set(thread.id, round);
  return round;
}

/** Nothing is running any more, so what a command allowed for one message is over. */
function backToUsual(thread: Thread): void {
  if (thread.usual) thread.mode = thread.usual.mode;
}

/** The chat as it stands, on disk and in the copy a person can read. */
function keepChat(thread: Thread): void {
  thread.updatedAt = new Date().toISOString();
  try {
    writeReadableCopy(thread);
  } catch (e) {
    console.error("Couldn't write the readable copy of this chat:", e);
  }
  saveThread(thread);
}

// ── A swarm ─────────────────────────────────────────────────────────────────

function startSwarm(thread: Thread, round: Round, swarm: Swarm, question: Message, crew: Asked[], origin: string): void {
  const stop = new AbortController();
  const work = async () => {
    await tidyVersions(thread.projectId).catch((e) => console.error("Couldn't clear old versions:", e));
    await runSwarm({ thread, swarm, question, crew, origin, stop: stop.signal, going: round.answers });
  };
  const done = work()
    .catch((e) => console.error("[swarm]", e))
    .then(() => {
      rounds.delete(thread.id);
      backToUsual(thread);
      keepChat(thread);
      emit(thread.id, { type: "swarm", swarm, running: false });
    });
  round.swarm = { stop, done };
}

// ── One, side by side, or in turns ──────────────────────────────────────────

interface Where {
  /** Which message is being answered. */
  at: number;
  how: "one" | "once" | "turns";
  set?: string;
  /** Everyone who is on for this message. */
  names: ProviderId[];
  origin: string;
}

/** Puts one model's empty answer in the chat, and starts filling it. */
function begin(thread: Thread, round: Round, asked: Asked, where: Where): void {
  const { provider } = asked;
  const { messages } = thread;
  const reply: Message = {
    id: newId("m"),
    role: "assistant",
    createdAt: new Date().toISOString(),
    parts: [],
    provider,
    model: asked.model,
    modelName: asked.modelName,
    ...(where.set ? { set: where.set } : {}),
    status: "running",
  };

  // What this model has yet to read. It already has its own last answer.
  const folder = workFolder(getProject(thread.projectId));
  const computer = thread.hands?.includes("computer") ? (otherComputer() ?? "this one") : undefined;
  const before = heard(messages.slice(0, where.at));
  const answers = where.how === "turns" ? messages.slice(where.at + 1).filter((m) => m.status === "done" && m.provider !== provider && !m.work) : [];
  const read = (account: string) => {
    const seen: Seen | undefined = thread.seen[accountKey(provider, account)];
    // A model's own copy of the chat belongs to one folder, and to the tools it began with. If either changed, start it fresh.
    const known = seen?.session && seen.cwd === folder && seen.computer === computer ? seen : undefined;
    const old = new Set(known ? messages.slice(0, known.cursor) : []);
    return { known, unseen: before.filter((m) => !old.has(m) && m.id !== known?.answer) };
  };

  const last = heard(messages).findLast((m) => m.role === "assistant" && m.set !== (where.set ?? ""));
  const lastRound = before.slice(before.findLastIndex((m) => m.role === "user") + 1);
  if (where.how === "turns" && messages.length > where.at + 1) {
    if (last?.provider !== provider) reply.handoff = { from: last!.provider!, caughtUp: 0, turn: true };
  } else if (last && (where.set ? !lastRound.some((m) => m.provider === provider) : last.set || last.provider !== provider)) {
    const from = lastRound.findLast((m) => m.provider !== provider)?.provider ?? last.provider!;
    if (from !== provider) reply.handoff = { from, caughtUp: read(inUse(provider)).unseen.filter((m) => plainText(m)).length };
  }

  // Trying the same model again side by side: the new answer goes where the failed one was.
  const spot = where.set ? messages.findIndex((m) => m.set === where.set && m.provider === provider) : -1;
  const instead = spot === -1 ? undefined : messages[spot]!.id;
  if (spot === -1) messages.push(reply);
  else messages[spot] = reply;
  thread.updatedAt = reply.createdAt;
  saveThread(thread);
  emit(thread.id, { type: "message", message: reply, instead });

  const stop = new AbortController();
  const onlyLooks = where.how === "once";
  // A message that came through the bridge is another app's words. It gets an answer, and nothing else.
  const via = messages[where.at]?.via;
  const bridged = Boolean(via);
  let memory = { text: "", fingerprint: "" };
  let payloads = { text: "", fingerprint: "" };

  const done = perform({
    thread,
    asked,
    reply,
    seat: provider,
    origin: where.origin,
    signal: stop.signal,
    // Several models hearing the same fact would each write it down.
    rules: { onlyLooks, savesMemory: !bridged && (!onlyLooks || where.names[0] === provider), ...(bridged ? { bridged } : {}) },
    job: (account) => {
      const project = getProject(thread.projectId);
      const text = plainText(messages[where.at]!);
      const mode = onlyLooks || bridged ? "read" : thread.mode;
      const { known, unseen } = read(account);
      memory = bridged && !bridgeReadsMemory() ? { text: "", fingerprint: "" } : memoryForModel(thread.projectId);
      payloads = payloadsForModel(project);
      // A model that was told about payloads earlier in this chat hears when they change, or go.
      const changed = known && (known.payloads ?? "") !== payloads.fingerprint ? payloads.text || NO_PAYLOADS : undefined;
      // Side by side there's no sharing one mouse, so then nobody has it.
      const hands = bridged ? [] : (thread.hands ?? []).filter((h) => h !== "computer" || !onlyLooks);
      const company =
        where.how !== "one" && where.names.length > 1
          ? { how: where.how, names: where.names.map((n) => PROVIDER_NAME[n]), me: PROVIDER_NAME[provider] }
          : undefined;
      const roles = rolesOf(messages[where.at]?.play?.roles, provider);
      return {
        mode,
        folder,
        instructions: instructions({ provider, project, mode, folder, memory: memory.text, hands, payloads: payloads.text }),
        prompt: turnPrompt({ text, unseen, answers, company, roles, hands, via, memory: known && known.memory !== memory.fingerprint ? memory.text : undefined, payloads: changed }),
        fullPrompt: turnPrompt({ text, unseen: before, answers, company, roles, hands, via }),
        question: turnPrompt({ text, unseen: [], answers, company, roles, hands, via }),
        // Like a swarm's helper, it does without what is connected to the person's own account.
        ...(bridged ? { helper: true } : {}),
        session: known?.session,
        history: before,
        text,
      };
    },
  }).then(({ account, session }) => {
    // Only count the chat as read if the model really has it.
    if (session) {
      // It already knows about what it saved itself. Anything else, it is told next time.
      const wroteMemory = reply.parts.some((p) => p.type === "tool" && p.source === "memory" && p.status === "done");
      thread.seen[accountKey(provider, account)] = {
        session,
        cursor: answers.length ? messages.indexOf(reply) : where.at + 1,
        answer: reply.id,
        memory: wroteMemory ? memoryForModel(thread.projectId).fingerprint : memory.fingerprint,
        ...(payloads.fingerprint ? { payloads: payloads.fingerprint } : {}),
        cwd: folder,
        ...(computer ? { computer } : {}),
      };
    }
    keepChat(thread);

    round.answers.delete(reply.id);
    const next = round.next.shift();
    const running = Boolean(next) || round.answers.size > 0;
    if (!running) {
      rounds.delete(thread.id);
      if (thread.usual) {
        backToUsual(thread);
        saveThread(thread);
      }
    }
    emit(thread.id, { type: "finished", message: reply, running });
    if (!next) return;
    try {
      begin(thread, round, next, where);
    } catch (e) {
      console.error("The next model couldn't start:", e);
      rounds.delete(thread.id);
      emit(thread.id, { type: "finished", message: reply, running: false });
    }
  });
  round.answers.set(reply.id, { provider, stop, done });
}
