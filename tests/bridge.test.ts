// The bridge's rules that need no running app: who a question goes to, what an
// app is called, the pictures a model makes, and the file Claude's desktop app
// installs. Run with: npm test
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import zlib from "node:zlib";
import type { ProviderId, Thread } from "../src/shared/types.ts";

const home = fs.mkdtempSync(path.join(os.tmpdir(), "bubbles-bridge-unit-"));
process.env.BUBBLES_HOME = home;

const { appName, lineUp, modelNamed, sameModel, wholeOrder, USUAL_ORDER } = await import("../src/shared/bridge.ts");
const pictures = await import("../src/server/pictures.ts");
const store = await import("../src/server/store.ts");
const { zip } = await import("../src/server/zip.ts");
const { Answer } = await import("../src/server/answers.ts");
const codex = await import("../src/server/providers/codex.ts");
const bridge = await import("../src/server/bridge.ts");
const { png } = await import("./stand-ins.mjs");

const set = (...ids: ProviderId[]) => new Set(ids);
const base = { order: USUAL_ORDER, ready: set("chatgpt", "grok", "gemini", "local"), limited: set(), passOn: true };

test("with nobody named, the question goes down the person's order, to whoever is ready", () => {
  assert.deepEqual(lineUp(base), ["chatgpt", "grok", "gemini", "local"]);
  assert.deepEqual(lineUp({ ...base, order: ["local", "gemini", "grok", "chatgpt", "claude", "copilot"] }), ["local", "gemini", "grok", "chatgpt"]);
  assert.deepEqual(lineUp({ ...base, ready: set() }), []);
});

test("one that was at its limit is skipped, unless everyone is", () => {
  assert.deepEqual(lineUp({ ...base, limited: set("chatgpt", "gemini") }), ["grok", "local"]);
  // All of them: try them anyway, in order. A limit may have lifted since.
  assert.deepEqual(lineUp({ ...base, limited: set("chatgpt", "grok", "gemini", "local") }), ["chatgpt", "grok", "gemini", "local"]);
});

test("a model asked for by name goes first, whatever its limit said, and the rest stand behind it", () => {
  assert.deepEqual(lineUp({ ...base, wanted: "gemini" }), ["gemini", "chatgpt", "grok", "local"]);
  assert.deepEqual(lineUp({ ...base, wanted: "gemini", limited: set("gemini", "grok") }), ["gemini", "chatgpt", "local"]);
  // One that isn't set up is nobody's to ask, and the question doesn't quietly go elsewhere.
  assert.deepEqual(lineUp({ ...base, wanted: "copilot" }), []);
});

test("with passing on turned off, there is nobody behind the first", () => {
  assert.deepEqual(lineUp({ ...base, passOn: false }), ["chatgpt"]);
  assert.deepEqual(lineUp({ ...base, wanted: "grok", passOn: false }), ["grok"]);
});

test("an app is never handed its own question, and nobody stands in the line twice", () => {
  assert.deepEqual(lineUp({ ...base, host: "chatgpt" }), ["grok", "gemini", "local"]);
  // Named, it is still asked: "have Claude check this" from Claude's own command-line tool is a fair thing to want.
  assert.deepEqual(lineUp({ ...base, host: "chatgpt", wanted: "chatgpt" }), ["chatgpt", "grok", "gemini", "local"]);
  for (const wanted of [undefined, "grok"] as const) {
    const line = lineUp({ ...base, wanted, order: ["grok", "grok", "gemini", "grok"] as ProviderId[] });
    assert.equal(new Set(line).size, line.length, line.join());
  }
});

test("the order always holds every model once, whatever was saved", () => {
  assert.deepEqual(wholeOrder(undefined), [...USUAL_ORDER]);
  assert.deepEqual(wholeOrder(["local", "gemini"]), ["local", "gemini", "chatgpt", "grok", "copilot", "claude"]);
  assert.deepEqual(wholeOrder(["local", "nobody", "local", 7]), ["local", "chatgpt", "grok", "gemini", "copilot", "claude"]);
});

test("an app goes by a plain name, whatever it calls itself", () => {
  assert.equal(appName("claude-ai"), "Claude");
  assert.equal(appName("Claude Code"), "Claude Code");
  assert.equal(appName("claude-code"), "Claude Code");
  assert.equal(appName("codex-mcp-client"), "Codex");
  assert.equal(appName("ChatGPT"), "ChatGPT");
  assert.equal(appName("gemini-cli-mcp-client"), "Gemini");
  assert.equal(appName("cursor-vscode"), "Cursor");
  assert.equal(appName("Visual Studio Code"), "VS Code");
  assert.equal(appName("Zed"), "Zed");
  assert.equal(appName(""), "another app");
  assert.equal(appName(null), "another app");
  // An app says its own name, so nothing in it may be more than letters.
  assert.equal(appName('<img src=x onerror="alert(1)">\n# Heading'), "img srcx onerroralert1 Heading");
  assert.equal(appName("a".repeat(200)).length, 40);
  assert.equal(sameModel("Claude"), "claude");
  assert.equal(sameModel("Claude Code"), "claude");
  assert.equal(sameModel("Codex"), "chatgpt");
  assert.equal(sameModel("Cursor"), undefined);
  assert.equal(sameModel("Zed"), undefined);
});

test("a model can be named the way people say it", () => {
  for (const [said, id] of [["ChatGPT", "chatgpt"], ["gpt-5", "chatgpt"], ["OpenAI", "chatgpt"], ["Grok", "grok"], ["google", "gemini"], ["GitHub Copilot", "copilot"], ["ollama", "local"], ["claude", "claude"]] as const) {
    assert.equal(modelNamed(said), id, said);
  }
  for (const anyone of [undefined, null, "", "auto", "Anyone"]) assert.equal(modelNamed(anyone), undefined);
  assert.equal(modelNamed("llama"), null);
});

test("a long answer is cut between paragraphs, and the parts together are the answer", () => {
  assert.deepEqual(bridge.partsOf("short", 100), ["short"]);
  assert.deepEqual(bridge.partsOf("", 100), [""]);
  const paragraphs = Array.from({ length: 12 }, (_, i) => `Paragraph ${i} ${"word ".repeat(12)}`.trim()).join("\n\n");
  const parts = bridge.partsOf(paragraphs, 200);
  assert.ok(parts.length > 3);
  assert.equal(parts.join(""), paragraphs);
  for (const p of parts) assert.ok(p.length <= 200, String(p.length));
  // Every part but the last ends where a paragraph does.
  for (const p of parts.slice(0, -1)) assert.ok(p.endsWith("\n\n"), JSON.stringify(p.slice(-12)));
  // With nowhere to cut, it is cut anyway, and nothing is lost.
  const wall = "x".repeat(950);
  assert.deepEqual(bridge.partsOf(wall, 300).map((p) => p.length), [300, 300, 300, 50]);
  assert.equal(bridge.partsOf(wall, 300).join(""), wall);
});

// ── The tools and the extension ─────────────────────────────────────────────

test("the tools are the same list for the app and for the small program", () => {
  const tools = bridge.bridgeTools();
  assert.deepEqual(tools.map((t) => t.name), ["ask", "answer", "models"]);
  for (const t of tools) {
    assert.ok(t.description && t.description.length > 40, t.name);
    assert.equal(t.inputSchema.type, "object");
    assert.ok(t.annotations?.title, t.name);
  }
  assert.deepEqual((tools[0]!.inputSchema.properties as Record<string, { enum?: string[] }>).model!.enum, ["auto", "chatgpt", "grok", "gemini", "copilot", "local", "claude"]);
  // The program reads the same file, from beside itself.
  assert.match(fs.readFileSync("helpers/bridge/main.mjs", "utf8"), /path\.join\(HERE, "tools\.json"\)/);
});

/** Reads a zip back: its files by name, checked against the sums written in it. */
function unzip(b: Buffer): Record<string, Buffer> {
  const end = b.length - 22;
  assert.equal(b.readUInt32LE(end), 0x06054b50);
  const files: Record<string, Buffer> = {};
  let at = b.readUInt32LE(end + 16);
  for (let i = 0; i < b.readUInt16LE(end + 10); i++) {
    assert.equal(b.readUInt32LE(at), 0x02014b50);
    const [method, sum, packed, size, nameLength, from] = [b.readUInt16LE(at + 10), b.readUInt32LE(at + 16), b.readUInt32LE(at + 20), b.readUInt32LE(at + 24), b.readUInt16LE(at + 28), b.readUInt32LE(at + 42)];
    const name = b.toString("utf8", at + 46, at + 46 + nameLength);
    const start = from + 30 + b.readUInt16LE(from + 26) + b.readUInt16LE(from + 28);
    const body = b.subarray(start, start + packed);
    const data = method === 8 ? zlib.inflateRawSync(body) : Buffer.from(body);
    assert.equal(data.length, size, name);
    assert.equal(zlib.crc32(data), sum, name);
    files[name] = data;
    at += 46 + nameLength;
  }
  return files;
}

test("a zip written here opens again, with every file as it was", () => {
  const noise = Buffer.from(Array.from({ length: 5000 }, (_, i) => (i * 7919) % 251));
  const made = zip([
    { name: "manifest.json", data: Buffer.from('{"a":1}') },
    { name: "server/ünïcode.txt", data: Buffer.from("x".repeat(4000)) },
    { name: "noise.bin", data: noise },
    { name: "empty", data: Buffer.alloc(0) },
  ]);
  const back = unzip(made);
  assert.deepEqual(Object.keys(back), ["manifest.json", "server/ünïcode.txt", "noise.bin", "empty"]);
  assert.equal(back["manifest.json"]!.toString(), '{"a":1}');
  assert.equal(back["server/ünïcode.txt"]!.length, 4000);
  assert.ok(back["noise.bin"]!.equals(noise));
  assert.ok(made.length < 4000 + 5000 + 600, "Text that repeats wasn't packed");
  // The same files give the same zip, so a download can be compared with another.
  assert.ok(made.equals(zip([{ name: "manifest.json", data: Buffer.from('{"a":1}') }, { name: "server/ünïcode.txt", data: Buffer.from("x".repeat(4000)) }, { name: "noise.bin", data: noise }, { name: "empty", data: Buffer.alloc(0) }])));
});

test("the extension for Claude's desktop app holds the program, its tools and a page that says what it is", () => {
  const files = unzip(bridge.bridgeExtension());
  assert.deepEqual(Object.keys(files).sort(), ["icon.png", "manifest.json", "server/main.mjs", "server/tools.json"]);
  assert.ok(files["server/main.mjs"]!.equals(fs.readFileSync("helpers/bridge/main.mjs")));
  assert.ok(files["server/tools.json"]!.equals(fs.readFileSync("helpers/bridge/tools.json")));
  assert.equal(pictures.kindOf(files["icon.png"]!)?.type, "image/png");

  const m = JSON.parse(files["manifest.json"]!.toString());
  // What Claude's desktop app won't install without.
  for (const needed of ["manifest_version", "name", "version", "description", "author", "server"]) assert.ok(m[needed], needed);
  assert.match(m.version, /^\d+\.\d+\.\d+$/);
  assert.equal(m.name, "bubbles");
  assert.equal(m.author.name, "Bubbles");
  // This test keeps the app's things in a folder of its own, so the program is told where. In the usual folder it is told nothing.
  assert.deepEqual(m.server, { type: "node", entry_point: "server/main.mjs", mcp_config: { command: "node", args: ["${__dirname}/server/main.mjs"], env: { BUBBLES_HOME: home } } });
  assert.equal(JSON.parse(fs.readFileSync("helpers/bridge/manifest.json", "utf8")).server.mcp_config.env, undefined);
  assert.ok(files[m.server.entry_point], "The manifest starts a file that isn't in the zip");
  assert.ok(files[m.icon], "The manifest names an icon that isn't in the zip");
  assert.deepEqual(m.tools.map((t: { name: string }) => t.name), ["ask", "answer", "models"]);
  assert.deepEqual(m.compatibility.platforms, ["darwin", "win32", "linux"]);
  // Nothing in it is a key or a sign-in.
  const all = Object.values(files).map((f) => f.toString("latin1")).join("\n");
  assert.doesNotMatch(all, /[0-9a-f]{64}/);
  // The key is made the first time anything asks about the bridge, and looking it over puts the program in its place.
  assert.deepEqual(bridge.bridgeHealth(), { on: true, inPlace: true, apps: 0 });
  for (const name of ["main.mjs", "tools.json"]) assert.ok(fs.readFileSync(path.join(home, ".app", "bridge", name)).equals(fs.readFileSync(path.join("helpers/bridge", name))), name);
  const key = JSON.parse(fs.readFileSync(path.join(home, ".app", "bridge.json"), "utf8")).key;
  assert.match(key, /^[0-9a-f]{64}$/);
  assert.ok(!all.includes(key));
});

// ── Pictures ────────────────────────────────────────────────────────────────

/** A PNG of one of the less common kinds, two dots wide: grey, grey that can be seen through, colour that can, or from a palette. */
function smallPng(colour: number, dots: number[][], extra: [string, number[]][] = []): Buffer {
  const part = (name: string, body: Buffer) => {
    const out = Buffer.alloc(12 + body.length);
    out.writeUInt32BE(body.length, 0);
    out.write(name, 4, "latin1");
    body.copy(out, 8);
    out.writeUInt32BE(zlib.crc32(out.subarray(4, 8 + body.length)), 8 + body.length);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(dots[0]!.length / ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[colour]!, 0);
  head.writeUInt32BE(dots.length, 4);
  head.set([8, colour, 0, 0, 0], 8);
  // Each line is written the hard way round: as the difference from the line above.
  const lines = Buffer.concat(dots.map((line, y) => Buffer.from([y === 0 ? 0 : 2, ...line.map((v, x) => (v - (y === 0 ? 0 : dots[y - 1]![x]!)) & 255)])));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), part("IHDR", head), ...extra.map(([n, b]) => part(n, Buffer.from(b))), part("IDAT", zlib.deflateSync(lines)), part("IEND", Buffer.alloc(0))]);
}

test("a picture is known by what is in it, not by its name", () => {
  assert.equal(pictures.kindOf(png())?.ending, "png");
  assert.equal(pictures.kindOf(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]))?.ending, "jpg");
  assert.equal(pictures.kindOf(Buffer.from("RIFF\0\0\0\0WEBPVP8 "))?.ending, "webp");
  assert.equal(pictures.kindOf(Buffer.from("GIF89a\0\0"))?.ending, "gif");
  assert.equal(pictures.kindOf(Buffer.from("<svg onload=alert(1)>")), undefined);
  assert.equal(pictures.kindOf(Buffer.from("#!/bin/sh\nrm -rf ~")), undefined);
  assert.equal(pictures.kindOf(Buffer.alloc(0)), undefined);
});

test("the common kinds of PNG are read dot for dot", () => {
  const rgb = pictures.readPng(png())!;
  assert.deepEqual([rgb.width, rgb.height], [96, 96]);
  assert.deepEqual([...rgb.data.subarray(0, 4)], [220, 60, 90, 255]);
  assert.deepEqual([...rgb.data.subarray((95 * 96 + 95) * 4, (95 * 96 + 95) * 4 + 4)], [30, 160, 90, 255]);

  const dotsOf = (b: Buffer) => [...pictures.readPng(b)!.data];
  assert.deepEqual(dotsOf(smallPng(0, [[10, 200], [90, 40]])), [10, 10, 10, 255, 200, 200, 200, 255, 90, 90, 90, 255, 40, 40, 40, 255]);
  assert.deepEqual(dotsOf(smallPng(4, [[10, 255, 200, 0]])), [10, 10, 10, 255, 200, 200, 200, 0]);
  assert.deepEqual(dotsOf(smallPng(6, [[1, 2, 3, 4, 5, 6, 7, 8]])), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(dotsOf(smallPng(3, [[1, 0]], [["PLTE", [255, 0, 0, 0, 0, 255]], ["tRNS", [128]]])), [0, 0, 255, 255, 255, 0, 0, 128]);

  // Ones it doesn't know give nothing, and so does a file that only looks like one.
  const sixteen = png();
  sixteen[24] = 16;
  assert.equal(pictures.readPng(sixteen), undefined);
  assert.equal(pictures.readPng(Buffer.concat([png().subarray(0, 60), Buffer.alloc(40)])), undefined);
  assert.equal(pictures.readPng(Buffer.from("not a picture")), undefined);
});

const thread = (title = "A red kite"): Thread => store.createThread(store.listProjects()[0]!.id, { how: "one", choices: [{ provider: "chatgpt", model: "" }], mode: "read" }) && Object.assign(store.getThread(store.listThreads()[0]!.id), { title });

test("a picture is kept beside the project's chats, under a name a person can read", () => {
  const t = thread();
  const first = pictures.keepPicture(t, { data: png() }, "A red kite over the sea: 4k/photo?");
  const second = pictures.keepPicture(t, { data: png() }, "A red kite over the sea: 4k/photo?");
  assert.match(first.file, /^\d{4}-\d\d-\d\d A red kite over the sea 4k photo 1\.png$/);
  assert.match(second.file, / 2\.png$/);
  assert.notEqual(first.id, second.id);
  const dir = path.join(home, "projects", t.projectId, "pictures");
  assert.deepEqual(fs.readdirSync(dir).sort(), [first.file, second.file].sort());
  assert.ok(fs.readFileSync(path.join(dir, first.file)).equals(png()));
  // With nothing said about it, it goes by the chat's name.
  assert.match(pictures.keepPicture(t, { data: png() }).file, / A red kite 1\.png$/);

  // What isn't a picture isn't kept, whatever it is called.
  const script = path.join(home, "kite.png");
  fs.writeFileSync(script, "#!/bin/sh\necho hello");
  assert.throws(() => pictures.keepPicture(t, { file: script }), /isn't a picture/);
  assert.throws(() => pictures.keepPicture(t, { data: Buffer.from("<svg></svg>") }), /isn't a picture/);
  assert.throws(() => pictures.keepPicture(t, {}), /isn't a picture/);
});

test("only a picture's own name finds it", () => {
  const t = thread();
  const { file } = pictures.keepPicture(t, { data: png() }, "Kite");
  assert.equal(pictures.pictureFile(t.projectId, file), path.join(home, "projects", t.projectId, "pictures", file));
  for (const trick of ["../project.json", "..", "a/b.png", "a\\b.png", ".hidden.png", "", "nothing-here.png", `${file}\0.txt`]) {
    assert.throws(() => pictures.pictureFile(t.projectId, trick), /no picture by that name|isn't here any more/, trick);
  }
});

test("a small picture goes to another app as it is, and a big one as a smaller copy", () => {
  const small = path.join(home, "small.png");
  fs.writeFileSync(small, png());
  const same = pictures.forSending(small)!;
  assert.equal(same.mimeType, "image/png");
  assert.ok(Buffer.from(same.data, "base64").equals(png()));

  const big = path.join(home, "big.png");
  fs.writeFileSync(big, png(true));
  assert.ok(fs.statSync(big).size > 2_000_000);
  const less = pictures.forSending(big)!;
  assert.equal(less.mimeType, "image/jpeg");
  const sent = Buffer.from(less.data, "base64");
  assert.ok(sent.length <= 600_000, String(sent.length));
  assert.deepEqual([sent[0], sent[1]], [0xff, 0xd8]);
  // The file itself is left as the model made it.
  assert.ok(fs.readFileSync(big).equals(png(true)));

  const text = path.join(home, "notes.txt");
  fs.writeFileSync(text, "hello");
  assert.equal(pictures.forSending(text), undefined);
  assert.equal(pictures.forSending(path.join(home, "gone.png")), undefined);
});

// ── ChatGPT's pictures, as Codex reports them ───────────────────────────────

test("a picture ChatGPT made is copied out of Codex's folder into the project, and shown in the answer", () => {
  const t = thread("Logo ideas");
  const message = { id: "m1", role: "assistant" as const, createdAt: new Date().toISOString(), parts: [], provider: "chatgpt" as const };
  const out = new Answer(t, message);
  const made = path.join(home, "codex-home", "generated_images", "abc");
  fs.mkdirSync(made, { recursive: true });
  fs.writeFileSync(path.join(made, "ig_1.png"), png());

  codex.picture({ job: { out, thread: t } }, { type: "imageGeneration", id: "ig_1", status: "in_progress" }, false);
  assert.deepEqual(message.parts.map((p: { type: string }) => p.type), ["tool"]);
  codex.picture({ job: { out, thread: t } }, { type: "imageGeneration", id: "ig_1", status: "completed", savedPath: path.join(made, "ig_1.png"), revisedPrompt: "A round blue logo", fileId: "file_1" }, true);
  const parts = message.parts as { type: string; title?: string; status?: string; file?: string; about?: string }[];
  assert.deepEqual(parts.map((p) => [p.type, p.title ?? p.about, p.status]), [["tool", "Made a picture", "done"], ["picture", "A round blue logo", undefined]]);
  assert.match(parts[1]!.file!, / A round blue logo 1\.png$/);
  assert.ok(fs.existsSync(path.join(home, "projects", t.projectId, "pictures", parts[1]!.file!)));
  // Codex's own copy is left where it was.
  assert.ok(fs.existsSync(path.join(made, "ig_1.png")));
  // Told twice, it is still one picture.
  codex.picture({ job: { out, thread: t } }, { type: "imageGeneration", id: "ig_1", status: "completed", savedPath: path.join(made, "ig_1.png"), revisedPrompt: "A round blue logo" }, true);
  assert.equal(parts.filter((p) => p.type === "tool").length, 1);

  // Handed over as it is, without a file.
  codex.picture({ job: { out, thread: t } }, { type: "imageGeneration", id: "ig_2", status: "completed", result: png().toString("base64") }, true);
  assert.equal(parts.filter((p) => p.type === "picture").length >= 2, true);
});

test("when ChatGPT can't make a picture, the answer says why", () => {
  const t = thread("Logo ideas");
  const message = { id: "m2", role: "assistant" as const, createdAt: new Date().toISOString(), parts: [], provider: "chatgpt" as const };
  const out = new Answer(t, message);
  const step = (id: string) => (message.parts as { id?: string; status?: string; output?: string }[]).find((p) => p.id === id)!;

  codex.picture({ job: { out, thread: t } }, { type: "imageGeneration", id: "ig_3", status: "failed", failure: { type: "usageLimitExceeded", limitId: "images", resetsAt: null } }, true);
  assert.equal(step("ig_3").status, "failed");
  assert.match(step("ig_3").output!, /Your ChatGPT plan's pictures are used up for now\./);

  codex.picture({ job: { out, thread: t } }, { type: "imageGeneration", id: "ig_4", status: "completed", fileId: "file_9" }, true);
  assert.match(step("ig_4").output!, /didn't say where it put it/);

  const notOne = path.join(home, "secret.txt");
  fs.writeFileSync(notOne, "a key, not a picture");
  codex.picture({ job: { out, thread: t } }, { type: "imageGeneration", id: "ig_5", status: "completed", savedPath: notOne }, true);
  assert.match(step("ig_5").output!, /isn't a picture this app can show/);
  assert.equal((message.parts as { type: string }[]).filter((p) => p.type === "picture").length, 0);
  // And what was in that file went nowhere.
  assert.doesNotMatch(JSON.stringify(message), /a key, not a picture/);
});
