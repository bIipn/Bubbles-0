import fsp from "node:fs/promises";
import path from "node:path";
import { PersonError } from "./files.ts";

// Unpacks a .tar archive that came from the internet, by hand, so that every rule
// about what may be written is in one place and can be read:
//
//   - only ordinary files are written. Links, devices and the rest are left out,
//     so nothing in the archive can point at a place outside its own folder
//   - a name that climbs out (..), starts at the top of the disk, or that Windows
//     can't keep, is left out
//   - nothing is written over, and nothing is made runnable
//   - it stops at a set number of files and bytes, however big the archive says it is

export interface TarLimits {
  /** How many files are written before it stops. */
  files: number;
  /** How many bytes are written before it stops. */
  bytes: number;
  /** A single file bigger than this is left out. */
  file: number;
  /** How much of the archive is read in all, written or not. */
  read: number;
}

export interface Unpacked {
  files: number;
  bytes: number;
  /** Files that were in the archive and were left out. */
  skipped: number;
  /** True when it stopped before the end: a limit was reached, or the download ended early. */
  partial: boolean;
  /** GitHub writes the commit an archive was made from into it. */
  commit?: string;
}

const BLOCK = 512;
/** A name or a note in the archive longer than this isn't one a repository has. */
const LONGEST_NOTE = 64 * 1024;

/** Hands out the stream a set number of bytes at a time. */
class Feed {
  private parts: Buffer[] = [];
  private have = 0;
  private from: AsyncIterator<Uint8Array>;
  read = 0;

  constructor(source: AsyncIterable<Uint8Array>) {
    this.from = source[Symbol.asyncIterator]();
  }

  private async more(): Promise<boolean> {
    const { value, done } = await this.from.next();
    if (done) return false;
    const part = Buffer.isBuffer(value) ? value : Buffer.from(value.buffer, value.byteOffset, value.byteLength);
    this.parts.push(part);
    this.have += part.length;
    this.read += part.length;
    return true;
  }

  /** Exactly `n` bytes, or nothing when the stream ends first. */
  async take(n: number): Promise<Buffer | undefined> {
    while (this.have < n) if (!(await this.more())) return undefined;
    const all = this.parts.length === 1 ? this.parts[0]! : Buffer.concat(this.parts);
    this.parts = all.length > n ? [all.subarray(n)] : [];
    this.have = all.length - n;
    return all.subarray(0, n);
  }

  /** Lets `n` bytes go by without keeping them. False when the stream ends first. */
  async skip(n: number): Promise<boolean> {
    let left = n;
    while (left > 0) {
      if (this.have === 0 && !(await this.more())) return false;
      const first = this.parts[0]!;
      if (first.length <= left) {
        this.parts.shift();
        this.have -= first.length;
        left -= first.length;
      } else {
        this.parts[0] = first.subarray(left);
        this.have -= left;
        left = 0;
      }
    }
    return true;
  }

  /** Stops the download behind it. */
  async stop(): Promise<void> {
    await this.from.return?.();
  }
}

const text = (head: Buffer, from: number, to: number): string => {
  const end = head.indexOf(0, from);
  return head.toString("utf8", from, end === -1 || end > to ? to : end);
};

/** A number written in base eight, or, for a very big one, as plain bytes. */
function number(head: Buffer, from: number, to: number): number {
  if (head[from]! & 0x80) {
    let n = 0;
    for (let i = from + 1; i < to; i++) n = n * 256 + head[i]!;
    return n;
  }
  const n = parseInt(text(head, from, to).trim() || "0", 8);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

/** Every header carries the sum of its own bytes, so a broken download shows. */
function sumFits(head: Buffer): boolean {
  let sum = 0;
  for (let i = 0; i < BLOCK; i++) sum += i >= 148 && i < 156 ? 32 : head[i]!;
  return sum === number(head, 148, 156);
}

/** The extra notes a newer archive puts before a file: "27 path=some/long/name\n". */
function notes(data: Buffer): Record<string, string> {
  const found: Record<string, string> = {};
  for (let at = 0; at < data.length; ) {
    const space = data.indexOf(32, at);
    if (space === -1) break;
    const length = Number(data.toString("utf8", at, space));
    if (!Number.isInteger(length) || length <= 0 || at + length > data.length) break;
    const record = data.toString("utf8", space + 1, at + length - 1);
    const equals = record.indexOf("=");
    if (equals > 0) found[record.slice(0, equals)] = record.slice(equals + 1);
    at += length;
  }
  return found;
}

/**
 * Where a name in the archive may go, as the parts of a path under the folder it is
 * unpacked into. Nothing comes back for a name that isn't safe to write on every system.
 * GitHub puts a whole repository inside one folder named after it, and that folder is dropped.
 */
export function safeParts(name: string): string[] | undefined {
  if (!name || name.startsWith("/") || name.includes("\0") || name.includes("\\")) return undefined;
  const parts = name.replace(/\/+$/, "").split("/").slice(1);
  if (parts.length === 0 || parts.join("/").length > 400) return undefined;
  for (const p of parts) {
    if (p === "" || p === "." || p === ".." || p.length > 200) return undefined;
    // What Windows can't keep: these marks, a name that ends in a dot or a space, and a few old device names.
    if (/[<>:"|?*\u0000-\u001f]/.test(p) || /[. ]$/.test(p) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(p)) return undefined;
    if (p.toLowerCase() === ".git") return undefined;
  }
  return parts;
}

/** Unpacks an archive into `dest`, which has to be an empty folder of the app's own making. */
export async function untar(source: AsyncIterable<Uint8Array>, dest: string, limits: TarLimits): Promise<Unpacked> {
  const feed = new Feed(source);
  const result: Unpacked = { files: 0, bytes: 0, skipped: 0, partial: false };
  const root = path.resolve(dest);
  let nextName: string | undefined;
  let nextSize: number | undefined;
  let empty = 0;

  for (;;) {
    if (feed.read > limits.read) {
      result.partial = true;
      break;
    }
    const head = await feed.take(BLOCK);
    if (!head) {
      // A whole archive ends in two empty blocks. Without them, it was cut short.
      result.partial = true;
      break;
    }
    if (head.every((b) => b === 0)) {
      if (++empty === 2) break;
      continue;
    }
    empty = 0;
    if (!sumFits(head)) throw new PersonError("That download wasn't readable. Try it again.", 502);

    const kind = String.fromCharCode(head[156]! || 48);
    const written = number(head, 124, 136);

    // Notes about the next file, or about the whole archive.
    if (kind === "x" || kind === "g" || kind === "L" || kind === "K") {
      const room = Math.ceil(written / BLOCK) * BLOCK;
      const body = written > LONGEST_NOTE ? undefined : await feed.take(room);
      if (!body) {
        if (written <= LONGEST_NOTE || !(await feed.skip(room))) {
          result.partial = true;
          break;
        }
        continue;
      }
      const data = body.subarray(0, written);
      if (kind === "L") nextName = data.toString("utf8").replace(/\0[\s\S]*$/, "");
      else if (kind !== "K") {
        const said = notes(data);
        if (kind === "g") result.commit ??= /^[0-9a-f]{40,64}$/.test(said.comment ?? "") ? said.comment : undefined;
        else {
          if (said.path) nextName = said.path;
          if (said.size && /^\d+$/.test(said.size)) nextSize = Number(said.size);
        }
      }
      continue;
    }

    const size = nextSize ?? written;
    const padded = Math.ceil(size / BLOCK) * BLOCK;

    const prefix = text(head, 257, 262) === "ustar" ? text(head, 345, 500) : "";
    const name = nextName ?? (prefix ? `${prefix}/${text(head, 0, 100)}` : text(head, 0, 100));
    nextName = nextSize = undefined;

    // An ordinary file. Everything else is a folder, which is made when a file needs it, or a link or a
    // device, which is never made at all.
    if (kind !== "0" && kind !== "7") {
      if (kind !== "5") result.skipped++;
      if (!(await feed.skip(padded))) {
        result.partial = true;
        break;
      }
      continue;
    }

    const parts = safeParts(name);
    const full = parts ? path.join(root, ...parts) : "";
    if (!parts || size > limits.file || !full.startsWith(root + path.sep)) {
      result.skipped++;
      if (!(await feed.skip(padded))) {
        result.partial = true;
        break;
      }
      continue;
    }
    if (result.files >= limits.files || result.bytes + size > limits.bytes) {
      result.partial = true;
      break;
    }
    const body = await feed.take(padded);
    if (!body) {
      result.partial = true;
      break;
    }
    try {
      await fsp.mkdir(path.dirname(full), { recursive: true });
      // "wx": never over a file that is there. Two names that differ only in capitals are one file on a
      // Mac or on Windows, and then the first one stays.
      await fsp.writeFile(full, body.subarray(0, size), { flag: "wx", mode: 0o644 });
      result.files++;
      result.bytes += size;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code ?? "";
      if (!["EEXIST", "ENOTDIR", "EISDIR", "ENAMETOOLONG", "EINVAL", "ENOENT"].includes(code)) throw e;
      result.skipped++;
    }
  }
  if (result.partial) await feed.stop().catch(() => {});
  return result;
}
