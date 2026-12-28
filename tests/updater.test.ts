// Updates: the one file an update is, and the part of the desktop app that
// fetches it, checks it and falls back. Run with: npm test
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import zlib from "node:zlib";
import packs from "../desktop/pack.cjs";
import updates from "../desktop/updater.cjs";

const { createUpdater, newer, readFeed } = updates;
const tmp = (name: string) => fs.mkdtempSync(path.join(os.tmpdir(), `bubbles-${name}-`));

/** A folder that looks like the app's server. */
function fakeServer(version: string, extra: Record<string, string> = {}): string {
  const dir = tmp("server");
  // The last one doesn't compress, so the pack has a size a real one could have.
  const all: Record<string, string> = { "server.js": `// ${version}`, "package.json": JSON.stringify({ version }), ".next/server/app/page.js": "page", "node_modules/x11/lib/a.js": "a", "blob.txt": crypto.randomBytes(3000).toString("base64"), ...extra };
  for (const [name, text] of Object.entries(all)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return dir;
}

/** A pack with whatever is put in it, also what a real one never has. */
function rawPack(files: [string, string][], about = { version: "9.9.9", shell: "0.4.0" }): Buffer {
  const list = Buffer.from(JSON.stringify({ ...about, files: files.map(([name, text]) => [name, Buffer.byteLength(text), 0o644]) }));
  const length = Buffer.alloc(4);
  length.writeUInt32BE(list.length);
  return Buffer.concat([Buffer.from("BUBBLESPACK1\n"), zlib.gzipSync(Buffer.concat([length, list, ...files.map(([, text]) => Buffer.from(text))]))]);
}

const FEED = "https://github.com/bIipn/Bubbles-0/releases/latest/download/latest.json";

/** Stands in for GitHub: a list of updates and the files it names. */
function shelf() {
  const pages = new Map<string, Buffer | (() => never)>();
  const asked: string[] = [];
  const fetch = async (url: string) => {
    asked.push(url);
    const page = pages.get(url);
    if (typeof page === "function") page();
    if (!page) return new Response("Not Found", { status: 404 });
    return new Response(new Uint8Array(page as Buffer));
  };
  /** Puts a release out. `change` alters what the list says, to tell a lie with. */
  const release = (version: string, shell: string, o: { dir?: string; change?: (feed: Record<string, unknown>) => void; data?: Buffer } = {}) => {
    const made = o.data ? { data: o.data, size: o.data.length, sha256: packs.sha256(o.data) } : packs.pack(o.dir ?? fakeServer(version), { version, shell });
    const base = `https://github.com/bIipn/Bubbles-0/releases/download/v${version}/`;
    const feed: Record<string, unknown> = { version, shell, date: "2026-12-27T00:00:00Z", notes: "What's new", base, page: `https://github.com/bIipn/Bubbles-0/releases/tag/v${version}`, server: { file: "bubbles-server.pack", size: made.size, sha256: made.sha256 } };
    o.change?.(feed);
    pages.set(FEED, Buffer.from(JSON.stringify(feed)));
    pages.set(`${base}bubbles-server.pack`, made.data);
    return made;
  };
  return { fetch, release, pages, asked };
}

function app(builtIn = "0.4.0", shell = "0.4.0") {
  const dir = path.join(tmp("updates"), "updates");
  const web = shelf();
  const seen: string[] = [];
  const make = () => createUpdater({ dir, shell, builtIn: { dir: fakeServer(builtIn), version: builtIn }, feed: FEED, fetch: web.fetch, onChange: (s: { phase: string }) => seen.push(s.phase) });
  return { dir, web, seen, make, updater: make() };
}

test("a pack carries a folder, and gives back the same files", () => {
  const dir = fakeServer("0.4.1", { "helpers/computer/main.mjs": "x".repeat(5000), "public/icon.png": "\u0000\u0001\u0002" });
  if (process.platform !== "win32") fs.chmodSync(path.join(dir, "helpers/computer/main.mjs"), 0o755);
  const made = packs.pack(dir, { version: "0.4.1", shell: "0.4.0" });
  assert.equal(made.sha256, packs.sha256(made.data));
  assert.equal(made.files, 7);
  assert.ok(made.size < 4500, "it's compressed");
  assert.deepEqual(packs.pack(dir, { version: "0.4.1", shell: "0.4.0" }).sha256, made.sha256, "the same folder makes the same pack, so two builds can be compared");

  const out = path.join(tmp("out"), "0.4.1");
  assert.deepEqual(packs.unpack(made.data, out), { version: "0.4.1", shell: "0.4.0", files: 7 });
  assert.deepEqual(packs.listFiles(out), packs.listFiles(dir));
  for (const name of packs.listFiles(dir)) assert.deepEqual(fs.readFileSync(path.join(out, name)), fs.readFileSync(path.join(dir, name)), name);
  if (process.platform !== "win32") assert.equal(fs.statSync(path.join(out, "helpers/computer/main.mjs")).mode & 0o777, 0o755);
  assert.throws(() => packs.unpack(made.data, out), /isn't empty/);
});

test("a pack can't write outside its own folder", () => {
  const cases: [string, string][][] = [
    [["server.js", "x"], ["../evil.js", "x"]],
    [["server.js", "x"], ["a/../../evil.js", "x"]],
    [["server.js", "x"], ["/etc/evil", "x"]],
    [["server.js", "x"], ["C:\\evil.js", "x"]],
    [["server.js", "x"], ["a\\..\\..\\evil.js", "x"]],
    [["server.js", "x"], ["a//b.js", "x"]],
    [["server.js", "x"], ["./b.js", "x"]],
    [["server.js", "x"], ["name.", "x"]],
    [["server.js", "x"], ["a\u0000b", "x"]],
    [["server.js", "x"], ["SERVER.JS", "y"]],
    [["other.js", "x"]],
  ];
  for (const files of cases) {
    const out = path.join(tmp("out"), "v");
    assert.throws(() => packs.unpack(rawPack(files), out), /doesn't belong|damaged/, JSON.stringify(files));
    assert.ok(!fs.existsSync(out) || fs.readdirSync(out).length === 0, "and nothing was written");
  }
  assert.equal(packs.open(rawPack([["server.js", "x"], ["a/b/c.js", "y"]])).files.length, 2);
});

test("something that isn't a pack is never unpacked", () => {
  const good = packs.pack(fakeServer("0.4.1"), { version: "0.4.1", shell: "0.4.0" }).data;
  const broken = Buffer.from(good);
  broken[broken.length - 20] = broken[broken.length - 20]! ^ 0xff;
  for (const data of [Buffer.from("hello"), Buffer.alloc(0), good.subarray(0, good.length - 30), broken, Buffer.concat([Buffer.from("BUBBLESPACK1\n"), Buffer.alloc(64)]), zlib.gzipSync(good)]) {
    assert.throws(() => packs.open(data), /isn't a Bubbles update|damaged/);
  }
  // Says it holds more than it does.
  const short = rawPack([["server.js", "x"]]);
  const lying = Buffer.concat([Buffer.from("BUBBLESPACK1\n"), zlib.gzipSync(Buffer.concat([zlib.gunzipSync(short.subarray(13)), Buffer.from("extra")]))]);
  assert.throws(() => packs.open(lying), /damaged/);
  assert.throws(() => packs.pack(tmp("empty"), { version: "1.0.0", shell: "1.0.0" }), /no server\.js/);
});

test("versions are compared as numbers", () => {
  assert.ok(newer("0.4.1", "0.4.0") && newer("0.10.0", "0.9.9") && newer("1.0.0", "0.99.99"));
  assert.ok(!newer("0.4.0", "0.4.0") && !newer("0.4.0", "0.4.1"));
  for (const odd of ["", "1.0", "v1.0.0", "1.0.0-beta", "1.0.0.0", "latest", undefined, 7]) assert.ok(!newer(odd as string, "0.0.1"), String(odd));
});

test("the list of updates is read with suspicion", () => {
  const ok = { version: "0.4.1", shell: "0.4.0", server: { file: "bubbles-server.pack", size: 13_000_000, sha256: "a".repeat(64) } };
  assert.equal(readFeed(ok, FEED).server.url, "https://github.com/bIipn/Bubbles-0/releases/latest/download/bubbles-server.pack");
  assert.equal(readFeed({ ...ok, base: "https://github.com/bIipn/Bubbles-0/releases/download/v0.4.1" }, FEED).server.url, "https://github.com/bIipn/Bubbles-0/releases/download/v0.4.1/bubbles-server.pack");
  assert.equal(readFeed({ ...ok, page: "https://evil.example/" }, FEED).page, "https://github.com/bIipn/Bubbles-0/releases/latest", "a page elsewhere is never opened");
  assert.equal(readFeed({ ...ok, notes: "x".repeat(9000) }, FEED).notes!.length, 2000);
  const bad: [string, unknown][] = [
    ["not a list", "text"],
    ["version", { ...ok, version: "newest" }],
    ["app version", { ...ok, shell: undefined }],
    ["file", { ...ok, server: { ...ok.server, file: "../../x.pack" } }],
    ["file", { ...ok, server: { ...ok.server, file: "https://evil.example/x.pack" } }],
    ["size", { ...ok, server: { ...ok.server, size: 9e9 } }],
    ["fingerprint", { ...ok, server: { ...ok.server, sha256: "abc" } }],
    ["address", { ...ok, base: "https://evil.example/" }],
    ["address", { ...ok, base: "http://github.com/bIipn/Bubbles-0/" }],
  ];
  for (const [what, feed] of bad) assert.throws(() => readFeed(feed, FEED), new RegExp(`\\(${what}\\)`), what);
  // The tests' own feed comes from this computer, which is the one place plain http is taken from.
  assert.match(readFeed(ok, "http://127.0.0.1:5000/latest.json").server.url, /^http:\/\/127\.0\.0\.1:5000\/bubbles-server\.pack$/);
  assert.throws(() => readFeed({ ...ok, base: "http://192.168.1.5/" }, "http://192.168.1.5/latest.json"), /address/);
});

test("an update is found, fetched, checked and used at the next start", async () => {
  const a = app();
  assert.deepEqual(a.updater.choose().source, "built-in");
  assert.equal(a.updater.state().phase, "idle");
  await a.updater.check();
  assert.equal(a.updater.state().phase, "idle", "with nothing released, there's nothing to say");
  assert.equal(a.updater.state().problem, undefined, "and looking by itself never complains");

  a.web.release("0.4.1", "0.4.0");
  await a.updater.check();
  let s = a.updater.state();
  assert.deepEqual([s.phase, s.latest?.version, s.latest?.notes, s.version, s.source], ["available", "0.4.1", "What's new", "0.4.0", "built-in"]);
  assert.ok(s.checkedAt);

  await a.updater.download();
  s = a.updater.state();
  assert.equal(s.phase, "ready");
  assert.ok(a.seen.includes("downloading"));
  assert.deepEqual(fs.readdirSync(a.dir).sort(), ["0.4.1", "state.json"], "nothing half-done is left lying about");
  assert.equal(fs.readFileSync(path.join(a.dir, "0.4.1", "server.js"), "utf8"), "// 0.4.1");

  const choice = a.updater.choose();
  assert.deepEqual([choice.version, choice.source, choice.dir], ["0.4.1", "update", path.join(a.dir, "0.4.1")]);
  a.updater.started(choice);
  a.updater.confirm("0.4.1");
  s = a.updater.state();
  assert.deepEqual([s.phase, s.version, s.source, s.latest], ["idle", "0.4.1", "update", undefined]);

  // Opened again another day, it still knows.
  const again = a.make();
  assert.equal(again.choose().version, "0.4.1");

  // The next one replaces it.
  a.web.release("0.4.2", "0.4.0");
  await a.updater.check();
  await a.updater.download();
  a.updater.started(a.updater.choose());
  a.updater.confirm("0.4.2");
  assert.deepEqual(fs.readdirSync(a.dir).sort(), ["0.4.2", "state.json"], "and the one before is cleared away");
});

test("a download that isn't what the release describes is never used", async () => {
  const lies: [string, Parameters<ReturnType<typeof shelf>["release"]>[2], RegExp][] = [
    ["another file", { change: (f) => ((f.server as { sha256: string }).sha256 = "b".repeat(64)) }, /isn't the file the release describes/],
    ["a bigger file", { change: (f) => ((f.server as { size: number }).size -= 1) }, /bigger than the release says/],
    ["a smaller file", { change: (f) => ((f.server as { size: number }).size += 1) }, /isn't the file the release describes/],
    ["another version inside", { data: packs.pack(fakeServer("0.5.0"), { version: "0.5.0", shell: "0.4.0" }).data }, /another version/],
    ["not a pack at all", { data: Buffer.from("<html>Sign in to GitHub</html>".repeat(100)) }, /isn't a Bubbles update/],
    ["a pack that reaches outside", { data: rawPack([["server.js", crypto.randomBytes(2000).toString("base64")], ["../../evil.js", "x"]], { version: "0.4.1", shell: "0.4.0" }) }, /doesn't belong/],
  ];
  for (const [what, o, says] of lies) {
    const a = app();
    a.web.release("0.4.1", "0.4.0", o);
    await a.updater.check();
    assert.equal(a.updater.state().phase, "available", what);
    await a.updater.download();
    const s = a.updater.state();
    assert.match(s.problem ?? "", says, what);
    assert.equal(s.phase, "available", "it can be tried again");
    assert.equal(a.updater.choose().source, "built-in", what);
    assert.deepEqual(fs.readdirSync(a.dir), ["state.json"], `${what}: nothing of it is kept`);
    assert.ok(!fs.existsSync(path.join(path.dirname(a.dir), "evil.js")) && !fs.existsSync(path.join(path.dirname(path.dirname(a.dir)), "evil.js")));
  }
});

test("an update that needs a newer app isn't fetched, it says so", async () => {
  const a = app("0.4.0", "0.4.0");
  a.web.release("0.5.0", "0.5.0");
  await a.updater.check();
  assert.equal(a.updater.state().phase, "reinstall");
  await a.updater.download();
  assert.ok(!a.web.asked.some((u) => u.endsWith(".pack")), "nothing was fetched");
  assert.equal(a.updater.choose().source, "built-in");

  // One that was fetched by an older look, and then the app itself got older (a reinstall of an old download).
  const b = app("0.4.0", "0.4.0");
  b.web.release("0.4.1", "0.4.0");
  await b.updater.check();
  await b.updater.download();
  const older = createUpdater({ dir: b.dir, shell: "0.3.9", builtIn: { dir: fakeServer("0.3.9"), version: "0.3.9" }, feed: FEED, fetch: b.web.fetch });
  assert.equal(older.choose().source, "built-in", "an app too old for it starts what it came with");
});

test("after a new install, what the app came with wins over older updates", async () => {
  const a = app("0.4.0");
  a.web.release("0.4.1", "0.4.0");
  await a.updater.check();
  await a.updater.download();
  const fresh = createUpdater({ dir: a.dir, shell: "0.5.0", builtIn: { dir: fakeServer("0.5.0"), version: "0.5.0" }, feed: FEED, fetch: a.web.fetch });
  const choice = fresh.choose();
  assert.deepEqual([choice.version, choice.source], ["0.5.0", "built-in"]);
  fresh.started(choice);
  fresh.confirm("0.5.0");
  assert.deepEqual(fs.readdirSync(a.dir), ["state.json"]);
  assert.equal(fresh.state().phase, "idle");
});

test("an update that doesn't start is taken back, and not fetched again", async () => {
  const a = app();
  a.web.release("0.4.1", "0.4.0");
  await a.updater.check();
  await a.updater.download();
  assert.equal(a.updater.choose().version, "0.4.1");

  a.updater.markBad("0.4.1", "It closed while starting.");
  const choice = a.updater.choose();
  assert.deepEqual([choice.version, choice.source], ["0.4.0", "built-in"]);
  a.updater.started(choice);
  let s = a.updater.state();
  assert.deepEqual(s.wentBack, { version: "0.4.1", why: "It closed while starting." });
  assert.equal(s.phase, "idle", "it isn't offered again");
  assert.ok(!fs.existsSync(path.join(a.dir, "0.4.1")));
  await a.updater.check();
  assert.equal(a.updater.state().phase, "idle");
  assert.equal(a.make().state().wentBack?.version, "0.4.1", "and it's still known after closing the app");

  // The next release is tried as usual.
  a.web.release("0.4.2", "0.4.0");
  await a.updater.check();
  assert.equal(a.updater.state().phase, "available");

  // Or the person asks for another go at the same one.
  const b = app();
  b.web.release("0.4.1", "0.4.0");
  await b.updater.check();
  await b.updater.download();
  b.updater.markBad("0.4.1", "x");
  b.updater.started(b.updater.choose());
  await b.updater.retry();
  s = b.updater.state();
  assert.deepEqual([s.phase, s.wentBack], ["available", undefined]);
});

test("an update set aside while its folder couldn't be removed is never started, and goes later", async () => {
  const a = app();
  a.web.release("0.4.1", "0.4.0");
  await a.updater.check();
  await a.updater.download();
  a.updater.markBad("0.4.1", "It started, but its screen never came up.");
  // As on Windows, where a folder stays while a program still runs from it: here it is, back again.
  const left = path.join(a.dir, "0.4.1");
  fs.mkdirSync(left, { recursive: true });
  fs.writeFileSync(path.join(left, "server.js"), "// still here");
  fs.writeFileSync(path.join(left, "bubbles-update.json"), JSON.stringify({ version: "0.4.1", shell: "0.4.0" }));
  const choice = a.updater.choose();
  assert.equal(choice.source, "built-in", "set aside is set aside, whether or not its folder is gone");
  a.updater.started(choice);
  a.updater.confirm("0.4.0");
  assert.ok(!fs.existsSync(left), "and it's cleared away once something else is running");
});

test("what isn't finished, or isn't an update, is never started", () => {
  const a = app();
  const half = path.join(a.dir, "0.4.1");
  fs.mkdirSync(half, { recursive: true });
  fs.writeFileSync(path.join(half, "server.js"), "// no marker: the download stopped halfway");
  assert.equal(a.updater.choose().source, "built-in");
  fs.writeFileSync(path.join(half, "bubbles-update.json"), JSON.stringify({ version: "0.4.2", shell: "0.4.0" }));
  assert.equal(a.updater.choose().source, "built-in", "a folder that says it's another version than its name");
  fs.mkdirSync(path.join(a.dir, "0.4.3.part-abc"), { recursive: true });
  fs.mkdirSync(path.join(a.dir, "notes"), { recursive: true });
  a.updater.started(a.updater.choose());
  a.updater.confirm("0.4.0");
  assert.deepEqual(fs.readdirSync(a.dir).sort(), ["0.4.1", "notes", "state.json"], "leftovers go, and what isn't ours is left alone");
});

test("without a connection it stays quiet, unless it was asked", async () => {
  const a = app();
  a.web.pages.set(FEED, () => {
    throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ENOTFOUND" } });
  });
  await a.updater.check();
  assert.deepEqual([a.updater.state().phase, a.updater.state().problem], ["idle", undefined]);
  await a.updater.check(true);
  assert.match(a.updater.state().problem ?? "", /doesn't seem to be online/);

  a.web.pages.set(FEED, Buffer.from("<html>not json</html>"));
  await a.updater.check(true);
  assert.match(a.updater.state().problem ?? "", /Couldn't look for updates/);
  assert.equal(a.updater.choose().source, "built-in");
});

test("looking by itself can be turned off, and stays off", () => {
  const a = app();
  assert.equal(a.updater.state().auto, true);
  a.updater.setAuto(false);
  assert.equal(a.make().state().auto, false);
});

test("a remembered release is checked again before it's trusted", async () => {
  const a = app();
  a.web.release("0.4.1", "0.4.0");
  await a.updater.check();
  const file = path.join(a.dir, "state.json");
  const kept = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(a.make().state().latest?.version, "0.4.1");
  kept.latest.server.url = "https://evil.example/bubbles-server.pack";
  fs.writeFileSync(file, JSON.stringify(kept));
  assert.equal(a.make().state().latest, undefined, "an address somewhere else is dropped");
});
