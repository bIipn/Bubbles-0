import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

const home = fs.mkdtempSync(path.join(os.tmpdir(), "bubbles-commands-"));
process.env.BUBBLES_HOME = path.join(home, "app");
process.env.CLAUDE_CONFIG_DIR = path.join(home, "claude");
const { COMMANDS, deepest, readMessage, runsFor } = await import("../src/shared/commands.ts");
const { ownCommands, wordsOf } = await import("../src/server/commands.ts");
const { homeFolder } = await import("../src/server/files.ts");
const { createProject } = await import("../src/server/store.ts");

const read = (text: string) => {
  const { command, text: rest, said, short } = readMessage(text);
  return { name: command?.name, text: rest, said, short };
};

test("a slash and a name is a command, with whatever comes after it", () => {
  assert.deepEqual(read("/swarm fix the login page"), { name: "swarm", text: "fix the login page", said: undefined, short: undefined });
  assert.equal(read("/SWARM  fix\nboth pages").text, "fix\nboth pages");
  assert.equal(read("/claude").name, "claude");
  assert.equal(read("/claude").short, false, "on its own it switches");
  assert.equal(read("/all").short, true, "this one needs a message");
  assert.match(read("/swarm").text, /finish it, all the way/);
  // Not a command: a path, a date, something nobody has made.
  for (const text of ["/etc/hosts has a typo", "/nosuchthing now", "24/7 support", "and/or"]) assert.equal(read(text).name, undefined, text);
});

test("a saying works at the start or the end, and is left out of what the models get", () => {
  assert.deepEqual(read("fix the login page, swarm it"), { name: "swarm", text: "fix the login page", said: "swarm it", short: undefined });
  assert.deepEqual([read("Swarm it: fix the login page").name, read("Swarm it: fix the login page").text], ["swarm", "fix the login page"]);
  assert.equal(read("ok let it cook. build me a game").name, "cook");
  assert.equal(read("Build me a game and then let it cook!").text.split("\n")[0], "Build me a game");
  assert.equal(read("zerg rush").name, "zerg");
  assert.equal(read("fire yourself").name, "handover");
  assert.equal(read("do the git thing").name, "save");
  assert.equal(read("ultrathink about the pricing").name, "ultrathink");
});

test("words that only look like a saying are left alone", () => {
  for (const text of [
    "what does swarm it mean?",
    "Should I let it cook?",
    "The bees swarm it every spring, so we cover the hive",
    "I read that streamers say swarm it all the time and it confused me",
    "Let the sauce cook for an hour",
    "a swarm item",
  ]) {
    assert.equal(read(text).name, undefined, text);
    assert.equal(read(text).text, text);
  }
});

test("every command can be told apart, and says what it does", () => {
  const names = COMMANDS.map((c) => c.name);
  assert.equal(new Set(names).size, names.length);
  const says = COMMANDS.flatMap((c) => c.says ?? []);
  assert.equal(new Set(says).size, says.length);
  for (const c of COMMANDS) {
    assert.ok(c.about.length > 10 && c.about.length < 150, c.name);
    assert.match(c.name, /^[a-z]+$/);
    if (c.words) assert.ok(c.words.includes("{}"), c.name);
  }
});

test("it says beforehand about how many answers a swarm takes", () => {
  assert.equal(runsFor(4), 13);
  assert.equal(runsFor(2), 7);
  assert.ok(runsFor(4, { size: 24 }) > 20);
  assert.equal(deepest(["low", "high", "xhigh", "ultra"]), "xhigh");
  assert.equal(deepest([]), undefined);
});

test("your own commands, and the ones from Claude Code, fill in what you write after them", () => {
  const project = createProject("Shop");
  const claude = process.env.CLAUDE_CONFIG_DIR!;
  fs.mkdirSync(path.join(claude, "commands", "front"), { recursive: true });
  fs.mkdirSync(path.join(claude, "skills", "notes"), { recursive: true });
  fs.writeFileSync(path.join(claude, "commands", "front", "page.md"), '---\ndescription: "Makes a page"\nargument-hint: its name\n---\nMake a page called $1 in the style of $2. All of it: $ARGUMENTS\nLook at !`git log -1` first.');
  fs.writeFileSync(path.join(claude, "commands", "tidy.md"), "Tidy up the folder.");
  fs.writeFileSync(path.join(claude, "commands", "swarm.md"), "Something else.");
  fs.writeFileSync(path.join(claude, "skills", "notes", "SKILL.md"), "---\nname: notes\ndescription: Writes notes\n---\nWrite them.");
  fs.mkdirSync(path.join(claude, "skills", "hidden"), { recursive: true });
  fs.writeFileSync(path.join(claude, "skills", "hidden", "SKILL.md"), "---\nuser-invocable: false\n---\nNot for typing.");

  const list = ownCommands(project);
  assert.deepEqual(list.map((c) => [c.name, c.from]), [["proofread", "Yours"], ["front:page", "Claude Code"], ["tidy", "Claude Code"], ["notes", "Claude Code"]]);
  assert.deepEqual([list[1]!.about, list[1]!.takes], ["Makes a page", "its name"]);
  assert.equal(list[2]!.about, "Tidy up the folder.");

  const words = wordsOf(project, "front:page", 'about "old school" now');
  assert.match(words, /called about in the style of old school\. All of it: about "old school" now/);
  assert.doesNotMatch(words, /!`/, "nothing in it runs by itself");
  assert.equal(wordsOf(project, "TIDY", "and be quick"), "Tidy up the folder.\n\nand be quick");
  assert.match(wordsOf(project, "notes", ""), /Files it mentions are in .*notes/);
  assert.throws(() => wordsOf(project, "gone", ""), /no command called/);
  assert.deepEqual(readMessage("/front:page x y", list.map((c) => c.name)), { own: "front:page", text: "x y" });
});

test("the folder from before the app was called Bubbles moves along, once", () => {
  const at = fs.mkdtempSync(path.join(os.tmpdir(), "bubbles-move-"));
  const [now, before] = [path.join(at, "Bubbles"), path.join(at, "Switchboard")];
  assert.equal(homeFolder(at), now, "nothing there yet");
  fs.mkdirSync(path.join(before, ".app"), { recursive: true });
  fs.writeFileSync(path.join(before, "memory.md"), "kept");
  fs.mkdirSync(now);
  assert.equal(homeFolder(at), now);
  assert.equal(fs.readFileSync(path.join(now, "memory.md"), "utf8"), "kept");
  assert.ok(!fs.existsSync(before));

  // Someone with both: the new one is theirs, and the old one is left as it is.
  fs.mkdirSync(path.join(before, ".app"), { recursive: true });
  assert.equal(homeFolder(at), now);
  assert.ok(fs.existsSync(before));

  // A folder called Bubbles with something else in it is never touched.
  const other = fs.mkdtempSync(path.join(os.tmpdir(), "bubbles-move-"));
  fs.mkdirSync(path.join(other, "Switchboard", ".app"), { recursive: true });
  fs.mkdirSync(path.join(other, "Bubbles"));
  fs.writeFileSync(path.join(other, "Bubbles", "song.mp3"), "la");
  assert.equal(homeFolder(other), path.join(other, "Switchboard"));
  assert.ok(fs.existsSync(path.join(other, "Bubbles", "song.mp3")));
});
