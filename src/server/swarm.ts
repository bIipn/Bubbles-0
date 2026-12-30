import fsp from "node:fs/promises";
import path from "node:path";
import { isBig, orderFor, rank, readLeft, readPlan, readScores, readVerdict, shuffled, unsigned, withoutBlock } from "../shared/swarm.ts";
import { rolesOf } from "../shared/plays.ts";
import { STRENGTHS, leadsFirst, makersFor } from "../shared/strengths.ts";
import type { Message, Mode, ProviderId, Stage, Swarm, SwarmWish, Thread, Work } from "../shared/types.ts";
import { PROVIDER_NAME } from "../shared/types.ts";
import { perform } from "./answers.ts";
import type { Asked } from "./answers.ts";
import { copyFiles, differences, keepOnly, listing } from "./benches.ts";
import type { Listing } from "./benches.ts";
import { emit, saidNo } from "./events.ts";
import { PersonError, newId, once } from "./files.ts";
import type { Versions } from "./hub.ts";
import { memoryForModel } from "./memory.ts";
import { keepProblem } from "./problems.ts";
import { instructions } from "./prompt.ts";
import { payloadsForModel } from "./payloads.ts";
import { getProject, heard, plainText, saveThread, versionsFolder, workFolder } from "./store.ts";
import { checkJob, combineJob, compareJob, fixJob, helperInstructions, jobPrompt, makeJob, opinions, planJob } from "./swarmprompts.ts";
import type { Piece } from "./swarmprompts.ts";

// Several models on one job, until it's done:
//
//   plan      one writes down when it's done, whether to split the job, and who makes which part
//   make      everyone makes a version, or a part, apart from each other
//   compare   everyone scores the versions, without a name on them
//   combine   one turns them into a single result, in the project itself
//   check     the others go through the finish line, without knowing who made it
//             and if anyone wants a change: another one makes it, and they check again
//
// Where it is and what everyone made is kept in the chat, so it can be stopped at
// any point and go on later from there.

/** After this many rounds it waits for the person, so a disagreement can't use up a plan. */
const ROUNDS = 5;
const MORE_ROUNDS = 3;
/** Never more than this, however many are asked for. */
export const MOST_HELPERS = 24;
/** Past this there is more to compare than a model can hold in its head. */
const MOST_VERSIONS = 12;
/** How many helpers one model can be at the same moment, over all chats. The rest wait in line. */
const AT_ONCE: Record<ProviderId, number> = { claude: 3, chatgpt: 4, grok: 3, gemini: 2, local: 1, copilot: 3 };

export interface Going {
  provider: ProviderId;
  stop: AbortController;
  done: Promise<unknown>;
}

interface Run {
  thread: Thread;
  swarm: Swarm;
  question: Message;
  crew: Asked[];
  origin: string;
  stop: AbortSignal;
  /** Everyone who is at work, by the id of their answer. */
  going: Map<string, Going>;
  /** What went wrong per model. At two it's left out for the rest of this run. */
  strikes: Map<ProviderId, number>;
}

/** It can't go on by itself. What it has is kept. */
class Stuck extends Error {}

/**
 * What a swarm says when it stops on something. A sentence that was written for the person,
 * such as a plan that is used up, is passed on as it is. Anything else gets a plain sentence
 * that says what to do next, and the real reason goes to the check-up.
 */
export function whyStopped(e: unknown): string {
  if (e instanceof Stuck || e instanceof PersonError) return e.message;
  return "Something went wrong, so it stopped where it was. What it has so far is kept. Keep going tries again, and Check-up says what went wrong.";
}

export function newSwarm(question: Message, crew: Asked[], wish: SwarmWish): Swarm {
  const alone = crew.length === 1;
  return {
    id: newId("w"),
    question: question.id,
    state: "running",
    stage: "plan",
    round: 1,
    most: wish.most ?? ROUNDS,
    crew: crew.map((c) => c.provider),
    size: Math.min(wish.size ?? (alone ? 3 : crew.length * 2), MOST_HELPERS),
    wanted: 1,
    ...(wish.goal ? { goal: wish.goal } : {}),
    ...(wish.split ? { split: true } : {}),
    ...(wish.agree === "most" ? { agree: "most" as const } : {}),
    ...(wish.test ? { test: true } : {}),
    ...(question.play ? { play: question.play } : {}),
    finish: [],
    notes: [],
  };
}

/** Works until it's done, stuck or stopped. */
export async function runSwarm(o: Omit<Run, "strikes">): Promise<void> {
  const r: Run = { ...o, strikes: new Map() };
  const { swarm: s } = r;
  s.state = "running";
  s.crew = [...new Set([...s.crew, ...r.crew.map((c) => c.provider)])];
  // More rounds are for when the last one has been checked and it still isn't done, not for a swarm that is on its only one.
  if (s.round >= s.most && s.stage === "check" && finished(r, "check", s.round).some((m) => m.work.verdict)) s.most = s.round + MORE_ROUNDS;
  tell(r);
  try {
    while (s.state === "running") {
      const stage = await STAGES[s.stage](r);
      if (r.stop.aborted) s.state = "stopped";
      else if (stage === "done" || stage === "paused") s.state = stage;
      else s.stage = stage;
      tell(r);
    }
  } catch (e) {
    s.state = r.stop.aborted ? "stopped" : "paused";
    if (s.state === "paused") note(r, whyStopped(e));
    if (!(e instanceof Stuck) && !r.stop.aborted) {
      console.error("[swarm]", e);
      if (!(e instanceof PersonError)) keepProblem("a swarm", e);
    }
    tell(r);
  }
}

const STAGES: Record<Stage, (r: Run) => Promise<Stage | "done" | "paused">> = { plan, make, compare, combine, check };

function tell(r: Run): void {
  saveThread(r.thread);
  emit(r.thread.id, { type: "swarm", swarm: r.swarm, running: true });
}

function note(r: Run, text: string): void {
  if (!r.swarm.notes.includes(text)) r.swarm.notes.push(text);
}

/** Everyone who can still work, in the order the person has them. */
const able = (r: Run): Asked[] => r.crew.filter((c) => (r.strikes.get(c.provider) ?? 0) < 2);

/** What has been finished at a stage, in this round or whichever is given. */
const finished = (r: Run, stage: Stage, round?: number): (Message & { work: Work; provider: ProviderId })[] =>
  r.thread.messages.filter((m): m is Message & { work: Work; provider: ProviderId } =>
    m.work?.swarm === r.swarm.id && m.work.stage === stage && m.status === "done" && (round === undefined || m.work.round === round),
  );

// ── Giving someone a job ────────────────────────────────────────────────────

interface Assignment {
  asked: Asked;
  stage: Stage;
  version?: string;
  part?: string;
  job: string;
  folder: string;
  mode: Mode;
  own?: boolean;
  look?: string[];
  /** For the one that puts it together, who works in the project itself and answers the person. */
  hands?: { versions?: Versions };
  /** Runs once the answer is in, before anyone is told about it. */
  after?: (reply: Message & { work: Work }) => Promise<void> | void;
}

async function give(r: Run, a: Assignment): Promise<Message> {
  const { thread, swarm } = r;
  const { provider } = a.asked;
  const leave = await inLine(provider, r.stop);
  try {
    const reply: Message & { work: Work } = {
      id: newId("m"),
      role: "assistant",
      createdAt: new Date().toISOString(),
      parts: [],
      provider,
      model: a.asked.model,
      modelName: a.asked.modelName,
      work: { swarm: swarm.id, stage: a.stage, round: swarm.round, ...(a.version ? { version: a.version } : {}), ...(a.part ? { part: a.part } : {}) },
      status: "running",
    };
    thread.messages.push(reply);
    thread.updatedAt = reply.createdAt;
    saveThread(thread);
    emit(thread.id, { type: "message", message: reply });

    const stop = new AbortController();
    const upTo = thread.messages.indexOf(r.question);
    const talk = heard(thread.messages.slice(0, upTo));
    const text = plainText(r.question);
    const project = getProject(thread.projectId);
    const { text: memory } = memoryForModel(project.id);
    const done = perform({
      thread,
      asked: a.asked,
      reply,
      seat: `${provider}:${reply.id}`,
      origin: r.origin,
      signal: AbortSignal.any([r.stop, stop.signal]),
      rules: { onlyLooks: !a.hands, savesMemory: Boolean(a.hands) && swarm.round === 1, upTo, versions: a.hands?.versions },
      job: () => ({
        mode: a.mode,
        folder: a.folder,
        own: a.own,
        look: a.look,
        passing: true,
        helper: !a.hands,
        instructions: a.hands
          ? instructions({ provider, project, mode: a.mode, folder: a.folder, memory, hands: thread.hands, payloads: payloadsForModel(project).text })
          : helperInstructions({ provider, project, mode: a.mode, folder: a.folder, own: a.own === true, memory }),
        prompt: jobPrompt({ talk, text, job: a.job }),
        fullPrompt: jobPrompt({ talk, text, job: a.job }),
        question: jobPrompt({ text, job: a.job }),
        history: talk,
        text,
      }),
    }).then(() => a.after?.(reply));
    r.going.set(reply.id, { provider, stop, done });
    try {
      await done;
    } finally {
      r.going.delete(reply.id);
    }

    if (reply.status === "failed") {
      r.strikes.set(provider, (r.strikes.get(provider) ?? 0) + (reply.limitReached ? 2 : 1));
      if (reply.limitReached) note(r, `${PROVIDER_NAME[provider]} has used up its plan for now, so the others went on without it.`);
    }
    thread.updatedAt = new Date().toISOString();
    saveThread(thread);
    emit(thread.id, { type: "finished", message: reply, running: true });
    return reply;
  } finally {
    leave();
  }
}

interface Lane {
  busy: number;
  line: (() => void)[];
}
const lanes = once("lanes", () => new Map<ProviderId, Lane>());

/** Waits until this model has a hand free. Call what comes back when it's done. */
async function inLine(provider: ProviderId, signal: AbortSignal): Promise<() => void> {
  let lane = lanes.get(provider);
  if (!lane) lanes.set(provider, (lane = { busy: 0, line: [] }));
  signal.throwIfAborted();
  if (lane.busy < AT_ONCE[provider]) lane.busy++;
  else {
    await new Promise<void>((go, no) => {
      const leaveLine = () => {
        lane.line = lane.line.filter((x) => x !== turn);
        no(signal.reason);
      };
      const turn = () => {
        signal.removeEventListener("abort", leaveLine);
        go();
      };
      lane.line.push(turn);
      signal.addEventListener("abort", leaveLine, { once: true });
    });
  }
  return () => {
    const next = lane.line.shift();
    if (next) next();
    else lane.busy--;
  };
}

/** Waits for all of them, also when one breaks, so nobody is left working on their own. */
async function together<T>(jobs: Promise<T>[]): Promise<T[]> {
  const all = await Promise.allSettled(jobs);
  const broken = all.find((x) => x.status === "rejected");
  if (broken) throw broken.reason;
  return all.map((x) => (x as PromiseFulfilledResult<T>).value);
}

// ── Plan ────────────────────────────────────────────────────────────────────

async function plan(r: Run): Promise<Stage> {
  const { swarm: s, thread } = r;
  s.wanted = 1;
  tell(r);
  // What each one is good at goes to the planner, so it can say who makes which part. A small model on this
  // computer plans only when nobody else can.
  const crew = able(r).map((c) => ({ name: PROVIDER_NAME[c.provider], good: STRENGTHS[c.provider], roles: rolesOf(s.play?.roles, c.provider) }));
  for (const asked of leadsFirst(able(r))) {
    const reply = await give(r, {
      asked,
      stage: "plan",
      job: planJob({ most: s.size, goal: s.goal, split: s.split, many: s.size > 8, crew, test: s.test && thread.mode !== "read" }),
      folder: workFolder(getProject(thread.projectId)),
      mode: "read",
    });
    if (r.stop.aborted) return "plan";
    if (reply.status !== "done") continue;
    const p = readPlan(plainText(reply), s.size, able(r).map((c) => c.provider));
    s.way = p?.way ?? "versions";
    s.parts = p?.parts.length ? p.parts : undefined;
    s.finish = p?.finish.length ? p.finish : [...(s.goal ? [s.goal] : []), "It does everything that was asked for.", "Nothing in it is wrong, missing or broken."];
    return "make";
  }
  throw new Stuck("None of the models could get started. What went wrong is with each of them, under Plan.");
}

// ── Make ────────────────────────────────────────────────────────────────────

const LETTERS = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];

async function make(r: Run): Promise<Stage> {
  const { swarm: s, thread } = r;
  const folder = workFolder(getProject(thread.projectId));
  s.folder = versionsFolder(thread.projectId, s.id);
  const original = thread.mode === "read" ? undefined : await listing(folder);
  if (thread.mode !== "read" && !original) note(r, "The project is too big to give everyone a copy, so they wrote out what to change, and one of them changed it.");
  const have = finished(r, "make");

  if (s.way === "parts" && s.parts) {
    const parts = s.parts;
    const missing = parts.map((_, i) => i).filter((i) => !have.some((m) => m.work.version === LETTERS[i]));
    s.wanted = parts.length;
    tell(r);
    await together(missing.map((i) => makePart(r, i, folder, original)));
    if (r.stop.aborted) return "make";
    const left = parts.filter((_, i) => !finished(r, "make").some((m) => m.work.version === LETTERS[i]));
    if (left.length) throw new Stuck(`Nobody managed to make ${left.map((p) => `"${p.name}"`).join(" or ")}.`);
    return "combine";
  }

  // Everyone makes as many versions as it takes. That is one each, unless a bigger swarm was asked for.
  const crew = able(r);
  const total = isBig(s.size, s.crew.length) ? Math.min(s.size, MOST_VERSIONS) : crew.length === 1 ? Math.max(2, Math.min(s.size, 3)) : crew.length;
  const each = Math.ceil(total / Math.max(1, crew.length));
  const makers = crew.flatMap((c) => Array.from({ length: Math.max(0, each - have.filter((m) => m.provider === c.provider).length) }, () => c));
  const free = LETTERS.filter((l) => !have.some((m) => m.work.version === l));
  s.wanted = have.length + makers.length;
  tell(r);
  // Handed out at random, so that a letter doesn't give away who it is.
  const jobs = shuffled(makers).map((asked, i) => makeOne(r, { asked, letter: free[i]!, job: (own) => makeJob({ finish: s.finish, own, test: s.test, roles: rolesOf(s.play?.roles, asked.provider) }), folder, original }));
  await together(jobs);
  if (r.stop.aborted) return "make";
  const made = finished(r, "make").length;
  if (made === 0) throw new Stuck("None of the models could make a version. What went wrong is with each of them.");
  return made > 1 ? "compare" : "combine";
}

async function makePart(r: Run, i: number, folder: string, original: Listing | undefined): Promise<void> {
  const parts = r.swarm.parts!;
  const part = parts[i]!;
  const job = (own: boolean, who: ProviderId) => makeJob({ finish: r.swarm.finish, own, test: r.swarm.test, roles: rolesOf(r.swarm.play?.roles, who), part, others: parts.filter((p) => p !== part) });
  // Whoever the plan gave it to goes first. When that one can't do it, another takes it over.
  const tried = new Set<ProviderId>();
  for (let tries = 0; tries < 3; tries++) {
    const asked = makersFor(able(r), part.who, i).find((c) => !tried.has(c.provider)) ?? makersFor(able(r), part.who, i)[0];
    if (!asked) return;
    tried.add(asked.provider);
    const reply = await makeOne(r, { asked, letter: LETTERS[i]!, part: part.name, job, folder, original });
    if (r.stop.aborted) return;
    if (reply.status !== "done") continue;
    if (part.who && part.who !== asked.provider) note(r, `"${part.name}" was meant for ${PROVIDER_NAME[part.who]}, who couldn't make it, so ${PROVIDER_NAME[asked.provider]} did.`);
    return;
  }
}

interface ToMake {
  asked: Asked;
  letter: string;
  part?: string;
  job: (own: boolean, who: ProviderId) => string;
  folder: string;
  original: Listing | undefined;
}

/** One helper, with a copy of the project to work in. */
async function makeOne(r: Run, o: ToMake): Promise<Message> {
  const { thread, swarm: s } = r;
  const dir = path.join(s.folder!, o.letter);
  let before: Listing | undefined;
  if (o.original) {
    await fsp.rm(dir, { recursive: true, force: true });
    await copyFiles(o.folder, dir, o.original.files.keys());
    before = await listing(dir);
  }
  return give(r, {
    asked: o.asked,
    stage: "make",
    version: o.letter,
    part: o.part,
    job: o.job(Boolean(before), o.asked.provider),
    folder: before ? dir : o.folder,
    mode: before ? thread.mode : "read",
    own: Boolean(before),
    after: async (reply) => {
      const after = before && reply.status === "done" ? await listing(dir, before.passedOver) : undefined;
      if (before && after) {
        const { made, gone } = differences(before, after);
        await keepOnly(dir, made);
        reply.work.files = made;
        if (gone.length) reply.work.gone = gone;
      } else {
        await fsp.rm(dir, { recursive: true, force: true });
        if (before && reply.status === "done") note(r, `${s.way === "parts" ? "Part" : "Version"} ${o.letter} made more files than can be kept, so only what it wrote was used.`);
      }
      if (reply.status !== "done") return;
      await fsp.mkdir(s.folder!, { recursive: true });
      await fsp.writeFile(path.join(s.folder!, `${o.letter}.md`), `${unsigned(plainText(reply))}\n`);
    },
  });
}

/** What was made, the best first once that is known. */
function pieces(r: Run): Piece[] {
  const { swarm: s } = r;
  const all = finished(r, "make").map((m) => ({
    letter: m.work.version!,
    text: plainText(m),
    files: m.work.files ?? [],
    gone: m.work.gone ?? [],
    dir: path.join(s.folder!, m.work.version!),
    part: m.work.part,
  }));
  const place = (l: string) => (s.ranking?.includes(l) ? s.ranking.indexOf(l) : 99);
  return all.sort((a, b) => place(a.letter) - place(b.letter) || a.letter.localeCompare(b.letter));
}

// ── Compare ─────────────────────────────────────────────────────────────────

async function compare(r: Run): Promise<Stage> {
  const { swarm: s, thread } = r;
  const project = workFolder(getProject(thread.projectId));
  const made = pieces(r);
  const letters = made.map((p) => p.letter);
  const hasFiles = made.some((p) => p.files.length);
  const crew = able(r);
  const have = finished(r, "compare").filter((m) => m.work.scores);
  // One opinion isn't a comparison, so a model on its own gives two, in another order each time.
  const wanted = crew.length === 1 ? [...crew, ...crew] : crew;
  const judges = wanted.filter((c, i) => have.filter((m) => m.provider === c.provider).length <= wanted.slice(0, i).filter((x) => x === c).length);
  s.wanted = have.length + judges.length;
  tell(r);
  const mixed = shuffled(letters);
  await together(
    judges.map((asked, i) => {
      const order = orderFor(mixed, have.length + i);
      return give(r, {
        asked,
        stage: "compare",
        job: compareJob({ finish: s.finish, pieces: order.map((l) => made.find((p) => p.letter === l)!), roles: rolesOf(s.play?.roles, asked.provider) }),
        folder: hasFiles ? s.folder! : project,
        look: hasFiles ? [project] : undefined,
        mode: "read",
        after: (reply) => {
          if (reply.status === "done") reply.work.scores = readScores(plainText(reply), letters);
        },
      });
    }),
  );
  if (r.stop.aborted) return "compare";
  const makers = Object.fromEntries(finished(r, "make").map((m) => [m.work.version!, m.provider]));
  const ballots = finished(r, "compare").flatMap((m) => (m.work.scores ? [{ judge: m.provider, scores: m.work.scores }] : []));
  if (ballots.length) s.ranking = rank(makers, ballots);
  else note(r, "Nobody gave scores that could be read, so all versions counted the same.");
  return "combine";
}

// ── Combine, and later change ───────────────────────────────────────────────

/** Who puts it together: whoever made the best version, and after a check the next one along. */
function handsInOrder(r: Run): Asked[] {
  const { swarm: s } = r;
  const makers = finished(r, "make");
  const byRank = (s.ranking ?? []).map((l) => makers.find((m) => m.work.version === l)?.provider);
  // With nothing to rank, as with parts, a small model on this computer puts it together only when nobody else can.
  const order = [...new Set([...byRank, ...leadsFirst(r.crew).map((c) => c.provider)])];
  const crew = able(r).sort((a, b) => order.indexOf(a.provider) - order.indexOf(b.provider));
  const from = crew.length ? (s.round - 1) % crew.length : 0;
  return [...crew.slice(from), ...crew.slice(0, from)];
}

const latest = (r: Run) => finished(r, "combine").at(-1);
/** Every file that any round has put in the project for this. */
const itsFiles = (r: Run): string[] => [...new Set(finished(r, "combine").flatMap((m) => m.work.files ?? []))].sort();
const wishes = (r: Run, round: number): string[] => [...new Set(finished(r, "check", round).flatMap((m) => m.work.verdict?.changes ?? []))];

async function combine(r: Run): Promise<Stage | "paused"> {
  const { swarm: s, thread } = r;
  const folder = workFolder(getProject(thread.projectId));
  const made = pieces(r);
  const before = thread.mode === "read" ? undefined : await listing(folder);
  const last = latest(r);
  const job =
    s.round > 1 && last
      ? fixJob({ finish: s.finish, result: unsigned(plainText(last)), files: itsFiles(r), changes: wishes(r, s.round - 1), mode: thread.mode })
      : combineJob({ finish: s.finish, pieces: made, opinions: opinions(s.ranking ?? [], finished(r, "compare").flatMap((m) => (m.work.scores ? [m.work.scores] : []))), mode: thread.mode });
  const versions: Versions = { folder, made: Object.fromEntries(made.filter((p) => p.files.length).map((p) => [p.letter, { dir: p.dir!, files: p.files }])) };
  s.wanted = 1;
  tell(r);

  for (const asked of handsInOrder(r)) {
    const reply = await give(r, {
      asked,
      stage: "combine",
      job,
      folder,
      mode: thread.mode,
      look: made.some((p) => p.files.length) ? [s.folder!] : undefined,
      hands: { versions: Object.keys(versions.made).length ? versions : undefined },
      after: async (done) => {
        const after = before && (await listing(folder, before.passedOver));
        if (before && after) {
          const { made: files, gone } = differences(before, after);
          done.work.files = files;
          if (gone.length) done.work.gone = gone;
        }
        const left = readLeft(plainText(done));
        if (left.length) done.work.left = left;
        // That was for the app. What stays is for the person.
        for (const p of done.parts) if (p.type === "text") p.text = withoutBlock(p.text);
      },
    });
    if (r.stop.aborted) return "combine";
    if (reply.status !== "done") continue;
    if (saidNo(reply.id)) {
      // Checking would only make it ask for the same thing again.
      s.stage = "check";
      note(r, "You said no to something it wanted to do, so it's waiting for you.");
      return "paused";
    }
    return "check";
  }
  throw new Stuck(s.round > 1 ? "Nobody could make the changes." : "Nobody could put it together. The versions are kept.");
}

// ── Check ───────────────────────────────────────────────────────────────────

async function check(r: Run): Promise<Stage | "done" | "paused"> {
  const { swarm: s, thread } = r;
  const result = latest(r);
  if (!result) return "combine";
  const folder = workFolder(getProject(thread.projectId));
  // Whoever wrote it doesn't check it, unless there is nobody else. Then it's a fresh look by the same model.
  const others = able(r).filter((c) => c.provider !== result.provider);
  const crew = others.length ? others : able(r);
  const have = finished(r, "check", s.round).filter((m) => m.work.verdict);
  const checkers = crew.filter((c) => !have.some((m) => m.provider === c.provider));
  s.wanted = have.length + checkers.length;
  tell(r);

  const files = itsFiles(r);
  const left = [...new Set(finished(r, "combine").flatMap((m) => m.work.left ?? []))];
  // Hands-free is the person's word that things may be run, and in a copy that can't hurt the project.
  // A play that runs the tests gives them a copy in Ask first too, and there each command still asks.
  const original = thread.mode === "auto" || (s.test && thread.mode === "ask") ? await listing(folder) : undefined;
  await together(
    checkers.map(async (asked, i) => {
      const dir = path.join(s.folder ?? versionsFolder(thread.projectId, s.id), `check-${i + 1}`);
      if (original) {
        await fsp.rm(dir, { recursive: true, force: true });
        await copyFiles(folder, dir, original.files.keys());
      }
      return give(r, {
        asked,
        stage: "check",
        job: checkJob({ finish: s.finish, result: unsigned(plainText(result)), files, left, own: Boolean(original), test: s.test, roles: rolesOf(s.play?.roles, asked.provider) }),
        folder: original ? dir : folder,
        mode: original ? thread.mode : "read",
        own: Boolean(original),
        after: async (reply) => {
          if (original) await fsp.rm(dir, { recursive: true, force: true });
          if (reply.status === "done") reply.work.verdict = readVerdict(plainText(reply), s.finish);
        },
      });
    }),
  );
  if (r.stop.aborted) return "check";
  const verdicts = finished(r, "check", s.round).flatMap((m) => m.work.verdict ?? []);
  if (verdicts.length === 0) throw new Stuck("Nobody could check the result, so look it over yourself.");
  const happy = verdicts.filter((v) => v.done).length;
  if (happy === verdicts.length) return "done";
  if (s.agree === "most" && happy * 2 > verdicts.length) {
    note(r, `${happy} of the ${verdicts.length} who checked it say it's done, and that is enough for this play. What the others still wanted is under Check.`);
    return "done";
  }
  if (s.round >= s.most) {
    note(r, `They went round ${s.round} times and still want changes, so it's waiting for you.`);
    return "paused";
  }
  s.round++;
  return "combine";
}

/** Keeps the versions of the latest swarms. Older ones have done their work. */
export async function tidyVersions(projectId: string, keep = 12): Promise<void> {
  const root = path.dirname(versionsFolder(projectId, "x"));
  const all = await fsp.readdir(root, { withFileTypes: true }).catch(() => []);
  const dated = await Promise.all(all.filter((e) => e.isDirectory()).map(async (e) => ({ dir: path.join(root, e.name), at: (await fsp.stat(path.join(root, e.name))).mtimeMs })));
  for (const { dir } of dated.sort((a, b) => b.at - a.at).slice(keep)) await fsp.rm(dir, { recursive: true, force: true });
}
