import type { ThemeId } from "./prompthub.ts";
import { themeOf } from "./prompthub.ts";
import type { CastRole, How, Mode, PlayRun, ProviderId, SwarmWish } from "./types.ts";
import { BY_HAND, PROVIDERS, PROVIDER_NAME } from "./types.ts";
import { runsFor } from "./commands.ts";
import { nameList } from "./words.ts";

// Plays: a run set up beforehand. Which models, who has which role, how they work
// together, how many rounds, how many have to agree, and whether the project's own
// tests are run. A play is words and settings, and that is all it can be: there is
// no place in it for a command or a program, and it can't change how much a model
// may do. That stays with the switch under the message box, where the person sets it.

export type PlayHow = Exclude<How, "one">;

export interface PlayRole {
  name: string;
  /** What whoever has this role is told. */
  does: string;
  /** The model it is meant for. Without one, or when that one isn't here, another takes it. */
  model?: ProviderId;
}

export interface Play {
  id: string;
  name: string;
  /** One line on what it is for. */
  about: string;
  /** Without one it fits any kind of work, and shows in every theme. */
  theme?: ThemeId;
  how: PlayHow;
  /** Only these. Without it, whoever is on, or everyone who's ready. */
  models?: ProviderId[];
  roles: PlayRole[];
  /** swarm: it waits for the person after this many rounds. */
  most?: number;
  /** swarm: everyone who checks has to say it's done, or more than half of them. */
  agree?: "all" | "most";
  /** swarm: whoever makes and checks runs the project's own tests, in a copy. */
  test?: boolean;
  /** Said around the person's own words, which go where the {} is. */
  prompt?: string;
}

/** One of the person's own, read from a file. */
export interface OwnPlay extends Play {
  file: string;
  /** Things written in the file that a play can't do. They count for nothing, and are shown. */
  ignored: string[];
}

export interface OwnPlays {
  plays: OwnPlay[];
  /** Files that couldn't be read as a play, and why. */
  problems: { file: string; says: string }[];
}

export const PLAY_LIMITS = { name: 40, about: 160, role: 40, does: 600, prompt: 4000, roles: 8, rounds: 8 };
/** What a swarm does when nothing else is said. */
export const USUAL_ROUNDS = 5;

export const PLAY_HOW: Record<PlayHow, string> = { once: "At once", turns: "In turns", swarm: "Swarm" };

// ── Reading a file ──────────────────────────────────────────────────────────

const plain = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^a-z]+/g, " ")
    .trim();

const HOW: Record<string, PlayHow> = {
  "at once": "once",
  once: "once",
  "side by side": "once",
  parallel: "once",
  "in turns": "turns",
  turns: "turns",
  sequential: "turns",
  swarm: "swarm",
};

/** Text on one line, or with its own line breaks kept, and never longer than it may be. */
function words(value: unknown, most: number, lines = false): string {
  if (typeof value !== "string") return "";
  // Control characters have no business in a play, and would only hide something from whoever reads it.
  const clean = value.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, " ");
  return (lines ? clean : clean.replace(/\s+/g, " ")).trim().slice(0, most).trim();
}

const modelOf = (value: unknown): ProviderId | undefined => {
  const name = typeof value === "string" ? value.trim().toLowerCase() : "";
  return PROVIDERS.find((id) => id === name || PROVIDER_NAME[id].toLowerCase() === name);
};

/** The short ways to write a role: {"planner": "claude"}, or {"claude": "Looks for mistakes"}. */
function shortRole([key, value]: [string, unknown]): unknown {
  if (isObject(value)) return { name: key, ...value };
  if (modelOf(value)) return { name: key, does: `Take on this job as the ${key.replace(/[-_]+/g, " ")}, and look at it the way one would.`, model: value };
  const model = modelOf(key);
  const does = typeof value === "string" ? value : undefined;
  return model ? { name: does && does.length <= PLAY_LIMITS.role ? does : "Its part", does, model: key } : { name: key, does };
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

const KNOWN = ["name", "about", "theme", "mode", "models", "roles", "max_rounds", "require_consensus", "run_tests", "prompt"];
const ROLE_KNOWN = ["name", "does", "model"];

/**
 * Reads a play from what was in a file. Gives back a sentence when it isn't one.
 * Anything a play has no use for is left out and named, so that nobody thinks it does something.
 */
export function readPlay(id: string, value: unknown, fallback = "My play"): (Play & { ignored: string[] }) | string {
  if (!isObject(value)) return "It has to be one play, written between { and }.";
  const how = typeof value.mode === "string" && Object.hasOwn(HOW, plain(value.mode)) ? HOW[plain(value.mode)] : undefined;
  if (!how) return 'It needs a "mode": "at once", "in turns" or "swarm".';
  const ignored = Object.keys(value).filter((k) => !KNOWN.includes(k));

  let models: ProviderId[] | undefined;
  if (value.models !== undefined) {
    if (!Array.isArray(value.models)) return '"models" has to be a list, such as ["claude", "gemini"].';
    const strange = value.models.filter((m) => !modelOf(m));
    if (strange.length) return `"models" has a name in it that isn't a model here: ${words(String(strange[0]), 40) || "an empty one"}.`;
    models = [...new Set(value.models.map((m) => modelOf(m)!))];
    if (!models.length) models = undefined;
  }

  const roles: PlayRole[] = [];
  if (value.roles !== undefined) {
    const list = Array.isArray(value.roles) ? value.roles : isObject(value.roles) ? Object.entries(value.roles).map(shortRole) : undefined;
    if (!list) return '"roles" has to be a list.';
    if (list.length > PLAY_LIMITS.roles) return `A play can have ${PLAY_LIMITS.roles} roles at most. This one has ${list.length}.`;
    for (const [i, r] of list.entries()) {
      const name = isObject(r) ? words(r.name, PLAY_LIMITS.role) : "";
      const does = isObject(r) ? words(r.does, PLAY_LIMITS.does, true) : "";
      if (!isObject(r) || !name || !does) return `Role ${i + 1} needs a "name", and "does" with what it does.`;
      const model = modelOf(r.model);
      if (r.model !== undefined && !model) return `The role ${name} is for a model that isn't one here.`;
      ignored.push(...Object.keys(r).filter((k) => !ROLE_KNOWN.includes(k)).map((k) => `${name}: ${k}`));
      roles.push({ name, does, ...(model ? { model } : {}) });
    }
  }

  const rounds = value.max_rounds;
  if (rounds !== undefined && !(Number.isInteger(rounds) && (rounds as number) >= 1)) return '"max_rounds" has to be a whole number, 1 or more.';
  for (const yesNo of ["require_consensus", "run_tests"]) if (value[yesNo] !== undefined && typeof value[yesNo] !== "boolean") return `"${yesNo}" has to be true or false.`;
  // These only mean something when there are rounds and a check.
  if (how !== "swarm") for (const k of ["max_rounds", "require_consensus", "run_tests"]) if (value[k] !== undefined && value[k] !== false) ignored.push(`${k}, which only a swarm has`);

  const theme = typeof value.theme === "string" ? themeOf(plain(value.theme)) : undefined;
  if (value.theme !== undefined && !theme) ignored.push("theme, which isn't one of the Hub's");
  const prompt = words(value.prompt, PLAY_LIMITS.prompt, true);
  return {
    id,
    name: words(value.name, PLAY_LIMITS.name) || words(fallback, PLAY_LIMITS.name) || "My play",
    about: words(value.about, PLAY_LIMITS.about),
    ...(theme ? { theme: theme.id } : {}),
    how,
    ...(models ? { models } : {}),
    roles,
    ...(how === "swarm" ? { most: Math.min((rounds as number | undefined) ?? USUAL_ROUNDS, PLAY_LIMITS.rounds), agree: value.require_consensus === false ? ("most" as const) : ("all" as const), test: value.run_tests === true } : {}),
    ...(prompt ? { prompt } : {}),
    ignored: ignored.map((k) => words(k, 60)).filter(Boolean).slice(0, 12),
  };
}

/** A play the way it's written in a file, to copy one and make it your own. */
export function writePlay(p: Play): string {
  return `${JSON.stringify(
    {
      name: p.name,
      about: p.about,
      ...(p.theme ? { theme: p.theme } : {}),
      mode: PLAY_HOW[p.how].toLowerCase(),
      ...(p.models ? { models: p.models } : {}),
      roles: p.roles,
      ...(p.how === "swarm" ? { max_rounds: p.most ?? USUAL_ROUNDS, require_consensus: p.agree !== "most", run_tests: p.test === true } : {}),
      ...(p.prompt ? { prompt: p.prompt } : {}),
    },
    null,
    2,
  )}\n`;
}

// ── Who does what ───────────────────────────────────────────────────────────

/** Who a play works with: the ones it names, the ones that are on, or everyone who's ready. */
export function poolFor(p: Play, on: ProviderId[], ready: ProviderId[]): ProviderId[] {
  const named = p.models?.filter((id) => ready.includes(id)) ?? [];
  if (named.length) return named;
  const still = on.filter((id) => ready.includes(id));
  // A model that only joins by hand comes along when it's on, when a role is meant for it, or when there is nobody else.
  const others = ready.filter((id) => !still.includes(id) && (!BY_HAND.includes(id) || p.roles.some((r) => r.model === id)));
  const meant = others.filter((id) => p.roles.some((r) => r.model === id));
  return still.length > 1 ? [...still, ...meant] : still.length + others.length ? [...still, ...others] : ready;
}

export interface Cast {
  /** Everyone who takes part, in the order they answer. */
  crew: ProviderId[];
  roles: CastRole[];
}

/**
 * Hands out the roles. A role goes to the model it's meant for if that one is here,
 * and otherwise to whoever has the least to do, so with few models one has several roles.
 * With `everyone`, the ones left without a role take part as well: the person turned them on.
 */
export function cast(p: Play, pool: ProviderId[], everyone = false): Cast {
  if (!pool.length) return { crew: [], roles: [] };
  const load = new Map(pool.map((id) => [id, 0]));
  const who: ProviderId[] = [];
  const give = (i: number, id: ProviderId) => {
    who[i] = id;
    load.set(id, load.get(id)! + 1);
  };
  p.roles.forEach((r, i) => r.model && load.has(r.model) && give(i, r.model));
  p.roles.forEach((_, i) => {
    if (!who[i]) give(i, pool.reduce((least, id) => (load.get(id)! < load.get(least)! ? id : least)));
  });
  const roles = p.roles.map((r, i) => ({ who: who[i]!, name: r.name, does: r.does }));
  const withRole = [...new Set(who)];
  // In a swarm everyone helps. Otherwise an answer without a role would only be one more to read.
  return { crew: everyone || p.how === "swarm" || withRole.length < 2 ? [...withRole, ...pool.filter((id) => !withRole.includes(id))] : withRole, roles };
}

export const rolesOf = (roles: readonly CastRole[] | undefined, who: ProviderId): CastRole[] => (roles ?? []).filter((r) => r.who === who);

/** What a play asks of a swarm. */
export const wishOf = (p: Play): SwarmWish | undefined => (p.how === "swarm" ? { most: p.most ?? USUAL_ROUNDS, agree: p.agree ?? "all", test: p.test === true } : undefined);

export const runOf = (p: Play, c: Cast): PlayRun => ({ name: p.name, roles: c.roles, ...(p.prompt ? { prompt: p.prompt } : {}) });

/** The person's words with the play's around them. */
export function saidWith(prompt: string | undefined, text: string): string {
  if (!prompt) return text;
  return prompt.includes("{}") ? prompt.replaceAll("{}", () => text) : `${prompt}\n\n${text}`;
}

/** How many models it takes. A swarm can do with one. */
export const fewest = (p: Pick<Play, "how">): number => (p.how === "swarm" ? 1 : 2);

/** The least number of answers it takes. */
export const answersFor = (p: Play, crew: number): number => (p.how === "swarm" ? runsFor(crew, wishOf(p)) : crew);

/** The setup in a few short facts, for the strip above the message box. */
export function factsOf(p: Play, crew: number, mode: Mode = "ask"): string[] {
  const least = answersFor(p, crew);
  if (p.how !== "swarm") return [PLAY_HOW[p.how], `${least} answers`];
  const most = p.most ?? USUAL_ROUNDS;
  return [PLAY_HOW.swarm, `up to ${most} ${most === 1 ? "round" : "rounds"}`, p.agree === "most" ? "most have to agree" : "all have to agree", ...(p.test ? [mode === "read" ? "no tests in Read only" : "runs your tests"] : []), `at least ${least} answers`];
}

/** Who has which role, in a line: "Claude (Builder) and Gemini (Tester)". */
export function castWords(c: Cast): string {
  return nameList(c.crew.map((id) => {
    const mine = rolesOf(c.roles, id).map((r) => r.name);
    return mine.length ? `${PROVIDER_NAME[id]} (${mine.join(", ")})` : PROVIDER_NAME[id];
  }));
}

/** The plays that have every typed word somewhere in them: in the name first, then anywhere. */
export function findPlays<T extends Play>(list: readonly T[], typed: string): T[] {
  const typedWords = typed.toLowerCase().split(/\s+/).filter(Boolean);
  const all = (p: Play) => `${p.name} ${p.about} ${PLAY_HOW[p.how]} ${themeOf(p.theme)?.name ?? "any work"} ${p.roles.map((r) => `${r.name} ${r.does}`).join(" ")} ${p.prompt ?? ""}`.toLowerCase();
  const inName = (p: Play) => typedWords.filter((w) => p.name.toLowerCase().includes(w)).length;
  return list.filter((p) => typedWords.every((w) => all(p).includes(w))).sort((a, b) => inName(b) - inName(a));
}

// ── The ones that come with the app ─────────────────────────────────────────

const role = (name: string, does: string): PlayRole => ({ name, does });
const swarm = (most: number, agree: "all" | "most", test = false) => ({ how: "swarm" as const, most, agree, test });

export const PLAYS: Play[] = [
  {
    id: "three-views",
    name: "Three ways to see it",
    about: "For a decision: the case for, the case against, and what usually happens.",
    how: "once",
    roles: [
      role("For", "Make the strongest honest case for it. Say what has to be true for it to work out, and how likely that is."),
      role("Against", "Make the strongest honest case against it. Name what is most likely to go wrong and what it would cost."),
      role("From experience", "Say how things like this usually turn out, with numbers or examples you can stand behind, and what the people who did well had in common."),
    ],
  },
  {
    id: "draft-doubt-finish",
    name: "Draft, doubt, finish",
    about: "One writes it, one takes it apart, and one hands you the finished thing.",
    how: "turns",
    roles: [
      role("Drafter", "Make a complete first version, quickly. Mark the places you aren't sure about."),
      role("Doubter", "Find what is wrong, weak or missing in the draft, worst first, and say what would fix each point. Don't rewrite it."),
      role("Finisher", "Write the final version. Take in every point that was right, and say in a line which ones you left out and why."),
    ],
  },
  {
    id: "one-round",
    name: "One round and done",
    about: "The lightest swarm: everyone makes it once, and it stops after one check.",
    ...swarm(1, "most"),
    roles: [],
  },
  {
    id: "ship-a-change",
    name: "Ship a change",
    about: "A change to your code that is built, tested and reviewed before you see it.",
    theme: "coding",
    ...swarm(5, "all", true),
    roles: [
      role("Builder", "Keep the change as small as it can be, in the style the code already has."),
      role("Tester", "Think of how it breaks: empty input, wrong input, two at the same time. Cover those with tests that would fail without the change."),
      role("Reviewer", "Read it as the person who has to look after it next year. Watch for what it does to the rest of the code."),
    ],
  },
  {
    id: "bug-hunt",
    name: "Bug hunt",
    about: "Three separate looks at one bug. Nobody changes anything yet.",
    theme: "coding",
    how: "once",
    roles: [
      role("Tracer", "Follow the code from where it starts to where it goes wrong, and name the exact line where what happens stops being what was meant."),
      role("Doubter", "Question what everyone takes for granted: the input, the settings, the versions, the order things happen in."),
      role("Historian", "Look at what changed lately, and at places where the same mistake may have been made before."),
    ],
    prompt: "Find the cause of this. Don't change anything yet.\n\n{}\n\nEnd with the cause you think is most likely, how sure you are, and the quickest way to prove it.",
  },
  {
    id: "design-round",
    name: "Design round",
    about: "A screen made several ways, then judged on looks, words and ease of use.",
    theme: "design",
    ...swarm(3, "most"),
    roles: [
      role("Layout", "Care most about what the eye sees first, the spacing, and one clear thing to do on each screen."),
      role("Words", "Care most about the words on the screen: short, plain, and saying what happens next."),
      role("Everyone", "Care most about people who use a keyboard, a small phone or a screen reader, or who can't see colours well."),
    ],
  },
  {
    id: "sharpen-a-prompt",
    name: "Sharpen a prompt",
    about: "Your prompt is read three ways, then written so it can be read only one.",
    theme: "ai",
    how: "turns",
    roles: [
      role("Reader", "Say what you would do if you were given this prompt. List every place where you'd have to guess."),
      role("Troublemaker", "Think of inputs that would make it go wrong, and say what would come out."),
      role("Writer", "Rewrite the prompt so that the guesses and the trouble are gone. Keep it as short as you can. Then show one example of what it gives."),
    ],
    prompt: "This is a prompt I want to make better. Don't carry it out. Work on the prompt itself.\n\n{}",
  },
  {
    id: "check-the-numbers",
    name: "Check the numbers",
    about: "One recounts, one questions the method, and one asks what it really says.",
    theme: "data",
    how: "once",
    roles: [
      role("Recount", "Work the numbers out again from the data, on your own. Show where yours differ, and why."),
      role("Method", "Question how it was done: what was counted, what was left out, and whether the comparison is fair."),
      role("Meaning", "Say what these numbers do show and what they don't, and which other explanation fits them just as well."),
    ],
  },
  {
    id: "before-you-build",
    name: "Before you build it",
    about: "A plan for a machine or a circuit, looked over before you buy parts.",
    theme: "engineering",
    how: "once",
    roles: [
      role("Sums", "Check the numbers: loads, currents, heat, sizes and tolerances. Show each sum, with its units."),
      role("Hands", "Think about making it: can it be put together, reached with a tool, taken apart and mended? Are the parts for sale?"),
      role("Safety", "Say what happens when each part fails, or when someone uses it wrong, and what has to be there so nobody gets hurt."),
    ],
  },
  {
    id: "robot-check",
    name: "Robot check-up",
    about: "Wiring, code and motion, each looked at by one that cares only about that.",
    theme: "robots",
    how: "once",
    roles: [
      role("Wiring", "Check power, ground, voltage levels and pins. Say what could be damaged, and what to measure before it's switched on."),
      role("Code", "Check the timing, what runs at the same moment, and what the code does when a sensor says nothing."),
      role("Motion", "Check limits, speed and balance, and how the robot stops when something goes wrong."),
    ],
  },
  {
    id: "play-test",
    name: "Play-test an idea",
    about: "A game idea looked at by a new player, an old hand and whoever has to build it.",
    theme: "gaming",
    how: "once",
    roles: [
      role("New player", "Say what the first five minutes are like, where you'd be lost, and when you'd put it down."),
      role("Old hand", "Say what keeps it interesting after ten hours, and how you would break it to win every time."),
      role("Builder", "Say what is hard to make here, what to leave out of the first version, and what to try first with plain boxes."),
    ],
  },
  {
    id: "bull-bear-risk",
    name: "Bull, bear and risk",
    about: "Both sides of a trade, and someone who only looks at what you could lose.",
    theme: "trading",
    how: "once",
    roles: [
      role("Bull", "Make the best honest case for it. Say what would prove you wrong."),
      role("Bear", "Make the best honest case against it. Say what would prove you wrong."),
      role("Risk", "Take no side. Say how much could be lost and how, what fees and slippage do to it, and what size and stop would make a loss bearable."),
    ],
    prompt: "{}\n\nLook up what is current and say from when each number is. Nobody knows what a price will do, so say how sure you are, and don't tell me it is certain.",
  },
  {
    id: "around-the-table",
    name: "Around the table",
    about: "A plan for a business, seen by the customer, the books and a rival.",
    theme: "business",
    how: "once",
    roles: [
      role("Customer", "Be the person who would have to pay for this. Say what you'd want to know, what you use now, and why you might not bother."),
      role("Books", "Work out what it costs, what it brings in and when, and how long the money lasts if it goes half as well as hoped."),
      role("Rival", "Be the competitor who hears about this. Say what you would do about it, and what would worry you most."),
    ],
  },
  {
    id: "writers-room",
    name: "Writers' room",
    about: "Written, cut and read aloud, in turns. You get the last version.",
    theme: "writing",
    how: "turns",
    roles: [
      role("Writer", "Write it in full, with a clear point and something real in every paragraph."),
      role("Editor", "Cut a third. Take out what is said twice, what is vague and what sounds like an advert. Give the whole text back."),
      role("Reader", "Read it as someone who knows nothing about this and is in a hurry. Fix what still trips you up, and give the final text."),
    ],
  },
  {
    id: "learn-it-properly",
    name: "Learn it properly",
    about: "One explains, one catches what was skipped, and one tests you on it.",
    theme: "learning",
    how: "turns",
    roles: [
      role("Teacher", "Explain it from the start, with one example that runs all the way through."),
      role("Curious one", "Ask the three questions a sharp learner would ask now, and answer them. Correct anything that was too simple to be true."),
      role("Examiner", "Give five questions, easy to hard, that show whether it was understood. Put the answers at the very end."),
    ],
  },
  {
    id: "weigh-the-evidence",
    name: "Weigh the evidence",
    about: "A claim traced to where it came from, by three who don't confer.",
    theme: "science",
    how: "once",
    roles: [
      role("Source", "Trace the claim back to where it was first shown. Say what was really measured there, and link it."),
      role("Method", "Judge how good that evidence is: how many, compared with what, by whom, and whether anyone got the same result again."),
      role("Other side", "Find the best evidence against it, and say how serious it is."),
    ],
  },
  {
    id: "lock-the-doors",
    name: "Lock the doors",
    about: "Your own project checked for weak spots, with a fix for each one.",
    theme: "security",
    how: "once",
    roles: [
      role("Doors", "Look at everything that takes in something from outside: pages, forms, files and addresses. Say what isn't checked."),
      role("Keys", "Look for passwords and keys in the code, who can get at what, and whether anyone can see what isn't theirs."),
      role("Parts", "Look at the packages and settings it leans on: what is out of date, what isn't needed, and what is left open by default."),
    ],
    prompt: "This is about my own project. Look for weak spots so that I can fix them.\n\n{}\n\nList what you find, worst first, with the place, what could happen, and the fix. Don't try anything out on a system that is running.",
  },
];
