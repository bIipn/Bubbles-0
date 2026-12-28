// What keeps a swarm fair and in one piece, without any model. Run with: npm test
import assert from "node:assert/strict";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

process.env.BUBBLES_HOME = fs.mkdtempSync(path.join(os.tmpdir(), "bubbles-swarm-"));

const { isBig, orderFor, rank, readBlock, readLeft, readPlan, readScores, readVerdict, shuffled, unsigned, withoutBlock } = await import("../src/shared/swarm.ts");
const { STRENGTHS, leadsFirst, makersFor } = await import("../src/shared/strengths.ts");
const { PROVIDERS, PROVIDER_NAME } = await import("../src/shared/types.ts");
const { bringOver, copyFiles, differences, keepOnly, listing, pick } = await import("../src/server/benches.ts");
const { checkJob, compareJob, helperInstructions, opinions, planJob } = await import("../src/server/swarmprompts.ts");
const store = await import("../src/server/store.ts");

const block = (name: string, body: unknown) => `Some words first.\n\n\`\`\`${name}\n${JSON.stringify(body)}\n\`\`\``;

test("a plan is read, whatever it's wrapped in", () => {
  const plan = { finish: ["It opens", "It has three tabs"], way: "parts", parts: [{ name: "Look", task: "Make style.css" }, { name: "Text", task: "Make index.html" }] };
  for (const text of [block("plan", plan), block("json", plan), `${JSON.stringify(plan)} is my plan.`, `Here:\n\`\`\`plan\n${JSON.stringify(plan, null, 2).replace(/\n\]/, ",\n]")}\n\`\`\``]) {
    assert.deepEqual(readPlan(text, 8), plan, text.slice(0, 40));
  }
  assert.equal(readPlan(block("plan", plan), 1)!.way, "versions", "one part is the whole job");
  assert.deepEqual(readPlan(block("plan", { finish: ["a"], way: "whatever" }), 8), { finish: ["a"], way: "versions", parts: [] });
  assert.equal(readPlan("I'd start with the header.", 8), undefined);
  assert.equal(readPlan(block("plan", {}), 8), undefined);
});

test("a plan can say who makes each part, and only someone in the swarm counts", () => {
  const crew = ["claude", "grok", "local"] as const;
  const parts = [
    { name: "Research", task: "Look up prices", who: "Grok", why: "It needs  today's prices" },
    { name: "Page", task: "Write the page", who: "claude" },
    { name: "Summary", task: "Sum it up", who: "LOCAL", why: "" },
    // Not in this swarm, made up, or not a name at all: nobody is picked, and the reason goes with it.
    { name: "Tests", task: "Write tests", who: "Copilot", why: "Good at tests" },
    { name: "Logo", task: "Draw it", who: "Midjourney" },
    { name: "Notes", task: "Write notes", who: 7, why: "?" },
  ];
  const read = readPlan(block("plan", { finish: ["a"], way: "parts", parts }), 8, crew)!;
  assert.deepEqual(read.parts, [
    { name: "Research", task: "Look up prices", who: "grok", why: "It needs today's prices" },
    { name: "Page", task: "Write the page", who: "claude" },
    { name: "Summary", task: "Sum it up", who: "local" },
    { name: "Tests", task: "Write tests" },
    { name: "Logo", task: "Draw it" },
    { name: "Notes", task: "Write notes" },
  ]);
  // Without a crew to check against, nobody is taken at their word.
  assert.ok(readPlan(block("plan", { finish: ["a"], way: "parts", parts }), 8)!.parts.every((p) => !p.who && !p.why));
});

test("the plan's pick makes the part first, and the work is spread when there is none", () => {
  const crew = (["claude", "chatgpt", "grok", "local"] as const).map((provider) => ({ provider }));
  const order = (who: Parameters<typeof makersFor>[1], part: number) => makersFor(crew, who, part).map((c) => c.provider);
  assert.deepEqual(order("grok", 0), ["grok", "claude", "chatgpt", "local"]);
  // A small model on this computer is picked only when the plan says so.
  assert.deepEqual(order("local", 0), ["local", "claude", "chatgpt", "grok"]);
  assert.deepEqual([0, 1, 2, 3].map((i) => order(undefined, i)[0]), ["claude", "chatgpt", "grok", "claude"]);
  assert.deepEqual(order(undefined, 1), ["chatgpt", "grok", "claude", "local"]);
  // Someone who isn't here any more: the others, in their turn.
  assert.deepEqual(order("copilot", 2), ["grok", "claude", "chatgpt", "local"]);
  assert.deepEqual(makersFor([{ provider: "local" as const }], undefined, 3).map((c) => c.provider), ["local"]);
  assert.deepEqual(leadsFirst([{ provider: "local" as const }, { provider: "gemini" as const }, { provider: "claude" as const }]).map((c) => c.provider), ["gemini", "claude", "local"]);
  assert.deepEqual(Object.keys(STRENGTHS).sort(), [...PROVIDERS].sort(), "every model has a line about what it's good at");
});

test("the planner is told who is here only when there is someone to choose between", () => {
  const two = planJob({ most: 4, crew: [{ name: "Claude", good: "careful work" }, { name: "Grok", good: "what is new" }] });
  assert.match(two, /- Claude: careful work\n\s+- Grok: what is new/);
  assert.match(two, /If the person said who should do something, that settles it/);
  assert.match(two, /"who": "Claude", "why": "A few words"/);
  for (const alone of [planJob({ most: 4 }), planJob({ most: 4, crew: [{ name: "Claude", good: "careful work" }] })]) {
    assert.doesNotMatch(alone, /"who"|Claude/);
  }
});

test("the last block counts, and braces in the text don't get in the way", () => {
  assert.deepEqual(readBlock(`${block("verdict", { met: [1] })}\nOn second thought:\n${block("verdict", { met: [1, 2] })}`, "verdict"), { met: [1, 2] });
  assert.deepEqual(readBlock('In CSS, body { margin: 0 } is fine. {"met": [1], "changes": [{"a": "}"}]}', "verdict"), { met: [1], changes: [{ a: "}" }] });
  assert.equal(readBlock("function x() { return }", "verdict"), undefined);
});

test("scores and verdicts are read with care", () => {
  assert.deepEqual(readScores(block("scores", { A: { score: 12, good: "Clear" }, b: { score: "7", bad: "Too long" }, C: { good: "no number" } }), ["A", "B", "C"]), {
    A: { score: 10, good: "Clear", bad: undefined },
    B: { score: 7, good: undefined, bad: "Too long" },
  });
  assert.equal(readScores(block("scores", { A: { score: 5 } }), ["A", "B"]), undefined, "one score compares nothing");
  assert.equal(readScores(block("scores", { A: { score: null }, B: { score: 3 } }), ["A", "B"]), undefined);

  const finish = ["It opens", "It saves"];
  assert.deepEqual(readVerdict(block("verdict", { met: [2, 1, 1, 9], changes: [] }), finish), { done: true, met: [1, 2], changes: [] });
  assert.deepEqual(readVerdict(block("verdict", { met: [1], changes: [] }), finish), { done: false, met: [1], changes: ["This isn't true yet: It saves"] });
  assert.equal(readVerdict(block("verdict", { met: [1, 2], changes: ["Fix the title"] }), finish)!.done, false);
  assert.equal(readVerdict("Looks good to me!", finish), undefined, "praise without a verdict isn't a yes");
  assert.deepEqual(readLeft(`Done.\n\`\`\`left\n["Point 2: it was asked for"]\n\`\`\``), ["Point 2: it was asked for"]);
  assert.deepEqual(readLeft("Done."), []);
});

test("the block for the app stays out of the person's sight, also while it's being written", () => {
  assert.equal(withoutBlock(block("verdict", { met: [] })), "Some words first.");
  assert.equal(withoutBlock('Fine.\n\n```scores\n{"A": {"sc'), "Fine.");
  assert.equal(withoutBlock("Fine.\n\n```sco"), "Fine.\n\n```sco");
  assert.equal(withoutBlock("```js\nlet x\n```"), "```js\nlet x\n```");
});

test("nobody can vote for itself", () => {
  const makers = { A: "claude", B: "grok", C: "chatgpt" } as const;
  const s = (A: number, B: number, C: number) => ({ A: { score: A }, B: { score: B }, C: { score: C } });
  // Grok puts its own version, B, first by a mile. That doesn't help it: the others both have it last.
  assert.deepEqual(rank(makers, [{ judge: "grok", scores: s(3, 10, 2) }, { judge: "claude", scores: s(10, 5, 6) }, { judge: "chatgpt", scores: s(8, 6, 9) }]), ["A", "C", "B"]);
  // With two models, each liking its own best says nothing. What they gave the other one decides.
  assert.deepEqual(rank({ A: "claude", B: "grok" }, [{ judge: "claude", scores: { A: { score: 9 }, B: { score: 7 } } }, { judge: "grok", scores: { A: { score: 4 }, B: { score: 9 } } }]), ["B", "A"]);
  // One that likes the other's better is believed.
  assert.deepEqual(rank({ A: "claude", B: "grok" }, [{ judge: "claude", scores: { A: { score: 5 }, B: { score: 8 } } }, { judge: "grok", scores: { A: { score: 7 }, B: { score: 8 } } }]), ["B", "A"]);
  // A strict judge and a generous one weigh the same.
  assert.deepEqual(rank({ A: "gemini", B: "gemini" }, [{ judge: "claude", scores: { A: { score: 2 }, B: { score: 1 } } }, { judge: "grok", scores: { A: { score: 10 }, B: { score: 9 } } }]), ["A", "B"]);
  // A model working alone made them all, so there are no sides to take.
  assert.deepEqual(rank({ A: "claude", B: "claude" }, [{ judge: "claude", scores: { A: { score: 3 }, B: { score: 8 } } }]), ["B", "A"]);
});

test("every judge gets another order, and letters are handed out at random", () => {
  assert.deepEqual([0, 1, 2, 3].map((i) => orderFor(["A", "B", "C"], i).join("")), ["ABC", "BCA", "CAB", "ABC"]);
  const orders = new Set(Array.from({ length: 200 }, () => shuffled(["A", "B", "C"]).join("")));
  assert.equal(orders.size, 6);
});

test("judges don't get to read who made it", () => {
  const signed = "As Claude, I'd keep it simple.\n\nThe page is ready.\n\n— Grok\n🤖 Generated with Claude Code\nCo-Authored-By: Claude <x@example.com>";
  assert.equal(unsigned(signed), "I'd keep it simple.\n\nThe page is ready.");
  assert.equal(unsigned("I compared Claude and Grok for you."), "I compared Claude and Grok for you.", "a text about them is left alone");
  // A model on this computer goes by "Local", or signs with its own name.
  assert.equal(unsigned("Hi, I'm Local and here it is.\n\n— Local"), "Hi, Here it is.");
  assert.equal(unsigned("I am Qwen, here is the page.\n\n-- Qwen"), "Here is the page.");
  // Copilot, by any of the names it goes by.
  assert.equal(unsigned("Hi, I'm Copilot and here it is.\n\n— Copilot"), "Hi, Here it is.");
  assert.equal(unsigned("I'm GitHub Copilot, here is the page.\n\n— GitHub Copilot CLI\nGenerated by GitHub Copilot"), "Here is the page.");
  // Every model in the app is covered, so a new one can't be forgotten here.
  for (const name of Object.values(PROVIDER_NAME)) assert.equal(unsigned(`I'm ${name} and here it is.\n\n— ${name}`), "Here it is.", name);
  assert.equal(unsigned("Where it runs:\n- Local\n- Staging\n\nLocal first."), "Where it runs:\n- Local\n- Staging\n\nLocal first.", "the plain word is left alone");
  const piece = (letter: string, text: string) => ({ letter, text, files: [], gone: [] });
  const job = compareJob({ finish: ["It's short"], pieces: [piece("B", "Hello, I'm ChatGPT and here it is"), piece("A", "Hi")] });
  assert.doesNotMatch(job, /ChatGPT|Claude|Grok|Gemini/);
  assert.ok(job.indexOf('letter="B"') < job.indexOf('letter="A"'));
  assert.doesNotMatch(checkJob({ finish: ["x"], result: "Done", files: [], left: [], own: false }), /ChatGPT|Claude|Grok|Gemini/);
  assert.match(helperInstructions({ provider: "grok", project: store.listProjects()[0]!, mode: "read", folder: "/x", own: false, memory: "" }), /Don't say which model you are/);
  assert.deepEqual(opinions(["B", "A"], [{ A: { score: 1, bad: "Slow" }, B: { score: 2, good: "Fast" } }, { A: { score: 1, bad: "Slow" }, B: { score: 3 } }]), [
    { letter: "B", good: ["Fast"], bad: [] },
    { letter: "A", good: [], bad: ["Slow"] },
  ]);
});

test("a helper works in a copy, and only what it made is kept", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "bench-"));
  const project = path.join(root, "project");
  const write = async (file: string, text: string) => {
    await fsp.mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await fsp.writeFile(path.join(root, file), text);
  };
  for (const [f, t] of [["index.html", "<h1>"], ["src/app.js", "1"], ["src/old.js", "2"], ["node_modules/x/index.js", "3"], [".git/HEAD", "4"], ["dist/app.js", "5"], ["docs/build/notes.md", "6"]]) await write(`project/${f}`, t!);

  const original = (await listing(project))!;
  assert.deepEqual([...original.files.keys()].sort(), ["index.html", "src/app.js", "src/old.js"]);
  assert.deepEqual(original.passedOver.sort(), ["dist", "docs/build"]);

  const bench = path.join(root, "A");
  await copyFiles(project, bench, original.files.keys());
  const before = (await listing(bench))!;
  await new Promise((r) => setTimeout(r, 20));
  await write("A/src/app.js", "9"); // Same size as before, so only its time gives it away.
  await write("A/new page.html", "hi");
  await write("A/dist/bundle.js", "built");
  await write("A/node_modules/y/index.js", "no");
  await fsp.rm(path.join(bench, "src/old.js"));
  const { made, gone } = differences(before, (await listing(bench, before.passedOver))!);
  assert.deepEqual(made, ["dist/bundle.js", "new page.html", "src/app.js"]);
  assert.deepEqual(gone, ["src/old.js"]);

  await keepOnly(bench, made);
  assert.deepEqual((await fsp.readdir(bench, { recursive: true })).map((f) => f.split(path.sep).join("/")).sort(), ["dist", "dist/bundle.js", "new page.html", "src", "src/app.js"]);
  assert.equal(fs.readFileSync(path.join(project, "src/app.js"), "utf8"), "1", "the project itself is untouched");

  assert.deepEqual(pick(made, ["src/", "./new page.html"]), ["new page.html", "src/app.js"]);
  assert.deepEqual(pick(made, []), made);
  assert.throws(() => pick(made, ["src/old.js"]), /didn't make src\/old\.js/);
  await bringOver(bench, project, ["src/app.js", "dist/bundle.js"]);
  assert.equal(fs.readFileSync(path.join(project, "src/app.js"), "utf8"), "9");
  assert.equal(fs.existsSync(path.join(project, "new page.html")), false);
  await assert.rejects(bringOver(bench, project, ["../outside.txt"]));
});

test("only the end of a swarm counts as the talk", () => {
  const work = (stage: "make" | "combine" | "check", round = 1) => ({ swarm: "w1", stage, round });
  const m = (id: string, role: "user" | "assistant", extra = {}) => ({ id, role, createdAt: "", parts: [{ type: "text" as const, text: id }], ...extra });
  const messages = [
    m("question", "user"),
    m("version", "assistant", { provider: "grok", status: "done", work: work("make") }),
    m("first try", "assistant", { provider: "grok", status: "done", work: work("combine") }),
    m("verdict", "assistant", { provider: "claude", status: "done", work: work("check") }),
    m("second try", "assistant", { provider: "claude", status: "done", work: work("combine", 2) }),
    m("broken try", "assistant", { provider: "claude", status: "failed", work: work("combine", 3) }),
    m("thanks", "user"),
    m("welcome", "assistant", { provider: "grok", status: "done" }),
  ];
  assert.deepEqual(store.heard(messages).map((x) => x.id), ["question", "second try", "thanks", "welcome"]);
});

test("everyone makes one version each, however many models are on, unless a bigger swarm is asked for", () => {
  // The usual size is two helpers for every model. Five models used to count as "bigger than usual", and made ten versions.
  for (const models of [2, 3, 4, 5, 6, 9]) assert.equal(isBig(models * 2, models), false, `${models} models`);
  assert.equal(isBig(24, 4), true, "zerg");
  assert.equal(isBig(24, 9), true);
  assert.equal(isBig(9, 2), true);
});
