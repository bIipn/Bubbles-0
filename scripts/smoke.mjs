// Opens the real desktop app the way a person would, and checks that it comes up.
//
//   node scripts/smoke.mjs                  the app packed in dist/, for this system
//   node scripts/smoke.mjs --installed      the app where the installer put it
//   node scripts/smoke.mjs --app <program>  any other copy
//
// Add what else to try:
//   --update        puts out a stand-in release on this computer, and has the app find it, fetch it, switch to it,
//                   and still be on it when opened again
//   --bad           two stand-in releases that don't work: one that doesn't start, one that starts and shows
//                   nothing. Each has to be taken back, with the app carrying on with what it had
//   --from-github   looks for updates where a real install does. With --expect 0.4.1, that's where it has to end up
//
// Every run uses a profile and a Bubbles folder of its own, so nothing real is touched.
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import packs from "../desktop/pack.cjs";
import updates from "../desktop/updater.cjs";
import { about, writeFeed } from "./feed.mjs";
import { here, note } from "./notes.mjs";

const root = path.join(import.meta.dirname, "..");
const args = process.argv.slice(2);
const has = (name) => args.includes(name);
const value = (name) => (has(name) ? args[args.indexOf(name) + 1] : undefined);
const [MAC, WINDOWS, LINUX] = ["darwin", "win32", "linux"].map((s) => process.platform === s);

function findApp() {
  const arm = process.arch === "arm64";
  if (value("--app")) return value("--app");
  if (has("--installed")) {
    const places = MAC
      ? ["/Applications/Bubbles.app/Contents/MacOS/Bubbles", path.join(os.homedir(), "Applications/Bubbles.app/Contents/MacOS/Bubbles")]
      : WINDOWS
        ? [path.join(process.env.LOCALAPPDATA ?? "", "Programs", "Bubbles", "Bubbles.exe"), path.join(process.env.PROGRAMFILES ?? "", "Bubbles", "Bubbles.exe")]
        : ["/opt/Bubbles/bubbles", path.join(os.homedir(), ".local/share/bubbles/bubbles")];
    return places.find((p) => fs.existsSync(p)) ?? places[0];
  }
  const dist = path.join(root, "dist");
  if (MAC) return path.join(dist, arm ? "mac-arm64" : "mac", "Bubbles.app", "Contents", "MacOS", "Bubbles");
  if (WINDOWS) return path.join(dist, arm ? "win-arm64-unpacked" : "win-unpacked", "Bubbles.exe");
  return path.join(dist, arm ? "linux-arm64-unpacked" : "linux-unpacked", "bubbles");
}

const exe = findApp();
if (!fs.existsSync(exe)) {
  note("error", `The app isn't there to open on ${here}`, exe);
  process.exit(1);
}
/** The server the app came with. An update is made from it, with a later number on it. */
const builtIn = MAC ? path.join(path.dirname(exe), "..", "Resources", "server") : path.join(path.dirname(exe), "resources", "server");

const work = fs.mkdtempSync(path.join(os.tmpdir(), "bubbles-smoke-"));
const profile = path.join(work, "profile");
const home = path.join(work, "home");
let runs = 0;

/** Opens the app and waits for it to say how it went. */
function open(env = {}) {
  const report = path.join(work, `report-${++runs}.json`);
  // Unpacked from a build, Linux has nothing set up for the app's sandbox yet. An installed copy has, and is run as it is.
  const flags = LINUX && (!has("--installed") || process.getuid?.() === 0) ? ["--no-sandbox"] : [];
  // On a Linux machine with no screen, one is made for it.
  const [program, first] = LINUX && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY ? ["xvfb-run", ["-a", "-s", "-screen 0 1440x900x24", exe]] : [exe, []];
  const full = { ...process.env, BUBBLES_HOME: home, BUBBLES_PROFILE: profile, BUBBLES_SMOKE: report, BUBBLES_HELLO_MS: "6000", ...env };
  delete full.ELECTRON_RUN_AS_NODE;
  return new Promise((resolve) => {
    const child = spawn(program, [...first, ...flags], { env: full, stdio: ["ignore", "inherit", "inherit"] });
    const late = setTimeout(() => child.kill("SIGKILL"), 6 * 60_000);
    child.once("error", (e) => (clearTimeout(late), resolve({ ok: false, problem: `It couldn't be opened: ${e.message}` })));
    child.once("exit", (code, signal) => {
      clearTimeout(late);
      let said;
      try {
        said = JSON.parse(fs.readFileSync(report, "utf8"));
      } catch {
        said = { ok: false, problem: `It closed without saying how it went (${signal ?? `code ${code}`}).` };
      }
      resolve(said);
    });
  });
}

/** A release that exists only on this computer: the list and the file the app fetches, served from here. */
async function standIn(version, serverDir) {
  const dir = fs.mkdtempSync(path.join(work, "release-"));
  const { shell } = about(root);
  fs.writeFileSync(path.join(dir, "bubbles-server.pack"), packs.pack(serverDir, { version, shell }).data);
  const server = http.createServer((req, res) => {
    const file = path.join(dir, path.basename(new URL(req.url, "http://x").pathname));
    if (!fs.existsSync(file)) return void res.writeHead(404).end();
    res.writeHead(200, { "content-length": fs.statSync(file).size });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  writeFeed(dir, { version, shell, base, notes: "A stand-in release, made by the checks." });
  return { feed: `${base}latest.json`, close: () => server.close() };
}

/** A server that isn't one, with enough in it to pass for an update by its size. */
function brokenServer(code) {
  const dir = fs.mkdtempSync(path.join(work, "broken-"));
  fs.writeFileSync(path.join(dir, "server.js"), code);
  // Random, so it doesn't compress down to less than an update could be.
  fs.writeFileSync(path.join(dir, "filler.bin"), crypto.randomBytes(6000));
  return dir;
}

const bump = (version, by) => version.replace(/\d+$/, (n) => String(Number(n) + by));
const failures = [];
const expect = (ok, what) => {
  console.log(`  ${ok ? "ok  " : "FAIL"}  ${what}`);
  if (!ok) failures.push(what);
};
const summary = (r) => `app ${r.app}, server ${r.server} (${r.source === "update" ? "an update" : "the one it came with"}), Electron ${r.electron}`;

// ── 1. It opens ─────────────────────────────────────────────────────────────

console.log(`\nOpening ${exe}\n`);
const first = await open(has("--from-github") ? { BUBBLES_SMOKE_UPDATE: "1", BUBBLES_FEED: "" } : { BUBBLES_FEED: "http://127.0.0.1:9/latest.json" });
if (!first.ok) {
  note("error", `Bubbles doesn't open on ${here}`, first.problem ?? JSON.stringify(first));
  process.exit(1);
}
console.log(first.checkup);
expect(/👀 Bubbles/u.test(first.title ?? ""), `its window came up: "${first.title}"`);
expect(typeof first.checkup === "string" && first.checkup.startsWith("Bubbles check-up"), "the check-up ran inside it");

let fromGitHub = "";
if (has("--from-github")) {
  const want = value("--expect");
  // A release can say that older apps need a fresh install to get it. Then that is what has to happen here.
  if (updates.newer(about(root).shell, first.app)) {
    expect(first.steps?.[0] === "reinstall" && first.server === first.before, `the app ${first.app} is too old for this release, and said it needs a fresh install (${first.steps?.join(", ") || "nothing"})`);
    fromGitHub = `Asked for a fresh install, as the release says older apps must: it needs the app ${about(root).shell}, and this was ${first.app}.`;
  } else {
    expect(first.steps?.join() === "available,ready", `it found the release on GitHub and fetched it (${first.steps?.join(", ") || "nothing"}${first.problem ? `: ${first.problem}` : ""})`);
    if (want) expect(first.server === want && first.source === "update", `it switched from ${first.before} to ${want} (it's on ${first.server})`);
    const again = await open({ BUBBLES_FEED: "http://127.0.0.1:9/latest.json" });
    expect(again.ok && again.server === first.server && again.source === "update", `opened again, it's still on ${first.server}`);
    fromGitHub = `Updated itself from GitHub: ${first.before} to ${first.server}.`;
  }
}

// ── 2. It updates itself ────────────────────────────────────────────────────

let now = first.server;
if (has("--update")) {
  const next = bump(first.server, 1);
  const release = await standIn(next, builtIn);
  const r = await open({ BUBBLES_SMOKE_UPDATE: "1", BUBBLES_FEED: release.feed });
  expect(r.ok && r.steps?.join() === "available,ready", `it found ${next} and fetched it (${r.steps?.join(", ") || r.problem})`);
  expect(r.server === next && r.source === "update" && r.before === first.server, `it switched from ${first.server} to ${next} without being closed`);
  expect(!r.wentBack, "and nothing was taken back");
  const again = await open({ BUBBLES_FEED: release.feed });
  expect(again.ok && again.server === next && again.source === "update", `opened again, it starts on ${next}`);
  release.close();
  now = again.ok ? again.server : now;
}

// ── 3. An update that doesn't work is taken back ────────────────────────────

if (has("--bad")) {
  const dead = bump(now, 5);
  const one = await standIn(dead, brokenServer("process.exit(3);\n"));
  const r = await open({ BUBBLES_SMOKE_UPDATE: "1", BUBBLES_FEED: one.feed });
  expect(r.ok && r.wentBack?.version === dead, `an update that doesn't start (${dead}) was taken back${r.wentBack ? "" : ` (${r.steps?.join(", ")}${r.problem ? `: ${r.problem}` : ""})`}`);
  expect(r.server === now, `and it carried on with ${now}`);
  one.close();

  const blank = bump(now, 6);
  const quiet = `const http = require("node:http");
http.createServer((_req, res) => res.end("<title>Nothing here</title>")).listen(Number(process.env.PORT), "127.0.0.1");
process.parentPort?.on("message", () => process.exit(0));
`;
  const two = await standIn(blank, brokenServer(quiet));
  const s = await open({ BUBBLES_SMOKE_UPDATE: "1", BUBBLES_FEED: two.feed });
  expect(s.ok && s.wentBack?.version === blank, `an update that starts and shows nothing (${blank}) was taken back${s.wentBack?.version === blank ? "" : ` (${s.steps?.join(", ")}${s.problem ? `: ${s.problem}` : ""})`}`);
  expect(s.server === now, `and it carried on with ${now}`);
  two.close();

  const after = await open({ BUBBLES_FEED: "http://127.0.0.1:9/latest.json" });
  expect(after.ok && after.server === now, `opened again, it's on ${now}`);
}

fs.rmSync(work, { recursive: true, force: true });
if (failures.length) {
  note("error", `Bubbles opens on ${here}, but not all of it works`, failures.join("\n"));
  process.exit(1);
}
note("notice", `Bubbles opens on ${here}`, `${summary(first)}${has("--update") ? "\nFound an update, fetched it, switched to it, and stayed on it." : ""}${has("--bad") ? "\nTook back an update that didn't start, and one that showed nothing." : ""}${fromGitHub ? `\n${fromGitHub}` : ""}\n\n${first.checkup}`);
console.log("\nAll good.\n");
