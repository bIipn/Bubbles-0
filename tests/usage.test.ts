// What gets written down when an answer ends, and how it adds up. Run with: npm test
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { Used } from "../src/server/usage.ts";

const home = fs.mkdtempSync(path.join(os.tmpdir(), "bubbles-usage-"));
process.env.BUBBLES_HOME = home;

const usage = await import("../src/server/usage.ts");
const activity = await import("../src/server/activity.ts");
const accounts = await import("../src/server/accounts.ts");
const store = await import("../src/server/store.ts");
const { asNow, countWords, timeWords } = await import("../src/shared/words.ts");

/** Noon on a day, so many days before the 20th of January 2027. */
const day = (back: number, hour = 12) => new Date(2027, 0, 20 - back, hour).toISOString();
const now = new Date(2027, 0, 20, 18);
const one = (o: Partial<Used> = {}): Used => ({ at: day(0), provider: "claude", account: "claude", model: "Opus", thread: "t1", ms: 30_000, status: "done", tools: 2, ...o });

test("an answer is one line, and the lines add up by day", () => {
  usage.noteUsage(one({ at: day(40) })); // Too long ago to count, and in another month's file.
  usage.noteUsage(one({ at: day(25), provider: "local", account: "local", model: "qwen3:4b", read: 900, written: 100 }));
  usage.noteUsage(one({ at: day(3), ms: 90_000, read: 1000, written: 50 }));
  usage.noteUsage(one({ at: day(0, 9), status: "failed", limit: true, tools: 0, ms: 2000 }));
  usage.noteUsage(one({ at: day(0, 17), model: "Sonnet", read: 500, written: 20, job: { stage: "make", round: 1, version: "B" } }));

  const files = fs.readdirSync(path.join(home, ".app", "usage")).sort();
  assert.deepEqual(files, ["2026-12.jsonl", "2027-01.jsonl"], "a file for each month");
  const line = JSON.parse(fs.readFileSync(path.join(home, ".app", "usage", "2027-01.jsonl"), "utf8").trim().split("\n").at(-1)!);
  assert.deepEqual(Object.keys(line).sort(), ["account", "at", "job", "model", "ms", "provider", "read", "status", "thread", "tools", "written"], "who, when and how much. Nothing of what was said");

  const month = usage.usedSince(usage.daysBack(29, now), now);
  assert.equal(month.length, 4, "the one from 40 days ago isn't counted");
  assert.deepEqual(month.map((u) => u.at), [day(25), day(3), day(0, 9), day(0, 17)], "oldest first");

  const rows = { today: usage.emptyRow(), week: usage.emptyRow(), month: usage.emptyRow() };
  for (const u of month.filter((x) => x.provider === "claude")) {
    usage.addTo(rows.month, u);
    if (new Date(u.at) >= usage.daysBack(6, now)) usage.addTo(rows.week, u);
    if (new Date(u.at) >= usage.daysBack(0, now)) usage.addTo(rows.today, u);
  }
  assert.deepEqual(rows.today, { answers: 2, failed: 1, limited: 1, seconds: 32, tools: 2, read: 500, written: 20 });
  assert.deepEqual(rows.week, { answers: 3, failed: 1, limited: 1, seconds: 122, tools: 4, read: 1500, written: 70 });
  assert.deepEqual(rows.month, rows.week);
  assert.equal(usage.firstDay(), day(40));
});

test("many short answers add up to their real time, not to each one rounded", () => {
  const row = usage.emptyRow();
  for (let i = 0; i < 10; i++) usage.addTo(row, one({ ms: 400 }));
  assert.equal(usage.whole(row).seconds, 4, "ten answers of 0.4 s are 4 s, not 0");
});

test("the report splits a model's 30 days by version, and by account once there are two", () => {
  const claude = activity.usedBy("claude", now);
  assert.deepEqual([claude.today.answers, claude.week.answers, claude.month.answers], [2, 3, 3]);
  assert.deepEqual(claude.versions.map((v) => [v.name, v.row.answers]), [["Opus", 2], ["Sonnet", 1]], "the busiest version first");
  assert.equal(claude.accounts, undefined, "one account: nothing to split");
  assert.deepEqual(activity.usedBy("local", now).versions.map((v) => v.name), ["qwen3:4b"]);
  assert.deepEqual(activity.usedBy("grok", now).month, usage.emptyRow(), "one that did nothing has an empty row, not a missing one");

  // A second account, which is switched to by hand and then answers twice.
  const work = accounts.addAccount("claude", "Work");
  const fresh = activity.usedBy("claude", now).accounts!;
  assert.deepEqual(fresh.map((a) => [a.name, a.inUse, a.row.answers]), [["First account", false, 3], ["Work", true, 0]], "an account that did nothing yet is listed too");
  const key = accounts.accountKey("claude", work.id);
  usage.noteUsage(one({ at: day(0, 13), account: key, model: undefined }));
  usage.noteUsage(one({ at: day(0, 14), account: key, model: undefined }));
  const both = activity.usedBy("claude", now);
  assert.deepEqual(both.accounts!.map((a) => [a.name, a.row.answers]), [["First account", 3], ["Work", 2]]);
  assert.deepEqual(both.versions.map((v) => v.name), ["Opus", "", "Sonnet"], "an answer with no version named is filed under none");

  // The account is removed. What it did still counts.
  accounts.useAccount("claude", accounts.MAIN);
  accounts.dropAccount("claude", work.id);
  assert.deepEqual(activity.usedBy("claude", now).accounts!.map((a) => [a.name, a.inUse, a.row.answers]), [["First account", true, 3], ["An account that was removed", false, 2]]);
});

test("what finished lately says how it ended, and what its job in a swarm was", () => {
  const thread = store.createThread(store.listProjects()[0]!.id, { how: "one", choices: [{ provider: "claude", model: "" }], mode: "ask" });
  thread.title = "The plan";
  store.saveThread(thread);
  const { id } = thread;
  for (const [hour, more] of [
    [10, {}],
    [11, { status: "stopped" }],
    [12, { status: "failed" }],
    [13, { status: "failed", limit: true }],
    [14, { job: { stage: "make", round: 1, version: "B" } }],
    [15, { job: { stage: "make", round: 1, version: "A", part: "the sign-in page" }, status: "stopped" }],
    [16, { job: { stage: "combine", round: 2 } }],
    [16.5, { thread: "t999", job: { stage: "check", round: 1 } }],
  ] as [number, Partial<Used>][]) {
    usage.noteUsage(one({ at: new Date(2027, 0, 20, Math.floor(hour), (hour % 1) * 60).toISOString(), thread: id, ms: 12_400, ...more }));
  }
  const lately = activity.finishedLately(now);
  assert.deepEqual(
    lately.map((f) => f.how),
    ["made the changes", 'stopped while making "the sign-in page"', "made version B", "its plan's limit was reached", "went wrong", "stopped", undefined],
    "the newest first, and the chat that is gone is left out",
  );
  assert.deepEqual([lately[0]!.chat, lately[0]!.seconds, lately[0]!.status], ["The plan", 12, "done"]);
});

test("a line cut short doesn't spoil the rest", () => {
  const before = usage.usedSince(usage.daysBack(29, now), now).length;
  fs.appendFileSync(path.join(home, ".app", "usage", "2027-01.jsonl"), '{"at":"2027-01-20T1');
  assert.equal(usage.usedSince(usage.daysBack(29, now), now).length, before);
});

test("a model with no count of tokens has none, not zero", () => {
  const row = usage.emptyRow();
  usage.addTo(row, one());
  assert.equal(row.read, undefined);
  assert.equal(row.written, undefined);
});

test("what a step is called while it's still going", () => {
  assert.equal(asNow("Ran npm test"), "Running npm test");
  assert.equal(asNow("Wrote notes.txt"), "Writing notes.txt");
  assert.equal(asNow("Read package.json"), "Reading package.json");
  assert.equal(asNow("Opened example.com"), "Opening example.com");
  assert.equal(asNow("Something else"), "Something else");
});

test("times and counts, in few words", () => {
  assert.deepEqual([0, 45, 60, 150, 3600, 3725, 7200].map((s) => timeWords(s)), ["0 s", "45 s", "1 min", "3 min", "1 h", "1 h 2 min", "2 h"]);
  assert.deepEqual([950, 9999, 12_400, 999_400, 999_600, 1_200_000, 3_000_000].map((n) => countWords(n)), ["950", "9,999", "12k", "999k", "1M", "1.2M", "3M"]);
});
