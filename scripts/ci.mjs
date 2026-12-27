// node scripts/ci.mjs "Tests" npm test
// Runs one step of the checks on GitHub. When the step fails, the end of what it
// printed goes on the run as a note that can be read from the list of checks,
// on a phone too, without opening the full log.
import { spawn } from "node:child_process";
import os from "node:os";

const [title, ...command] = process.argv.slice(2);
if (!title || !command.length) {
  console.error('Use it like this: node scripts/ci.mjs "Tests" npm test');
  process.exit(2);
}

/** How GitHub wants a note's text written: on one line, with these three spelled out. */
const text = (s) => s.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
const label = (s) => text(s).replaceAll(":", "%3A").replaceAll(",", "%2C");
export const note = (kind, heading, body) => console.log(`::${kind} title=${label(heading)}::${text(body)}`);

const where = `${{ darwin: "Mac", win32: "Windows", linux: "Linux" }[process.platform] ?? process.platform} ${os.arch()}`;
const started = Date.now();
let printed = "";
const keep = (stream) => (data) => {
  stream.write(data);
  printed = (printed + data).slice(-60_000);
};

// On Windows npm is a script and not a program, so there it goes through the shell, as one line.
const plainWord = /^[\w./:=@\\-]+$/;
const child =
  process.platform === "win32"
    ? spawn(command.map((c) => (plainWord.test(c) ? c : `"${c.replaceAll('"', '\\"')}"`)).join(" "), { shell: true, stdio: ["inherit", "pipe", "pipe"] })
    : spawn(command[0], command.slice(1), { stdio: ["inherit", "pipe", "pipe"] });
child.stdout.on("data", keep(process.stdout));
child.stderr.on("data", keep(process.stderr));
child.on("error", (e) => {
  note("error", `${title} couldn't start on ${where}`, String(e));
  process.exit(1);
});
child.on("close", (code, signal) => {
  const took = `${Math.round((Date.now() - started) / 1000)} s`;
  if (code === 0) return console.log(`\n${title}: done in ${took}`);
  // Without the colours and the lines that only draw progress.
  const plain = printed.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").replace(/\r(?!\n)/g, "\n");
  const how = `${signal ? `Stopped by ${signal}` : `Ended with code ${code}`} after ${took}.`;
  // The tests list what failed at the end. Each one gets a note of its own, so none is cut off.
  const failing = plain.split(/\n✖ failing tests:\n/)[1];
  if (failing) {
    const each = failing.split(/\n(?=test at )/).map((t) => t.trim()).filter(Boolean);
    for (const t of each.slice(0, 9)) note("error", `${title} failed on ${where}: ${t.split("\n")[1]?.replace(/^✖ /, "").replace(/ \([\d.]+ms\)$/, "") ?? "a test"}`, t.slice(0, 3500));
    if (each.length > 9) note("error", `${title} failed on ${where}`, `${how}\n\nAnd ${each.length - 9} more:\n${each.slice(9).map((t) => t.split("\n")[1] ?? t).join("\n")}`);
    process.exit(code || 1);
  }
  const lines = plain.split("\n").map((l) => l.trimEnd()).filter((l, i, all) => l || all[i - 1]);
  note("error", `${title} failed on ${where}`, `${how}\n\n${lines.slice(-70).join("\n").slice(-6000)}`);
  process.exit(code || 1);
});
