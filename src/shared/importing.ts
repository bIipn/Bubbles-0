import { secretIn } from "./secrets.ts";

// Reads what another assistant knows about someone, from whatever they could
// get out of it: an answer they pasted, a notes file, or the company's export.
// All of it happens in the app's own window. Nothing is saved until the person
// has looked through it.

export interface Fact {
  text: string;
  topic: string;
}

const LONGEST = 600;
const ABOUT = "About me";

// ── Plain text and Markdown ─────────────────────────────────────────────────

const BULLET = /^(\s*)(?:[-*•‣◦–]|\d{1,3}[.)])\s+(?:\[[ xX]\]\s+)?(.*)$/;
/** What an assistant says around the list, and not in it. */
const CHATTER =
  /^(sure|of course|certainly|absolutely|got it|okay|ok|here(?:'s|’s| is| are)|below (?:is|are)|let me know|that(?:'s|’s| is) (?:all|everything)|is there anything|would you like|if you(?:'d|’d| would)? (?:like|want)|i (?:don(?:'|’)t|do not) (?:have|see)|end of)\b/i;

function tidy(line: string): string {
  return line
    .replace(/<!--.*?-->/g, "")
    .replace(/^\s*(?:\[[^\]\n]{1,24}\]|\(?\d{4}-\d{2}-\d{2}\)?)\s*(?:[-–—:]\s*)?/, (m) => (/\d{4}|unknown|stated|observed|inferred|no date|n\/a/i.test(m) ? "" : m))
    .replace(/\s*\[s:[^\]]*\]\s*$/, "")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/\[([^\]]+)\]\((?:https?:|mailto:)[^)]*\)/g, "$1")
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function heading(line: string): string | undefined {
  const marked = line.match(/^\s*#{1,6}\s+(.+?)\s*#*$/)?.[1] ?? line.match(/^\s*(?:\*\*|__)([^*_]{2,60})(?:\*\*|__)\s*:?\s*$/)?.[1];
  const plain = line.match(/^([A-Z][\w &/,'’-]{1,40}):\s*$/)?.[1] ?? line.match(/^=+\s*(.+?)\s*=+$/)?.[1];
  const title = (marked ?? plain)?.replace(/[*_`:]+/g, "").trim();
  return title && title.length <= 60 ? title : undefined;
}

const sentences = (text: string): string[] =>
  [...new Intl.Segmenter("en", { granularity: "sentence" }).segment(text)].map((s) => s.segment.trim()).filter(Boolean);

/** One fact per line, however the assistant laid them out. */
export function factsFromText(source: string, topic = ABOUT): Fact[] {
  const found: Fact[] = [];
  const lines = source.replace(/\r\n?/g, "\n").replace(/^\uFEFF?---\n[\s\S]*?\n---\n/, "").split("\n");
  const hasBullets = lines.some((l) => BULLET.test(l) && !heading(l));
  let now = topic;
  let seenAny = false;
  /** The line a deeper list hangs from: "Pets:" and then a dog and a cat. */
  let parents: { depth: number; text: string }[] = [];

  const add = (raw: string) => {
    const text = tidy(raw);
    // A lone word or a stray mark isn't a fact.
    if (text.length < 4 || !/\p{L}/u.test(text)) return;
    if (text.length <= LONGEST) return void found.push({ text, topic: now });
    let part = "";
    for (const s of sentences(text)) {
      if (part && part.length + s.length > 300) {
        found.push({ text: part, topic: now });
        part = "";
      }
      part = (part ? `${part} ${s}` : s).slice(0, LONGEST);
    }
    if (part) found.push({ text: part, topic: now });
  };

  for (const [i, line] of lines.entries()) {
    if (!line.trim() || /^\s*(```|~~~|[-*_]{3,}\s*$)/.test(line)) continue;
    const title = heading(line);
    if (title && !BULLET.test(line)) {
      now = title;
      parents = [];
      seenAny = true;
      continue;
    }
    const bullet = line.match(BULLET);
    if (bullet) {
      seenAny = true;
      const depth = bullet[1]!.replace(/\t/g, "    ").length;
      const text = bullet[2]!;
      parents = parents.filter((p) => p.depth < depth);
      const next = lines.slice(i + 1).find((l) => l.trim());
      const nextDepth = next?.match(BULLET)?.[1]!.replace(/\t/g, "    ").length;
      const lead = parents.map((p) => p.text).join(" ");
      if (nextDepth !== undefined && nextDepth > depth && /:\s*(\*\*)?$/.test(text)) parents.push({ depth, text: tidy(text) });
      else add(lead ? `${lead} ${text}` : text);
      continue;
    }
    // The rest of a line that was wrapped.
    if (/^\s{2,}\S/.test(line) && found.length && hasBullets) {
      const last = found.at(-1)!;
      if (last.text.length + line.length < LONGEST) last.text = `${last.text} ${tidy(line)}`;
      continue;
    }
    const text = tidy(line);
    if (CHATTER.test(text) || (!seenAny && /:$/.test(text))) continue;
    // Written as paragraphs, so each sentence stands for itself.
    if (!hasBullets || text.length > 60) for (const s of sentences(text)) add(s);
  }
  return once(found);
}

const words = (text: string) => new Set(text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1 && !COMMON.has(w)));
const COMMON = new Set(["the", "user", "is", "an", "and", "of", "to", "in", "their", "they", "has", "that", "for", "with", "my", "are", "on", "be", "as", "at"]);

/** True when two lines say the same thing in nearly the same words. */
export function alike(a: string, b: string): boolean {
  const [x, y] = [words(a), words(b)];
  if (x.size === 0 || y.size === 0) return a.trim().toLowerCase() === b.trim().toLowerCase();
  let shared = 0;
  for (const w of x) if (y.has(w)) shared++;
  return shared / (x.size + y.size - shared) >= 0.8;
}

function once(facts: Fact[]): Fact[] {
  const seen = new Set<string>();
  return facts.filter((f) => {
    const key = f.text.toLowerCase();
    return !seen.has(key) && seen.add(key);
  });
}

// ── What the companies' own exports hold ────────────────────────────────────

type Json = any;

/** "/areas/spring-launch.md" is about "Spring launch". */
export const titled = (path: string): string => {
  const stem = path.split("/").at(-1)!.replace(/\.md$/i, "").replace(/[-_]+/g, " ").trim();
  return /^(profile|memory|user|about)$/i.test(stem) ? ABOUT : stem.charAt(0).toUpperCase() + stem.slice(1);
};

/** Claude: a memory summary, notes on each project, and since 2026 a set of small files. */
function fromClaude(data: Json): Fact[] {
  const out: Fact[] = [];
  const visit = (node: Json, path?: string): void => {
    if (typeof node === "string") {
      if (path && /\.md$/i.test(path)) out.push(...factsFromText(node, titled(path)));
      return;
    }
    if (Array.isArray(node)) return node.forEach((n) => visit(n));
    if (!node || typeof node !== "object") return;
    if (typeof node.conversations_memory === "string") out.push(...factsFromText(node.conversations_memory));
    for (const text of Object.values(node.project_memories ?? {})) if (typeof text === "string") out.push(...factsFromText(text, "Projects"));
    const name = [node.path, node.file_path, node.filename, node.name].find((v) => typeof v === "string" && /\.md$/i.test(v));
    const text = [node.content, node.text, node.body].find((v) => typeof v === "string");
    if (name && text) return void out.push(...factsFromText(text, titled(name)));
    for (const [key, value] of Object.entries(node)) if (key !== "project_memories" && value !== node.conversations_memory) visit(value, key);
  };
  visit(data);
  return out;
}

/** ChatGPT leaves its memory list out, but every note it made is still in the chat where it made it. */
function fromChatGPT(conversations: Json[]): Fact[] {
  const notes: { at: number; text: string }[] = [];
  let about: { at: number; profile: string; wishes: string } | undefined;
  for (const c of conversations) {
    for (const { message: m } of Object.values(c?.mapping ?? {}) as Json[]) {
      if (!m?.content) continue;
      const at = Number(m.create_time ?? c.create_time ?? 0);
      if (m.recipient === "bio" && m.author?.role === "assistant") {
        for (const p of m.content.parts ?? [m.content.text]) if (typeof p === "string") notes.push({ at, text: p });
      }
      if (m.content.content_type === "user_editable_context" && (!about || at >= about.at)) {
        about = { at, profile: fenced(m.content.user_profile), wishes: fenced(m.content.user_instructions) };
      }
    }
  }
  const saved = notes
    .sort((a, b) => a.at - b.at)
    .flatMap((n) => factsFromText(n.text, "From ChatGPT"))
    .filter((f) => !/^(forget|remove|delete)\b/i.test(f.text));
  return [...factsFromText(about?.profile ?? ""), ...factsFromText(about?.wishes ?? "", "Preferences"), ...saved];
}

/** Custom instructions come wrapped in an explanation. What the person wrote is in the fence. */
const fenced = (text: unknown): string => (typeof text === "string" ? (text.match(/```([\s\S]*?)```/)?.[1] ?? text) : "");

export function factsFromJson(data: Json): Fact[] {
  const list = Array.isArray(data) ? data : (data?.conversations ?? []);
  if (Array.isArray(list) && list.some((c: Json) => c?.mapping)) return once(fromChatGPT(list));
  const found = fromClaude(data);
  if (found.length) return once(found);
  // Something else: a plain list of memories, or { memories: [...] }.
  const rows: Json[] = Array.isArray(data) ? data : (Object.values(data ?? {}).find(Array.isArray) as Json[]) ?? [];
  const text = (r: Json) => (typeof r === "string" ? r : (r?.memory ?? r?.content ?? r?.text ?? r?.fact ?? r?.value));
  return once(rows.flatMap((r) => (typeof text(r) === "string" ? factsFromText(`- ${text(r).replace(/\s*\n\s*/g, " ")}`) : [])));
}

// ── Opening an export without unpacking all of it ───────────────────────────

/** The parts of an export worth reading. Everything else, such as pictures, is left closed. */
const WORTH = /(^|\/)(memories|conversations(-\d+)?)\.json$/i;
const NOTES = /\.(md|markdown|txt)$/i;

interface Entry {
  name: string;
  read: () => Promise<Blob>;
}

export async function openZip(zip: Blob): Promise<Entry[]> {
  const tail = new DataView(await zip.slice(Math.max(0, zip.size - 65_557)).arrayBuffer());
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("That zip file couldn't be opened.");
  const [size, at] = [tail.getUint32(end + 12, true), tail.getUint32(end + 16, true)];
  if (at === 0xffffffff) throw new Error("That export is too big to open here. Unpack it, then choose the file called memories.json or conversations.json.");

  const list = new DataView(await zip.slice(at, at + size).arrayBuffer());
  const out: Entry[] = [];
  for (let i = 0; i + 46 <= list.byteLength && list.getUint32(i, true) === 0x02014b50; ) {
    const method = list.getUint16(i + 10, true);
    const packed = list.getUint32(i + 20, true);
    const nameLength = list.getUint16(i + 28, true);
    const start = list.getUint32(i + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(list.buffer, i + 46, nameLength));
    out.push({
      name,
      read: async () => {
        const head = new DataView(await zip.slice(start, start + 30).arrayBuffer());
        const from = start + 30 + head.getUint16(26, true) + head.getUint16(28, true);
        const body = zip.slice(from, from + packed);
        if (method === 0) return body;
        if (method !== 8) throw new Error(`${name} is packed in a way this app can't open.`);
        return new Response(body.stream().pipeThrough(new DecompressionStream("deflate-raw"))).blob();
      },
    });
    i += 46 + nameLength + list.getUint16(i + 30, true) + list.getUint16(i + 32, true);
  }
  return out;
}

export async function factsFromFile(name: string, file: Blob): Promise<Fact[]> {
  const start = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  if (start[0] === 0x50 && start[1] === 0x4b) {
    const entries = await openZip(file);
    const wanted = entries.filter((e) => WORTH.test(e.name));
    // Some exports are a zip inside a zip, and some people zip a folder of notes.
    const rest = wanted.length ? wanted : entries.filter((e) => /\.zip$/i.test(e.name) || NOTES.test(e.name));
    const all: Fact[] = [];
    for (const e of rest.slice(0, 400)) all.push(...(await factsFromFile(e.name, await e.read())));
    return once(all);
  }
  const text = await file.text();
  if (/\.json$/i.test(name) || /^\s*[[{]/.test(text.slice(0, 200))) {
    try {
      return factsFromJson(JSON.parse(text));
    } catch {
      if (/\.json$/i.test(name)) throw new Error(`${name.split("/").at(-1)} couldn't be read.`);
    }
  }
  return factsFromText(text, NOTES.test(name) ? titled(name.replace(NOTES, ".md")) : ABOUT);
}

// ── Before anything is saved ────────────────────────────────────────────────

export interface Reviewed extends Fact {
  /** Why it starts out unticked. */
  already?: boolean;
  secret?: string;
}

export function review(found: Fact[], known: string[]): Reviewed[] {
  return found.map((f) => ({ ...f, already: known.some((k) => alike(k, f.text)) || undefined, secret: secretIn(f.text) }));
}

/** What to paste into the other assistant. */
export const REQUEST = `I'm moving what you know about me to another app on my computer. Please write out everything you have saved or remember about me, word for word where you can.

Cover all of it: who I am, how I like you to answer, the instructions I've given you, people I've mentioned, my work and projects, tools I use, plans, dates and decisions.

Put it in one code block as plain text. Group it under headings that start with ##. Give each fact its own line that starts with a dash, as a full sentence that makes sense by itself. Don't shorten it or leave things out, except passwords, card numbers and ID numbers. If you run out of room, stop at the end of a line and carry on when I say "more".`;
