import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { COMMANDS as BUILT_IN } from "../shared/commands.ts";
import type { OwnCommand } from "../shared/commands.ts";
import type { Project } from "../shared/types.ts";
import { COMMANDS, PersonError, ensureDir } from "./files.ts";
import { workFolder } from "./store.ts";

// The person's own commands: a Markdown file each, in ~/Bubbles/commands. Ones
// they already made for Claude Code are found too, and work with every model here.

interface Found extends OwnCommand {
  file: string;
  skill: boolean;
}

/** The few lines between --- at the top of a file, and the rest of it. */
function parts(text: string): { about: Record<string, string>; body: string } {
  const m = text.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) return { about: {}, body: text };
  const about = Object.fromEntries(
    m[1]!.split(/\r?\n/).flatMap((line) => {
      const pair = line.match(/^([\w-]+):\s*(.*)$/);
      return pair ? [[pair[1]!.toLowerCase(), pair[2]!.replace(/^(["'])(.*)\1$/, "$2").trim()]] : [];
    }),
  );
  return { about, body: text.slice(m[0].length) };
}

function read(file: string, name: string, from: string, skill: boolean): Found[] {
  if (!/^[a-z0-9][\w:-]*$/i.test(name)) return [];
  try {
    const { about, body } = parts(fs.readFileSync(file, "utf8"));
    if (about["user-invocable"] === "false") return [];
    const first = body.split("\n").map((l) => l.replace(/^#+\s*/, "").trim()).find(Boolean) ?? "";
    return [{ name, about: (about.description || first).slice(0, 160), takes: about["argument-hint"] || undefined, from, file, skill }];
  } catch {
    return [];
  }
}

function inFolder(dir: string, from: string): Found[] {
  let files: string[];
  try {
    files = fs.readdirSync(dir, { recursive: true }).map(String);
  } catch {
    return [];
  }
  // A command in a folder is called by both names: front/page.md is /front:page.
  return files.sort().filter((f) => f.endsWith(".md") && !/readme\.md$/i.test(f)).flatMap((f) => read(path.join(dir, f), f.slice(0, -3).split(path.sep).join(":"), from, false));
}

function skillsIn(dir: string, from: string): Found[] {
  try {
    const folders = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() || e.isSymbolicLink());
    return folders.map((e) => e.name).sort().flatMap((name) => read(path.join(dir, name, "SKILL.md"), name, from, true));
  } catch {
    return [];
  }
}

function find(project: Project): Found[] {
  const claude = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude");
  let folder: string | undefined;
  try {
    folder = workFolder(project);
  } catch {
    // The project's folder has gone. The rest still works.
  }
  const all = [
    ...inFolder(COMMANDS, "Yours"),
    ...(folder ? [...inFolder(path.join(folder, ".claude", "commands"), "This project"), ...skillsIn(path.join(folder, ".claude", "skills"), "This project")] : []),
    ...inFolder(path.join(claude, "commands"), "Claude Code"),
    ...skillsIn(path.join(claude, "skills"), "Claude Code"),
  ];
  // The first one with a name has it, and the app's own come before any.
  const taken = new Set(BUILT_IN.map((c) => c.name));
  return all.filter((c) => !taken.has(c.name.toLowerCase()) && taken.add(c.name.toLowerCase()));
}

export function ownCommands(project: Project): OwnCommand[] {
  startFolder();
  return find(project).map(({ name, about, takes, from }) => ({ name, about, takes, from }));
}

/** The words of a command, with what the person wrote after it filled in. */
export function wordsOf(project: Project, name: string, args: string): string {
  const c = find(project).find((x) => x.name.toLowerCase() === name.toLowerCase());
  if (!c) throw new PersonError(`There's no command called /${name} any more.`);
  const { body } = parts(fs.readFileSync(c.file, "utf8"));
  const each = args.match(/"[^"]*"|\S+/g)?.map((w) => w.replace(/^"|"$/g, "")) ?? [];
  const takesSome = /\$ARGUMENTS|\$[1-9]\b/.test(body);
  const filled = body
    .replace(/\$ARGUMENTS\[(\d+)\]/g, (_, n: string) => each[Number(n)] ?? "")
    .replace(/\$ARGUMENTS/g, () => args)
    .replace(/\$([1-9])\b/g, (_, n: string) => each[Number(n) - 1] ?? "")
    // Claude Code runs these before it reads the rest. Here nothing runs by itself, so the model is told what to look at.
    .replace(/!`([^`]+)`/g, "(see what `$1` gives)")
    .trim();
  const words = c.skill ? `Work the way this describes. Files it mentions are in ${path.dirname(c.file)}.\n\n${filled}` : filled;
  return args && !takesSome ? `${words}\n\n${args}` : words;
}

const EXAMPLE = `---
description: Checks a text for mistakes and unclear sentences
argument-hint: the text, or a file
---

Go through this and fix spelling, grammar and sentences that are hard to follow.
Keep the meaning and the tone. Then list what you changed, in a few words each.

$ARGUMENTS
`;

/** Puts one there to begin with, so there's something to copy. */
function startFolder(): void {
  if (fs.existsSync(COMMANDS)) return;
  ensureDir(COMMANDS);
  fs.writeFileSync(path.join(COMMANDS, "proofread.md"), EXAMPLE);
}
