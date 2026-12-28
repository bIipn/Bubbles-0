import zlib from "node:zlib";

// A zip file, written by hand: the one kind of file every system opens, and all
// that a desktop extension is. It holds a handful of small files, so there is no
// need for a library.

export interface ZipFile {
  /** Its path inside the zip, with forward slashes. */
  name: string;
  data: Buffer;
}

/** The same files always give the same zip, byte for byte: no clock is read. */
export function zip(files: ZipFile[]): Buffer {
  // 1 January 1980, the first day a zip file can name.
  const [time, date] = [0, 0x21];
  const parts: Buffer[] = [];
  const list: Buffer[] = [];
  let at = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, "utf8");
    const packed = zlib.deflateRawSync(f.data, { level: 9 });
    // Something that doesn't get smaller is kept as it is.
    const [method, body] = packed.length < f.data.length ? [8, packed] : [0, f.data];
    const sum = zlib.crc32(f.data);

    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(0x0800, 6); // names are UTF-8
    head.writeUInt16LE(method, 8);
    head.writeUInt16LE(time, 10);
    head.writeUInt16LE(date, 12);
    head.writeUInt32LE(sum, 14);
    head.writeUInt32LE(body.length, 18);
    head.writeUInt32LE(f.data.length, 22);
    head.writeUInt16LE(name.length, 26);
    parts.push(head, name, body);

    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE((3 << 8) | 20, 4); // written the way Unix does, so the file's rights below are read
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(0x0800, 8);
    entry.writeUInt16LE(method, 10);
    entry.writeUInt16LE(time, 12);
    entry.writeUInt16LE(date, 14);
    entry.writeUInt32LE(sum, 16);
    entry.writeUInt32LE(body.length, 20);
    entry.writeUInt32LE(f.data.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE((0o100644 << 16) >>> 0, 38); // an ordinary file anyone may read
    entry.writeUInt32LE(at, 42);
    list.push(entry, name);
    at += 30 + name.length + body.length;
  }
  const listed = Buffer.concat(list);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(listed.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, listed, end]);
}
