import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { LINUX } from "./system.ts";

// Everything the app keeps lives in one folder the person can open:
//
//   ~/Bubbles/
//     memory/                 what every model knows, in every project
//     projects/<project>/
//       memory/               what they know in this project only
//       chats/                a readable copy of each chat
//       pictures/             the pictures a model made
//       files/                the project's own folder, unless another was picked
//       versions/             what each helper in a swarm made, before it was combined
//     commands/               the person's own / commands, one Markdown file each
//     plays/                  the person's own plays: a run set up beforehand, one JSON file each
//     .app/                   settings, sign-ins and the chats themselves
//     .accounts/              a folder for each extra account, kept by the companies' tools

export const ROOT = process.env.BUBBLES_HOME ? path.resolve(process.env.BUBBLES_HOME) : homeFolder();

/** Before this app was called Bubbles it was called Switchboard. Whatever is in that folder moves along. */
export function homeFolder(home = os.homedir()): string {
  const [now, before] = [path.join(home, "Bubbles"), path.join(home, "Switchboard")];
  if (fs.existsSync(path.join(now, ".app")) || !fs.existsSync(path.join(before, ".app"))) return now;
  try {
    // An empty folder may already be there. Anything in it stops this, so nothing gets lost.
    if (fs.existsSync(now)) fs.rmdirSync(now);
    fs.renameSync(before, now);
    return now;
  } catch {
    // Something still has it open. It keeps working from where it is, and moves another time.
    return before;
  }
}
export const APP = path.join(ROOT, ".app");
export const ACCOUNTS = path.join(ROOT, ".accounts");
export const COMMANDS = path.join(ROOT, "commands");
export const PLAYS = path.join(ROOT, "plays");
export const MEMORY = path.join(ROOT, "memory");
export const PROJECTS = path.join(ROOT, "projects");

/** An error whose message is written for the person, not for a log. */
export class PersonError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "PersonError";
    this.status = status;
  }
}

/** A plan's limit is used up, so another model can be offered. */
export class LimitError extends PersonError {
  constructor(message: string, status = 400) {
    super(message, status);
    this.name = "LimitError";
  }
}

export function ensureDir(dir: string): string {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function slug(text: string, max = 48): string {
  const s = text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, max)
    .replace(/-+$/, "");
  // Windows won't make a file called con, nul and a few others, whatever comes after the dot.
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/.test(s)) return `${s}-notes`;
  return s || "untitled";
}

/** Safe as a file name on macOS, Windows and Linux. */
export function fileTitle(text: string, max = 60): string {
  const s = text
    .replace(/[\\/:*?"<>|#^[\]\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .replace(/[. ]+$/, "");
  return s || "Untitled";
}

/** Today, or the day of `when`, where the person is: 2026-12-23 */
export function localDay(when?: string): string {
  const d = when ? new Date(when) : new Date();
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

export function newId(prefix = ""): string {
  return prefix + randomBytes(8).toString("hex");
}

export function readJson<T>(file: string, fallback: T): T {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return fallback;
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    // Never write over a file we couldn't read: set it aside and say so.
    const aside = `${file}.unreadable-${Date.now()}`;
    fs.renameSync(file, aside);
    console.error(`Bubbles couldn't read ${file}. It was kept as ${aside}.`);
    return fallback;
  }
}

/** Writes to a temporary file first, so a crash can't leave half a file. */
export function writeFile(file: string, data: string, opts: { secret?: boolean } = {}): void {
  ensureDir(path.dirname(file));
  const tmp = `${file}.${process.pid}.${randomBytes(3).toString("hex")}.tmp`;
  fs.writeFileSync(tmp, data, { mode: opts.secret ? 0o600 : 0o644 });
  // On Windows a virus scanner or another reader can hold the old file for a moment.
  for (let tries = 0; ; tries++) {
    try {
      return fs.renameSync(tmp, file);
    } catch (e) {
      const busy = ["EPERM", "EBUSY", "EACCES"].includes((e as NodeJS.ErrnoException).code ?? "");
      if (!busy || tries >= 12) {
        fs.rmSync(tmp, { force: true });
        throw e;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25 * (tries + 1));
    }
  }
}

export function writeJson(file: string, data: unknown, opts: { secret?: boolean } = {}): void {
  writeFile(file, JSON.stringify(data, null, 2) + "\n", opts);
}

/** The path with every link in it followed, as far as it exists. What isn't there yet keeps its name. */
export function realOf(full: string): string {
  const tail: string[] = [];
  for (let probe = path.resolve(full); ; ) {
    try {
      return path.join(fs.realpathSync.native(/*turbopackIgnore: true*/ probe), ...tail);
    } catch {
      const parent = path.dirname(probe);
      if (parent === probe) return path.resolve(full);
      tail.unshift(path.basename(probe));
      probe = parent;
    }
  }
}

/** True for the app's own folders, where settings and sign-ins are. */
export function isPrivate(full: string): boolean {
  // To a Mac or a Windows computer, .app and .APP are the same folder.
  const same = (p: string) => (LINUX ? p : p.toLowerCase()) + path.sep;
  // A folder can be reached by more than one path: through a link, and on Windows by a short name
  // (RUNNER~1). Both the path as written and the place it really is are looked at, on both sides.
  const both = (p: string) => [...new Set([path.resolve(p), realOf(p)])].map(same);
  const ours = [APP, ACCOUNTS].flatMap(both);
  return both(full).some((f) => ours.some((dir) => f.startsWith(dir)));
}

/**
 * Resolves `target` inside `root` and refuses anything that ends up outside it,
 * including through a link. A project may sit above the app's own folder, so
 * that is refused too.
 */
export async function resolveInside(root: string, target: string): Promise<string> {
  const base = await fsp.realpath(root);
  const wanted = path.resolve(base, target || ".");

  // The file may not exist yet, so check the closest folder that does.
  let probe = wanted;
  const tail: string[] = [];
  for (;;) {
    try {
      probe = await fsp.realpath(/*turbopackIgnore: true*/ probe);
      break;
    } catch {
      const parent = path.dirname(probe);
      if (parent === probe) break;
      tail.unshift(path.basename(probe));
      probe = parent;
    }
  }
  const real = path.join(probe, ...tail);
  if (real !== base && !real.startsWith(base + path.sep)) {
    throw new PersonError("That's outside this project's folder.", 403);
  }
  if (isPrivate(real)) throw new PersonError("That's where the app keeps your sign-ins, so it stays closed.", 403);
  return real;
}

/** One copy of a value for the whole server, even when Next reloads a file. */
export function once<T>(key: string, make: () => T): T {
  const store = globalThis as unknown as Record<string, T | undefined>;
  const name = `__bubbles_${key}`;
  return (store[name] ??= make());
}
