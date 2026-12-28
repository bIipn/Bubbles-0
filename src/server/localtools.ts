import { spawn } from "node:child_process";
import fsp from "node:fs/promises";
import path from "node:path";
import type { Mode, ProviderId, Thread } from "../shared/types.ts";
import { describe } from "./describe.ts";
import { asRequest } from "../shared/words.ts";
import { askPerson, editKey } from "./events.ts";
import { PersonError, isPrivate, resolveInside } from "./files.ts";
import { KEPT_PRIVATE, reachOfCommand, toolEnv } from "./providers/common.ts";
import { WINDOWS } from "./system.ts";

// Claude, ChatGPT and Grok bring their own tools for files and commands. Gemini
// and the models that run on this computer come as bare models, so these are
// their hands. They only reach inside the project's folder.

const text = (description: string) => ({ type: "string", description });
const number = (description: string) => ({ type: "number", description });

interface LocalTool {
  name: string;
  description: string;
  parametersJsonSchema: Record<string, unknown>;
  changes: boolean;
}

export const LOCAL_TOOLS: LocalTool[] = [
  {
    name: "list_files",
    description: "List what is in a folder of the project, two levels deep.",
    parametersJsonSchema: { type: "object", properties: { path: text("Folder, relative to the project. Leave out for the top.") } },
    changes: false,
  },
  {
    name: "read_file",
    description: "Read a text file in the project. Long files come in parts.",
    parametersJsonSchema: {
      type: "object",
      properties: { path: text("File, relative to the project."), from_line: number("First line to read. 1 if left out."), lines: number("How many lines. 600 if left out.") },
      required: ["path"],
    },
    changes: false,
  },
  {
    name: "search_files",
    description: "Find lines containing some text in the project's files.",
    parametersJsonSchema: {
      type: "object",
      properties: { query: text("Exact text to find, any case."), path: text("Folder to look in. Leave out for the whole project.") },
      required: ["query"],
    },
    changes: false,
  },
  {
    name: "write_file",
    description: "Create a file, or replace all of it.",
    parametersJsonSchema: {
      type: "object",
      properties: { path: text("File, relative to the project."), content: text("Everything the file should contain.") },
      required: ["path", "content"],
    },
    changes: true,
  },
  {
    name: "edit_file",
    description: "Replace one piece of text in a file. old_text must match exactly and appear once.",
    parametersJsonSchema: {
      type: "object",
      properties: { path: text("File, relative to the project."), old_text: text("Text to replace."), new_text: text("What to put there.") },
      required: ["path", "old_text", "new_text"],
    },
    changes: true,
  },
  {
    name: "run_command",
    description: `Run a command in the project's folder${WINDOWS ? ", in PowerShell" : ""}. The person sees it and says yes or no each time.`,
    parametersJsonSchema: { type: "object", properties: { command: text("The command.") }, required: ["command"] },
    changes: true,
  },
];

const SKIP = new Set(["node_modules", ".git", ".next", "dist", "build", ".venv", "__pycache__", ".DS_Store"]);

interface Where {
  thread: Thread;
  /** Whose hands these are this time. */
  provider: ProviderId;
  mode: Mode;
  folder: string;
  /** The folder is a copy made for this answer, so files in it can change without a yes. */
  own?: boolean;
  /** Other folders it may read, by their full path. */
  look?: string[];
  answer: string;
  signal: AbortSignal;
}

/** Where a path leads, if that is somewhere this answer may be. */
async function reach(o: Where, given: unknown, changes = false): Promise<string> {
  const p = String(given ?? ".");
  const other = !changes && path.isAbsolute(p) && o.look?.find((dir) => !path.relative(dir, p).startsWith(".."));
  return other ? resolveInside(other, path.relative(other, p) || ".") : resolveInside(o.folder, p);
}

export async function useLocalTool(name: string, args: Record<string, unknown>, o: Where): Promise<string> {
  const tool = LOCAL_TOOLS.find((t) => t.name === name);
  if (!tool) throw new PersonError(`There's no tool called ${name}.`);
  if (tool.changes && o.mode === "read") throw new PersonError("This chat is set to Read only.");

  // Check the path before asking, so nobody is asked about something that can't happen.
  const target = typeof args.path === "string" || name === "list_files" ? await reach(o, args.path, tool.changes) : "";

  const isCommand = name === "run_command";
  // A command that gets to the sign-ins by any path is refused before anyone is asked.
  if (isCommand && reachOfCommand(String(args.command ?? ""), o.folder, o.look) === "private") throw new PersonError(KEPT_PRIVATE, 403);
  // A bare model has no safety check of its own, so commands always go past the person.
  if (tool.changes && (isCommand || (o.mode === "ask" && !o.own))) {
    const d = describe(name, args, o.folder);
    const yes = await askPerson({
      thread: o.thread,
      provider: o.provider,
      answer: o.answer,
      title: asRequest(d.title),
      detail: d.detail,
      key: isCommand ? `run:${args.command}` : editKey(o.folder, [args.path as string]),
      signal: o.signal,
    });
    if (!yes) throw new PersonError("The person said no. Don't try it another way. Ask what they'd like instead.");
  }

  switch (name) {
    case "list_files":
      return (await tree(target, 2)).join("\n") || "(empty)";
    case "read_file": {
      const stat = await fsp.stat(target).catch(() => null);
      if (!stat?.isFile()) throw new PersonError(`There's no file at ${args.path}.`);
      if (stat.size > 5_000_000) throw new PersonError("That file is too big to read here.");
      const all = (await fsp.readFile(target, "utf8")).split("\n");
      const from = Math.max(1, Number(args.from_line) || 1);
      const count = Math.min(2000, Math.max(1, Number(args.lines) || 600));
      const part = all.slice(from - 1, from - 1 + count);
      const more = from - 1 + count < all.length ? `\n(${all.length} lines in all. Read on from line ${from + count}.)` : "";
      return part.map((l, i) => `${from + i}\t${l}`).join("\n") + more;
    }
    case "search_files":
      return search(await reach(o, args.path), String(args.query ?? ""), o.folder);
    case "write_file":
      await fsp.mkdir(path.dirname(target), { recursive: true });
      await fsp.writeFile(target, String(args.content ?? ""));
      return "Written.";
    case "edit_file": {
      const before = await fsp.readFile(target, "utf8").catch(() => {
        throw new PersonError(`There's no file at ${args.path}.`);
      });
      const old = String(args.old_text ?? "");
      const found = old ? before.split(old).length - 1 : 0;
      if (found !== 1) throw new PersonError(found ? `old_text appears ${found} times. Include more around it.` : "old_text isn't in the file. Read it again.");
      await fsp.writeFile(target, before.replace(old, () => String(args.new_text ?? "")));
      return "Edited.";
    }
    default:
      return run(String(args.command ?? ""), o.folder, o.provider, o.signal);
  }
}

async function tree(dir: string, depth: number, indent = ""): Promise<string[]> {
  const out: string[] = [];
  const entries = (await fsp.readdir(dir, { withFileTypes: true })).filter((e) => !SKIP.has(e.name) && !isPrivate(path.join(dir, e.name)));
  entries.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));
  for (const e of entries.slice(0, 200)) {
    out.push(`${indent}${e.name}${e.isDirectory() ? "/" : ""}`);
    if (e.isDirectory() && depth > 1) out.push(...(await tree(path.join(dir, e.name), depth - 1, `${indent}  `)));
  }
  if (entries.length > 200) out.push(`${indent}(and ${entries.length - 200} more)`);
  return out;
}

async function search(dir: string, query: string, root: string): Promise<string> {
  if (!query) throw new PersonError("Say what to look for.");
  const needle = query.toLowerCase();
  const hits: string[] = [];
  const walk = async (d: string): Promise<void> => {
    for (const e of await fsp.readdir(d, { withFileTypes: true })) {
      if (hits.length >= 200) return;
      if (SKIP.has(e.name) || e.isSymbolicLink()) continue;
      const full = path.join(d, e.name);
      if (isPrivate(full)) continue;
      if (e.isDirectory()) {
        await walk(full);
        continue;
      }
      if ((await fsp.stat(full)).size > 1_000_000) continue;
      const body = await fsp.readFile(full, "utf8");
      if (body.includes("\u0000")) continue;
      body.split("\n").forEach((l, i) => {
        if (hits.length < 200 && l.toLowerCase().includes(needle)) hits.push(`${path.relative(root, full)}:${i + 1}: ${l.trim().slice(0, 200)}`);
      });
    }
  };
  await walk(dir);
  return hits.join("\n") || "Nothing found.";
}

function run(command: string, cwd: string, provider: ProviderId, signal: AbortSignal): Promise<string> {
  return new Promise((resolve) => {
    const shell = WINDOWS ? "powershell.exe" : true;
    const child = spawn(command, { cwd, shell, env: toolEnv(provider) as NodeJS.ProcessEnv, signal, timeout: 5 * 60_000, windowsHide: true });
    let out = "";
    const keep = (d: Buffer) => (out = (out + d.toString()).slice(-20_000));
    child.stdout.on("data", keep);
    child.stderr.on("data", keep);
    child.on("error", (e) => resolve(`${out}\n${e.message}`.trim()));
    child.on("close", (code) => resolve(`${out.trim()}\n(finished with code ${code})`.trim()));
  });
}
