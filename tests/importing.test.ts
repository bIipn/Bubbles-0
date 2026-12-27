// Bringing in what other assistants know about someone. Run with: npm test
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { crc32, deflateRawSync } from "node:zlib";
import { alike, factsFromFile, factsFromJson, factsFromText, review } from "../src/shared/importing.ts";

const home = fs.mkdtempSync(path.join(os.tmpdir(), "bubbles-import-"));
process.env.BUBBLES_HOME = path.join(home, "app");
const { saveMany, listMemory } = await import("../src/server/memory.ts");
const { listProjects } = await import("../src/server/store.ts");
const { foundHere } = await import("../src/server/importing.ts");
listProjects();

const flat = (facts: { topic: string; text: string }[]) => facts.map((f) => `${f.topic}: ${f.text}`);

/** A small zip file, made by hand so the test needs nothing extra. */
function zip(files: Record<string, string | Buffer>, packed = true): Blob {
  const parts: Buffer[] = [];
  const list: Buffer[] = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text);
    const data = packed ? deflateRawSync(raw) : raw;
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(packed ? 8 : 0, 8);
    head.writeUInt32LE(crc32(raw), 14);
    head.writeUInt32LE(data.length, 18);
    head.writeUInt32LE(raw.length, 22);
    head.writeUInt16LE(name.length, 26);
    const row = Buffer.alloc(46);
    row.writeUInt32LE(0x02014b50, 0);
    head.copy(row, 8, 6, 28);
    row.writeUInt16LE(name.length, 28);
    row.writeUInt32LE(at, 42);
    parts.push(head, Buffer.from(name), data);
    list.push(row, Buffer.from(name));
    at += 30 + name.length + data.length;
  }
  const middle = Buffer.concat(list);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt32LE(middle.length, 12);
  end.writeUInt32LE(at, 16);
  return new Blob([Buffer.concat([...parts, middle, end])]);
}

test("reads an answer the way each assistant tends to write one", () => {
  const list = "Sure! Here's everything I have saved about you:\n\n```\n## Preferences\n- [2025-03-12] - Wants yes or no first\n* [unknown] - Hates long intros\n\n**People**\n1. Has a sister called Mia\n```\n\nLet me know if you'd like more.";
  assert.deepEqual(flat(factsFromText(list)), ["Preferences: Wants yes or no first", "Preferences: Hates long intros", "People: Has a sister called Mia"]);

  const prose = "**Work context**\n\nEv runs the lab at a sand plant. He's also studying computer science.\n\n**Personal context**\n\nEv lives in a small town.";
  assert.deepEqual(flat(factsFromText(prose)), ["Work context: Ev runs the lab at a sand plant.", "Work context: He's also studying computer science.", "Personal context: Ev lives in a small town."]);

  const nested = "- Pets:\n  - Dog named Max\n  - Cat named Biscuit,\n    who is twelve\n- **Name:** Ev";
  assert.deepEqual(flat(factsFromText(nested)), ["About me: Pets: Dog named Max", "About me: Pets: Cat named Biscuit, who is twelve", "About me: Name: Ev"]);

  const notes = "---\nname: spring-launch\ndescription: x\n---\n\n- [stated] Launch is on May 3, see [[mia]]\n- [stated] Launch is on May 3, see [[mia]]\n- Budget is set <!-- Claude, 2026-01-02 -->\n";
  assert.deepEqual(flat(factsFromText(notes, "Spring launch")), ["Spring launch: Launch is on May 3, see mia", "Spring launch: Budget is set"]);

  assert.deepEqual(factsFromText("I don't have any memories saved about you."), []);
  assert.ok(factsFromText(`- ${"A long story about one thing. ".repeat(60)}`).every((f) => f.text.length <= 600));
});

const chatgpt = [
  {
    create_time: 1,
    mapping: {
      a: { message: null },
      b: { message: { create_time: 2, author: { role: "assistant" }, recipient: "bio", content: { content_type: "text", parts: ["Prefers metric units.\nIs learning Spanish."] } } },
      c: { message: { create_time: 3, author: { role: "assistant" }, recipient: "bio", content: { content_type: "text", parts: ["Forget that the user likes jazz."] } } },
      d: { message: { create_time: 4, author: { role: "assistant" }, recipient: "all", content: { content_type: "text", parts: ["Prefers nothing at all."] } } },
      e: { message: { create_time: 1, author: { role: "user" }, content: { content_type: "user_editable_context", user_profile: "User profile:\n```Lab technician.```", user_instructions: "They said:\n```Keep it short.```" } } },
    },
  },
];
const claude = [{ conversations_memory: "**Work context**\n\nEv builds apps.", project_memories: { "0f": "**Purpose**\n\nA barber's website." }, account_uuid: "1", files: [{ path: "/areas/spring-launch.md", content: "- Ships in May", updated_at: "x" }] }];

test("reads ChatGPT's and Claude's own exports", async () => {
  const fromChatGPT = ["About me: Lab technician.", "Preferences: Keep it short.", "From ChatGPT: Prefers metric units.", "From ChatGPT: Is learning Spanish."];
  assert.deepEqual(flat(factsFromJson(chatgpt)), fromChatGPT);
  const fromClaude = ["Work context: Ev builds apps.", "Purpose: A barber's website.", "Spring launch: Ships in May"];
  assert.deepEqual(flat(factsFromJson(claude)), fromClaude);
  assert.deepEqual(flat(factsFromJson({ files: { "/people/mia.md": "- Is his sister" } })), ["Mia: Is his sister"]);
  assert.deepEqual(flat(factsFromJson({ memories: [{ memory: "Likes tea" }, { memory: "Runs on Sundays" }] })), ["About me: Likes tea", "About me: Runs on Sundays"]);

  const big = zip({ "chat.html": "<p>no</p>", "conversations-000.json": JSON.stringify(chatgpt), "file-1.png": Buffer.alloc(3000) });
  assert.deepEqual(flat(await factsFromFile("export.zip", big)), fromChatGPT);
  const inner = Buffer.from(await zip({ "memories.json": JSON.stringify(claude) }).arrayBuffer());
  assert.deepEqual(flat(await factsFromFile("outer.zip", zip({ "data.zip": inner }, false))), fromClaude);
  assert.deepEqual(flat(await factsFromFile("house-notes.md", new Blob(["- Paint is on order\n"]))), ["House notes: Paint is on order"]);
  await assert.rejects(factsFromFile("broken.zip", new Blob(["PK\u0003\u0004 not really"])), /couldn't be opened/);
});

test("marks what's already there, and what must not be kept", () => {
  assert.ok(alike("User prefers short answers", "Prefers short answers."));
  assert.ok(!alike("Has a dog named Max", "Has a cat named Max"));
  const r = review([{ topic: "a", text: "Prefers short answers" }, { topic: "a", text: "The wifi password is hunter22" }, { topic: "a", text: "New" }], ["prefers short answers."]);
  assert.deepEqual(r.map((f) => [f.already ?? false, f.secret ?? ""]), [[true, ""], [false, "a password"], [false, ""]]);
});

test("saves the ticked lines once, in tidy files", () => {
  const facts = [
    { topic: "Work & projects", text: "Builds apps" },
    { topic: "work projects", text: "Ships on Fridays" },
    { topic: "../../escape", text: "Stays inside the folder" },
    { topic: "Keys", text: "API key is sk-abcdefghijklmnop1234" },
  ];
  assert.deepEqual(saveMany(facts, "From ChatGPT", "general"), { saved: 3, left: 1 });
  assert.deepEqual(saveMany(facts, "From ChatGPT", "general"), { saved: 0, left: 4 });
  const files = listMemory("general");
  assert.deepEqual(files.map((f) => f.file), ["escape.md", "work-projects.md"]);
  assert.match(files[1]!.text, /^# Work & projects\n\n- Builds apps <!-- From ChatGPT, \d{4}-\d{2}-\d{2} -->\n- Ships on Fridays <!-- /);
});

test("finds notes other tools keep on this computer", () => {
  const put = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(home, file)), { recursive: true });
    fs.writeFileSync(path.join(home, file), text);
  };
  put(".claude/CLAUDE.md", "- Use tabs\n");
  put(".openclaw/workspace/MEMORY.md", "# Long-term memory\n\n## Setup\n- Runs on a VPS\n");
  put(".grok/memory-v2/global/topics/deploys.md", "- Deploys on Tuesdays\n");
  assert.deepEqual(
    foundHere(home).map((p) => [p.name, flat(p.facts)]),
    [
      ["Claude Code", ["Preferences: Use tabs"]],
      ["Grok Build", ["Deploys: Deploys on Tuesdays"]],
      ["OpenClaw", ["Setup: Runs on a VPS"]],
    ],
  );
});
