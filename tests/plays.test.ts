// Plays: the ones that come with the app are well formed, a file is read for what a
// play can be and nothing more, and roles go to models that are really there.
// Run with: npm test
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

const home = fs.mkdtempSync(path.join(os.tmpdir(), "bubbles-plays-"));
process.env.BUBBLES_HOME = home;
const { PLAYS, PLAY_LIMITS, answersFor, cast, factsOf, fewest, findPlays, poolFor, readPlay, runOf, saidWith, wishOf, writePlay } = await import("../src/shared/plays.ts");
const { THEMES, themeOf } = await import("../src/shared/prompthub.ts");
const { COMMANDS, readMessage } = await import("../src/shared/commands.ts");
const { ownPlays, playOf } = await import("../src/server/plays.ts");
const { newSwarm } = await import("../src/server/swarm.ts");
const { checkJob, compareJob, makeJob, planJob } = await import("../src/server/swarmprompts.ts");
const { turnPrompt } = await import("../src/server/prompt.ts");

const good = (value: unknown) => {
  const p = readPlay("own/x.json", value);
  assert.ok(typeof p !== "string", String(p));
  return p;
};
const byId = (id: string) => PLAYS.find((p) => p.id === id)!;
const roles = [
  { name: "Builder", does: "Builds it." },
  { name: "Tester", does: "Tests it.", model: "gemini" },
  { name: "Reviewer", does: "Reads it." },
];

test("every play that comes with the app is whole, and reads back the same from a file", () => {
  assert.equal(new Set(PLAYS.map((p) => p.id)).size, PLAYS.length);
  for (const p of PLAYS) {
    assert.ok(p.name.length >= 4 && p.name.length <= PLAY_LIMITS.name, p.id);
    assert.ok(p.about.length >= 15 && p.about.length <= 90 && p.about.endsWith("."), `${p.id}: about`);
    assert.ok(!p.theme || themeOf(p.theme), p.id);
    assert.ok(p.how === "swarm" || p.roles.length >= 2, `${p.id}: roles`);
    const text = JSON.stringify(p);
    assert.ok(!/\b(TODO|IMPORTANT|MUST|NEVER|ALWAYS)\b/.test(text), `${p.id}: shouting`);
    const { ignored, ...back } = good(JSON.parse(writePlay(p)));
    assert.deepEqual(ignored, [], p.id);
    assert.deepEqual({ ...back, id: p.id }, p, p.id);
  }
  assert.ok(PLAYS.filter((p) => !p.theme).length >= 2, "some fit any work");
});

test("a file is read with what it leaves out filled in", () => {
  const p = good({ name: "  Big   one ", mode: "Swarm", max_rounds: 40 });
  assert.equal(p.name, "Big one");
  assert.deepEqual([p.how, p.most, p.agree, p.test, p.roles.length], ["swarm", PLAY_LIMITS.rounds, "all", false, 0]);
  assert.deepEqual(wishOf(p), { most: 8, agree: "all", test: false });
  assert.equal(good({ mode: "at once" }).how, "once");
  assert.equal(good({ mode: "in_turns" }).how, "turns");
  assert.equal(wishOf(good({ mode: "at once" })), undefined);
  assert.equal(good({ mode: "swarm", require_consensus: false, run_tests: true }).agree, "most");
});

test("the play in the README is one", () => {
  const readme = fs.readFileSync(new URL("../README.md", import.meta.url), "utf8");
  const example = /```json\r?\n(\{[^`]*"mode"[^`]*\})\r?\n```/.exec(readme)?.[1];
  const p = good(JSON.parse(example ?? "null"));
  assert.deepEqual(p.ignored, []);
  assert.deepEqual([p.how, p.most, p.agree, p.test, p.roles.length, p.theme], ["swarm", 3, "all", true, 3, "coding"]);
});

test("roles can be written the long way and the short ways", () => {
  assert.deepEqual(good({ mode: "swarm", roles }).roles, roles);
  const [planner] = good({ mode: "swarm", roles: { planner: "claude" } }).roles;
  assert.deepEqual([planner!.name, planner!.model], ["planner", "claude"]);
  const [critic] = good({ mode: "swarm", roles: { ChatGPT: "Looks for mistakes" } }).roles;
  assert.deepEqual(critic, { name: "Looks for mistakes", does: "Looks for mistakes", model: "chatgpt" });
});

test("a play can't run anything or give a model more room, and says what it left out", () => {
  const p = good({ mode: "swarm", command: "rm -rf /", permission: "hands-free", hands: ["computer"], roles: [{ name: "A", does: "B", run: "x.sh" }] });
  assert.deepEqual(p.ignored, ["command", "permission", "hands", "A: run"]);
  const travels = JSON.stringify([runOf(p, cast(p, ["claude"])), wishOf(p)]);
  assert.ok(!/rm -rf|hands|x\.sh/.test(travels), travels);
  assert.deepEqual(good({ mode: "in turns", run_tests: true }).ignored, ["run_tests, which only a swarm has"]);
});

test("a file that isn't a play gets a sentence, not a crash", () => {
  for (const bad of [null, [], "x", 3, {}, { mode: "auto" }, { mode: "constructor" }, { mode: "swarm", models: "claude" }, { mode: "swarm", models: ["hal"] }, { mode: "swarm", roles: 3 }, { mode: "swarm", roles: [{}] }, { mode: "swarm", roles: [null] }, { mode: "swarm", roles: [{ name: "A", does: "B", model: "hal" }] }, { mode: "swarm", max_rounds: 0 }, { mode: "swarm", max_rounds: "5" }, { mode: "swarm", run_tests: "yes" }, { mode: "swarm", roles: Array(9).fill({ name: "A", does: "B" }) }]) {
    const says = readPlay("x", bad);
    assert.ok(typeof says === "string" && says.endsWith("."), JSON.stringify(bad));
  }
});

test("characters that would hide something are taken out", () => {
  const p = good({ mode: "swarm", name: "Nice\u202e\u200bone", prompt: "a\u0000b\n{}" });
  assert.equal(p.name, "Nice one", "nothing is left that turns the text around");
  assert.equal(p.prompt, "a b\n{}");
});

test("a role goes to the model it's meant for, and otherwise to whoever has the least to do", () => {
  const p = good({ mode: "in turns", roles });
  const three = cast(p, ["claude", "chatgpt", "gemini"]);
  assert.deepEqual(three.roles.map((r) => r.who), ["claude", "gemini", "chatgpt"]);
  assert.deepEqual(three.crew, ["claude", "gemini", "chatgpt"], "they answer in the order of the roles");
  const two = cast(p, ["claude", "chatgpt"]);
  assert.deepEqual(two.roles.map((r) => r.who), ["claude", "chatgpt", "claude"], "with few models, one has two roles");
  assert.deepEqual(cast(p, ["claude", "chatgpt", "grok", "gemini"]).crew.length, 3, "nobody without a role answers as well");
  assert.deepEqual(cast(p, ["claude", "chatgpt", "grok", "gemini"], true).crew.length, 4, "unless the person turned them on");
  assert.equal(cast({ ...p, how: "swarm" }, ["claude", "chatgpt", "grok", "gemini"]).crew.length, 4, "in a swarm everyone helps");
  assert.deepEqual(cast(p, []), { crew: [], roles: [] });
});

test("who a play works with: the ones it names, the ones that are on, or everyone who's ready", () => {
  const p = good({ mode: "swarm" });
  assert.deepEqual(poolFor({ ...p, models: ["grok", "gemini"] }, ["claude"], ["claude", "gemini"]), ["gemini"]);
  assert.deepEqual(poolFor(p, ["claude", "grok"], ["claude", "chatgpt", "grok"]), ["claude", "grok"]);
  assert.deepEqual(poolFor(p, ["claude"], ["claude", "chatgpt", "local"]), ["claude", "chatgpt"], "a local model doesn't join by surprise");
  assert.deepEqual(poolFor({ ...p, roles: [{ name: "A", does: "B", model: "local" }] }, ["claude", "chatgpt"], ["claude", "chatgpt", "local"]), ["claude", "chatgpt", "local"]);
  assert.deepEqual(poolFor(p, [], ["local"]), ["local"]);
});

test("the facts say what it will take", () => {
  const p = byId("ship-a-change");
  assert.deepEqual(factsOf(p, 3), ["Swarm", "up to 5 rounds", "all have to agree", "runs your tests", `at least ${answersFor(p, 3)} answers`]);
  assert.ok(factsOf(p, 3, "read").includes("no tests in Read only"));
  assert.deepEqual(factsOf(byId("three-views"), 3), ["At once", "3 answers"]);
  assert.deepEqual([fewest(p), fewest(byId("three-views"))], [1, 2]);
});

test("the play's words go around the person's, as they are", () => {
  assert.equal(saidWith(undefined, "x"), "x");
  assert.equal(saidWith("a {} b", "$& {}"), "a $& {} b");
  assert.equal(saidWith("Be short.", "x"), "Be short.\n\nx");
});

test("searching and /plays", () => {
  assert.equal(findPlays(PLAYS, "bug")[0]!.id, "bug-hunt");
  assert.ok(findPlays(PLAYS, "SWARM tests").some((p) => p.id === "ship-a-change"));
  assert.deepEqual(findPlays(PLAYS, "zzz"), []);
  assert.equal(COMMANDS.find((c) => c.name === "plays")!.act, "plays");
  assert.equal(readMessage("/plays bug").text, "bug");
  assert.ok(THEMES.length >= 21);
});

test("the person's own come from their folder, with an example to start from", () => {
  const first = ownPlays();
  assert.deepEqual(first.problems, []);
  assert.deepEqual(first.plays.map((p) => p.file), ["my-first-play.json"]);
  assert.deepEqual(first.plays[0]!.ignored, []);
  const dir = path.join(home, "plays");
  fs.writeFileSync(path.join(dir, "night-shift.json"), `\uFEFF${JSON.stringify({ mode: "swarm" })}`);
  fs.writeFileSync(path.join(dir, "broken.json"), "{ mode: }");
  fs.writeFileSync(path.join(dir, "huge.json"), " ".repeat(70_000));
  fs.writeFileSync(path.join(dir, "notes.txt"), "not a play");
  const now = ownPlays();
  assert.deepEqual(now.plays.map((p) => p.name), ["My first play", "night shift"]);
  assert.deepEqual(now.problems.map((p) => p.file), ["broken.json", "huge.json"]);
  fs.rmSync(path.join(dir, "my-first-play.json"));
  assert.ok(!ownPlays().plays.some((p) => p.file === "my-first-play.json"), "one that was thrown away stays away");
});

test("what the screen sends is looked over again", () => {
  const who = new Set(["claude"] as const);
  const play = { name: "A", roles: [{ who: "claude", name: "B", does: "C" }], prompt: "{}" };
  assert.deepEqual(playOf({ ...play, mode: "auto" }, who), play, "anything else it carries is dropped");
  assert.equal(playOf(undefined, who), undefined);
  for (const bad of ["x", {}, { ...play, roles: [{ who: "grok", name: "B", does: "C" }] }, { ...play, roles: [null] }, { ...play, prompt: "x".repeat(4001) }, { ...play, name: "" }]) assert.throws(() => playOf(bad, who), /can't be read/, JSON.stringify(bad));
});

test("a swarm keeps what the play asked for, and everyone is told their own role", () => {
  const mine = [{ who: "claude" as const, name: "Tester", does: "Tries to break it." }];
  const question = { id: "m1", role: "user" as const, createdAt: "", parts: [], play: { name: "P", roles: mine } };
  const s = newSwarm(question, [{ provider: "claude", model: "" }], { most: 1, agree: "most", test: true });
  assert.deepEqual([s.most, s.agree, s.test, s.play], [1, "most", true, question.play]);
  const plainOne = newSwarm({ ...question, play: undefined }, [{ provider: "claude", model: "" }], {});
  assert.ok(!("agree" in plainOne) && !("test" in plainOne) && !("play" in plainOne));

  const finish = ["It works."];
  const piece = { letter: "A", text: "x", files: [], gone: [] };
  for (const job of [makeJob({ finish, own: true, roles: mine, test: true }), compareJob({ finish, pieces: [piece], roles: mine }), checkJob({ finish, result: "x", files: [], left: [], own: true, test: true, roles: mine })]) assert.match(job, /Your role is "Tester"\.\nTries to break it\./);
  assert.match(makeJob({ finish, own: true, test: true }), /own tests run/);
  assert.doesNotMatch(makeJob({ finish, own: false, test: true }), /own tests run/, "nobody is asked to run tests where nothing can be run");
  assert.doesNotMatch(makeJob({ finish, own: true }), /own tests run|a role/);
  assert.match(planJob({ most: 4, crew: [{ name: "Claude", good: "code", roles: mine }, { name: "Grok", good: "news" }] }), /gave it a role: "Tester"/);
  assert.match(turnPrompt({ text: "Hi", unseen: [], roles: mine }), /Your role is "Tester"/);
  assert.equal(turnPrompt({ text: "Hi", unseen: [] }), "Hi");
});
