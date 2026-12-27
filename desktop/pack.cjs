// One file that holds the whole of the app's server, so an update is a single
// download that is the same for a Mac, a PC and a Linux computer.
//
//   "BUBBLESPACK1\n"
//   gzip of:  4 bytes, the length of the list  |  the list, as JSON  |  every file, one after the other
//
// The list says which version it is, the oldest desktop app that can run it,
// and each file's path, size and mode. Nothing here trusts what a pack says
// about where its files go: every path is checked before anything is written.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const MARK = Buffer.from("BUBBLESPACK1\n");
/** Far more than the server has ever been, and far less than would fill a disk. */
const MOST = 400e6;

const sha256 = (data) => crypto.createHash("sha256").update(data).digest("hex");

/** Every file under a folder, with forward slashes, in the same order on every system. */
function listFiles(dir) {
  const found = [];
  const walk = (at, prefix) => {
    for (const e of fs.readdirSync(at, { withFileTypes: true })) {
      const rel = prefix ? `${prefix}/${e.name}` : e.name;
      if (e.isSymbolicLink()) throw new Error(`There's a link in the server: ${rel}. A pack can't carry links.`);
      if (e.isDirectory()) walk(path.join(at, e.name), rel);
      else if (e.isFile()) found.push(rel);
    }
  };
  walk(dir, "");
  return found.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** Makes a pack from a folder. Returns the pack and what the feed says about it. */
function pack(dir, about) {
  const names = listFiles(dir);
  if (!names.includes("server.js")) throw new Error("That folder isn't the app's server: it has no server.js.");
  const parts = names.map((name) => fs.readFileSync(path.join(dir, ...name.split("/"))));
  const files = names.map((name, i) => [name, parts[i].length, fs.statSync(path.join(dir, ...name.split("/"))).mode & 0o111 ? 0o755 : 0o644]);
  const list = Buffer.from(JSON.stringify({ version: about.version, shell: about.shell, files }));
  const length = Buffer.alloc(4);
  length.writeUInt32BE(list.length);
  const data = Buffer.concat([MARK, zlib.gzipSync(Buffer.concat([length, list, ...parts]), { level: 9 })]);
  return { data, size: data.length, sha256: sha256(data), files: files.length };
}

/** A path a pack may write to: plain names with forward slashes, staying inside the folder. */
function safePath(name) {
  if (typeof name !== "string" || !name || name.length > 400) return false;
  if (/[\\:\0*?"<>|]/.test(name) || name.startsWith("/")) return false;
  return name.split("/").every((part) => part && part !== "." && part !== ".." && !/[. ]$/.test(part));
}

/** Reads a pack without writing anything. Throws when it isn't one, or when a path in it reaches outside. */
function open(data) {
  if (!Buffer.isBuffer(data) || data.length < MARK.length + 20 || !data.subarray(0, MARK.length).equals(MARK)) throw new Error("That isn't a Bubbles update.");
  let body;
  try {
    body = zlib.gunzipSync(data.subarray(MARK.length), { maxOutputLength: MOST });
  } catch {
    throw new Error("The update is damaged.");
  }
  const length = body.readUInt32BE(0);
  if (length < 2 || length > 20e6 || 4 + length > body.length) throw new Error("The update is damaged.");
  let list;
  try {
    list = JSON.parse(body.subarray(4, 4 + length).toString("utf8"));
  } catch {
    throw new Error("The update is damaged.");
  }
  if (!list || typeof list.version !== "string" || typeof list.shell !== "string" || !Array.isArray(list.files) || !list.files.length) throw new Error("The update is damaged.");
  let at = 4 + length;
  const seen = new Set();
  const files = list.files.map((f) => {
    const [name, size, mode] = Array.isArray(f) ? f : [];
    if (!safePath(name) || !Number.isInteger(size) || size < 0 || seen.has(name.toLowerCase())) throw new Error("The update has a file where it doesn't belong, so it wasn't used.");
    seen.add(name.toLowerCase());
    const bytes = body.subarray(at, at + size);
    if (bytes.length !== size) throw new Error("The update is damaged.");
    at += size;
    return { name, bytes, mode: mode === 0o755 ? 0o755 : 0o644 };
  });
  if (at !== body.length || !seen.has("server.js")) throw new Error("The update is damaged.");
  return { version: list.version, shell: list.shell, files };
}

/** Writes a pack's files into an empty folder of its own. */
function unpack(data, dest) {
  const opened = open(data);
  fs.mkdirSync(dest, { recursive: true });
  if (fs.readdirSync(dest).length) throw new Error("The folder for the update isn't empty.");
  const root = path.resolve(dest);
  for (const f of opened.files) {
    const target = path.resolve(root, ...f.name.split("/"));
    if (!target.startsWith(root + path.sep)) throw new Error("The update has a file where it doesn't belong, so it wasn't used.");
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, f.bytes, { mode: f.mode, flag: "wx" });
  }
  return { version: opened.version, shell: opened.shell, files: opened.files.length };
}

module.exports = { pack, open, unpack, safePath, sha256, listFiles };
