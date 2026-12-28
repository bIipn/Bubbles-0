// The app's own rules, tested without any model. Run with: npm test
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import updates from "../desktop/updater.cjs";
import type { Approval, Message } from "../src/shared/types.ts";

process.env.BUBBLES_HOME = fs.mkdtempSync(path.join(os.tmpdir(), "bubbles-unit-"));
const files = await import("../src/server/files.ts");
const memory = await import("../src/server/memory.ts");
const store = await import("../src/server/store.ts");
const { splitCommand, whichBrowser } = await import("../src/server/connections.ts");
const { describe, moreAboutPage, readable } = await import("../src/server/describe.ts");
const { editKey, withoutComputer } = await import("../src/server/events.ts");
const { blank } = await import("../src/server/privacy.ts");
const { turnPrompt } = await import("../src/server/prompt.ts");
const { bareCommand } = await import("../src/server/providers/codex.ts");
const { allSteps, olderThan, privatePlaces, rulePath, toolEnv } = await import("../src/server/providers/common.ts");
const { VERSION } = await import("../src/shared/version.ts");
const { asRequest } = await import("../src/shared/words.ts");

const general = store.listProjects()[0]!;
const save = (text: string, topic = "Preferences") => memory.saveFact({ text, topic, scope: "everywhere", projectId: general.id, by: "Claude" });

test("memory keeps one copy of a fact, with who saved it", () => {
  assert.deepEqual(save("Wants yes or no first"), { file: "preferences.md", already: false });
  assert.equal(save("wants YES or no first").already, true);
  const text = fs.readFileSync(path.join(files.MEMORY, "preferences.md"), "utf8");
  assert.match(text, /^# Preferences\n\n- Wants yes or no first <!-- Claude, \d{4}-\d\d-\d\d -->\n$/);
});

test("memory can be searched, corrected and forgotten", () => {
  save("Drives a Ranger", "About me");
  assert.deepEqual(memory.searchMemory("what truck, a ranger?", general.id), ["[About me] Drives a Ranger"]);
  memory.changeFact("Ranger", "Drives a Tacoma", general.id, "Grok");
  assert.match(memory.memoryToPaste(general.id), /Drives a Tacoma/);
  assert.equal(memory.forgetFact("Tacoma", general.id), "Drives a Tacoma");
  assert.equal(memory.searchMemory("Tacoma", general.id).length, 0);
});

test("memory refuses secrets", () => {
  for (const secret of ["My password is hunter2", "Key: sk-abcdefghijklmnop1234", "Card 4111 1111 1111 1111", "SSN 123-45-6789"]) {
    assert.throws(() => save(secret), /Not saved/, secret);
  }
  assert.doesNotThrow(() => save("Invoice 4111 1111 1111 1112 was paid"), "an ordinary long number is fine");
});

test("a project can't reach outside its folder, or into the app's own", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "bubbles-root-"));
  // Windows only lets some accounts make links. Where it can't be made, there is nothing to get out through.
  const linked = (() => {
    try {
      fs.symlinkSync(os.tmpdir(), path.join(root, "way-out"), "dir");
      return fs.lstatSync(path.join(root, "way-out")).isSymbolicLink();
    } catch {
      return false;
    }
  })();
  assert.equal(await files.resolveInside(root, "a/b.txt"), path.join(fs.realpathSync.native(root), "a", "b.txt"));
  await assert.rejects(files.resolveInside(root, "../x"), /outside/);
  if (linked) await assert.rejects(files.resolveInside(root, "way-out/x"), /outside/);
  else assert.ok(process.platform === "win32", "links can always be made on a Mac and on Linux");
  await assert.rejects(files.resolveInside(root, "/etc/hosts"), /outside/);
  store.saveSettings({ geminiKey: "test" });
  await assert.rejects(files.resolveInside(files.ROOT, ".app/settings.json"), /sign-ins/);
});

test("the app's own folder is known by every path that leads to it", () => {
  store.saveSettings({ geminiKey: "test" });
  const inside = path.join(files.APP, "settings.json");
  assert.ok(files.isPrivate(inside));
  assert.ok(files.isPrivate(fs.realpathSync.native(inside)), "by where it really is: a Mac keeps this folder behind a link, and Windows may write a short name");
  assert.ok(files.isPrivate(path.join(files.APP, "not-there-yet.json")));
  assert.ok(files.isPrivate(path.join(fs.realpathSync.native(files.APP), "not-there-yet.json")));
  assert.ok(!files.isPrivate(path.join(files.ROOT, "projects", "general", "notes.md")));
  assert.ok(!files.isPrivate(`${files.APP}-backup`), "a folder that only starts with the same letters is another folder");
  // Through a link made later, too.
  const door = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "bubbles-door-")), "in");
  try {
    fs.symlinkSync(files.ROOT, door, "dir");
  } catch {
    return; // Windows only lets some accounts make links.
  }
  assert.ok(files.isPrivate(path.join(door, ".app", "settings.json")));
  assert.ok(files.isPrivate(path.join(door, ".accounts", "claude", "x", ".credentials.json")));
  assert.ok(!files.isPrivate(path.join(door, "memory", "work.md")));
});

test("every tool is told to stay out of the app's own folder", () => {
  assert.ok(privatePlaces().some((p) => p.path === files.APP && p.folder));
});

test("keys that would bill separately never reach a tool", () => {
  process.env.ANTHROPIC_API_KEY = "test";
  process.env.OPENAI_API_KEY = "test";
  process.env.XAI_API_KEY = "test";
  for (const id of ["claude", "chatgpt", "grok"] as const) {
    assert.deepEqual(Object.keys(toolEnv(id)).filter((k) => /API_KEY/.test(k)), []);
  }
});

test("unless the person chose to pay per message, and then only that tool's own key", () => {
  store.saveSettings({ tools: { chatgpt: { payPerUse: true } } });
  assert.deepEqual(Object.keys(toolEnv("chatgpt")).filter((k) => /API_KEY/.test(k)), ["OPENAI_API_KEY"]);
  assert.deepEqual(Object.keys(toolEnv("claude")).filter((k) => /API_KEY/.test(k)), []);
  store.saveSettings({ tools: {} });
  assert.deepEqual(Object.keys(toolEnv("chatgpt")).filter((k) => /API_KEY/.test(k)), []);
});

test("the desktop app's own settings stay out of the tools it starts", () => {
  Object.assign(process.env, { ELECTRON_RUN_AS_NODE: "1", BUBBLES_KEY: "k", BUBBLES_NODE: "/x" });
  assert.deepEqual(Object.keys(toolEnv("claude")).filter((k) => /ELECTRON|BUBBLES/.test(k)), []);
  for (const k of ["ELECTRON_RUN_AS_NODE", "BUBBLES_KEY", "BUBBLES_NODE"]) delete process.env[k];
});

test("rules name a folder the way each tool reads them, on Windows too", () => {
  assert.equal(rulePath("/Users/ev/.ssh", "claude", false), "//Users/ev/.ssh");
  assert.equal(rulePath("/Users/ev/.ssh", "grok", false), "/Users/ev/.ssh");
  assert.equal(rulePath("C:\\Users\\Ev\\Bubbles\\.app", "claude", true), "//c/Users/Ev/Bubbles/.app");
  assert.equal(rulePath("C:\\Users\\Ev\\Bubbles\\.app", "grok", true), "C:/Users/Ev/Bubbles/.app");
});

test("the shared browser uses what's installed", () => {
  const has = (...paths: string[]) => (p: string) => paths.includes(p.replaceAll("\\", "/"));
  const win = { PROGRAMFILES: "C:/Program Files", "PROGRAMFILES(X86)": "C:/Program Files (x86)" };
  assert.deepEqual(whichBrowser(has("C:/Program Files/Google/Chrome/Application/chrome.exe"), "win32", win), ["--browser", "chrome"]);
  assert.deepEqual(whichBrowser(has("C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"), "win32", win), ["--browser", "msedge"]);
  assert.deepEqual(whichBrowser(has("/Applications/Microsoft Edge.app"), "darwin", {}), ["--browser", "msedge"]);
  assert.deepEqual(whichBrowser(has("/snap/bin/chromium"), "linux", {}), ["--browser", "chrome", "--executable-path", "/snap/bin/chromium"]);
  assert.deepEqual(whichBrowser(has(), "linux", {}), ["--browser", "chrome"]);
});

test("only the companies' own commands can be run for the person", () => {
  const steps = allSteps();
  // Ollama, which runs the models that live on this computer, has an install line and nothing to sign in to.
  // Copilot CLI has no command that signs out. That is done from inside it.
  const own = ["chatgpt", "claude", "grok"].flatMap((t) => ["install", "signIn", "signOut", "update"].map((w) => `${t}:${w}`));
  assert.deepEqual(Object.keys(steps).sort(), [...own, "copilot:install", "copilot:signIn", "copilot:update", "local:install"].sort());
  assert.equal(steps["claude:signIn"], "claude auth login");
  assert.equal(steps["copilot:signIn"], "copilot login");
  for (const command of Object.values(steps)) {
    assert.match(command, /^(claude|codex|grok|copilot) \w+( \w+)?$|https:\/\/(claude\.ai|chatgpt\.com\/codex|x\.ai\/cli|ollama\.com)\/install\.(sh|ps1)|^winget install GitHub\.Copilot$|^curl -fsSL https:\/\/gh\.io\/copilot-install \| bash$/);
  }
});

test("the version is the same everywhere", () => {
  const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
  assert.equal(VERSION, pkg.version);
  // The oldest desktop app that can take this version as an update. It can't be newer than the version itself.
  assert.match(pkg.bubbles.needsApp, /^\d+\.\d+\.\d+$/);
  assert.ok(!updates.newer(pkg.bubbles.needsApp, pkg.version));
  // The desktop app shows its own version in the About box and in every download's name.
  assert.equal(VERSION, JSON.parse(fs.readFileSync("desktop/package.json", "utf8")).version);
});

test("'always' covers the project's folder and nothing else", () => {
  const root = path.join(os.tmpdir(), "project");
  assert.equal(editKey(root, ["a.txt", path.join(root, "src/b.ts")]), "edit");
  for (const file of ["../a.txt", "/etc/hosts", ".git/hooks/pre-commit", "src/.env/x", undefined]) {
    assert.equal(editKey(root, ["a.txt", file]), undefined, String(file));
  }
  assert.equal(editKey(root, []), undefined);
});

test("a file in the project that is a link to somewhere else isn't covered by 'always'", { skip: process.platform === "win32" }, () => {
  const top = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "bubbles-unit-")));
  const [project, elsewhere] = [path.join(top, "project"), path.join(top, "elsewhere")];
  fs.mkdirSync(path.join(project, "src"), { recursive: true });
  fs.mkdirSync(elsewhere);
  fs.writeFileSync(path.join(elsewhere, "profile"), "x");
  fs.symlinkSync(path.join(elsewhere, "profile"), path.join(project, "notes.txt"));
  fs.symlinkSync(elsewhere, path.join(project, "shared"));
  // A link that stays in the project is an ordinary file of it.
  fs.writeFileSync(path.join(project, "src", "real.txt"), "x");
  fs.symlinkSync(path.join(project, "src", "real.txt"), path.join(project, "same.txt"));
  try {
    assert.equal(editKey(project, ["src/real.txt"]), "edit");
    assert.equal(editKey(project, ["same.txt"]), "edit");
    assert.equal(editKey(project, ["new.txt"]), "edit");
    assert.equal(editKey(project, ["notes.txt"]), undefined);
    assert.equal(editKey(project, ["shared/profile"]), undefined);
    assert.equal(editKey(project, ["shared/new.txt"]), undefined);
  } finally {
    fs.rmSync(top, { recursive: true, force: true });
  }
});

test("what's typed in private boxes is blanked out", () => {
  const page = [
    '- textbox "Email" [ref=e1]: me@example.com',
    '- textbox "Password" [active] [ref=e2]: hunter2',
    '- textbox "Contraseña" [ref=e3]: secreto99',
    '- textbox "Security code" [ref=e4]:',
    "  - /placeholder: 123",
    "  - text: 987",
    '- textbox "City" [ref=e5]: Lodi',
    '- paragraph [ref=e6]: "Your password was secreto99"',
  ].join("\n");
  const seen = blank(page, new Set(["e3"]), ["secreto99"]);
  for (const secret of ["hunter2", "secreto99", "987"]) assert.ok(!seen.includes(secret), secret);
  for (const kept of ["me@example.com", "Lodi", "/placeholder: 123", '"Password"']) assert.ok(seen.includes(kept), kept);
});

test("a model is only told what it missed", () => {
  const m = (role: "user" | "assistant", text: string, provider?: Message["provider"]): Message => ({
    id: text, role, createdAt: "", provider, parts: [{ type: "text", text }],
  });
  const told = turnPrompt({ text: "And now?", unseen: [m("user", "First question"), m("assistant", "First answer", "grok")] });
  assert.match(told, /Person:\nFirst question\n\nGrok:\nFirst answer/);
  assert.match(told, /The person's new message:\nAnd now\?$/);
  assert.equal(turnPrompt({ text: "And now?", unseen: [] }), "And now?");

  const long = turnPrompt({ text: "x", unseen: [m("user", "old ".repeat(20_000)), m("user", "newest")] });
  assert.ok(long.length < 70_000 && long.includes("newest") && long.includes("chat_history"));
});

test("a question shows all of what a tool was given, in words", () => {
  assert.equal(readable({ to: ["dana@example.com", "li@example.com"], subject: "Hi", replyToId: 7, is_draft: false }), "to: dana@example.com, li@example.com\nsubject: Hi\nreply to id: 7\nis draft: false");
  // A long text can't pass one of its lines off as another field.
  assert.equal(readable({ body: "Hello\nto: someone else", to: "dana@example.com" }), "body:\n  Hello\n  to: someone else\nto: dana@example.com");
  assert.equal(readable({}), undefined);
  assert.equal(moreAboutPage({ element: "Pay now", target: "e12" }), undefined);
  assert.equal(moreAboutPage({ element: "Colour", target: "e12", values: ["Blue"], doubleClick: true }), "values: Blue\ndouble click: true");
  assert.equal(describe("browser_type", { element: "Search", target: "e3", text: "bikes", submit: true }).detail, "bikes\n(and then Enter)");
});

test("a phone that may not see the computer gets the question without the picture", () => {
  const screen = { picture: "data:image/jpeg;base64,AA", width: 10, height: 10 };
  const ask = (of: "browser" | "computer"): Approval => ({ id: of, threadId: "t", provider: "claude", title: "Click it", canRemember: true, screen: { of, ...screen } });
  const seen = withoutComputer({ type: "approval", approval: ask("computer") });
  assert.deepEqual(seen, { type: "approval", approval: { id: "computer", threadId: "t", provider: "claude", title: "Click it", canRemember: true } });
  assert.deepEqual(withoutComputer({ type: "approval", approval: ask("browser") }), { type: "approval", approval: ask("browser") });
  assert.doesNotMatch(JSON.stringify(withoutComputer({ type: "snapshot", approvals: [ask("computer")] } as never)), /base64/);
});

test("small readings", () => {
  assert.deepEqual(splitCommand(`npx -y "my server" --flag='a b'`), ["npx", "-y", "my server", "--flag=a b"]);
  assert.equal(bareCommand("/bin/zsh -lc 'npm test'"), "npm test");
  assert.equal(bareCommand(`"C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -NoProfile -Command "npm test"`), "npm test");
  assert.equal(bareCommand("pwsh -c 'Get-ChildItem'"), "Get-ChildItem");
  assert.equal(bareCommand("cmd.exe /d /s /c dir"), "dir");
  assert.equal(files.slug("CON"), "con-notes");
  assert.equal(files.slug("Lpt1"), "lpt1-notes");
  assert.equal(files.slug("Console"), "console");
  assert.equal(olderThan("2.1.326", "2.1.327"), true);
  assert.equal(olderThan("2.2.0", "2.1.327"), false);
  assert.equal(asRequest("Ran npm test"), "Run npm test");
});

test("a check-up's report says nothing about who or where", async () => {
  const { reportOf, scrub } = await import("../src/server/checkup.ts");
  const home = process.platform === "win32" ? "C:\\Users\\Everett" : "/Users/everett";
  const host = "Everetts-Mac-mini";
  const clean = (t: string) => scrub(t, home, host);
  assert.equal(clean(`${home}${path.sep}Bubbles can be written to`), `~${path.sep}Bubbles can be written to`);
  assert.equal(clean("signed in as ev@example.com on Everetts-Mac-mini.local"), "signed in as (an email address) on this-computer.local");
  assert.equal(clean("reachable at 192.168.1.20:4143 and 100.101.102.103"), "reachable at (an address):4143 and (an address)");
  assert.equal(clean("listening on 127.0.0.1:4141"), "listening on 127.0.0.1:4141", "this computer's own address says nothing");
  assert.equal(clean("Electron 45.8.2, Windows 10.0.26100, Chrome 131.0.6778.86"), "Electron 45.8.2, Windows 10.0.26100, Chrome 131.0.6778.86", "version numbers stay");
  assert.equal(clean("/home/sam/.config and C:\\Users\\Sam\\AppData"), "/home/(you)/.config and C:\\Users\\(you)\\AppData", "someone else's home folder is taken out too");

  const text = reportOf({
    at: "2026-12-27T12:00:00Z",
    about: ["Bubbles 0.4.0, in the desktop app 0.4.0", "macOS 15.5, Apple chip"],
    lines: [
      { name: "Claude", state: "good", says: "Ready, Max plan." },
      { name: "Grok", state: "fix", says: "Installed, but not signed in.", fix: "Run: grok login" },
      { name: "Your other devices", state: "off", says: "Not turned on." },
    ],
  });
  assert.equal(text, ["Bubbles check-up, 2026-12-27", "Bubbles 0.4.0, in the desktop app 0.4.0", "macOS 15.5, Apple chip", "", "ok  Claude: Ready, Max plan.", "FIX Grok: Installed, but not signed in.", "    Run: grok login", "-   Your other devices: Not turned on."].join("\n"));
});
