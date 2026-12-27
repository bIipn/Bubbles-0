// Several accounts with the same company, each keeping its own sign-in. Run with: npm test
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

const home = fs.mkdtempSync(path.join(os.tmpdir(), "bubbles-accounts-"));
process.env.BUBBLES_HOME = home;
process.env.CLAUDE_CODE_OAUTH_TOKEN = "test";

const accounts = await import("../src/server/accounts.ts");
const common = await import("../src/server/providers/common.ts");
const files = await import("../src/server/files.ts");
const store = await import("../src/server/store.ts");

test("with one account, nothing is different", () => {
  assert.equal(accounts.inUse("claude"), "main");
  assert.equal(accounts.accountKey("claude", "main"), "claude");
  assert.deepEqual(accounts.accountInfo("claude"), [{ id: "main", name: "First account", email: undefined, plan: undefined, inUse: true }]);
  assert.equal(common.toolEnv("claude").CLAUDE_CONFIG_DIR, process.env.CLAUDE_CONFIG_DIR);
  assert.equal(common.toolEnv("claude").CLAUDE_CODE_OAUTH_TOKEN, "test");
  assert.equal(common.step("claude", "signIn").command, "claude auth login");
});

test("each account has a folder of its own, and switching only changes which one is used", () => {
  const work = accounts.addAccount("claude", "  Work ");
  assert.match(work.id, /^work-[0-9a-f]{4}$/);
  assert.equal(accounts.inUse("claude"), work.id, "a new account is there to be signed in to, so it's the one in use");
  const dir = path.join(home, ".accounts", "claude", work.id);
  if (process.platform !== "win32") assert.equal(fs.statSync(dir).mode & 0o777, 0o700, "only this user can look inside");
  assert.equal(common.toolEnv("claude").CLAUDE_CONFIG_DIR, dir);
  assert.equal(common.toolEnv("claude").CLAUDE_CODE_OAUTH_TOKEN, undefined, "a sign-in from a setting would win over the picked account");
  assert.equal(common.toolEnv("claude", "main").CLAUDE_CONFIG_DIR, process.env.CLAUDE_CONFIG_DIR, "the first account stays where it was");
  assert.equal(common.toolEnv("chatgpt").CODEX_HOME, process.env.CODEX_HOME, "the other companies' accounts have nothing to do with it");

  const personal = accounts.addAccount("grok", "On X");
  assert.equal(common.toolEnv("grok").GROK_HOME, path.join(home, ".accounts", "grok", personal.id));
  assert.equal(accounts.inUse("claude"), work.id, "each company keeps its own pick");

  accounts.useAccount("claude", "main");
  assert.equal(common.toolEnv("claude").CLAUDE_CONFIG_DIR, process.env.CLAUDE_CONFIG_DIR);
  accounts.useAccount("claude", work.id);
  assert.equal(common.toolEnv("claude").CLAUDE_CONFIG_DIR, dir, "and back again");
  assert.throws(() => accounts.addAccount("claude", "work"), /already an account called/);
  assert.throws(() => accounts.addAccount("claude", " "), /Give the account a name/);
  assert.throws(() => accounts.useAccount("claude", "../../etc"), /isn't here any more/);
});

test("signing in names the right folder", () => {
  const id = accounts.inUse("claude");
  const dir = accounts.homeFor("claude", id)!;
  assert.equal(common.forAccount("claude auth login", "claude", id, false), `CLAUDE_CONFIG_DIR='${dir}' claude auth login`);
  assert.equal(common.forAccount("claude auth login", "claude", id, true), `$env:CLAUDE_CONFIG_DIR = '${dir}'; claude auth login; Remove-Item Env:CLAUDE_CONFIG_DIR`);
  const steps = common.allSteps();
  assert.equal(steps[`claude:signIn:${id}`], common.forAccount("claude auth login", "claude", id));
  assert.equal(steps["claude:signIn"], "claude auth login");
  assert.equal(steps[`claude:install:${id}`], undefined, "the tool itself is shared");
  assert.equal(common.step("claude", "signIn").id, `claude:signIn:${id}`);
});

test("no model gets to see anyone's sign-in", () => {
  const id = accounts.inUse("claude");
  const secret = path.join(accounts.homeFor("claude", id)!, ".credentials.json");
  // Written the way Claude Code reads a full path, which on Windows starts with the drive as a folder.
  assert.ok(common.privateRules("claude").includes(`Read(${common.rulePath(secret, "claude")})`), "also before it has been signed in");
  fs.writeFileSync(secret, "{}");
  assert.ok(common.privatePlaces().some((p) => p.path === secret));
  assert.ok(files.isPrivate(secret), "and the app's own file list leaves it out");
  const x = path.join(accounts.homeFor("grok", accounts.inUse("grok"))!, "auth-xai-subscription-token.json");
  assert.ok(common.privateRules("grok").some((r) => r.includes(x.split(path.sep).join("/"))));
});

test("who an account belongs to is remembered, renamed and forgotten", () => {
  const id = accounts.inUse("claude");
  accounts.noteAccount("claude", id, { email: "me@work.example", plan: "Claude Max" });
  accounts.useAccount("claude", "main");
  accounts.renameAccount("claude", id, "Day job");
  accounts.renameAccount("claude", "main", "Mine");
  assert.deepEqual(accounts.accountInfo("claude").map((a) => [a.name, a.email, a.inUse]), [["Mine", undefined, true], ["Day job", "me@work.example", false]]);
  accounts.useAccount("claude", id);
  const dir = accounts.homeFor("claude", id)!;
  accounts.dropAccount("claude", id);
  assert.equal(accounts.inUse("claude"), "main");
  assert.equal(fs.existsSync(dir), false);
  assert.throws(() => accounts.dropAccount("claude", "main"), /can't be removed/);
});

test("Gemini has a key for each account", () => {
  accounts.saveGeminiKey("main", "test-key-1");
  const second = accounts.addAccount("gemini", "Second");
  assert.equal(accounts.geminiKey(second.id), undefined);
  accounts.saveGeminiKey(second.id, "test-key-2");
  assert.equal(accounts.geminiKey("main"), "test-key-1");
  assert.equal(accounts.geminiKey(second.id), "test-key-2");
  assert.equal(store.getSettings().geminiKey, "test-key-1", "where the first version kept it");
  assert.doesNotMatch(JSON.stringify(accounts.accountInfo("gemini")), /test-key/, "the screen never gets a key");
});
