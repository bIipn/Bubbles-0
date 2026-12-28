// npm run check: looks this computer over and says what is ready, and what to do
// about the rest. The same check-up the app shows under Check-up.
const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 18)) {
  console.log(`\nNode ${process.versions.node} is too old. Get 22.18 or newer from https://nodejs.org, then run this again.\n`);
  process.exit(1);
}

console.log("\nLooking at what's set up. This takes a few seconds.\n");
const { checkup } = await import("../src/server/checkup.ts");
const { closeComputer } = await import("../src/server/computer.ts");
const { closePrograms } = await import("../src/server/providers/common.ts");

const found = await checkup();
console.log(`${found.report}\n`);
const ready = found.lines.filter((l) => ["Claude", "ChatGPT", "Grok", "Gemini", "Local models", "Copilot"].includes(l.name) && l.state === "good").length;
console.log(ready ? "One model is enough to start. The rest can wait.\n" : "Set up at least one model, then run this again.\n");

// On GitHub, what a real Mac, PC or Linux machine says is kept as a note on the run.
if (process.env.GITHUB_ACTIONS) {
  const { here, note } = await import("./notes.mjs");
  note("notice", `Check-up on ${here}`, found.report);
}
closePrograms();
closeComputer();
process.exit(0);
