// Writes a .tar archive by hand, for the tests of the code that unpacks one. It can
// write things a well-meaning program never would: names that climb out of their
// folder, links, a size that lies.

/** One 512-byte header. */
export function header({ name, size = 0, type = "0", prefix = "", link = "", mode = 0o755 }) {
  const h = Buffer.alloc(512);
  h.write(name, 0, 100, "utf8");
  h.write(`${mode.toString(8).padStart(7, "0")}\0`, 100);
  h.write("0000000\0", 108);
  h.write("0000000\0", 116);
  h.write(`${size.toString(8).padStart(11, "0")}\0`, 124);
  h.write("00000000000\0", 136);
  h.write("        ", 148);
  h.write(type, 156);
  h.write(link, 157, 100, "utf8");
  h.write("ustar\x0000", 257);
  h.write(prefix, 345, 155, "utf8");
  let sum = 0;
  for (const b of h) sum += b;
  h.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148);
  return h;
}

/** A header, what it holds, and the padding up to the next 512 bytes. `size` can be made to lie. */
export function entry(e) {
  const data = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data ?? "");
  return Buffer.concat([header({ ...e, size: e.size ?? data.length }), data, Buffer.alloc((512 - (data.length % 512)) % 512)]);
}

/** The notes a newer archive puts before a file ("x"), or once for the whole archive ("g"). */
export function notes(records, type = "x") {
  const lines = Object.entries(records).map(([key, value]) => {
    const rest = ` ${key}=${value}\n`;
    let length = Buffer.byteLength(rest) + 1;
    while (String(length).length + Buffer.byteLength(rest) !== length) length = String(length).length + Buffer.byteLength(rest);
    return `${length}${rest}`;
  });
  return entry({ name: type === "g" ? "pax_global_header" : "PaxHeader", type, data: lines.join("") });
}

/** A whole archive: the entries, then the two empty blocks that end one. */
export const tar = (...entries) => Buffer.concat([...entries, Buffer.alloc(1024)]);
