import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import type { MemoryFile } from "../shared/types.ts";
import type { Fact } from "../shared/importing.ts";
import { secretIn } from "../shared/secrets.ts";
import { MEMORY, PersonError, ensureDir, localDay, slug, writeFile } from "./files.ts";
import { projectDir } from "./store.ts";

// Memory is a folder of plain Markdown files, one per topic, one fact per line:
//
//   # Preferences
//
//   - Wants yes or no first <!-- Claude, 2026-12-23 -->
//
// Every model reads and writes the same files, which is why a chat can move
// from one to another without anyone starting from nothing.

export type Scope = MemoryFile["scope"];

/** Past this, a model gets the list of files and looks things up instead. */
const FULL_TEXT_LIMIT = 14_000;

function folder(scope: Scope, projectId: string): string {
  return scope === "everywhere" ? MEMORY : path.join(projectDir(projectId), "memory");
}

const strip = (line: string) => line.replace(/<!--.*?-->/g, "").trim();
const facts = (text: string) => text.split("\n").filter((l) => /^\s*[-*]\s+\S/.test(l));
const same = (a: string, b: string) =>
  strip(a).replace(/^[-*]\s+/, "").toLowerCase() === strip(b).replace(/^[-*]\s+/, "").toLowerCase();

function titleOf(file: string, text: string): string {
  const heading = text.match(/^#\s+(.+)$/m)?.[1]?.trim();
  if (heading) return heading;
  const words = file.replace(/\.md$/, "").replace(/-/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function listMemory(projectId: string): MemoryFile[] {
  const out: MemoryFile[] = [];
  for (const scope of ["everywhere", "project"] as const) {
    const dir = ensureDir(folder(scope, projectId));
    for (const file of fs.readdirSync(dir).sort()) {
      if (!file.endsWith(".md") || file.startsWith(".")) continue;
      const full = path.join(dir, file);
      const text = fs.readFileSync(full, "utf8");
      out.push({
        scope,
        file,
        title: titleOf(file, text),
        text,
        count: facts(text).length,
        updatedAt: fs.statSync(full).mtime.toISOString(),
      });
    }
  }
  return out;
}

export function refuseSecrets(text: string): void {
  const secret = secretIn(text);
  if (secret) throw new PersonError(`Not saved: that looks like ${secret}, and memory never keeps those.`);
}

export interface SaveInput {
  text: string;
  topic?: string;
  scope: Scope;
  projectId: string;
  by: string;
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").replace(/<!--|-->/g, "").replace(/^[-*]\s+/, "").trim();

export function saveFact(input: SaveInput): { file: string; already: boolean } {
  const text = oneLine(input.text);
  if (!text) throw new PersonError("There was nothing to save.");
  if (text.length > 600) throw new PersonError("Too long for one memory. Save the one or two facts that matter.");
  refuseSecrets(text);

  const topic = (input.topic ?? "").trim() || (input.scope === "project" ? "Notes" : "About me");
  const file = `${slug(topic)}.md`;
  const full = path.join(ensureDir(folder(input.scope, input.projectId)), file);
  const before = fs.existsSync(full) ? fs.readFileSync(full, "utf8") : `# ${topic.charAt(0).toUpperCase()}${topic.slice(1)}\n`;
  if (facts(before).some((l) => same(l, text))) return { file, already: true };

  const stamp = `<!-- ${input.by}, ${localDay()} -->`;
  const lead = facts(before).length ? before.trimEnd() + "\n" : before.trimEnd() + "\n\n";
  writeFile(full, `${lead}- ${text} ${stamp}\n`);
  return { file, already: false };
}

/** Saves what was brought over from another assistant. Lines already there, or giving away a secret, are left out. */
export function saveMany(brought: Fact[], by: string, projectId: string): { saved: number; left: number } {
  const dir = ensureDir(folder("everywhere", projectId));
  const byFile = new Map<string, { title: string; lines: string[] }>();
  let left = 0;
  for (const f of brought) {
    const text = oneLine(f.text);
    const title = oneLine(f.topic).replace(/^#+\s*/, "").slice(0, 60) || "About me";
    if (!text || text.length > 600 || secretIn(text)) {
      left++;
      continue;
    }
    const file = `${slug(title)}.md`;
    const group = byFile.get(file) ?? { title, lines: [] };
    group.lines.push(text);
    byFile.set(file, group);
  }
  let saved = 0;
  for (const [file, { title, lines }] of byFile) {
    const full = path.join(dir, file);
    const before = fs.existsSync(full) ? fs.readFileSync(full, "utf8").trimEnd() : `# ${title.charAt(0).toUpperCase()}${title.slice(1)}`;
    const known = facts(before);
    const fresh = lines.filter((l) => !known.some((k) => same(k, l)));
    left += lines.length - fresh.length;
    saved += fresh.length;
    if (fresh.length === 0) continue;
    const stamp = `<!-- ${oneLine(by).replace(/,/g, "")}, ${localDay()} -->`;
    writeFile(full, `${before}${known.length ? "\n" : "\n\n"}${fresh.map((l) => `- ${l} ${stamp}`).join("\n")}\n`);
  }
  return { saved, left };
}

/** Finds the one line that contains `find`, or explains why it can't. */
function locate(find: string, projectId: string): { full: string; lines: string[]; at: number } {
  const needle = strip(find).replace(/^[-*]\s+/, "").toLowerCase();
  if (!needle) throw new PersonError("Say which memory you mean.");
  const hits: { full: string; lines: string[]; at: number }[] = [];
  for (const m of listMemory(projectId)) {
    const full = path.join(folder(m.scope, projectId), m.file);
    const lines = m.text.split("\n");
    lines.forEach((line, at) => {
      if (/^\s*[-*]\s+/.test(line) && strip(line).toLowerCase().includes(needle)) hits.push({ full, lines, at });
    });
  }
  if (hits.length === 0) throw new PersonError(`Nothing in memory matches "${find}".`);
  if (hits.length > 1) {
    const list = hits.map((h) => strip(h.lines[h.at]!)).join("\n");
    throw new PersonError(`More than one memory matches. Use more of the exact words:\n${list}`);
  }
  return hits[0]!;
}

export function changeFact(find: string, to: string, projectId: string, by: string): void {
  const text = oneLine(to);
  if (!text) throw new PersonError("Say what it should be instead, or forget it.");
  refuseSecrets(text);
  const hit = locate(find, projectId);
  hit.lines[hit.at] = `- ${text} <!-- ${by}, ${localDay()} -->`;
  writeFile(hit.full, hit.lines.join("\n"));
}

export function forgetFact(find: string, projectId: string): string {
  const hit = locate(find, projectId);
  const gone = strip(hit.lines[hit.at]!).replace(/^[-*]\s+/, "");
  hit.lines.splice(hit.at, 1);
  // An empty topic file is only clutter.
  if (facts(hit.lines.join("\n")).length === 0) fs.rmSync(hit.full, { force: true });
  else writeFile(hit.full, hit.lines.join("\n"));
  return gone;
}

export function searchMemory(query: string, projectId: string): string[] {
  const words = query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1);
  const scored: { line: string; score: number }[] = [];
  for (const m of listMemory(projectId)) {
    for (const line of facts(m.text)) {
      const hay = `${m.title} ${strip(line)}`.toLowerCase();
      const score = words.filter((w) => hay.includes(w)).length;
      if (score > 0) scored.push({ line: `[${m.title}] ${strip(line).replace(/^[-*]\s+/, "")}`, score });
    }
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, 25).map((s) => s.line);
}

/** Replaces a whole file, for edits made by hand in the Memory panel. */
export function writeMemoryFile(scope: Scope, file: string, text: string, projectId: string): void {
  if (!/^[a-z0-9-]+\.md$/.test(file)) throw new PersonError("That isn't a memory file.");
  const full = path.join(ensureDir(folder(scope, projectId)), file);
  if (!text.trim()) fs.rmSync(full, { force: true });
  else writeFile(full, text.trimEnd() + "\n");
}

/** What a model is told at the start of a chat, and again when it changes. */
export function memoryForModel(projectId: string): { text: string; fingerprint: string } {
  const files = listMemory(projectId).filter((m) => m.count > 0);
  const clean = (m: MemoryFile) => m.text.split("\n").map((l) => l.replace(/\s*<!--.*?-->/g, "")).join("\n").trim();
  const full = files
    .map((m) => `(${m.scope === "everywhere" ? "every project" : "this project only"})\n${clean(m)}`)
    .join("\n\n");
  const fingerprint = createHash("sha256").update(full).digest("hex").slice(0, 16);
  if (!full) return { text: "Nothing saved yet.", fingerprint };
  if (full.length <= FULL_TEXT_LIMIT) return { text: full, fingerprint };
  const list = files.map((m) => `- ${m.title}: ${m.count} facts (${m.scope === "everywhere" ? "every project" : "this project only"})`);
  return {
    text: `There is too much to show at once. Topics:\n${list.join("\n")}\nLook things up with memory_search.`,
    fingerprint,
  };
}

/** Memory written out to paste into a company's own app. */
export function memoryToPaste(projectId: string): string {
  const lines = listMemory(projectId)
    .filter((m) => m.count > 0)
    .map((m) => `${m.title}\n${facts(m.text).map(strip).join("\n")}`);
  if (lines.length === 0) return "";
  return `Please save these facts about me to your memory. Update anything they contradict, and tell me when it's done.\n\n${lines.join("\n\n")}`;
}
