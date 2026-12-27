// npm run check: says what is ready on this computer, and what to do about the rest.
import fs from "node:fs";
import path from "node:path";

const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 18)) {
  console.log(`\nNode ${process.versions.node} is too old. Get 22.18 or newer from https://nodejs.org, then run this again.\n`);
  process.exit(1);
}

const { PROVIDER_NAME } = await import("../src/shared/types.ts");
const { allStatuses } = await import("../src/server/status.ts");
const { closePrograms } = await import("../src/server/providers/common.ts");

const say = (name, state) => console.log(`  ${name.padEnd(9)}${state}`);
const then = (line) => console.log(`${" ".repeat(11)}${line}`);

console.log("\nLooking at what's set up. This takes a few seconds.\n");
say("Node", `ready, version ${process.versions.node}`);

const chrome = {
  darwin: ["/Applications/Google Chrome.app", path.join(process.env.HOME ?? "", "Applications/Google Chrome.app")],
  win32: ["PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA"].map((k) => path.join(process.env[k] ?? "", "Google/Chrome/Application/chrome.exe")),
  linux: ["/opt/google/chrome/chrome", "/usr/bin/google-chrome"],
}[process.platform];
if (chrome?.some((p) => fs.existsSync(p))) say("Chrome", "ready");
else {
  say("Chrome", "not found. Only the shared browser needs it.");
  then("https://www.google.com/chrome");
}

let ready = 0;
for (const a of await allStatuses(true)) {
  if (a.state === "ready") {
    ready++;
    say(PROVIDER_NAME[a.id], ["ready", a.plan].filter(Boolean).join(", "));
    continue;
  }
  say(PROVIDER_NAME[a.id], { missing: "not installed", signed_out: "not signed in", needs_key: "needs a free key" }[a.state] ?? "needs a look");
  if (a.state === "needs_key") then("Add it in the app, under Gemini. You can do that later.");
  else if (a.state === "error") then(a.help ?? "");
  for (const step of a.commands ?? []) then(step.command);
}

console.log(ready ? "\nOne model is enough to start. The rest can wait.\n" : "\nSet up at least one of these, then run this again.\n");
closePrograms();
process.exit(0);
