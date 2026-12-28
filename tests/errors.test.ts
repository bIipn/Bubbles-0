import assert from "node:assert/strict";
import { test } from "node:test";
import { AppError, NetworkError, friendlyStatus, messageOf } from "../src/shared/errors.ts";
import { PersonError } from "../src/server/files.ts";
import { failed } from "../src/server/http.ts";
import { safeHref } from "../src/components/a11y.ts";

test("a status with no sentence of its own still gets one a person can use", () => {
  assert.match(friendlyStatus(403), /isn't allowed/);
  assert.match(friendlyStatus(404), /isn't here/);
  assert.match(friendlyStatus(500), /Try again/);
});

test("the screen shows the error's own words, or a fallback", () => {
  assert.equal(messageOf(new AppError("Give the project a name.")), "Give the project a name.");
  assert.equal(messageOf("nope"), "Something went wrong. Try again.");
  assert.equal(new NetworkError("Lost touch").retryable, true);
});

test("an unexpected server error is logged, and the person isn't shown its insides", async () => {
  const res = failed(new Error("ENOENT: /Users/secret/Bubbles/.app/settings.json"), new Request("http://127.0.0.1:4141/api/state"));
  assert.equal(res.status, 500);
  const body = (await res.json()) as { error: string };
  assert.equal(body.error, "The app ran into a problem. Try again, or open Check-up.");
  assert.doesNotMatch(body.error, /secret|settings/);
});

test("an error written for the person is passed through as it is", async () => {
  const res = failed(new PersonError("Give the project a name.", 400));
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { error: "Give the project a name." });
});

test("a link a model wrote is opened only when it is a web or mail address", () => {
  assert.equal(safeHref("https://example.com/a"), "https://example.com/a");
  assert.equal(safeHref("mailto:hi@example.com"), "mailto:hi@example.com");
  assert.equal(safeHref("javascript:alert(1)"), undefined);
  assert.equal(safeHref("data:text/html,hi"), undefined);
});

test("what went wrong is kept for the check-up, without what the person was working on", async (t) => {
  const { forgetProblems, recentProblems, wordsOf } = await import("../src/server/problems.ts");
  const { problemLines } = await import("../src/server/checkup.ts");
  const { wrongPart } = await import("../src/shared/install.ts");
  forgetProblems();
  // Each failure is also written to the log, which is right for the app and only noise here.
  const log = console.error;
  console.error = () => {};
  t.after(() => void (console.error = log));
  // A name from the code says what broke, so it stays. A file's name or a piece of someone's text does not.
  assert.equal(wordsOf(new TypeError("Cannot read properties of undefined (reading 'title')")), "TypeError: Cannot read properties of undefined (reading 'title')");
  assert.equal(wordsOf(Object.assign(new Error("ENOENT: no such file or directory, open '/Users/sam/Bubbles/projects/Taxes 2026/files/return.pdf'"), { code: "ENOENT" })), "ENOENT: no such file or directory, open (…)");
  assert.equal(wordsOf(new SyntaxError(`Unexpected token 'h', "hello dear"... is not valid JSON`)), "SyntaxError: Unexpected token 'h', (…)... is not valid JSON");
  assert.equal(wordsOf(new Error("Request to https://api.example.com/v1/things?key=AIzaSyA-1234567890abcdefghijklmnopqrstu failed")), "Request to https://api.example.com/… failed");
  assert.equal(wordsOf(new Error("bad key sk-abcdefghijklmnopqrstuvwxyz0123456789")), "bad key (a long code)");
  assert.equal(wordsOf(Object.assign(new Error("spawn codex ENOENT"), { code: "ENOENT" })), "spawn codex ENOENT");
  assert.equal(wordsOf(new Error("Couldn't reach 'my private server' in time")), "Couldn't reach (…) in time", "an apostrophe in a word isn't a quote");
  assert.equal(wordsOf("just words"), "Something was thrown that isn't an error.");

  // The screen gets the general sentence. The check-up gets what it was, where, and when.
  const res = failed(new TypeError("Cannot read properties of undefined (reading 'title')"), new Request("http://127.0.0.1:4141/api/threads/t12ab/send?x=1", { method: "POST" }));
  assert.equal(((await res.json()) as { error: string }).error, "The app ran into a problem. Try again, or open Check-up.");
  failed(new PersonError("Give the project a name.", 400));
  const kept = recentProblems();
  assert.equal(kept.length, 1, "a sentence written for the person is not a problem to keep");
  assert.equal(kept[0]!.where, "POST /api/threads/t12ab/send", "what came after the question mark could be a file's name, so it is left off");

  const lines = problemLines([
    { at: "2026-12-28T16:35:10.000Z", where: "GET /api/usage", says: "EACCES: permission denied", times: 14 },
    { at: "2026-12-28T16:40:00.000Z", where: "a swarm", says: "reached ev@example.com at 192.168.1.20", times: 1 },
  ]);
  assert.deepEqual(lines, ["2026-12-28 16:40  a swarm: reached (an email address) at (an address)", "2026-12-28 16:35  GET /api/usage: EACCES: permission denied (14 times)"], "newest first, and scrubbed like the rest of the report");
  assert.equal(wrongPart([]), "", "nothing went wrong, nothing is added");
  assert.match(wrongPart(lines), /^\n\nWhat went wrong since Bubbles started, newest first \(times are UTC\):\n    2026-12-28 16:40  a swarm/);

  // A panel that asks every second would fill the list with one problem. It is counted instead.
  forgetProblems();
  for (let i = 0; i < 3; i++) failed(new Error("the same thing"), new Request("http://127.0.0.1:4141/api/usage"));
  failed(new Error("another thing"), new Request("http://127.0.0.1:4141/api/usage"));
  failed(new Error("the same thing"), new Request("http://127.0.0.1:4141/api/usage"));
  assert.deepEqual(recentProblems().map((p) => [p.says, p.times]), [["another thing", 1], ["the same thing", 4]], "and the one that happened last is last");

  // Only the last few are kept, so the report still fits where it is written up.
  for (let i = 0; i < 40; i++) failed(new Error(`problem ${i}`));
  assert.equal(recentProblems().length, 12);
  assert.equal(recentProblems().at(-1)!.says, "problem 39");
  forgetProblems();
});

test("a swarm that stops passes on a sentence written for the person, and hides anything else", async () => {
  const { whyStopped } = await import("../src/server/swarm.ts");
  assert.equal(whyStopped(new PersonError("Claude has used up its plan until 3 pm.", 429)), "Claude has used up its plan until 3 pm.");
  const said = whyStopped(new Error("ENOENT: /Users/sam/Bubbles/.app/settings.json"));
  assert.doesNotMatch(said, /ENOENT|sam|settings/);
  assert.match(said, /Keep going/, "it names the button that is on the screen");
  assert.match(said, /Check-up/);
});

test("the rows of a list are on screen in the order the arrow keys walk them", async () => {
  const { runsOf } = await import("../src/components/a11y.ts");
  // What typing "/s" gives: the best matches first, from whichever group they are in.
  const list = [
    { name: "swarm", group: "Together" },
    { name: "save", group: "Say it well" },
    { name: "stop", group: "Go to" },
    { name: "turns", group: "Together" },
    { name: "roast", group: "Together" },
  ];
  const runs = runsOf(list, (e) => e.group);
  assert.deepEqual(runs.map((r) => [r.heading, r.from, r.items.map((e) => e.name)]), [
    ["Together", 0, ["swarm"]],
    ["Say it well", 1, ["save"]],
    ["Go to", 2, ["stop"]],
    ["Together", 3, ["turns", "roast"]],
  ]);
  // Row numbers count straight down the screen, with none skipped or out of place.
  assert.deepEqual(runs.flatMap((r) => r.items.map((_, k) => r.from + k)), [0, 1, 2, 3, 4]);
  assert.deepEqual(runsOf([], () => ""), []);
});
