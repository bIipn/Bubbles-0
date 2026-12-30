import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { PAYLOADS, PAYLOAD_NOTE } from "../shared/payloads.ts";
import { PersonError, isPrivate, resolveInside } from "./files.ts";

// When several models make something at the same time, each gets a copy of the
// project's folder to work in. That way they can really make files, and nobody
// writes over anybody else, or over the person's own.

/** Made by tools and easily made again, so never copied and never counted. */
const NEVER = new Set(["node_modules", ".git", ".next", ".turbo", ".cache", ".venv", "venv", "__pycache__", ".DS_Store"]);
/** What a build puts out. Not copied when it's already there. When a helper makes one, it may be the very thing that was asked for. */
const BUILT = new Set(["dist", "build", "out", "target"]);

/** A folder with Bubbles's own note in it is a payload, and so is one that is still being unpacked. */
const isPayload = (dir: string): boolean => fs.existsSync(path.join(dir, PAYLOAD_NOTE)) || (path.basename(path.dirname(dir)) === PAYLOADS && /^\.(loading|old)-/.test(path.basename(dir)));

const MOST_FILES = 8_000;
const MOST_BYTES = 250_000_000;

/** Every file in a folder that matters, with what it takes to notice a change. */
export interface Listing {
  files: Map<string, { size: number; at: number }>;
  /** Folders that were passed over because a build made them. */
  passedOver: string[];
}

/**
 * Looks through a folder. Undefined when it's too big to copy. Give the folders
 * that were passed over the first time to look again and see what has changed.
 */
export async function listing(root: string, passedOver?: string[]): Promise<Listing | undefined> {
  const found: Listing = { files: new Map(), passedOver: passedOver ?? [] };
  let bytes = 0;
  const walk = async (dir: string, inside: string): Promise<boolean> => {
    for (const e of await fsp.readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      const name = inside + e.name;
      if (NEVER.has(e.name) || isPrivate(full)) continue;
      if (e.isDirectory()) {
        // A payload is a whole repository from GitHub, there to be read. It is loaded again in a moment, so a
        // helper's copy of the project does without it, and it doesn't count towards a project being too big to copy.
        if (isPayload(full)) continue;
        if (!passedOver && BUILT.has(e.name)) found.passedOver.push(name);
        if (found.passedOver.includes(name)) continue;
        if (!(await walk(full, `${name}/`))) return false;
      } else if (e.isFile()) {
        const { size, mtimeMs } = await fsp.stat(full);
        bytes += size;
        found.files.set(name, { size, at: mtimeMs });
        if (found.files.size > MOST_FILES || bytes > MOST_BYTES) return false;
      }
    }
    return true;
  };
  return (await walk(root, "")) ? found : undefined;
}

/** What is new or different, and what is gone. */
export function differences(before: Listing, after: Listing): { made: string[]; gone: string[] } {
  const made = [...after.files].filter(([f, now]) => before.files.get(f)?.size !== now.size || before.files.get(f)?.at !== now.at).map(([f]) => f);
  return { made: made.sort(), gone: [...before.files.keys()].filter((f) => !after.files.has(f)).sort() };
}

/** Copies the listed files. Where the disk can share them between copies, this takes no time and no room. */
export async function copyFiles(from: string, to: string, files: Iterable<string>): Promise<void> {
  const list = [...files];
  const one = async () => {
    for (let f = list.pop(); f !== undefined; f = list.pop()) {
      const target = path.join(to, f);
      await fsp.mkdir(path.dirname(target), { recursive: true });
      await fsp.copyFile(path.join(from, f), target, fs.constants.COPYFILE_FICLONE);
    }
  };
  await fsp.mkdir(to, { recursive: true });
  await Promise.all(Array.from({ length: 8 }, one));
}

/** Leaves only what a helper made, so that keeping its version doesn't mean keeping the whole project again. */
export async function keepOnly(dir: string, files: string[]): Promise<void> {
  const keep = new Set(files);
  const tidy = async (at: string, inside: string): Promise<void> => {
    for (const e of await fsp.readdir(at, { withFileTypes: true })) {
      const full = path.join(at, e.name);
      if (e.isDirectory() && !NEVER.has(e.name)) await tidy(full, `${inside}${e.name}/`);
      else if (!keep.has(inside + e.name)) await fsp.rm(full, { recursive: true, force: true });
    }
    if ((await fsp.readdir(at)).length === 0) await fsp.rmdir(at).catch(() => {});
  };
  await tidy(dir, "");
}

/** The files of a version that were asked for: some by name, a folder's worth, or all of them. */
export function pick(files: string[], wanted: string[]): string[] {
  if (wanted.length === 0) return files;
  const plain = wanted.map((w) => w.replaceAll("\\", "/").replace(/^\.\//, "").replace(/\/+$/, ""));
  const chosen = files.filter((f) => plain.some((w) => w === "." || w === "" || f === w || f.startsWith(`${w}/`)));
  const missed = plain.filter((w) => w !== "." && w !== "" && !files.some((f) => f === w || f.startsWith(`${w}/`)));
  if (missed.length) throw new PersonError(`That version didn't make ${missed.join(", ")}. It made: ${files.slice(0, 60).join(", ") || "no files"}.`);
  return chosen;
}

/** Puts files from a version into the project's folder. Both ends are checked, links included. */
export async function bringOver(version: string, folder: string, files: string[]): Promise<void> {
  for (const f of files) {
    const from = await resolveInside(version, f);
    const to = await resolveInside(folder, f);
    await fsp.mkdir(path.dirname(to), { recursive: true });
    await fsp.copyFile(from, to);
  }
}
