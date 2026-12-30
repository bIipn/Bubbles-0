import fs from "node:fs";
import path from "node:path";
import { PLAY_LIMITS, readPlay } from "../shared/plays.ts";
import type { OwnPlays } from "../shared/plays.ts";
import type { PlayRun, ProviderId } from "../shared/types.ts";
import { PLAYS, PersonError, ensureDir } from "./files.ts";

// The person's own plays: a JSON file each, in ~/Bubbles/plays. Only that folder is
// looked in. A project's folder can hold files other people wrote, and a play from
// there would be their words in the mouth of this person.

/** A play is a page of text at most. Anything bigger isn't one. */
const MOST_BYTES = 64_000;
const MOST_FILES = 200;

export function ownPlays(): OwnPlays {
  startFolder();
  const out: OwnPlays = { plays: [], problems: [] };
  let files: string[];
  try {
    files = fs.readdirSync(PLAYS).filter((f) => f.toLowerCase().endsWith(".json") && !f.startsWith(".")).sort();
  } catch {
    return out;
  }
  for (const file of files.slice(0, MOST_FILES)) {
    const says = (text: string) => void out.problems.push({ file, says: text });
    try {
      const full = path.join(PLAYS, file);
      const stat = fs.statSync(full);
      if (!stat.isFile()) continue;
      if (stat.size > MOST_BYTES) {
        says("It's too big to be a play.");
        continue;
      }
      const text = fs.readFileSync(full, "utf8").replace(/^\uFEFF/, "");
      let value: unknown;
      try {
        value = JSON.parse(text);
      } catch {
        says("It isn't valid JSON. Look for a comma or a quote that's missing, or one too many.");
        continue;
      }
      const play = readPlay(`own/${file}`, value, file.slice(0, -5).replace(/[-_]+/g, " "));
      if (typeof play === "string") says(play);
      else out.plays.push({ ...play, file });
    } catch {
      says("It couldn't be opened.");
    }
  }
  return out;
}

/** What the screen sends along with a message, looked over again: a role can only go to someone who takes part. */
export function playOf(value: unknown, who: ReadonlySet<ProviderId>): PlayRun | undefined {
  if (value === undefined || value === null) return undefined;
  const wrong = () => new PersonError("That play can't be read. Load it again from the Hub.");
  const v = value as Partial<PlayRun>;
  const text = (s: unknown, most: number): s is string => typeof s === "string" && s.trim().length > 0 && s.length <= most;
  if (typeof v !== "object" || !text(v.name, PLAY_LIMITS.name) || !Array.isArray(v.roles) || v.roles.length > PLAY_LIMITS.roles) throw wrong();
  if (v.prompt !== undefined && !text(v.prompt, PLAY_LIMITS.prompt)) throw wrong();
  const roles = v.roles.map((r) => {
    if (!r || !who.has(r.who) || !text(r.name, PLAY_LIMITS.role) || !text(r.does, PLAY_LIMITS.does)) throw wrong();
    return { who: r.who, name: r.name, does: r.does };
  });
  return { name: v.name, roles, ...(v.prompt ? { prompt: v.prompt } : {}) };
}

const EXAMPLE = `{
  "name": "My first play",
  "about": "An example to change. Its file is in the plays folder of your Bubbles folder.",
  "mode": "swarm",
  "roles": [
    { "name": "Maker", "does": "Make the simplest version that does the whole job." },
    { "name": "Critic", "does": "Look for what is missing or would confuse someone seeing it for the first time." }
  ],
  "max_rounds": 3,
  "require_consensus": true,
  "run_tests": false,
  "prompt": "{}\\n\\nKeep it short, and use plain words."
}
`;

/** Puts one there to begin with, so there's something to copy. */
function startFolder(): void {
  if (fs.existsSync(PLAYS)) return;
  ensureDir(PLAYS);
  fs.writeFileSync(path.join(PLAYS, "my-first-play.json"), EXAMPLE);
}
