import { createHash } from "node:crypto";

/** Changes when the picture does, so the same one is never sent twice. */
export const markOf = (picture: string): string => createHash("sha1").update(picture).digest("hex").slice(0, 12);

/** How big a JPEG is, read from the few bytes that say so. */
export function sizeOfJpeg(b: Buffer): { width: number; height: number } {
  for (let i = 2; i + 9 < b.length; ) {
    if (b[i] !== 0xff) break;
    const kind = b[i + 1]!;
    // The part that starts a picture holds its size. 0xC4, 0xC8 and 0xCC are something else.
    if (kind >= 0xc0 && kind <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(kind)) return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
    i += 2 + b.readUInt16BE(i + 2);
  }
  return { width: 0, height: 0 };
}
