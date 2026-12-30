// The Prompt hub's library: every prompt and template is well formed, every theme
// has something in each part, and filling in and searching do what they say.
// Run with: npm test
import assert from "node:assert/strict";
import { test } from "node:test";

const { THEMES, blanksIn, emptyBlanks, fill, findPrompts, themeOf, topicOf } = await import("../src/shared/prompthub.ts");
const { PROMPTS } = await import("../src/shared/prompts.ts");
const { COMMANDS, readMessage } = await import("../src/shared/commands.ts");

const ready = PROMPTS.filter((p) => !p.blanks);
const templates = PROMPTS.filter((p) => p.blanks);

test("the themes cover the kinds of work that were asked for, each with topics of its own", () => {
  const names = THEMES.map((t) => t.name);
  for (const wanted of ["Coding", "Design", "AI", "Robots", "Gaming", "Engineering", "Trading"]) assert.ok(names.includes(wanted), wanted);
  assert.equal(new Set(THEMES.map((t) => t.id)).size, THEMES.length);
  const ids = THEMES.flatMap((t) => t.topics.map((x) => x.id));
  assert.equal(new Set(ids).size, ids.length, "no two topics share an id");
  for (const t of THEMES) {
    assert.ok(t.topics.length >= 8, `${t.name} has ${t.topics.length} topics`);
    assert.ok(t.about.length > 10 && !t.about.endsWith("."), t.name);
    assert.equal(new Set(t.topics.map((x) => x.name)).size, t.topics.length, `${t.name}: two topics with one name`);
    for (const x of t.topics) {
      assert.ok(x.id.startsWith(`${t.id}/`) && /^[a-z]+\/[a-z0-9-]+$/.test(x.id), x.id);
      // Only what GitHub's search understands, and nothing that could carry a key or an address.
      assert.match(x.find, /^[a-z0-9:> -]+$/, `${x.id}: ${x.find}`);
      assert.equal(topicOf(x.id), x);
    }
  }
});

test("gaming has Xbox and PlayStation, and robots have the boards people build them with", () => {
  const topics = (id: string) => themeOf(id)!.topics.map((t) => t.name);
  for (const wanted of ["Xbox", "PlayStation", "Unity", "Godot", "Roblox"]) assert.ok(topics("gaming").includes(wanted), wanted);
  for (const wanted of ["Robotics", "Arduino", "ESP32", "Raspberry Pi", "Humanoids"]) assert.ok(topics("robots").includes(wanted), wanted);
  for (const wanted of ["Trading bots", "Backtesting", "Crypto", "Solana", "Stocks"]) assert.ok(topics("trading").includes(wanted), wanted);
  for (const wanted of ["CAD", "Electronics", "PLCs", "SCADA"]) assert.ok(topics("engineering").includes(wanted), wanted);
});

test("a topic that isn't one gives nothing", () => {
  assert.equal(topicOf("robots/nope"), undefined);
  assert.equal(topicOf("nope/esp32"), undefined);
  assert.equal(topicOf(""), undefined);
  assert.equal(themeOf("nope"), undefined);
});

test("every prompt is whole: an id of its own, a theme that exists, a name, a line about it, and text", () => {
  assert.equal(new Set(PROMPTS.map((p) => p.id)).size, PROMPTS.length);
  for (const p of PROMPTS) {
    assert.ok(themeOf(p.theme), p.id);
    assert.ok(p.id.startsWith(`${p.theme}.`) && /^[a-z]+\.[a-z0-9-]+$/.test(p.id), p.id);
    assert.ok(p.name.length >= 4 && p.name.length <= 40, `${p.id}: name`);
    assert.ok(p.about.length >= 15 && p.about.length <= 90 && /[.?]$/.test(p.about), `${p.id}: about`);
    assert.ok(p.text.length >= 120, `${p.id}: text is too short to be worth having`);
    assert.equal(p.text, p.text.trim(), p.id);
    assert.ok(!/[ \t]$/m.test(p.text) && !p.text.includes("\t") && !/\n{3,}/.test(p.text), `${p.id}: stray space`);
    // No shouting at the model, and nothing left over from writing it.
    assert.ok(!/\b(TODO|IMPORTANT|MUST|NEVER|ALWAYS)\b/.test(p.text), `${p.id}: shouting`);
  }
});

test("every theme has ready prompts and templates", () => {
  for (const t of THEMES) {
    assert.ok(ready.filter((p) => p.theme === t.id).length >= 4, `${t.name}: ready prompts`);
    assert.ok(templates.filter((p) => p.theme === t.id).length >= 3, `${t.name}: templates`);
  }
  assert.ok(ready.length >= 60 && templates.length >= 50, `${ready.length} ready, ${templates.length} templates`);
});

test("a ready prompt has no blanks, and a template's blanks are exactly the ones in its text", () => {
  for (const p of ready) assert.deepEqual(blanksIn(p.text), [], `${p.id} has a blank and no field for it`);
  for (const p of templates) {
    const keys = p.blanks!.map((b) => b.key);
    assert.ok(keys.length >= 2 && keys.length <= 5, `${p.id}: ${keys.length} blanks`);
    assert.equal(new Set(keys).size, keys.length, p.id);
    assert.deepEqual([...blanksIn(p.text)].sort(), [...keys].sort(), p.id);
    for (const b of p.blanks!) {
      assert.ok(b.label.length >= 2 && b.label.length <= 30, `${p.id}.${b.key}: label`);
      assert.ok(b.options ? b.options.length >= 2 && !b.hint && !b.long : Boolean(b.hint), `${p.id}.${b.key}: a hint, or choices`);
    }
    // No braces of any other kind are left behind.
    assert.ok(!/[{}]/.test(fill(p, Object.fromEntries(keys.map((k) => [k, "x"])))), p.id);
  }
});

test("filling in: what was typed goes in, and what was left empty stays visible", () => {
  const p = { text: "Write {{what}} in {{language}}.\n\n{{code}}", blanks: [{ key: "what", label: "What to build" }, { key: "language", label: "Language" }, { key: "code", label: "The code" }] };
  assert.equal(fill(p, { what: " a parser ", language: "Go", code: "x" }), "Write a parser in Go.\n\nx");
  assert.equal(fill(p, { what: "a parser" }), "Write a parser in [language].\n\n[the code]");
  assert.equal(fill(p, { what: "   " }), "Write [what to build] in [language].\n\n[the code]");
  assert.deepEqual(emptyBlanks(p, { what: "a", language: " " }).map((b) => b.key), ["language", "code"]);
  // What is typed is put in as it is: it can't smuggle in another blank, or a pattern.
  assert.equal(fill(p, { what: "{{language}}", language: "$& $1 $$", code: "c" }), "Write {{language}} in $& $1 $$.\n\nc");
  // A blank nobody described still shows.
  assert.equal(fill({ text: "{{ mystery }}" }, {}), "[mystery]");
});

test("searching looks through names, lines and text, whatever the capitals or accents", () => {
  assert.equal(findPrompts(PROMPTS, "").length, PROMPTS.length);
  assert.equal(findPrompts(PROMPTS, "   ").length, PROMPTS.length);
  const bug = findPrompts(PROMPTS, "bug");
  assert.equal(bug[0]!.id, "coding.find-bug", "a word in the name comes first");
  assert.ok(findPrompts(PROMPTS, "BACKTEST").some((p) => p.id === "trading.backtest"));
  assert.equal(findPrompts(PROMPTS, "wiring")[0]!.id, "robots.wiring");
  assert.ok(findPrompts(PROMPTS, "xbox playstation").some((p) => p.id === "gaming.console"), "every word has to be there, anywhere");
  assert.deepEqual(findPrompts(PROMPTS, "zzzznothing"), []);
  // A theme's own name finds what is in it.
  assert.ok(findPrompts(PROMPTS, "robots").filter((p) => p.theme === "robots").length >= 5);
  assert.ok(findPrompts([{ id: "a.b", theme: "coding", name: "Café menu", about: "x", text: "y" }], "cafe").length === 1);
});

test("/prompts, /templates and /payloads open the hub, with or without words after them", () => {
  for (const name of ["prompts", "templates", "payloads"]) {
    const c = COMMANDS.find((x) => x.name === name)!;
    assert.equal(c.act, name);
    assert.equal(c.group, "Go to");
    const bare = readMessage(`/${name}`);
    assert.equal(bare.command, c);
    assert.ok(!bare.short, "it needs nothing after it");
    assert.equal(readMessage(`/${name} esp32 servo`).text, "esp32 servo");
  }
  // None of them is a saying: a message that merely starts with the word is a message.
  assert.equal(readMessage("prompts for my robot").command, undefined);
});
