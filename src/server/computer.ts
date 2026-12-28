import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import type { CallToolResult, Tool } from "@modelcontextprotocol/sdk/types.js";
import type { ComputerView, HandAction, ProviderId, ScreenPicture, SpotPicture, Thread } from "../shared/types.ts";
import { PROVIDER_NAME } from "../shared/types.ts";
import { emitAll } from "./events.ts";
import { PersonError, once } from "./files.ts";
import { askMachine, machines } from "./machines.ts";
import type { Machine } from "./machines.ts";
import { endPairing } from "./phone.ts";
import { markOf } from "./picture.ts";
import { getSettings, saveSettings } from "./store.ts";
import { SYSTEM, nodeProgram, plainEnv } from "./system.ts";

// This computer itself, for a model to see and work: the whole screen, the mouse
// and the keyboard. Or another computer of the person's that runs this app too.
// It's off in every chat until the person turns it on there.
//
// The seeing and clicking is done by helpers/computer, a program of its own. This
// side decides who may use it, keeps the person ahead of the model, and makes sure
// a model can't answer for the person by clicking in this app's own window.

interface Hello {
  system: string;
  screen: { width: number; height: number };
  /** Mac only: what System Settings still has to allow. */
  missing: string[];
}
type Reply = { error?: string; closed?: true; needs?: string; person?: true; ours?: string } & Partial<Hello> & Partial<{ jpeg: string; width: number; height: number; title: string }>;

export interface UsedBy {
  thread: Thread;
  provider: ProviderId;
  answer: string;
  signal?: AbortSignal;
  /** The person has just said yes to this one thing, so their mouse has moved for a good reason. */
  answered?: boolean;
}

interface State {
  child?: ChildProcess;
  own: boolean;
  waiting: Map<number, (r: Reply) => void>;
  count: number;
  hello?: Hello & { of: string };
  problem?: { text: string; needs?: string };
  /** The picture a model last got. The places it clicks are counted in this one. */
  last?: ScreenPicture & { title: string; at: number };
  /** The picture the person last got, which can be of another size. */
  shown?: ScreenPicture & { title: string; at: number };
  /** Whose answer is working it now. */
  by?: UsedBy;
  /** It has only just begun, and hasn't pressed anything yet. */
  fresh?: boolean;
  /** The person took over from the panel or the phone. Until they hand it back, or leave it alone for a while. */
  held?: { since: number; last: number };
  /** When a model last pressed or clicked something on the person's own screen. */
  pressed: number;
  /** Another computer of the person's that is working this one. */
  guest?: { device: string; who: string; timer: ReturnType<typeof setTimeout> };
  /** The person stopped that one here, so it stays out for a while. */
  refused?: { device: string; until: number };
}
const s = once("computer", (): State => ({ own: false, waiting: new Map(), count: 0, pressed: 0 }));

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((r) => {
    const t = setTimeout(r, ms);
    signal?.addEventListener("abort", () => (clearTimeout(t), r()), { once: true });
  });

/** The other computer that is picked. Nothing when it's this one. */
function away(): Machine | undefined {
  const id = getSettings().computer?.machine;
  return id ? machines().find((m) => m.id === id) : undefined;
}

/** On Linux the AI can have a screen apart from the person's. Elsewhere there's only the one. */
const wantsOwn = () => SYSTEM === "linux" && (getSettings().computer?.place ?? "screen") === "own";

function helper(): ChildProcess {
  if (s.child && s.own !== wantsOwn()) closeComputer();
  if (s.child) return s.child;
  const { command, env } = nodeProgram();
  const file = path.join(process.cwd(), "helpers", "computer", "main.mjs");
  s.own = wantsOwn();
  const child = spawn(command, [file, ...(s.own ? ["--own-desktop"] : [])], { env: { ...plainEnv(), ...env } as unknown as NodeJS.ProcessEnv, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  let words = "";
  child.stderr!.on("data", (d) => (words = (words + d).slice(-1000)));
  readline.createInterface({ input: child.stdout! }).on("line", (line) => {
    try {
      const { id, ...reply } = JSON.parse(line) as { id: number } & Reply;
      s.waiting.get(id)?.(reply);
      s.waiting.delete(id);
    } catch {
      // Not from us.
    }
  });
  const gone = (why: string) => {
    if (s.child !== child) return;
    s.child = undefined;
    s.hello = undefined;
    for (const answer of s.waiting.values()) answer({ error: why });
    s.waiting.clear();
  };
  child.once("error", (e) => gone(e.message));
  child.once("exit", () => gone(words.trim().split("\n").at(-1) || "The part that works the screen has stopped."));
  child.stdin!.on("error", () => {});
  s.child = child;
  return child;
}

/** To whichever computer is picked. */
function ask(request: object, longest = 30_000): Promise<Reply> {
  const m = away();
  return m ? askMachine(m, { ...request, who: s.by && PROVIDER_NAME[s.by.provider] }, longest) : askHere(request, longest);
}

/** To the helper on this one. */
function askHere(request: object, longest = 30_000): Promise<Reply> {
  const child = helper();
  const id = ++s.count;
  return new Promise((resolve) => {
    const late = setTimeout(() => (s.waiting.delete(id), resolve({ error: "The screen didn't answer in time." })), longest);
    s.waiting.set(id, (r) => (clearTimeout(late), resolve(r)));
    child.stdin!.write(`${JSON.stringify({ id, ...request })}\n`);
  });
}

export function closeComputer(): void {
  const child = s.child;
  s.child = undefined;
  s.hello = undefined;
  s.problem = undefined;
  s.last = undefined;
  s.shown = undefined;
  // It won't answer these any more. Whoever asked shouldn't wait for it.
  const waiting = [...s.waiting.values()];
  s.waiting.clear();
  for (const answer of waiting) answer({ error: "The screen was closed before it could answer.", closed: true });
  child?.stdin?.end();
  // It closes itself when nobody is listening. This is for when it doesn't.
  if (child) setTimeout(() => child.kill(), 2000).unref();
}

/** Gets it ready, and says in words what's in the way when it can't be. */
async function ready(): Promise<Hello> {
  const of = away()?.id ?? "";
  if (s.hello?.of === of && (of || (s.child && s.own === wantsOwn()))) return s.hello;
  const r = await ask({ do: "hello" });
  if (r.closed) throw new PersonError(r.error!);
  if (r.error || !r.screen) {
    s.problem = { text: r.error ?? "The screen can't be used here.", needs: r.needs };
    closeQuietly();
    throw new PersonError(s.problem.text);
  }
  s.hello = { of, system: r.system!, screen: r.screen, missing: r.missing ?? [] };
  s.problem = undefined;
  return s.hello;
}
function closeQuietly(): void {
  const problem = s.problem;
  closeComputer();
  s.problem = problem;
}

/**
 * For the check-up: whether this computer's own screen can be seen and worked. It asks the helper to
 * get ready and nothing more, so no picture is taken and macOS isn't made to ask for anything.
 */
export async function checkScreen(): Promise<{ place: "screen" | "own"; screen?: { width: number; height: number }; missing: string[]; problem?: string; needs?: string }> {
  const wasOpen = Boolean(s.child);
  const r = await askHere({ do: "hello" }, 20_000);
  // Opened only to look. If a model has it by now, it stays.
  if (!wasOpen && !s.by && !s.guest && !s.hello) closeQuietly();
  return { place: wantsOwn() ? "own" : "screen", screen: r.screen, missing: r.missing ?? [], problem: r.screen ? undefined : (r.error ?? "The screen can't be used here."), needs: r.needs };
}

const needsWords: Record<string, string> = {
  screen: "Screen & System Audio Recording",
  accessibility: "Accessibility",
};

async function look(most = 1280): Promise<ScreenPicture & { title: string; at: number }> {
  await ready();
  const r = await ask({ do: "look", most });
  if (!r.jpeg) throw new PersonError(r.error ?? "The screen couldn't be seen.");
  return { picture: `data:image/jpeg;base64,${r.jpeg}`, width: r.width!, height: r.height!, title: r.title ?? "", at: Date.now() };
}

// ── What the person sees and does ───────────────────────────────────────────

const HOLD = 25_000;
/** True while the person has it. Left alone for a while, it goes back by itself. */
function isHeld(): boolean {
  if (s.held && Date.now() - s.held.last > HOLD) letGo();
  return s.held !== undefined;
}
function letGo(): void {
  s.held = undefined;
  tellEveryone();
}

/** For when the person sends a message: whoever answers can go ahead. */
export function handBackComputer(): void {
  if (s.held) letGo();
}

export function computerView(o: { seen?: string } = {}): ComputerView {
  const picture = (s.shown?.at ?? 0) > (s.last?.at ?? 0) ? s.shown : s.last;
  const mark = picture && markOf(picture.picture);
  const m = away();
  return {
    system: m?.system ?? SYSTEM,
    machine: m?.id ?? "",
    guest: s.guest?.who,
    place: !m && wantsOwn() ? "own" : "screen",
    ready: Boolean(s.hello),
    missing: s.hello?.missing ?? [],
    problem: s.problem?.text,
    needs: s.problem?.needs,
    title: picture?.title,
    width: picture?.width,
    height: picture?.height,
    mark,
    // The same picture isn't sent twice.
    picture: mark === o.seen ? undefined : picture?.picture,
    at: s.last?.at,
    by: s.by && { threadId: s.by.thread.id, provider: s.by.provider },
    held: isHeld(),
  };
}

/** `live` takes a new picture. Without it, this is what the model last saw. */
export async function viewComputer(o: { live: boolean; seen?: string; most?: number }): Promise<ComputerView> {
  // When it can't be seen, the view says why.
  if (o.live) s.shown = await look(o.most).catch(() => s.shown);
  return computerView({ seen: o.seen });
}

/** What the person does by hand, from the panel or their phone. Touching it is taking over. */
export async function actOnComputer(a: Partial<HandAction>): Promise<void> {
  switch (a.do) {
    case "handBack":
      return letGo();
    case "place":
      saveSettings({ computer: { ...getSettings().computer, place: a.place === "own" ? "own" : "screen" } });
      closeComputer();
      return;
    case "machine": {
      const id = String(a.what ?? "");
      if (id && !machines().some((m) => m.id === id)) throw new PersonError("That computer isn't on the list any more.", 404);
      if (s.by) throw new PersonError("A model is working that screen. Wait until it's done, or stop it first.", 409);
      saveSettings({ computer: { ...getSettings().computer, machine: id || undefined } });
      closeComputer();
      return;
    }
    case "check":
      closeComputer();
      await ready().catch(() => {});
      return;
    case "settings":
      if (away()) await ask({ do: "settings", what: a.what });
      else openSettings(a.what);
      return;
  }
  await ready();
  const taking = !s.held;
  s.held = { since: s.held?.since ?? Date.now(), last: Date.now() };
  if (taking) tellEveryone();
  const { do: what, ...rest } = a;
  const r = await ask({ do: "act", action: { do: what, ...rest } });
  if (r.error) throw new PersonError(r.needs ? permissionHelp(r.needs) : r.error);
}

/** The page in System Settings where a Mac asks its owner for this. */
function openSettings(what: unknown): void {
  if (SYSTEM !== "darwin") return;
  const mouse = what === "accessibility";
  const open = () => spawn("/usr/bin/open", [`x-apple.systempreferences:com.apple.preference.security?${mouse ? "Privacy_Accessibility" : "Privacy_ScreenCapture"}`], { stdio: "ignore" });
  // A program is only on the list there once it has asked. The desktop app asks for itself.
  if (toDesktop({ type: "permission", what: mouse ? "accessibility" : "screen" })) return void setTimeout(open, 600);
  const asking = mouse ? "$.AXIsProcessTrustedWithOptions($({ AXTrustedCheckOptionPrompt: true }))" : "$.CGRequestScreenCaptureAccess()";
  const child = spawn("/usr/bin/osascript", ["-l", "JavaScript", "-e", `ObjC.import("ApplicationServices"); ObjC.import("CoreGraphics"); ${asking}`], { stdio: "ignore", timeout: 5000 });
  child.once("error", open);
  child.once("exit", open);
}

function permissionHelp(needs: string): string {
  const name = process.env.BUBBLES_NODE ? "Bubbles" : "Terminal, or whatever you started Bubbles from,";
  return `${away()?.name ?? "Your Mac"} hasn't allowed this yet. On it, open System Settings > Privacy & Security > ${needsWords[needs] ?? needs}, turn ${name} on, and open Bubbles again.`;
}

/** Tells the desktop app something. False when this isn't running inside it. */
function toDesktop(message: object): boolean {
  const port = (process as unknown as { parentPort?: { postMessage: (m: unknown) => void } }).parentPort;
  port?.postMessage(message);
  return port !== undefined;
}

/** So that a yes can only come from the person: not within a moment of a model's own click on the same screen. */
export const justPressed = (): boolean => !s.own && Date.now() - s.pressed < 900;

/** The picked computer in words, for a model. Nothing when it's the one everything else is on. */
export function otherComputer(): string | undefined {
  const m = away();
  return m && `${m.name}, ${{ darwin: "a Mac", win32: "a Windows PC" }[m.system] ?? "a Linux computer"}`;
}

// ── What a model sees and does ──────────────────────────────────────────────

const number = (description: string) => ({ type: "number", description });
const text = (description: string) => ({ type: "string", description });
const WHAT = text('What it is, in a few words for the person to read, such as "the Save button in TextEdit".');
const loadFirst = { "anthropic/alwaysLoad": true };
const X = number("Pixels from the left edge of the last picture.");
const Y = number("Pixels from the top edge of the last picture.");
const acts = { readOnlyHint: false, destructiveHint: false };

function tools(): Tool[] {
  const other = away();
  const system = other?.system ?? SYSTEM;
  const kind = { darwin: "Mac", win32: "Windows computer" }[system] ?? "Linux computer";
  const where = other ? `another computer of the person's: ${other.name}, a ${kind}` : wantsOwn() ? "a separate desktop on this Linux computer, which the person can watch" : `the person's own ${kind}`;
  const command = system === "darwin" ? "cmd" : "ctrl";
  const tool = (name: string, title: string, description: string, properties: Record<string, object>, required: string[], annotations: object = acts): Tool => ({
    name,
    description,
    inputSchema: { type: "object", properties: properties as Tool["inputSchema"]["properties"], required },
    annotations: { title, ...annotations },
    _meta: loadFirst,
  });
  return [
    tool("computer_look", "Look at the screen", `See the screen of ${where}. Start with this. What you do afterwards gives you a new picture each time, so only look again if something needed time.`, {}, [], { readOnlyHint: true }),
    tool("computer_click", "Click", "Click a spot on the screen. Aim for the middle of what you want to press.", { x: X, y: Y, what: WHAT, button: { type: "string", enum: ["left", "right", "middle"] }, times: number("2 for a double-click.") }, ["x", "y", "what"]),
    tool("computer_type", "Type", "Type text where the cursor is. Click there first. For Enter or a shortcut, use computer_key.", { text: text("What to type."), what: text('Where it goes, in a few words for the person, such as "the search box".') }, ["text", "what"]),
    tool("computer_key", "Press keys", `Press a key or a combination, such as Enter, Escape, Tab, Down, or ${command}+s.`, { keys: text(`The keys, joined with +, such as ${command}+shift+t.`), what: text("What it's for, in a few words for the person.") }, ["keys"]),
    tool("computer_scroll", "Scroll", "Scroll what is at a spot on the screen.", { x: X, y: Y, direction: { type: "string", enum: ["up", "down", "left", "right"] }, amount: number("In pixels. 500 if left out.") }, ["x", "y", "direction"]),
    tool("computer_drag", "Drag", "Press the mouse at one spot, move it to another, and let go.", { x: X, y: Y, to_x: number("Where to let go."), to_y: number("Where to let go."), what: WHAT }, ["x", "y", "to_x", "to_y", "what"]),
    tool("computer_open", "Open", "Open an app by its name, or a file or web address.", { name: text("The app's name, a full path, or an address that starts with https://") }, ["name"]),
    tool("computer_wait", "Wait", "Wait for something on the screen to finish, then look.", { seconds: number("Up to 30.") }, ["seconds"], { readOnlyHint: true }),
  ];
}

export const computerTools = (canAct: boolean): Tool[] => tools().filter((t) => canAct || t.annotations?.readOnlyHint);
export const isComputerTool = (name: string): boolean => /^computer_(look|click|type|key|scroll|drag|open|wait)$/.test(name);
export const onlyLooksAtComputer = (name: string): boolean => name === "computer_look" || name === "computer_wait";

/** What a model's call comes down to for the helper. */
function actionFor(name: string, a: Record<string, unknown>): object {
  const of = s.last && [s.last.width, s.last.height];
  const amount = Number(a.amount) || 500;
  switch (name) {
    case "computer_click":
      return { do: "click", x: a.x, y: a.y, of, button: a.button, count: a.times };
    case "computer_type":
      return { do: "type", text: a.text };
    case "computer_key":
      return { do: "key", keys: a.keys };
    case "computer_scroll":
      return { do: "scroll", x: a.x, y: a.y, of, dx: a.direction === "left" ? -amount : a.direction === "right" ? amount : 0, dy: a.direction === "up" ? -amount : a.direction === "down" ? amount : 0 };
    case "computer_drag":
      return { do: "drag", x: a.x, y: a.y, toX: a.to_x, toY: a.to_y, of };
    default:
      return { do: "open", what: a.name };
  }
}

/** The spot a call is about, for the card that asks the person first. */
export function spotOf(args: Record<string, unknown>): SpotPicture | undefined {
  if (!s.last) return undefined;
  const { picture, width, height } = s.last;
  return { of: "computer", picture, width, height, ...(typeof args.x === "number" && typeof args.y === "number" ? { x: args.x, y: args.y } : {}) };
}

const say = (message: string, isError = false): CallToolResult => ({ content: [{ type: "text", text: message }], isError });

async function withPicture(message: string): Promise<CallToolResult> {
  const p = (s.last = await look());
  return {
    content: [
      { type: "text", text: `${message ? `${message} ` : ""}The picture is ${p.width} by ${p.height}, and x and y are counted in that.${p.title ? ` In front: ${p.title}` : ""}` },
      { type: "image", data: p.picture.slice(p.picture.indexOf(",") + 1), mimeType: "image/jpeg" },
    ],
  };
}

export async function useComputer(name: string, args: Record<string, unknown>, by: UsedBy): Promise<CallToolResult> {
  const { signal } = by;
  if (s.by?.answer !== by.answer) {
    // A code for pairing a phone may be on the screen it's about to see.
    endPairing();
    s.by = by;
    s.fresh = true;
    tellEveryone();
    // The desktop app takes its window out of the way.
    if (process.env.BUBBLES_NODE && !wantsOwn() && !away()) await wait(500, signal);
  }
  const hello = await ready();
  if (hello.missing.length) return say(`${permissionHelp(hello.missing[0]!)} Tell the person that, and stop.`, true);

  if (isHeld() && name !== "computer_look") {
    for (const until = Date.now() + 10 * 60_000; isHeld() && Date.now() < until && !signal?.aborted; ) await wait(400, signal);
    if (signal?.aborted) return say("Stopped.", true);
    if (isHeld()) return say("The person still has the mouse and keyboard. Stop here and tell them where you were.", true);
    return withPicture("The person took over for a while, so what you asked for wasn't done. Look at how things are now.");
  }
  if (name === "computer_look") return withPicture("");
  if (name === "computer_wait") {
    await wait(Math.min(30, Math.max(0.2, Number(args.seconds) || 1)) * 1000, signal);
    return withPicture("");
  }

  if (!s.last && args.x !== undefined) s.last = await look();
  if (!away()) s.pressed = Date.now();
  // Somebody used the mouse to say yes, or to send the message this answers. That isn't taking over.
  const todo = { do: "act", byModel: true, answered: by.answered || s.fresh, action: actionFor(name, args) };
  s.fresh = false;
  let r = await ask(todo, 120_000);
  if (r.ours?.includes("Bubbles bar")) {
    // What it wants to click is under the bar, so that goes to the other end of the screen.
    tellEveryone({ dodge: true });
    await wait(400, signal);
    r = await ask(todo, 120_000);
  }
  if (!away()) s.pressed = Date.now();
  if (r.person) {
    await wait(2500, signal);
    return withPicture("The person was using the mouse, so nothing was done. This is the screen now.");
  }
  if (r.ours) return say("That's Bubbles's own window, and it's off limits to you. Bring the window you need to the front, or tell the person.", true);
  if (r.error) return say(r.needs ? permissionHelp(r.needs) : r.error, true);
  // Give what was pressed a moment to happen.
  await wait(name === "computer_open" ? 1800 : 700, signal);
  if (signal?.aborted) return say("Stopped.", true);
  return withPicture("Done.");
}

/** The answer that was using it is over. */
export function doneWithComputer(answer: string): void {
  if (s.by?.answer !== answer) return;
  s.by = undefined;
  tellEveryone();
  if (away()) void ask({ do: "done" });
}
export const usingComputer = (): UsedBy | undefined => s.by;

// ── When another computer of the person's works this one ─────────────────────

export interface FromAnother {
  do?: string;
  /** The model that is at it there. Nothing when it's the person. */
  who?: string;
  most?: number;
  what?: string;
  action?: object;
  byModel?: boolean;
  answered?: boolean;
}

function guestGone(): void {
  if (!s.guest) return;
  clearTimeout(s.guest.timer);
  s.guest = undefined;
  tellEveryone();
}

/** Stop, pressed here. True when there was someone to stop. */
export function stopGuest(): boolean {
  if (!s.guest) return false;
  s.refused = { device: s.guest.device, until: Date.now() + 60_000 };
  guestGone();
  return true;
}

/** Only for a device the person has allowed to work this computer. The route checks that. */
export async function forAnother(device: { id: string; name: string }, r: FromAnother): Promise<Reply & { name?: string }> {
  if (r.do === "done") {
    if (s.guest?.device === device.id) guestGone();
    return {};
  }
  if (r.do === "hello") return { ...(await askHere({ do: "hello" })), name: os.hostname().replace(/\.local$/, "") };
  if (r.do === "settings") {
    openSettings(r.what);
    return {};
  }
  if (r.do !== "look" && r.do !== "act") return { error: "That isn't something this can do." };
  if (s.refused?.device === device.id && Date.now() < s.refused.until) return { error: "It was stopped on that computer." };
  if (s.by && !away()) return { error: "A model on that computer is using its screen right now." };
  if (s.guest && s.guest.device !== device.id) return { error: "Another computer is using that screen right now." };

  const who = Object.values(PROVIDER_NAME).includes(String(r.who)) ? `${r.who} on ${device.name}` : device.name;
  const isNew = s.guest?.who !== who;
  clearTimeout(s.guest?.timer);
  s.guest = { device: device.id, who, timer: setTimeout(guestGone, 20_000) };
  s.guest.timer.unref();
  if (isNew) {
    endPairing();
    tellEveryone();
    if (process.env.BUBBLES_NODE && !wantsOwn()) await wait(500);
  }
  if (r.do === "look") return askHere({ do: "look", most: r.most });
  const todo = { do: "act", action: r.action, byModel: r.byModel === true, answered: r.answered === true };
  if (r.byModel) s.pressed = Date.now();
  let reply = await askHere(todo, 120_000);
  if (reply.ours?.includes("Bubbles bar")) {
    tellEveryone({ dodge: true });
    await wait(400);
    reply = await askHere(todo, 120_000);
  }
  if (r.byModel) s.pressed = Date.now();
  return reply;
}

/** The screen, and in the desktop app the bar that says who is at the mouse. */
function tellEveryone(more: { dodge?: true } = {}): void {
  emitAll({ type: "computer" });
  const by = wantsOwn() ? undefined : s.by && !away() ? PROVIDER_NAME[s.by.provider] : s.guest?.who;
  const bar = by ? { type: "computer", by, ...more } : { type: "computer" };
  toDesktop(bar);
}
