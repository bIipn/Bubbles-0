import path from "node:path";
import type { ToolPart } from "../shared/types.ts";
import { once } from "./files.ts";

// Turns a tool call into a line a person can read: "Read src/app.tsx",
// "Ran npm test", "Clicked Sign in".

export interface Described {
  title: string;
  detail?: string;
  source: ToolPart["source"];
}

/** What connections.ts knows about each tool it offers: "Notion: Search pages". */
export const connectionTools = once("connection-tools", () => new Map<string, string>());

type Args = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : undefined);

function short(text: string, max = 80): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

function near(file: string | undefined, cwd?: string): string {
  if (!file) return "a file";
  if (!cwd || !path.isAbsolute(file)) return file;
  const rel = path.relative(cwd, file);
  return rel && !rel.startsWith("..") ? rel : path.normalize(file);
}

const host = (url: unknown) => {
  try {
    const u = new URL(String(url));
    return u.host + (u.pathname === "/" ? "" : u.pathname);
  } catch {
    return String(url ?? "a page");
  }
};

/**
 * What a tool was given, as lines a person can read. Nothing is left out, and a value of several
 * lines is moved in, so that none of them can pass for another field.
 */
export function readable(input: Args): string | undefined {
  const plain = (v: unknown): string => (typeof v === "string" ? v : Array.isArray(v) && v.every((x) => typeof x !== "object") ? v.join(", ") : typeof v === "object" ? JSON.stringify(v, null, 2) : String(v));
  const lines = Object.entries(input).map(([k, v]) => {
    const name = k.replace(/[_-]+/g, " ").replace(/([a-z])([A-Z])/g, (_, a: string, b: string) => `${a} ${b.toLowerCase()}`);
    const text = plain(v);
    return text.includes("\n") ? `${name}:\n${text.replace(/^/gm, "  ")}` : `${name}: ${text}`;
  });
  return lines.join("\n") || undefined;
}

/** For a tool of the browser: what its title doesn't say yet. The names it has for things on the page mean nothing to a person. */
export function moreAboutPage(input: Args): string | undefined {
  const { element: _a, target: _b, ref: _c, startElement: _d, startTarget: _e, endElement: _f, endTarget: _g, startRef: _h, endRef: _i, filename: _j, key: _k, ...rest } = input;
  return readable(rest);
}

/** Drops the wrapping each company puts around tool names. */
export function bareName(name: string): string {
  return name.replace(/^mcp__bubbles__/, "").replace(/^bubbles__/, "").replace(/^bubbles[./-]/, "");
}

export function isOurs(name: string): boolean {
  return /^(mcp__bubbles__|bubbles__|bubbles[./-])/.test(name);
}

export function describe(rawName: string, input: unknown, cwd?: string): Described {
  const name = bareName(rawName);
  const a = (input && typeof input === "object" ? input : {}) as Args;
  const file = str(a.file_path) ?? str(a.path) ?? str(a.notebook_path) ?? str(a.target_file);

  switch (name) {
    // Files and commands
    case "Read":
    case "read_file":
      return { title: `Read ${near(file, cwd)}`, source: "files" };
    case "Write":
    case "write_file":
      return { title: `Wrote ${near(file, cwd)}`, detail: str(a.content), source: "files" };
    case "Edit":
    case "edit_file":
    case "NotebookEdit": {
      const before = str(a.old_string) ?? str(a.old_text);
      const after = str(a.new_string) ?? str(a.new_text) ?? str(a.new_source);
      const detail = [
        ...(before ? before.split("\n").map((l) => `- ${l}`) : []),
        ...(after ? after.split("\n").map((l) => `+ ${l}`) : []),
      ].join("\n");
      return { title: `Edited ${near(file, cwd)}`, detail: detail || undefined, source: "files" };
    }
    case "Bash":
    case "run_command": {
      const command = str(a.command) ?? "";
      return { title: `Ran ${short(command)}`, detail: command, source: "command" };
    }
    case "Glob":
    case "list_files":
      return { title: `Looked for files${a.pattern ? ` matching ${a.pattern}` : ""}`, source: "files" };
    case "Grep":
    case "search_files":
      return { title: `Searched files for ${short(String(a.pattern ?? a.query ?? ""), 50)}`, source: "files" };
    case "WebSearch":
      return { title: `Searched the web for ${short(String(a.query ?? ""), 60)}`, source: "other" };
    case "WebFetch":
      return { title: `Read ${short(host(a.url), 60)}`, source: "other" };
    case "Task":
    case "Agent":
      return { title: `Started a helper: ${short(String(a.description ?? "a side task"), 60)}`, source: "other" };

    // Shared memory
    case "memory_save":
      return { title: "Saved to memory", detail: str(a.text), source: "memory" };
    case "memory_search":
      return { title: `Looked in memory for ${short(String(a.query ?? ""), 50)}`, source: "memory" };
    case "memory_update":
      return { title: "Updated a memory", detail: `${a.find ?? ""}\nis now\n${a.to ?? ""}`, source: "memory" };
    case "memory_forget":
      return { title: "Forgot a memory", detail: str(a.find), source: "memory" };
    case "chat_history":
      return { title: "Read back through this chat", source: "memory" };
    case "take_files": {
      const files = Array.isArray(a.files) ? a.files.map(String) : [];
      return { title: `Took ${files.length === 1 ? short(files[0]!, 50) : files.length ? `${files.length} files` : "everything"} from ${short(String(a.version ?? "a version"), 20)}`, detail: files.length > 1 ? files.join("\n") : undefined, source: "files" };
    }

    // This computer's screen
    case "computer_look":
      return { title: "Looked at the screen", source: "computer" };
    case "computer_click": {
      const how = a.times === 2 ? "Double-clicked" : a.button === "right" ? "Right-clicked" : "Clicked";
      return { title: `${how} ${short(String(a.what ?? "something on the screen"), 60)}`, source: "computer" };
    }
    case "computer_type":
      return { title: `Typed into ${short(String(a.what ?? "the screen"), 50)}`, detail: str(a.text), source: "computer" };
    case "computer_key":
      return { title: `Pressed ${short(String(a.keys ?? "a key"), 30)}${a.what ? `, ${short(String(a.what), 50)}` : ""}`, source: "computer" };
    case "computer_scroll":
      return { title: `Scrolled ${a.direction ?? "down"}`, source: "computer" };
    case "computer_drag":
      return { title: `Dragged ${short(String(a.what ?? "something on the screen"), 60)}`, source: "computer" };
    case "computer_open":
      return { title: `Opened ${short(String(a.name ?? "an app"), 60)}`, source: "computer" };
    case "computer_wait":
      return { title: "Waited for the screen", source: "computer" };

    // The shared browser
    case "browser_navigate":
      return { title: `Opened ${short(host(a.url), 60)}`, detail: str(a.url), source: "browser" };
    case "browser_navigate_back":
      return { title: "Went back a page", source: "browser" };
    case "browser_snapshot":
    case "browser_find":
      return { title: "Read the page", source: "browser" };
    case "browser_take_screenshot":
      return { title: "Took a screenshot", source: "browser" };
    case "browser_click":
      return { title: `Clicked ${short(String(a.element ?? "something on the page"), 60)}`, source: "browser" };
    case "browser_type":
      return { title: `Typed into ${short(String(a.element ?? "the page"), 50)}`, detail: a.submit === true ? `${a.text ?? ""}\n(and then Enter)` : str(a.text), source: "browser" };
    case "browser_fill_form": {
      const fields = Array.isArray(a.fields) ? (a.fields as Args[]) : [];
      return {
        title: "Filled in a form",
        detail: fields.map((f) => `${f.name ?? f.element ?? "Field"}: ${f.value ?? ""}`).join("\n") || undefined,
        source: "browser",
      };
    }
    case "browser_select_option":
      return { title: `Chose from ${short(String(a.element ?? "a menu"), 50)}`, source: "browser" };
    case "browser_press_key":
      return { title: `Pressed ${a.key ?? "a key"}`, source: "browser" };
    case "browser_file_upload":
      return {
        title: "Uploaded files to a page",
        detail: Array.isArray(a.paths) ? a.paths.join("\n") : undefined,
        source: "browser",
      };
    case "browser_evaluate":
      return { title: "Ran code on the page", detail: str(a.function), source: "browser" };
    case "browser_tabs":
      return { title: a.action === "new" ? "Opened a tab" : a.action === "close" ? "Closed a tab" : "Looked at the tabs", source: "browser" };
    case "browser_wait_for":
      return { title: "Waited for the page", source: "browser" };
  }
  const ours = connectionTools.get(name);
  if (ours && !name.startsWith("browser_")) {
    return { title: ours, detail: readable(a), source: "connection" };
  }
  if (name.startsWith("browser_")) {
    return { title: `Browser: ${name.slice(8).replace(/_/g, " ")}`, source: "browser" };
  }

  // A connection from the person's own account, such as mcp__claude_ai_Gmail__search_threads
  const account = name.match(/^mcp__(?:claude_ai_|codex_apps__)?(.+?)__(.+)$/);
  if (account) {
    return {
      title: `${account[1]!.replace(/_/g, " ")}: ${account[2]!.replace(/[_-]/g, " ")}`,
      detail: readable(a),
      source: "connection",
    };
  }
  return {
    title: short(name.replace(/_/g, " "), 60),
    detail: readable(a),
    source: "other",
  };
}
