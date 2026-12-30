import type { Hands, How, Mode, ProviderId, SwarmWish } from "./types.ts";
import { PROVIDERS, PROVIDER_NAME } from "./types.ts";
import { isBig } from "./swarm.ts";

// What can be typed after a slash, and the sayings that do the same thing. The
// screen reads a message with this before it's sent, and shows what will happen.

export type PanelName = "memory" | "browser" | "computer" | "connections" | "files" | "accounts" | "phone";
/** The four parts of the Hub. Each has a command that opens it, and looks for the words written after it. */
export type HubPartName = "prompts" | "templates" | "plays" | "payloads";

export interface Command {
  name: string;
  about: string;
  group: "Together" | "Models" | "Hands" | "Say it well" | "Go to";
  /** What to write after it. */
  takes?: string;
  /** It also works when a message begins or ends with one of these. */
  says?: string[];
  /** How the message is answered. */
  how?: How;
  on?: ProviderId;
  mode?: Mode;
  hands?: Hands;
  wish?: SwarmWish;
  deepest?: boolean;
  /** What the models are given. {} is where the person's own words go. */
  words?: string;
  /** What they are given when there's nothing after it. Without this, it needs some. */
  alone?: string;
  /** Not a message at all, but something the app does right away. */
  act?: "new" | "stop" | "account" | "commands" | PanelName | HubPartName;
}

const FINISH = "Take what this chat has been working on and finish it, all the way.";

export const COMMANDS: Command[] = [
  // ── Together
  { name: "swarm", group: "Together", takes: "what to make", says: ["swarm it", "swarm this", "swarm that", "super chat", "superchat"], about: "Every model that's on makes it, compares, combines and checks, and goes round until they all agree it's done.", how: "swarm", alone: FINISH },
  { name: "zerg", group: "Together", takes: "what to make", says: ["zerg it", "zerg this", "zerg rush"], about: "A swarm with as many helpers as will fit. It uses a lot of your plans.", how: "swarm", wish: { size: 24, split: true }, alone: FINISH },
  { name: "cook", group: "Together", takes: "what to make", says: ["let it cook", "let them cook", "let him cook", "let her cook"], about: "Hands-free until it's done, without asking you anything.", mode: "auto", words: "{}\n\nKeep going until it's completely done. Don't stop to ask. Decide, and tell me at the end what you took for granted.", alone: `${FINISH} Don't stop to ask. Decide, and tell me at the end what you took for granted.` },
  { name: "megacook", group: "Together", takes: "what to make", says: ["megacook it", "megacook this", "megacook"], about: "The biggest swarm, hands-free, with more rounds. It uses the most of your plans.", how: "swarm", mode: "auto", wish: { size: 24, split: true, most: 8 }, alone: FINISH },
  { name: "goal", group: "Together", takes: "what has to be true", about: "A swarm that keeps at it until this is true.", how: "swarm", words: "Work on what this chat is about until this is true: {}" },
  { name: "all", group: "Together", takes: "your message", about: "Everyone who's on answers side by side.", how: "once" },
  { name: "turns", group: "Together", takes: "your message", about: "One after another, each building on the last.", how: "turns" },
  { name: "roast", group: "Together", takes: "what to go after, if not the last answer", says: ["roast it", "roast this", "roast that"], about: "Everyone says what's wrong with the last answer, worst first.", how: "once", words: "Roast this: {}\nSay what is wrong, weak or missing, worst first. Be blunt and exact, and don't go easy on it if it's yours. Say in a line what would fix each point.", alone: "Roast the last answer in this chat. Say what is wrong, weak or missing, worst first. Be blunt and exact, and don't go easy on it if it's yours. Say in a line what would fix each point." },
  // ── Models
  ...PROVIDERS.map((id): Command => ({ name: PROVIDER_NAME[id].toLowerCase(), group: "Models", takes: "your message", about: `${PROVIDER_NAME[id]} answers. On its own, it switches to ${PROVIDER_NAME[id]}.`, how: "one", on: id })),
  { name: "account", group: "Models", takes: "its name", about: "Switches to another account you've added.", act: "account" },
  // ── Hands
  { name: "browser", group: "Hands", takes: "what to do there", about: "Does it in the shared browser, where you can watch and take over.", hands: "browser", act: "browser" },
  { name: "computer", group: "Hands", takes: "what to do there", about: "Works the computer's own screen, mouse and keyboard.", hands: "computer", act: "computer" },
  { name: "plan", group: "Hands", takes: "what to plan", about: "Says what it would do, and changes nothing yet.", mode: "read", words: "{}\n\nDon't do it yet. Tell me what you would do, step by step, and what you'd need from me.", alone: "Don't do anything yet. Tell me what you would do next in this chat, step by step, and what you'd need from me." },
  // ── Say it well
  { name: "ultrathink", group: "Say it well", takes: "your question", says: ["ultrathink", "think harder"], about: "As much thinking as the model can do, for this one message.", deepest: true, alone: "Think your last answer through again from the start, and correct it where it's wrong." },
  { name: "handover", group: "Say it well", says: ["fire yourself"], about: "Writes down all the next one needs to take over.", alone: "Someone else takes over from you now. Write them a handover: what we're doing and why, what's done, what's left, what to watch out for, and where everything is. Someone who hasn't read this chat has to be able to go on from it." },
  { name: "save", group: "Say it well", says: ["do the git thing"], about: "Saves the work with git, so any step can be undone.", alone: "Save the work with git: commit what has changed, with a clear message. If this folder isn't a git repository yet, make it one first. Don't push it anywhere." },
  // ── Go to
  { name: "new", group: "Go to", about: "Starts a new chat.", act: "new" },
  { name: "stop", group: "Go to", about: "Stops everyone.", act: "stop" },
  { name: "memory", group: "Go to", about: "What every model here knows about you.", act: "memory" },
  { name: "files", group: "Go to", about: "The project's files.", act: "files" },
  { name: "prompts", group: "Go to", takes: "what you're after, if you like", about: "Ready-made prompts for the work at hand, by theme.", act: "prompts" },
  { name: "templates", group: "Go to", takes: "what you're after, if you like", about: "Prompts with blanks that you fill in.", act: "templates" },
  { name: "plays", group: "Go to", takes: "what you're after, if you like", about: "Runs that are set up already: who does what, how many rounds, and who has to agree.", act: "plays" },
  { name: "payloads", group: "Go to", takes: "what to look for on GitHub, if you like", about: "Popular GitHub repositories to load into the project, by theme.", act: "payloads" },
  { name: "connections", group: "Go to", about: "Google, Notion, GitHub and the rest.", act: "connections" },
  { name: "accounts", group: "Go to", about: "Sign in, switch accounts, and see what's left of each plan.", act: "accounts" },
  { name: "phone", group: "Go to", about: "Use this from your phone, or work this screen from another computer.", act: "phone" },
  { name: "help", group: "Go to", about: "Everything you can type here.", act: "commands" },
];

/** One of the person's own, or one they already had for Claude Code. */
export interface OwnCommand {
  name: string;
  about: string;
  takes?: string;
  /** Where it comes from, in words. */
  from: string;
}

export interface Reading {
  /** What the models get, or what was written after a command that isn't a message. */
  text: string;
  command?: Command;
  /** One of the person's own, by name. The app fills it in when it's sent. */
  own?: string;
  /** The saying that was used, as it was typed. */
  said?: string;
  /** True when it needs something written after it. */
  short?: boolean;
}

const EDGE = "[\\s,.:;!–—-]*";
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+");

/** Finds a saying at the very start or the very end. In the middle, or in a question, it's just words. */
function saying(text: string): { command: Command; said: string; rest: string } | undefined {
  if (/\?\s*$/.test(text)) return undefined;
  for (const command of COMMANDS) {
    for (const s of command.says ?? []) {
      const first = text.match(new RegExp(`^((?:ok(?:ay)?|now|just|please|and)[\\s,]+)?(${escape(s)})(?=$|[\\s,.:;!–—-])${EDGE}`, "i"));
      if (first) return { command, said: first[2]!, rest: text.slice(first[0].length).trim() };
      const last = text.match(new RegExp(`(?:^|[\\s,.:;!–—-]+(?:(?:and|then|now|just)\\s+)*)(${escape(s)})${EDGE}$`, "i"));
      if (last && last.index !== undefined) return { command, said: last[1]!, rest: text.slice(0, last.index).trim() };
    }
  }
  return undefined;
}

function fill(command: Command, rest: string): Pick<Reading, "text" | "short"> {
  if (rest) return { text: command.words ? command.words.replace("{}", () => rest) : rest };
  if (command.alone) return { text: command.alone };
  return { text: "", short: !command.act && !command.on && !command.hands };
}

/** What a message comes down to. `own` has the names of the person's own commands. */
export function readMessage(typed: string, own: string[] = []): Reading {
  const text = typed.trim();
  const slash = text.match(/^\/([\w:-]+)(?:\s+([\s\S]*))?$/);
  if (slash) {
    const name = slash[1]!.toLowerCase();
    const rest = slash[2]?.trim() ?? "";
    const command = COMMANDS.find((c) => c.name === name);
    if (command) return { command, ...fill(command, rest) };
    const mine = own.find((o) => o.toLowerCase() === name);
    if (mine) return { own: mine, text: rest };
    return { text };
  }
  const found = saying(text);
  if (!found) return { text };
  return { command: found.command, said: found.said, ...fill(found.command, found.rest) };
}

/** How many answers a swarm takes when it's right the first time, to weigh against the plans it runs on. */
export function runsFor(models: number, wish: SwarmWish = {}): number {
  if (models === 1) return 8;
  const make = isBig(wish.size ?? 0, models) ? 12 : models;
  return 1 + make + models + 1 + (models - 1);
}

/** The deepest a model will think, leaving out the settings that start helpers or don't stop. */
export function deepest(efforts: string[] = []): string | undefined {
  return ["max", "xhigh", "high"].find((e) => efforts.includes(e));
}
