import fs from "node:fs";
import path from "node:path";
import type { Choice, Message, PicturePart, Project, ProviderId, Thread, ThreadSummary } from "../shared/types.ts";
import { PROVIDER_NAME } from "../shared/types.ts";
import { nameList } from "../shared/words.ts";
import {
  APP,
  PROJECTS,
  PersonError,
  ensureDir,
  fileTitle,
  localDay,
  newId,
  once,
  readJson,
  slug,
  writeFile,
  writeJson,
} from "./files.ts";

// ── Settings ────────────────────────────────────────────────────────────────

/** Extra setup for one of the command-line tools. Edited by hand, if ever. */
export interface ToolSetup {
  /** Full path, when the tool isn't somewhere the app looks. */
  path?: string;
  env?: Record<string, string>;
  /**
   * For Codex: extra settings passed to it for each chat. For local models:
   * `memory`, how many GB to count on when this computer has more to give than
   * it says, and `context`, how many tokens a model reads at once.
   */
  config?: Record<string, unknown>;
  /** Skips the sign-in check, for someone who runs their own model server. */
  ownServer?: boolean;
  /** The person chose to let this tool use a key that bills for every message. */
  payPerUse?: boolean;
}

/** One of the person's accounts with a company. See accounts.ts. */
export interface KeptAccount {
  id: string;
  name: string;
  email?: string;
  plan?: string;
  /** Gemini only: its free key. */
  key?: string;
}

export interface Settings {
  geminiKey?: string;
  accounts?: Partial<Record<ProviderId, { using: string; list: KeptAccount[] }>>;
  tools?: Partial<Record<ProviderId, ToolSetup>>;
  /** Extra options for the app's own browser. */
  browserArgs?: string[];
  /** Where a model works when it's given the computer: which desktop (only Linux has a choice), and which of the person's computers. */
  computer?: { place?: "screen" | "own"; machine?: string };
  /** Other addresses for Google's sign-in and servers, for testing. */
  google?: { approve?: string; token?: string; revoke?: string; servers?: string };
  /** The bridge other AI apps ask through. Off only when the person turned it off. */
  bridge?: { off?: boolean; order?: ProviderId[]; stay?: boolean; memory?: boolean };
}

const SETTINGS = path.join(APP, "settings.json");

export function getSettings(): Settings {
  return readJson<Settings>(SETTINGS, {});
}

export function saveSettings(patch: Partial<Settings>): void {
  // Holds the Gemini key, so only this user may read it.
  writeJson(SETTINGS, { ...getSettings(), ...patch }, { secret: true });
}

/** Whether a model that answers another app through the bridge is given the person's memory. Off until they turn it on. */
export const bridgeReadsMemory = (): boolean => getSettings().bridge?.memory === true;

// ── Projects ────────────────────────────────────────────────────────────────

const projectFile = (id: string) => path.join(PROJECTS, id, "project.json");

export function projectDir(id: string): string {
  return path.join(PROJECTS, id);
}

/** Where the models work: the picked folder, or the project's own. */
export function workFolder(project: Project): string {
  if (project.folder) {
    if (!fs.existsSync(project.folder)) {
      throw new PersonError(`${project.name}'s folder has moved or been deleted: ${project.folder}`);
    }
    return project.folder;
  }
  return ensureDir(path.join(projectDir(project.id), "files"));
}

export function listProjects(): Project[] {
  ensureDir(PROJECTS);
  const found = fs
    .readdirSync(PROJECTS, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(projectFile(d.name)))
    .map((d) => readJson<Project | null>(projectFile(d.name), null))
    .filter((p): p is Project => p !== null);
  if (found.length === 0) return [createProject("General")];
  return found.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export function getProject(id: string): Project {
  const project = /^[a-z0-9-]+$/.test(id) ? readJson<Project | null>(projectFile(id), null) : null;
  if (!project) throw new PersonError("That project isn't here any more.", 404);
  return project;
}

export function createProject(name: string, folder?: string): Project {
  const clean = name.trim().slice(0, 60);
  if (!clean) throw new PersonError("Give the project a name.");
  let id = slug(clean);
  for (let n = 2; fs.existsSync(projectDir(id)); n++) id = `${slug(clean)}-${n}`;
  const project: Project = { id, name: clean, createdAt: new Date().toISOString() };
  if (folder) project.folder = checkFolder(folder);
  writeJson(projectFile(id), project);
  return project;
}

export function updateProject(id: string, patch: { name?: string; folder?: string | null }): Project {
  const project = getProject(id);
  if (patch.name?.trim()) project.name = patch.name.trim().slice(0, 60);
  if (patch.folder === null) delete project.folder;
  else if (patch.folder) project.folder = checkFolder(patch.folder);
  writeJson(projectFile(id), project);
  return project;
}

function checkFolder(folder: string): string {
  const full = path.resolve(folder);
  if (!fs.existsSync(full) || !fs.statSync(full).isDirectory()) {
    throw new PersonError(`There's no folder at ${full}.`);
  }
  if (full === path.parse(full).root) throw new PersonError("Pick a folder, not the whole disk.");
  return full;
}

// ── Chats ───────────────────────────────────────────────────────────────────

const THREADS = path.join(APP, "threads");
const threadFile = (id: string) => path.join(THREADS, `${id}.json`);

/** Chats stay in memory once opened, so a running answer has one copy to write to. */
const open = once("threads", () => new Map<string, Thread>());
const index = once("thread-index", () => ({ ready: false, byId: new Map<string, ThreadSummary>() }));

function summarise(t: Thread): ThreadSummary {
  const providers: ProviderId[] = [];
  for (const m of t.messages) if (m.provider && !providers.includes(m.provider)) providers.push(m.provider);
  return { id: t.id, projectId: t.projectId, title: t.title, updatedAt: t.updatedAt, providers, ...(t.via ? { via: t.via } : {}) };
}

export function listThreads(): ThreadSummary[] {
  if (!index.ready) {
    ensureDir(THREADS);
    for (const name of fs.readdirSync(THREADS)) {
      if (!name.endsWith(".json")) continue;
      const t = readJson<Thread | null>(path.join(THREADS, name), null);
      if (t) index.byId.set(t.id, summarise(t));
    }
    index.ready = true;
  }
  return [...index.byId.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function getThread(id: string): Thread {
  const cached = open.get(id);
  if (cached) return cached;
  const thread = /^t[0-9a-f]+$/.test(id) ? readJson<Thread | null>(threadFile(id), null) : null;
  if (!thread) throw new PersonError("That chat isn't here any more.", 404);
  upToDate(thread);
  // The app closed while a model was answering. Nothing will finish it now.
  for (const m of thread.messages) {
    if (m.status !== "running") continue;
    m.status = "stopped";
    for (const p of m.parts) if (p.type === "tool" && p.status === "running") p.status = "failed";
  }
  for (const w of thread.swarms ?? []) if (w.state === "running") w.state = "stopped";
  open.set(id, thread);
  return thread;
}

/** Chats from the first version were plugged into one model and called it "choice". */
function upToDate(t: Thread & { choice?: Choice }): void {
  if (t.choices) return;
  t.how = "one";
  t.choices = [t.choice ?? { provider: "claude", model: "" }];
  delete t.choice;
}

export function createThread(projectId: string, from: Pick<Thread, "how" | "choices" | "mode" | "hands" | "via">): Thread {
  getProject(projectId);
  const now = new Date().toISOString();
  const thread: Thread = {
    id: newId("t"),
    projectId,
    title: "New chat",
    createdAt: now,
    updatedAt: now,
    how: from.how,
    choices: from.choices,
    mode: from.mode,
    ...(from.hands?.length ? { hands: from.hands } : {}),
    ...(from.via ? { via: from.via } : {}),
    messages: [],
    seen: {},
    allowed: [],
  };
  open.set(thread.id, thread);
  saveThread(thread);
  return thread;
}

export function saveThread(thread: Thread): void {
  clearTimeout(soon.get(thread.id));
  soon.delete(thread.id);
  listThreads();
  index.byId.set(thread.id, summarise(thread));
  writeJson(threadFile(thread.id), thread);
}

/** Saved every second or so while answers grow, so a crash loses almost nothing. One save covers everyone in the chat. */
const soon = once("save-soon", () => new Map<string, NodeJS.Timeout>());
export function saveThreadSoon(thread: Thread): void {
  if (soon.has(thread.id)) return;
  soon.set(thread.id, setTimeout(() => saveThread(thread), 1200));
}

/** What a swarm's helpers made, each in a folder of its own. */
export const versionsFolder = (projectId: string, swarm: string): string => path.join(PROJECTS, projectId, "versions", swarm);

export function deleteThread(id: string): void {
  const thread = getThread(id);
  for (const w of thread.swarms ?? []) fs.rmSync(versionsFolder(thread.projectId, w.id), { recursive: true, force: true });
  clearTimeout(soon.get(id));
  soon.delete(id);
  open.delete(id);
  index.byId.delete(id);
  fs.rmSync(threadFile(id), { force: true });
  if (thread.copy) fs.rmSync(path.join(projectDir(thread.projectId), thread.copy), { force: true });
}

/** Keeps a plain copy of the chat that opens in any editor or notes app. */
export function writeReadableCopy(thread: Thread): void {
  const dir = projectDir(thread.projectId);
  const day = localDay(thread.createdAt);
  const wanted = path.join("chats", `${day} ${fileTitle(thread.title)}.md`);
  if (thread.copy !== wanted) {
    let next = wanted;
    for (let n = 2; fs.existsSync(path.join(dir, next)); n++) next = wanted.replace(/\.md$/, ` ${n}.md`);
    if (thread.copy) fs.rmSync(path.join(dir, thread.copy), { force: true });
    thread.copy = next;
  }
  const lines = [`# ${thread.title}`, ""];
  for (const m of heard(thread.messages)) {
    const text = plainText(m);
    const pictures = picturesOf(m);
    if (!text && pictures.length === 0) continue;
    const who = m.role === "user" ? (m.via ? `You, through ${m.via}` : "You") : `${PROVIDER_NAME[m.provider!]}${m.modelName ? ` (${m.modelName})` : ""}`;
    lines.push(`## ${who}`, "");
    if (text) lines.push(text, "");
    for (const p of pictures) lines.push(`![${p.about?.replace(/[\[\]\n]/g, " ").slice(0, 120) || "A picture"}](../pictures/${encodeURIComponent(p.file)})`, "");
    const swarm = m.work && thread.swarms?.find((w) => w.id === m.work!.swarm);
    if (swarm) lines.push(`*Made by a swarm of ${nameList(swarm.crew.map((id) => PROVIDER_NAME[id]))}, in ${swarm.round === 1 ? "one round" : `${swarm.round} rounds`}.*`, "");
  }
  writeFile(path.join(dir, thread.copy), lines.join("\n"));
}

/**
 * The talk itself. A swarm leaves dozens of answers behind, and only the last one
 * it put together is meant for the person, or for a model that joins later.
 */
export function heard(messages: Message[]): Message[] {
  const results = new Map<string, Message>();
  for (const m of messages) if (m.work?.stage === "combine" && m.status === "done") results.set(m.work.swarm, m);
  return messages.filter((m) => !m.work || results.get(m.work.swarm) === m);
}

/** The pictures a model made in one answer. */
export const picturesOf = (message: Message): PicturePart[] => message.parts.filter((p): p is PicturePart => p.type === "picture");

/** Where a project's pictures are kept, beside its chats. */
export const picturesFolder = (projectId: string): string => path.join(PROJECTS, projectId, "pictures");

/** What a message said, without its thinking or its tool use. */
export function plainText(message: Message): string {
  return message.parts
    .filter((p) => p.type === "text")
    .map((p) => p.text.trim())
    .filter(Boolean)
    .join("\n\n");
}
