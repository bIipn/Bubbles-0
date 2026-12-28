import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { encode as toJpeg } from "jpeg-js";
import type { PicturePart, Thread } from "../shared/types.ts";
import { PersonError, ensureDir, fileTitle, localDay, newId } from "./files.ts";
import { picturesFolder } from "./store.ts";

// Pictures a model made. Each one is kept as a file beside the project's chats,
// where the person can find it, and the chat only holds its name.
//
//   ~/Bubbles/projects/<project>/pictures/2026-12-28 A red kite 1.png

/** What kind of picture a file is, read from its first bytes. A name proves nothing. */
export function kindOf(b: Buffer): { type: string; ending: string } | undefined {
  if (b.length > 8 && b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(4) === 0x0d0a1a0a) return { type: "image/png", ending: "png" };
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { type: "image/jpeg", ending: "jpg" };
  if (b.length > 12 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return { type: "image/webp", ending: "webp" };
  if (b.length > 6 && /^GIF8[79]a$/.test(b.toString("latin1", 0, 6))) return { type: "image/gif", ending: "gif" };
  return undefined;
}

/** Nothing bigger than this is taken for a picture. */
const BIGGEST = 40e6;

/**
 * Keeps a picture a model made, and returns the part that goes in its answer.
 * It is given either the file the model's tool saved, or the picture itself.
 */
export function keepPicture(thread: Thread, from: { file?: string; data?: Buffer }, about?: string): PicturePart {
  let data = from.data;
  if (!data && from.file) {
    const size = fs.statSync(from.file).size;
    if (size > BIGGEST) throw new PersonError("That picture is too big to keep.");
    data = fs.readFileSync(from.file);
  }
  const kind = data && kindOf(data);
  if (!data || !kind || data.length > BIGGEST) throw new PersonError("That isn't a picture this app can show.");

  const dir = ensureDir(picturesFolder(thread.projectId));
  const title = fileTitle(about || thread.title || "Picture", 40);
  const day = localDay();
  let name = "";
  for (let n = 1; ; n++) {
    name = `${day} ${title} ${n}.${kind.ending}`;
    if (!fs.existsSync(path.join(dir, name))) break;
  }
  fs.writeFileSync(path.join(dir, name), data);
  return { type: "picture", id: newId("p"), file: name, ...(about ? { about: about.slice(0, 600) } : {}) };
}

/** The full path of one of a project's pictures. A name that points anywhere else is refused. */
export function pictureFile(projectId: string, name: string): string {
  if (!name || name !== path.basename(name) || name.startsWith(".") || /[\\/\u0000]/.test(name)) throw new PersonError("There's no picture by that name.", 404);
  const file = path.join(picturesFolder(projectId), name);
  if (!fs.existsSync(file)) throw new PersonError("That picture isn't here any more.", 404);
  return file;
}

// ── A picture small enough to hand to another app ───────────────────────────

/** Most apps refuse an answer over about a megabyte, and a picture grows by a third on the way. */
const FITS = 600_000;
const LONGEST_SIDE = 1280;

interface Pixels {
  width: number;
  height: number;
  /** Red, green, blue and how solid, for each dot. */
  data: Buffer;
}

/**
 * Reads a PNG into plain dots. It knows the common kinds: 8 bits a colour, in
 * colour, grey or from a palette, written top to bottom in one pass. Anything
 * else gives nothing, and the picture is then sent as it is or not at all.
 */
export function readPng(b: Buffer): Pixels | undefined {
  if (kindOf(b)?.type !== "image/png") return undefined;
  let width = 0;
  let height = 0;
  let depth = 0;
  let colour = 0;
  let interlaced = 0;
  let palette: Buffer | undefined;
  let clear: Buffer | undefined;
  const packed: Buffer[] = [];
  for (let at = 8; at + 12 <= b.length; ) {
    const length = b.readUInt32BE(at);
    const name = b.toString("latin1", at + 4, at + 8);
    const body = b.subarray(at + 8, at + 8 + length);
    if (name === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      depth = body[8]!;
      colour = body[9]!;
      interlaced = body[12]!;
    } else if (name === "PLTE") palette = body;
    else if (name === "tRNS") clear = body;
    else if (name === "IDAT") packed.push(body);
    else if (name === "IEND") break;
    at += 12 + length;
  }
  const channels = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[colour];
  if (!width || !height || depth !== 8 || interlaced || !channels || width * height > 40e6 || (colour === 3 && !palette)) return undefined;

  let raw: Buffer;
  try {
    raw = zlib.inflateSync(Buffer.concat(packed), { maxOutputLength: (width * channels + 1) * height + 1024 });
  } catch {
    return undefined;
  }
  const row = width * channels;
  if (raw.length < (row + 1) * height) return undefined;

  // Each line says how it was written down: as it is, or as the difference from the dots beside and above it.
  const lines = Buffer.alloc(row * height);
  for (let y = 0; y < height; y++) {
    const kind = raw[y * (row + 1)]!;
    const from = y * (row + 1) + 1;
    const to = y * row;
    for (let x = 0; x < row; x++) {
      const left = x >= channels ? lines[to + x - channels]! : 0;
      const up = y > 0 ? lines[to + x - row]! : 0;
      const corner = x >= channels && y > 0 ? lines[to + x - row - channels]! : 0;
      let guess = 0;
      if (kind === 1) guess = left;
      else if (kind === 2) guess = up;
      else if (kind === 3) guess = (left + up) >> 1;
      else if (kind === 4) {
        const p = left + up - corner;
        const [a, c, d] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - corner)];
        guess = a <= c && a <= d ? left : c <= d ? up : corner;
      } else if (kind !== 0) return undefined;
      lines[to + x] = (raw[from + x]! + guess) & 255;
    }
  }

  const data = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const s = i * channels;
    let [r, g, bl, a] = [0, 0, 0, 255];
    if (colour === 6) [r, g, bl, a] = [lines[s]!, lines[s + 1]!, lines[s + 2]!, lines[s + 3]!];
    else if (colour === 2) [r, g, bl] = [lines[s]!, lines[s + 1]!, lines[s + 2]!];
    else if (colour === 0) r = g = bl = lines[s]!;
    else if (colour === 4) [r, g, bl, a] = [lines[s]!, lines[s]!, lines[s]!, lines[s + 1]!];
    else {
      const n = lines[s]!;
      [r, g, bl, a] = [palette![n * 3] ?? 0, palette![n * 3 + 1] ?? 0, palette![n * 3 + 2] ?? 0, clear?.[n] ?? 255];
    }
    data[i * 4] = r;
    data[i * 4 + 1] = g;
    data[i * 4 + 2] = bl;
    data[i * 4 + 3] = a;
  }
  return { width, height, data };
}

/** Makes a picture smaller by a whole number, each new dot the average of the ones it stands for, on a white sheet. */
function shrunk(p: Pixels, by: number): Pixels {
  const width = Math.max(1, Math.floor(p.width / by));
  const height = Math.max(1, Math.floor(p.height / by));
  const data = Buffer.alloc(width * height * 4, 255);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let [r, g, b] = [0, 0, 0];
      for (let dy = 0; dy < by; dy++) {
        for (let dx = 0; dx < by; dx++) {
          const s = ((y * by + dy) * p.width + x * by + dx) * 4;
          const solid = p.data[s + 3]! / 255;
          r += p.data[s]! * solid + 255 * (1 - solid);
          g += p.data[s + 1]! * solid + 255 * (1 - solid);
          b += p.data[s + 2]! * solid + 255 * (1 - solid);
        }
      }
      const to = (y * width + x) * 4;
      const dots = by * by;
      data[to] = Math.round(r / dots);
      data[to + 1] = Math.round(g / dots);
      data[to + 2] = Math.round(b / dots);
    }
  }
  return { width, height, data };
}

/**
 * A picture as another app can take it: as it is when it's small, and otherwise
 * as a JPEG that is. The file on this computer stays as the model made it.
 * Nothing comes back for one that can't be made to fit.
 */
export function forSending(file: string): { data: string; mimeType: string } | undefined {
  let b: Buffer;
  try {
    if (fs.statSync(file).size > BIGGEST) return undefined;
    b = fs.readFileSync(file);
  } catch {
    return undefined;
  }
  const kind = kindOf(b);
  if (!kind) return undefined;
  if (b.length <= FITS) return { data: b.toString("base64"), mimeType: kind.type };
  const dots = readPng(b);
  if (!dots) return undefined;
  for (const [side, quality] of [[LONGEST_SIDE, 85], [LONGEST_SIDE, 70], [800, 70], [512, 60]] as const) {
    const small = shrunk(dots, Math.max(1, Math.ceil(Math.max(dots.width, dots.height) / side)));
    const jpeg = toJpeg(small, quality).data;
    if (jpeg.length <= FITS) return { data: Buffer.from(jpeg).toString("base64"), mimeType: "image/jpeg" };
  }
  return undefined;
}
