import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { CheckLine, Checkup } from "../shared/types.ts";
import { PROVIDER_NAME } from "../shared/types.ts";
import { VERSION } from "../shared/version.ts";
import { checkScreen } from "./computer.ts";
import { whichBrowser } from "./connections.ts";
import { bridgeHealth } from "./bridge.ts";
import { APP, ROOT, ensureDir } from "./files.ts";
import { phoneStatus } from "./phone.ts";
import { recentProblems } from "./problems.ts";
import type { Problem } from "./problems.ts";
import { allStatuses } from "./status.ts";
import { LINUX, MAC, SYSTEM, WINDOWS } from "./system.ts";

// The check-up: one look at everything this computer needs for the app to work,
// said in words, and as a report that can be passed on. The report is written to
// be shown to other people, so it names no person, no computer and no address.

const run = promisify(execFile);

/** Takes out what says who or where this is: the home folder, the computer's name, email and network addresses. */
export function scrub(text: string, home = os.homedir(), host = os.hostname()): string {
  let out = text;
  for (const dir of new Set([home, fs.existsSync(home) ? fs.realpathSync.native(home) : home])) {
    if (dir.length > 3) out = out.replaceAll(dir, "~").replaceAll(dir.replaceAll("\\", "/"), "~");
  }
  if (host.length > 2) out = out.replaceAll(host, "this-computer");
  return out
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "(an email address)")
    .replace(/\b\d{1,3}(\.\d{1,3}){3}\b(?!\.\d)/g, (m) => (m.startsWith("127.") ? m : "(an address)"))
    .replace(/([/\\]Users[/\\]|[/\\]home[/\\])[^/\\\s"']+/g, "$1(you)");
}

async function systemName(): Promise<string> {
  const chips: Record<string, string> = { arm64: MAC ? "Apple chip" : "ARM chip", x64: MAC ? "Intel chip" : "x64 chip" };
  const chip = chips[os.arch()] ?? os.arch();
  // Which local models fit goes by this.
  const memory = `${Math.round(os.totalmem() / 2 ** 30)} GB of memory`;
  if (MAC) {
    const version = await run("/usr/bin/sw_vers", ["-productVersion"], { timeout: 5000 }).then((r) => r.stdout.trim(), () => "");
    return `macOS ${version || `(Darwin ${os.release()})`}, ${chip}, ${memory}`;
  }
  if (WINDOWS) return `${os.version()} (${os.release()}), ${chip}, ${memory}`;
  let name = "Linux";
  try {
    name = /^PRETTY_NAME="?([^"\n]+)"?$/m.exec(fs.readFileSync("/etc/os-release", "utf8"))?.[1] ?? name;
  } catch {}
  const session = [process.env.XDG_SESSION_TYPE, process.env.ORIGINAL_XDG_CURRENT_DESKTOP ?? process.env.XDG_CURRENT_DESKTOP].filter(Boolean).join(", ");
  return `${name}, ${chip}, ${memory}${session ? `, ${session}` : ""}`;
}

function folderLine(): CheckLine {
  const name = "Your Bubbles folder";
  try {
    const probe = path.join(ensureDir(APP), `.check-${process.pid}`);
    fs.writeFileSync(probe, "ok");
    fs.rmSync(probe);
  } catch (e) {
    return { name, state: "fix", says: `${ROOT} can't be written to (${(e as NodeJS.ErrnoException).code ?? "it said no"}).`, fix: "Chats, memory and sign-ins are kept there. Check that the folder is yours to write in, or set BUBBLES_HOME to another one." };
  }
  let free = "";
  try {
    const { bavail, bsize } = fs.statfsSync(ROOT);
    const gb = (bavail * bsize) / 1e9;
    if (gb < 1) return { name, state: "fix", says: `${ROOT} can be written to, but the disk is nearly full (${gb.toFixed(1)} GB left).`, fix: "Free some space. Chats and files can't be saved on a full disk." };
    free = `, ${Math.round(gb)} GB free`;
  } catch {}
  return { name, state: "good", says: `${ROOT} can be written to${free}.` };
}

async function modelLines(): Promise<CheckLine[]> {
  const list = await allStatuses(true);
  return list.map((a): CheckLine => {
    const name = a.id === "local" ? "Local models" : PROVIDER_NAME[a.id];
    const first = a.commands?.[0]?.command;
    // Models on this computer are an extra. Not having them isn't something to fix.
    if (a.id === "local" && a.state === "ready") return { name, state: "good", says: `Ready: ${a.models.map((m) => m.id).join(", ")}.` };
    if (a.id === "local" && a.state === "missing") return { name, state: "off", says: "Not set up. They need Ollama, which you can install under Accounts." };
    // Copilot is an extra too.
    if (a.id === "copilot" && a.state === "missing") return { name, state: "off", says: "Not set up. It needs GitHub's Copilot CLI, which you can install under Accounts." };
    if (a.id === "copilot" && a.state === "signed_out") return { name, state: "off", says: "Copilot CLI is here, but not signed in. Sign in under Accounts to use it." };
    if (a.state === "needs_model") return { name, state: "off", says: "Ollama is here, but no model has been downloaded yet. Pick one under Accounts." };
    const more = (a.accounts?.length ?? 0) > 1 ? `, ${a.accounts!.length} accounts` : "";
    if (a.state === "ready") return { name, state: "good", says: `Ready${a.plan ? `, ${a.plan}` : ""}${more}${a.paying ? ", paying per message" : ""}.` };
    if (a.state === "missing") return { name, state: "fix", says: "Its tool isn't installed.", fix: first ? `Under Accounts, press Install. Or run: ${first}` : "Under Accounts, press Install." };
    if (a.state === "signed_out") return { name, state: "fix", says: "Installed, but not signed in.", fix: first ? `Under Accounts, press Sign in. Or run: ${first}` : "Under Accounts, press Sign in." };
    if (a.state === "needs_key") return { name, state: "off", says: "Needs a free key, which you can add under Accounts." };
    return { name, state: "fix", says: a.help ?? "Something is wrong with it.", fix: first ? `Try: ${first}` : undefined };
  });
}

/** Chrome, Edge or Chromium: whichever the shared browser would use. Nothing when none is installed. */
function browserFound(): string | undefined {
  let found = false;
  const args = whichBrowser((p) => {
    const there = fs.existsSync(p);
    found ||= there;
    return there;
  });
  if (!found) return undefined;
  return args.includes("msedge") ? "Edge" : args.includes("--executable-path") ? "Chromium" : "Chrome";
}

function browserLine(): CheckLine {
  const name = "Shared browser";
  const found = browserFound();
  if (!found) return { name, state: "fix", says: "No Chrome, Edge or Chromium was found.", fix: "Install Chrome from https://www.google.com/chrome. Only the shared browser needs it. Chats work without." };
  return { name, state: "good", says: `${found} is installed.` };
}

/** Linux is the one system where the kind of session decides whether the screen can be worked. */
const sessionKind = (): string | undefined => (LINUX ? process.env.XDG_SESSION_TYPE : undefined);

const NEEDS: Record<string, string> = { screen: "Screen & System Audio Recording", accessibility: "Accessibility" };

async function screenLine(): Promise<CheckLine> {
  const name = "This computer's screen";
  const r = await checkScreen().catch((e: Error) => ({ place: "screen" as const, screen: undefined, missing: [] as string[], problem: e.message, needs: undefined }));
  if (!r.screen) {
    if (r.needs === "own-desktop") return { name, state: "off", says: `This desktop doesn't let apps see or work it${sessionKind() === "wayland" ? ", because it runs Wayland" : ""}. A separate desktop for the AI still works.`, fix: "In the Screen panel, pick a desktop of its own." };
    // Not something the person can fix: that part isn't made yet for Windows on an ARM chip.
    if (WINDOWS && os.arch() !== "x64") return { name, state: "off", says: r.problem ?? "It can't be worked on Windows with an ARM chip yet. The browser can." };
    return { name, state: "fix", says: r.problem ?? "It can't be seen or worked." };
  }
  const size = `${r.screen.width} by ${r.screen.height}`;
  if (r.missing.length) {
    const what = r.missing.map((m) => NEEDS[m] ?? m).join(" and ");
    return { name, state: "fix", says: `It's there (${size}), but macOS hasn't allowed ${what} yet.`, fix: `System Settings, Privacy & Security, ${what}: turn Bubbles on, then quit Bubbles and open it again.` };
  }
  return { name, state: "good", says: `Can be seen and worked (${size}${r.place === "own" ? ", a desktop of its own" : ""}).` };
}

function devicesLine(): CheckLine {
  const name = "Your other devices";
  const p = phoneStatus();
  if (!p.on) return { name, state: "off", says: "Not turned on. Phones and other computers can't reach this one." };
  if (p.problem) return { name, state: "fix", says: p.problem };
  const ways = [...new Set(p.places.map((x) => (x.via === "tailscale" ? "Tailscale" : "the same Wi-Fi")))];
  if (!ways.length) return { name, state: "fix", says: "Turned on, but this computer isn't on a network other devices can reach.", fix: "Join the same Wi-Fi as your phone." };
  const phones = p.devices.filter((d) => !d.screenOnly).length;
  const computers = p.devices.length - phones;
  return { name, state: "good", says: `On, over ${ways.join(" and ")}. Paired: ${phones} ${phones === 1 ? "phone" : "phones"}, ${computers} ${computers === 1 ? "computer" : "computers"}.` };
}

function bridgeLine(): CheckLine {
  const name = "Bridge";
  const b = bridgeHealth();
  if (!b.on) return { name, state: "off", says: "Turned off. Other AI apps can't ask the models here." };
  if (!b.inPlace) return { name, state: "fix", says: "On, but the small program other apps start couldn't be put in its place.", fix: `It goes in ${path.join(APP, "bridge")}. Check that the folder can be written to.` };
  return { name, state: "good", says: `On. ${b.apps === 0 ? "No app has asked through it yet" : b.apps === 1 ? "One app has asked through it" : `${b.apps} apps have asked through it`}.` };
}

const MARK: Record<CheckLine["state"], string> = { good: "ok ", fix: "FIX", off: "-  " };

/**
 * The lines as text, for a report. `more` are lines only the window knows, such as updates.
 * What went wrong lately is not in here: the window adds it last, after its own lines (wrongPart in shared/install.ts).
 */
export function reportOf(c: Pick<Checkup, "at" | "about" | "lines">, more: CheckLine[] = []): string {
  const day = new Date(c.at).toISOString().slice(0, 10);
  const lines = [...c.lines, ...more].flatMap((l) => [`${MARK[l.state]} ${l.name}: ${l.says}`, ...(l.fix && l.state === "fix" ? [`    ${l.fix}`] : [])]);
  return scrub([`Bubbles check-up, ${day}`, ...c.about, "", ...lines].join("\n"));
}

/** What went wrong since the app started, one line each, the newest first. The same scrubbing as the rest of the report. */
export function problemLines(list: Problem[] = recentProblems()): string[] {
  return list.map((p) => scrub(`${p.at.slice(0, 16).replace("T", " ")}  ${p.where}: ${p.says}${p.times > 1 ? ` (${p.times} times)` : ""}`)).reverse();
}

export async function checkup(): Promise<Checkup> {
  const shell = process.env.BUBBLES_SHELL;
  const [system, models, screen] = await Promise.all([systemName(), modelLines(), screenLine()]);
  const runsOn = process.versions.electron ? `Electron ${process.versions.electron} (Node ${process.versions.node})` : `Node ${process.versions.node}`;
  const about = [`Bubbles ${VERSION}, ${shell ? `in the desktop app ${shell}` : "started from Terminal, in a browser"}`, system, `Runs on ${runsOn}`];
  const lines = [folderLine(), ...models, browserLine(), screen, devicesLine(), bridgeLine()].map((l) => ({ ...l, says: scrub(l.says), fix: l.fix && scrub(l.fix) }));
  const c = { at: new Date().toISOString(), version: VERSION, shell, system: SYSTEM, about, lines, problems: problemLines() };
  return { ...c, report: reportOf(c) };
}

