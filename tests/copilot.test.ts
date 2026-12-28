// What Copilot CLI is started with, and how its steps are named. Run with: npm test
// The tool itself is tried in tests/models.mjs and tests/real-copilot.mjs.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

const home = fs.mkdtempSync(path.join(os.tmpdir(), "bubbles-copilot-"));
process.env.BUBBLES_HOME = home;

const store = await import("../src/server/store.ts");
const { copilotEnv, rulePattern } = await import("../src/server/providers/copilot.ts");
const { bareName, describe, isOurs } = await import("../src/server/describe.ts");
const { BY_HAND, PROVIDERS, PROVIDER_NAME } = await import("../src/shared/types.ts");
const { COMMANDS, keptPrivate, privatePlaces, reachOfCommand } = await import("../src/server/providers/common.ts");
const { APP } = await import("../src/server/files.ts");
const { wasOffered } = await import("../src/server/hub.ts");

const shell = {
  PATH: "/usr/bin",
  HOME: "/home/ev",
  // A token other tools use for GitHub itself. Copilot would answer as whoever it belongs to.
  GH_TOKEN: "dummy-gh",
  GITHUB_TOKEN: "dummy-github",
  // The person's own model provider, with a key that bills.
  COPILOT_PROVIDER_BASE_URL: "https://api.example.com/v1",
  COPILOT_PROVIDER_API_KEY: "dummy-key",
  COPILOT_PROVIDER_SOMETHING_NEW: "1",
  COPILOT_PROVIDERS_CONFIG: "/home/ev/providers.json",
  COPILOT_OFFLINE: "true",
  // Lets every tool run without asking.
  COPILOT_ALLOW_ALL: "true",
  COPILOT_MODEL: "gpt-5.6",
};

test("Copilot is started without keys, tokens meant for other tools, or leave to run everything", () => {
  const env = copilotEnv("main", shell);
  for (const gone of ["GH_TOKEN", "GITHUB_TOKEN", "COPILOT_PROVIDER_BASE_URL", "COPILOT_PROVIDER_API_KEY", "COPILOT_PROVIDER_SOMETHING_NEW", "COPILOT_OFFLINE", "COPILOT_ALLOW_ALL"]) {
    assert.equal(env[gone], undefined, gone);
  }
  assert.deepEqual([env.PATH, env.HOME, env.COPILOT_MODEL], ["/usr/bin", "/home/ev", "gpt-5.6"], "the rest is passed on");
  // Model providers the person once added inside Copilot aren't read: it is pointed at a file with none.
  assert.equal(env.COPILOT_PROVIDERS_CONFIG, path.join(home, ".app", "copilot-providers.json"));
  assert.equal(fs.readFileSync(env.COPILOT_PROVIDERS_CONFIG!, "utf8").trim(), "{}");
});

test("a model server the person set for it in this app's own settings is kept", () => {
  store.saveSettings({ tools: { copilot: { ownServer: true, env: { COPILOT_PROVIDER_BASE_URL: "http://127.0.0.1:1234/v1", COPILOT_OFFLINE: "true" } } } });
  // toolEnv() adds the settings to what the shell had, so that is what arrives here.
  const env = copilotEnv("main", { ...shell, COPILOT_PROVIDER_BASE_URL: "http://127.0.0.1:1234/v1", COPILOT_OFFLINE: "true" });
  assert.equal(env.COPILOT_PROVIDER_BASE_URL, "http://127.0.0.1:1234/v1");
  assert.equal(env.COPILOT_OFFLINE, "true");
  assert.equal(env.COPILOT_PROVIDERS_CONFIG, undefined, "and Copilot is left to find its providers file itself");
  assert.equal(env.COPILOT_PROVIDER_API_KEY, undefined, "a key from the shell still isn't passed");
  assert.equal(env.GH_TOKEN, undefined);
  store.saveSettings({ tools: {} });
});

test("a path in one of Copilot's rules can't be taken for a pattern", () => {
  assert.equal(rulePattern("/home/ev/.ssh", true), `/home/ev/.ssh${path.sep}**`);
  assert.equal(rulePattern("/home/ev/a[1]/what?.json", false), "/home/ev/a[[]1]/what[?].json");
  assert.equal(rulePattern("/home/ev/all*", false), "/home/ev/all[*]");
});

test("where Copilot CLI keeps a sign-in is one of the private places", () => {
  const folder = path.join(os.homedir(), ".copilot");
  const made = !fs.existsSync(folder);
  // Only looked at when it's there, and this computer may have none. A stand-in for the length of the test.
  if (made) {
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, "config.json"), "{}");
  }
  try {
    if (fs.existsSync(path.join(folder, "config.json"))) assert.ok(privatePlaces().some((p) => p.path === fs.realpathSync.native(path.join(folder, "config.json"))));
  } finally {
    if (made) fs.rmSync(folder, { recursive: true, force: true });
  }
});

test("where it keeps the sign-ins of its connections is private too", () => {
  const folder = path.join(home, "copilot-home");
  fs.mkdirSync(path.join(folder, "mcp-oauth-config"), { recursive: true });
  fs.writeFileSync(path.join(folder, "mcp-oauth-config", "token.json"), "{}");
  store.saveSettings({ tools: { copilot: { env: { COPILOT_HOME: folder } } } });
  try {
    assert.ok(keptPrivate(path.join(folder, "mcp-oauth-config", "token.json")));
    assert.ok(!keptPrivate(path.join(folder, "logs", "x.log")));
  } finally {
    store.saveSettings({ tools: {} });
  }
});

test("a command that gets to this app's keys is refused by whatever path it takes", { skip: process.platform === "win32" }, () => {
  const project = path.join(home, "projects", "general", "files");
  fs.mkdirSync(project, { recursive: true });
  fs.mkdirSync(APP, { recursive: true });
  fs.writeFileSync(path.join(APP, "settings.json"), "{}");
  fs.writeFileSync(path.join(project, "a.txt"), "a");
  fs.symlinkSync(path.join(APP, "settings.json"), path.join(project, "link.json"));
  try {
    for (const command of [`cat ${path.join(APP, "settings.json")}`, "cat link.json", "cat *.json", `cat ${home}/.a*/settings.json`, `cd ${home} && cat .app/settings.json`, "cp link.json copy.json"]) {
      assert.equal(reachOfCommand(command, project), "private", command);
    }
    assert.equal(reachOfCommand("cat a.txt", project), "inside");
    assert.equal(reachOfCommand("cat /etc/hosts", project), "unsure");
  } finally {
    fs.rmSync(path.join(project, "link.json"));
  }
});

test("a tool counts as this app's own only when the hub gave it to that very answer", () => {
  // Nothing was handed out in this test, so no name is good enough, however it is spelled.
  assert.equal(wasOffered("t1", "copilot", "memory_save"), false);
});

test("this app's tools are known by the name Copilot gives them", () => {
  assert.ok(isOurs("bubbles-memory_save"));
  assert.equal(bareName("bubbles-browser_click"), "browser_click");
  assert.equal(describe("bubbles-memory_save", { text: "Likes tea" }).source, "memory");
  assert.ok(!isOurs("github-create_issue"));
  assert.ok(!isOurs("bubblesome-tool"));
});

test("Copilot is an extra line with GitHub's own commands, and none that signs out", () => {
  assert.equal(PROVIDERS.at(-1), "copilot");
  assert.equal(PROVIDER_NAME.copilot, "Copilot");
  assert.ok(BY_HAND.includes("copilot"), "it joins At once, In turns and a swarm only when turned on");
  assert.deepEqual([COMMANDS.copilot.signIn, COMMANDS.copilot.update, COMMANDS.copilot.signOut], ["copilot login", "copilot update", undefined]);
  assert.match(COMMANDS.copilot.install, /^(winget install GitHub\.Copilot|curl -fsSL https:\/\/gh\.io\/copilot-install \| bash)$/);
});
