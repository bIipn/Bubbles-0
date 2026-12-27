import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Fact } from "../shared/importing.ts";
import { factsFromText, titled } from "../shared/importing.ts";

// Notes that other tools on this computer keep about the person. They are only
// looked at when someone opens "Bring in memory", and only from these places.

const PLACES: { name: string; files: string[] }[] = [
  { name: "Claude Code", files: [".claude/CLAUDE.md"] },
  { name: "Codex", files: [".codex/AGENTS.md"] },
  { name: "Grok Build", files: [".grok/memory-v2/global/topics/", ".grok/memory/MEMORY.md"] },
  { name: "Gemini CLI", files: [".gemini/GEMINI.md"] },
  { name: "OpenClaw", files: [".openclaw/workspace/USER.md", ".openclaw/workspace/MEMORY.md", "clawd/USER.md", "clawd/MEMORY.md"] },
];

export interface FoundHere {
  name: string;
  facts: Fact[];
}

export function foundHere(home = os.homedir()): FoundHere[] {
  return PLACES.map(({ name, files }) => ({ name, facts: files.flatMap((f) => notesIn(path.join(home, f), f.endsWith("/"))) })).filter((p) => p.facts.length > 0);
}

function notesIn(place: string, isFolder: boolean): Fact[] {
  try {
    const files = isFolder ? fs.readdirSync(place).filter((f) => f.endsWith(".md")).map((f) => path.join(place, f)) : [place];
    return files.flatMap((f) => {
      if (fs.statSync(f).size > 1_000_000) return [];
      const topic = /^(CLAUDE|AGENTS|GEMINI)\.md$/.test(path.basename(f)) ? "Preferences" : titled(f.split(path.sep).join("/"));
      return factsFromText(fs.readFileSync(f, "utf8"), topic);
    });
  } catch {
    return []; // Not on this computer.
  }
}
