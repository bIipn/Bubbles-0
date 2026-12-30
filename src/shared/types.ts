// Types used by both the screen and the server.

export const PROVIDERS = ["claude", "chatgpt", "grok", "gemini", "local", "copilot"] as const;
export type ProviderId = (typeof PROVIDERS)[number];

export const PROVIDER_NAME: Record<ProviderId, string> = {
  claude: "Claude",
  chatgpt: "ChatGPT",
  grok: "Grok",
  gemini: "Gemini",
  local: "Local",
  copilot: "Copilot",
};

/**
 * Models that only join in when the person turns them on themselves. "Everyone
 * who's ready" doesn't include them, and the row of sockets only shows them once
 * they're set up. Local models are small and slow next to the others, so they
 * shouldn't end up in a swarm by surprise.
 */
export const BY_HAND: readonly ProviderId[] = ["local", "copilot"];

/** How much a model may do without asking. */
export type Mode = "read" | "ask" | "auto";

/** How a chat uses its models: one of them, all of them side by side, one after another, or as a swarm. */
export const HOWS = ["one", "once", "turns", "swarm"] as const;
export type How = (typeof HOWS)[number];

/** A model that is on, and the version of it that was picked. */
export interface Choice {
  provider: ProviderId;
  /** Empty means "whatever that account uses by default". */
  model: string;
  effort?: string;
}

export interface TextPart {
  type: "text";
  text: string;
}
export interface ThinkingPart {
  type: "thinking";
  text: string;
}
export interface ToolPart {
  type: "tool";
  id: string;
  title: string;
  /** What it was asked to do: the command, the file, the address. */
  detail?: string;
  output?: string;
  status: "running" | "done" | "failed" | "denied";
  source: "files" | "command" | "browser" | "computer" | "memory" | "connection" | "other";
}
export interface NotePart {
  type: "note";
  text: string;
}
/** A picture the model made. The file itself is in the project's pictures folder. */
export interface PicturePart {
  type: "picture";
  id: string;
  /** Its name in that folder. */
  file: string;
  /** What the model was asked to draw, in its own words, when it says. */
  about?: string;
}
export type Part = TextPart | ThinkingPart | ToolPart | NotePart | PicturePart;

export interface Handoff {
  from: ProviderId;
  /** Messages the new model had not seen and was given to read. */
  caughtUp: number;
  /** True when it was simply next in line, in a chat where they answer in turns. */
  turn?: boolean;
}

// ── Swarms ──────────────────────────────────────────────────────────────────

/** The stages of a swarm, in order. After a check that asks for changes, it goes back to "combine". */
export const STAGES = ["plan", "make", "compare", "combine", "check"] as const;
export type Stage = (typeof STAGES)[number];

/** What a judge thought of one version. */
export interface Score {
  /** 0 to 10 */
  score: number;
  /** Worth keeping. */
  good?: string;
  /** Wrong or missing. */
  bad?: string;
}

export interface Verdict {
  done: boolean;
  /** Points of the finish line that are met, counted from 1. */
  met: number[];
  changes: string[];
}

/**
 * browser: do it on a website where the person can watch, and not from memory.
 * computer: this computer's own screen, mouse and keyboard, which nobody gets otherwise.
 */
export const HANDS = ["browser", "computer"] as const;
export type Hands = (typeof HANDS)[number];

/** An answer's place in a swarm. */
export interface Work {
  swarm: string;
  stage: Stage;
  /** Counts from 1, and goes up each time something is changed after a check. */
  round: number;
  /** make: the letter it goes by, so that nobody judging it knows whose it is. */
  version?: string;
  /** make: its part of the job, when the job was split. */
  part?: string;
  /** Files it made or changed. */
  files?: string[];
  /** Files it took away. */
  gone?: string[];
  /** compare: what each version got, by letter. */
  scores?: Record<string, Score>;
  /** check: what it found. */
  verdict?: Verdict;
  /** combine: changes it was asked for and left out, and why. */
  left?: string[];
}

export interface Swarm {
  id: string;
  /** The message it's working on. */
  question: string;
  state: "running" | "done" | "paused" | "stopped";
  /** What it's doing, or will do first when it goes on. */
  stage: Stage;
  round: number;
  /** It pauses after this many rounds, so a disagreement can't use up a plan. */
  most: number;
  /** The models that took part. */
  crew: ProviderId[];
  /** How many helpers it may use to make the first versions, or the parts. */
  size: number;
  /** When it's done, in the person's own words. */
  goal?: string;
  /** The person would like the job split up. */
  split?: boolean;
  /** How many answers the stage it's in needs. */
  wanted: number;
  /** Everyone does the whole job, or each a different part of it. */
  way?: "versions" | "parts";
  parts?: SwarmPart[];
  /** What has to be true before it's done. Written down before anyone starts. */
  finish: string[];
  /** The versions by letter, best first. */
  ranking?: string[];
  /** Things worth knowing, such as a model that ran out. */
  notes: string[];
  /** Where each one's own files are kept. */
  folder?: string;
  /** Done when more than half of the ones who check say so. Without this, all of them. */
  agree?: "most";
  /** The project's own tests are run along the way. */
  test?: boolean;
  /** The play it was started with. */
  play?: Omit<PlayRun, "prompt">;
  /** How much it may do, when a command gave this swarm more than the rest of the chat. */
  mode?: Mode;
}

/** One part of a job that was split up. */
export interface SwarmPart {
  name: string;
  task: string;
  /** Who the plan gave it to, when it picked someone. */
  who?: ProviderId;
  /** Why that one, in a few words. */
  why?: string;
}

/** A role in a play, and the model that has it this time. */
export interface CastRole {
  who: ProviderId;
  name: string;
  does: string;
}

/** The play a message was sent with, as the person saw it before sending. */
export interface PlayRun {
  name: string;
  roles: CastRole[];
  /** The play's own words around the message. {} is where the message goes. */
  prompt?: string;
}

/** Extra wishes for one swarm. */
export interface SwarmWish {
  size?: number;
  most?: number;
  /** The finish line, in the person's own words. */
  goal?: string;
  /** Split it into parts if that can be done at all. */
  split?: boolean;
  /** How many of the ones who check have to say it's done. Everyone, unless it says otherwise. */
  agree?: "all" | "most";
  /** Run the project's own tests, in the copies that helpers work in. */
  test?: boolean;
}

export interface Message {
  id: string;
  role: "user" | "assistant";
  createdAt: string;
  parts: Part[];
  /** What the person typed, when it held a command and the models were given something else. */
  typed?: string;
  /** The app this message came from, when it came through the bridge and wasn't typed here. */
  via?: string;
  /** The play it was sent with: its name, and who had which role. */
  play?: Omit<PlayRun, "prompt">;
  provider?: ProviderId;
  model?: string;
  modelName?: string;
  /** Answers given side by side to the same message share this. */
  set?: string;
  /** For an answer written as part of a swarm. */
  work?: Work;
  handoff?: Handoff;
  status?: "running" | "done" | "stopped" | "failed";
  error?: string;
  /** True when the failure was a usage limit, so another model can take over. */
  limitReached?: boolean;
}

export interface Seen {
  /** Which computer's screen it had among its tools, if any. */
  computer?: string;
  /** The model's own id for this conversation, so it can pick it back up. */
  session?: string;
  /** How many messages of this chat it has been given. */
  cursor: number;
  /** Its own latest answer, which it doesn't need to be told about. */
  answer?: string;
  /** Fingerprint of the memory it was last given. */
  memory?: string;
  /** Fingerprint of the payloads it was last told about. Missing when there were none. */
  payloads?: string;
  cwd?: string;
}

export interface Usual {
  how: How;
  choices: Choice[];
  mode: Mode;
}

export interface Thread {
  id: string;
  projectId: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  how: How;
  /** The models that are on, in the order they answer. */
  choices: Choice[];
  mode: Mode;
  /** What the person has picked, when a command changed it for one message only. */
  usual?: Usual;
  /** What the person has handed over in this chat. */
  hands?: Hands[];
  messages: Message[];
  swarms?: Swarm[];
  /** What each model has read, by its name, or by name@account for an extra account. */
  seen: Record<string, Seen>;
  /** Things the person said "always allow in this chat" to. */
  allowed: string[];
  /** The readable copy of this chat, relative to the project folder. */
  copy?: string;
  /** The app that started this chat through the bridge. */
  via?: string;
}

export interface ThreadSummary {
  id: string;
  projectId: string;
  title: string;
  updatedAt: string;
  providers: ProviderId[];
  via?: string;
}

export interface Project {
  id: string;
  name: string;
  /** A folder the person picked. Without one, the project keeps its own. */
  folder?: string;
  createdAt: string;
}

/** Something a service wants filled in before it goes ahead. */
export interface FormField {
  name: string;
  label: string;
  about?: string;
  kind: "text" | "number" | "yes_no" | "choice" | "choices";
  options?: { value: string; label: string }[];
  required: boolean;
  start?: string | number | boolean | string[];
}
export type FormValues = Record<string, string | number | boolean | string[]>;

export interface Approval {
  id: string;
  threadId: string;
  provider: ProviderId;
  /** The answer that is waiting for this. */
  answer?: string;
  title: string;
  detail?: string;
  /** False when each use should be looked at on its own. */
  canRemember: boolean;
  /** Who is asking, when it's a service and not the model. */
  from?: string;
  fields?: FormField[];
  /** For the mouse: the screen as the model saw it, and the spot it means. */
  screen?: SpotPicture;
}
export type Decision = "allow" | "always" | "deny";

export interface ModelInfo {
  id: string;
  name: string;
  note?: string;
  efforts?: string[];
  defaultEffort?: string;
  isDefault?: boolean;
}

export interface Limit {
  label: string;
  usedPercent: number;
  resetsAt?: string;
}

/** One command from the company that makes the tool. The desktop app can run it by its id. */
export interface Step {
  id: string;
  label: string;
  command: string;
}

// ── This computer's screen ──────────────────────────────────────────────────

export interface ScreenPicture {
  /** A JPEG, ready to put in an <img>. */
  picture: string;
  width: number;
  height: number;
}

/** What a model wants to click, for the card that asks first. */
export interface SpotPicture extends ScreenPicture {
  of: Hands;
  /** Its middle. */
  x?: number;
  y?: number;
  /** How big the thing itself is, when that's known. */
  size?: { width: number; height: number };
}

export interface ComputerView extends Partial<ScreenPicture> {
  /** darwin, win32 or linux */
  system: string;
  /** Which of the person's other computers this is. Empty for the one the app runs on. */
  machine: string;
  /** On Linux, the AI can have a desktop apart from the person's own. */
  place: "screen" | "own";
  /** Who is working this one from another computer. */
  guest?: string;
  ready: boolean;
  /** Mac only: what System Settings still has to allow. */
  missing: string[];
  problem?: string;
  needs?: string;
  /** The window in front. */
  title?: string;
  /** Changes when the picture does. Send it back, and the same picture isn't sent again. */
  mark?: string;
  /** When a model last saw it. */
  at?: number;
  /** The model that is working it now. */
  by?: { threadId: string; provider: ProviderId };
  /** The person has taken over. */
  held: boolean;
}

/** Another computer of the person's, which also runs this app. */
export interface MachineInfo {
  id: string;
  name: string;
  /** darwin, win32 or linux */
  system: string;
}

/** The shared browser, as the person sees it. */
export interface BrowserView extends Partial<ScreenPicture> {
  open: boolean;
  /** A model is doing something in it, so the picture is the last one. */
  busy: boolean;
  url?: string;
  title?: string;
  problem?: string;
  mark?: string;
  by?: { threadId: string; provider: ProviderId };
  held: boolean;
}

/** What the person does by hand, in the browser or on the computer. */
export interface HandAction {
  do: "click" | "move" | "drag" | "scroll" | "type" | "erase" | "key" | "go" | "back" | "forward" | "reload" | "open" | "handBack" | "place" | "machine" | "check" | "settings";
  x?: number;
  y?: number;
  toX?: number;
  toY?: number;
  /** The size of the picture x and y were read from. */
  of?: [number, number];
  button?: string;
  count?: number;
  dx?: number;
  dy?: number;
  text?: string;
  /** Such as "enter" or "ctrl+shift+t". */
  keys?: string;
  /** go: an address or words to look up. open: an app, a file or an address. settings: which permission. machine: its id, or nothing for this one. */
  what?: string;
  place?: "screen" | "own";
}

/** One of the person's accounts with a company. */
export interface AccountInfo {
  id: string;
  name: string;
  /** Who it's signed in as, when that's known. */
  email?: string;
  plan?: string;
  inUse: boolean;
}

export interface ProviderStatus {
  id: ProviderId;
  /** needs_model: the program that runs local models is there, but no model has been downloaded yet. */
  state: "ready" | "signed_out" | "missing" | "needs_key" | "needs_model" | "error";
  account?: string;
  plan?: string;
  models: ModelInfo[];
  /** What to do when it isn't ready. */
  help?: string;
  /** Commands that fix it, in the order to run them. */
  commands?: Step[];
  /** Signed in with a key that bills for every message, which the person hasn't agreed to use. */
  billed?: boolean;
  /** Using such a key, because the person chose to. */
  paying?: boolean;
  link?: { label: string; url: string };
  limits?: Limit[];
  /** Connections that come with the person's own account. */
  accountConnections?: { name: string; ready: boolean }[];
  /** Every account the person has added. The rest of this is about the one in use. */
  accounts?: AccountInfo[];
}

// ── Models that run on this computer ────────────────────────────────────────

/** good: runs well here. slow: runs, but slowly, and other apps will feel it. no: too big for this computer's memory. */
export type Fit = "good" | "slow" | "no";

/** A model that has been downloaded. */
export interface LocalModel {
  /** Its name in Ollama, such as qwen3:4b. */
  id: string;
  /** How much disk it takes, in bytes. */
  size: number;
  /** How big the model itself is, such as "4.0B". */
  params?: string;
  /** It can use files, memory and connections. Without this it only chats. */
  tools: boolean;
  /** It thinks before it answers. */
  thinks: boolean;
  /** It can look at pictures. */
  sees: boolean;
  /** The most it can read at once, in tokens, when that's known. */
  context?: number;
  fit: Fit;
}

/** A model from the short list, worth downloading. */
export interface LocalOffer {
  id: string;
  /** Who made it. */
  maker: string;
  /** The size of the download, in GB. */
  gb: number;
  tools: boolean;
  thinks: boolean;
  sees: boolean;
  fit: Fit;
  /** The one to start with on this computer. */
  best?: boolean;
  /** Already downloaded. */
  have: boolean;
}

export interface LocalDownload {
  model: string;
  state: "going" | "done" | "failed" | "stopped";
  /** 0 to 100. */
  percent: number;
  /** Where it is, such as "1.2 of 2.5 GB". */
  says: string;
  problem?: string;
}

/** Everything the Local part of the Accounts panel shows. */
export interface LocalState {
  /** missing: Ollama isn't installed. stopped: it is, but isn't running. */
  ollama: "missing" | "stopped" | "running";
  version?: string;
  /** When it was started here and didn't come up: what it said. */
  problem?: string;
  /** This computer's memory, in GB. It decides which models fit. */
  memory: number;
  /** Free disk space where models are kept, in GB, when that's known. */
  free?: number;
  models: LocalModel[];
  offers: LocalOffer[];
  downloads: LocalDownload[];
}

// ── What each model has used, and who is at work ────────────────────────────

/** What a model did over some stretch of time. */
export interface UsageRow {
  answers: number;
  /** Of those, how many ended with an error. */
  failed: number;
  /** Of the failed ones, how many were stopped by the plan's limit. */
  limited: number;
  /** How long it worked, in seconds. */
  seconds: number;
  /** How often it used a tool. */
  tools: number;
  /** Tokens it read and wrote, where its company says. A token is about three quarters of a word. */
  read?: number;
  written?: number;
}

export interface ProviderUsage {
  id: ProviderId;
  /** Since midnight, the last 7 days, and the last 30. */
  today: UsageRow;
  week: UsageRow;
  month: UsageRow;
  /** The same 30 days, for each version of it that answered. A version with no name is its usual one. */
  versions: { name: string; row: UsageRow }[];
  /** The same 30 days for each account, when there is more than one. */
  accounts?: { name: string; inUse: boolean; row: UsageRow }[];
  /** How much of its plan is used, as its company last reported it, for the account in use. */
  limits?: Limit[];
}

export interface UsageReport {
  at: string;
  /** The day of the oldest record, so "30 days" isn't taken for more than there is. */
  since?: string;
  providers: ProviderUsage[];
}

/** One answer that is being written, or was written a little while ago. */
export interface Working {
  /** The answer's own id. */
  id: string;
  thread: string;
  /** The chat's title. */
  chat: string;
  provider: ProviderId;
  modelName?: string;
  startedAt: string;
  /** What it is doing right now, in a few words. */
  doing: string;
  /** It is waiting for the person to say yes or no. */
  asking?: boolean;
  /** Its job in a swarm, such as "making version B" or "checking". */
  job?: string;
}

export interface Finished {
  thread: string;
  chat: string;
  provider: ProviderId;
  modelName?: string;
  at: string;
  seconds: number;
  status: "done" | "stopped" | "failed";
  /** How it ended, when there's more to say than that it's done: "stopped", "made version B". */
  how?: string;
}

export interface Activity {
  now: Working[];
  lately: Finished[];
}

export interface MemoryFile {
  scope: "everywhere" | "project";
  /** File name, such as preferences.md */
  file: string;
  title: string;
  text: string;
  count: number;
  updatedAt: string;
}

export type ConnectionKind = "browser" | "remote" | "local" | "google";
export type BrowserPlace = "visible" | "hidden" | "cloud";

export interface Connection {
  id: string;
  name: string;
  kind: ConnectionKind;
  enabled: boolean;
  /** remote, and browser when it runs in the cloud */
  url?: string;
  /** local */
  command?: string;
  args?: string[];
  /** browser */
  place?: BrowserPlace;
  /** google: which of its services are on, and whether they may be changed */
  products?: string[];
  access?: "look" | "change";
}

export interface ConnectionStatus extends Connection {
  state: "off" | "idle" | "connecting" | "ready" | "needs_signin" | "error";
  tools: number;
  error?: string;
  hasSecret: boolean;
  /** google: what the person said yes to when they signed in */
  granted?: string[];
}

export type ThreadEvent =
  | { type: "snapshot"; thread: Thread; running: boolean; approvals: Approval[] }
  /** `instead` names the failed answer this one takes the place of. */
  | { type: "message"; message: Message; instead?: string }
  | { type: "delta"; messageId: string; index: number; kind: "text" | "thinking"; text: string }
  | { type: "part"; messageId: string; index: number; part: Part }
  | { type: "approval"; approval: Approval }
  | { type: "approval_done"; id: string }
  | { type: "title"; title: string }
  | { type: "memory" }
  /** Who is at this computer's mouse has changed. */
  | { type: "computer" }
  /** `running` is false once the swarm has nothing more to do. */
  | { type: "swarm"; swarm: Swarm; running: boolean }
  /** `running` is true while another model still has something to say. */
  | { type: "finished"; message: Message; running: boolean };

// ── The bridge ──────────────────────────────────────────────────────────────

/** One model, as the bridge sees it right now. */
export interface BridgeModel {
  id: ProviderId;
  ready: boolean;
  /** Why not, when it isn't. */
  says?: string;
  /** Its plan was used up when it was last asked. When that is over, if its company said. */
  limited?: { until?: string };
}

/** An app that has asked through the bridge. */
export interface BridgeApp {
  name: string;
  /** How many questions it has asked. */
  asked: number;
  lastAt: string;
}

/** Everything the Bridge panel shows. */
export interface BridgeState {
  on: boolean;
  /** Who a question goes to when nobody is named, and who is next when one is at its limit. */
  order: ProviderId[];
  /** A question moves to the next model when the one asked is at its limit. */
  passOn: boolean;
  /** A model asked through the bridge is given the person's memory to read. */
  memory: boolean;
  models: BridgeModel[];
  apps: BridgeApp[];
  /** The small program other apps start to reach the bridge, and what runs it on this computer. */
  run: { command: string; args: string[]; env?: Record<string, string> };
  /** The door for apps on the web and on a phone. */
  web: WebDoorState;
}

/** The bridge's web door: a web address through which chat apps on the web and on a phone reach the bridge. */
export interface WebDoorState {
  on: boolean;
  /** Shut, waiting for a program to give this computer an address, open, or stuck on something the person can fix. */
  state: "closed" | "opening" | "open" | "problem";
  problem?: string;
  /** How this computer gets its web address: one of the programs below, or "own" for one the person runs themselves. */
  way: "tailscale" | "ngrok" | "cloudflared" | "own";
  /** The free programs that can give the address, and whether each is on this computer. */
  ways: { id: "tailscale" | "ngrok" | "cloudflared"; name: string; found: boolean; stays: boolean; about: string; install: string }[];
  /** What an app is given, once there is an address. */
  address?: string;
  /** The address the person typed for a program of their own. */
  own?: string;
  /** The port of this computer the door is behind, for a program of the person's own to be pointed at. */
  port: number;
  /** Apps waiting for a yes, each with the code its page shows. */
  waiting: { id: string; label: string; host: string; known: boolean; code: string }[];
  /** Apps the person said yes to. */
  allowed: { id: string; label: string; host: string; known: boolean; at: string; lastAt?: string; asked: number }[];
}

/** Using the app from the person's own phone. */
export interface PhoneStatus {
  on: boolean;
  system: string;
  problem?: string;
  /** Where a phone finds this computer: on the same network, or through Tailscale from anywhere. */
  places: { via: "home" | "tailscale"; url: string }[];
  devices: { id: string; name: string; addedAt: string; seenAt?: string; computer: boolean; screenOnly?: boolean; connected: boolean }[];
  /** While a code is out: what to type, and what the QR code carries. */
  pairing?: { code: string; token: string; until: string; for: "phone" | "computer" };
  /** Set when this is being asked by a paired device. Then the rest is left out. */
  me?: { id: string; name: string; computer: boolean };
}

/** One thing the check-up looked at. `off` is something that isn't turned on, or isn't needed. */
export interface CheckLine {
  name: string;
  state: "good" | "fix" | "off";
  says: string;
  /** What to do about it. */
  fix?: string;
}

export interface Checkup {
  at: string;
  /** The app's version, and the desktop app's when it runs in one. */
  version: string;
  shell?: string;
  /** darwin, win32 or linux */
  system: string;
  /** Which app, which system, what it runs on. */
  about: string[];
  lines: CheckLine[];
  /** What went wrong since the app started that the screen had no sentence of its own for. One line each, the newest first, with nothing private in it. */
  problems: string[];
  /** All of it as text with nothing private in it, to copy or to send along with a problem. */
  report: string;
}

/** What the desktop app says about updates (desktop/updater.cjs). */
export interface UpdateState {
  /** The version that is running, and whether it's the one the app was installed with. */
  version: string;
  source: "built-in" | "update";
  /** The desktop app's own version, which only a new install changes. */
  shell: string;
  phase: "idle" | "checking" | "available" | "downloading" | "ready" | "reinstall";
  progress?: number;
  problem?: string;
  /** A newer version than the one running. */
  latest?: { version: string; notes?: string; date?: string; page: string };
  /** An update that didn't work here, and was taken back. */
  wentBack?: { version: string; why: string };
  /** Run from the source folder, where updates don't apply. */
  off?: boolean;
  auto: boolean;
  checkedAt?: string;
}

export interface AppState {
  /** darwin, win32 or linux: the computer this app runs on, which isn't always the one it's looked at from. */
  system: string;
  /** The app's version. */
  version: string;
  projects: Project[];
  threads: ThreadSummary[];
  /** The chats with someone at work in them. */
  running: string[];
  /** How many answers are being written right now, in all of them together. */
  working: number;
  root: string;
  /** The person's other computers, and the one that is picked. Empty is this one. */
  machines: MachineInfo[];
  machine: string;
  /** The paired device this is being looked at from. Not set on the computer itself. */
  device?: { name: string; computer: boolean };
}
