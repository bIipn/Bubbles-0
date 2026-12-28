#!/usr/bin/env node
// bubbles: starts the app on this computer and opens it in your browser.
// The desktop app does the same job with a window of its own.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const here = import.meta.dirname;
const { version } = JSON.parse(fs.readFileSync(path.join(here, "..", "package.json"), "utf8"));
const args = process.argv.slice(2);
const value = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);

if (args.includes("--help") || args.includes("-h")) {
  console.log(`Bubbles ${version}
One chat, four AI models, on the plans you already have.

  bubbles              start it and open it in your browser
  bubbles --no-open    start it without opening a browser
  bubbles --port 4200  use another port (4141 if left out)
  bubbles check        look this computer over: what's ready, and what isn't
  bubbles --version

It listens on this computer only, until you turn Devices on in the app.
Chats, memory and sign-ins are kept in
${process.env.BUBBLES_HOME ?? "~/Bubbles"}. Set BUBBLES_HOME to keep them somewhere else.`);
  process.exit(0);
}
if (args.includes("--version") || args.includes("-v")) {
  console.log(version);
  process.exit(0);
}

const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 18)) {
  console.error(`Bubbles needs Node 22.18 or newer. This is Node ${process.versions.node}.`);
  process.exit(1);
}
const checking = args[0] === "check";
// The check-up starts the app out of the way, asks it, and closes it again.
const port = Number(value("--port") ?? (checking ? 4199 : (process.env.PORT ?? 4141)));
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error("That isn't a port number.");
  process.exit(1);
}

// Installed, the built server sits next to this file's folder. In the source folder, it's where "npm run bundle" leaves it.
const server = [path.join(here, "..", "server", "server.js"), path.join(here, "..", ".next", "standalone", "server.js")].find((f) => fs.existsSync(f));
if (!server) {
  console.error('The app hasn\'t been built yet. Run "npm run bundle" first.');
  process.exit(1);
}

const address = `http://127.0.0.1:${port}`;
const busy = await fetch(address, { signal: AbortSignal.timeout(1500) }).then(() => true, () => false);
if (busy) {
  console.error(`Something is already using port ${port}. If it's Bubbles, it's open at ${address}. If not, try: bubbles --port ${port + 1}`);
  process.exit(1);
}

Object.assign(process.env, { PORT: String(port), HOSTNAME: "127.0.0.1", NODE_ENV: "production" });
await import(new URL(`file://${server.replaceAll("\\", "/").replace(/^([A-Za-z]:)/, "/$1")}`).href);

for (const until = Date.now() + 60_000; Date.now() < until; await new Promise((r) => setTimeout(r, 150))) {
  if (await fetch(address, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false)) break;
}
if (checking) {
  const found = await fetch(`${address}/api/checkup`, { signal: AbortSignal.timeout(90_000) }).then((r) => r.json(), (e) => ({ error: String(e) }));
  console.log(`\n${found.report ?? found.error ?? "The check-up didn't answer."}\n`);
  process.kill(process.pid, "SIGTERM");
  setTimeout(() => process.exit(found.report ? 0 : 1), 3000);
  await new Promise(() => {});
}
console.log(`\nBubbles is open at ${address}\nPress Ctrl+C to close it.\n`);

if (!args.includes("--no-open")) {
  const [program, ...rest] = process.platform === "darwin" ? ["open", address] : process.platform === "win32" ? ["cmd", "/d", "/c", "start", "", address] : ["xdg-open", address];
  // No browser to open, as on a server, is fine: the address is printed above.
  spawn(program, rest, { stdio: "ignore", detached: true }).on("error", () => {}).unref();
}
