import { topicOf } from "./prompthub.ts";

// Payloads: public repositories on GitHub that are worth having beside a piece of
// work, for the models to read and borrow from. They are found with GitHub's own
// public search, most-starred first, and loaded into the project's files.

/** A public repository, as GitHub's search gives it. */
export interface Repo {
  /** owner/name */
  full: string;
  about: string;
  stars: number;
  language?: string;
  /** Its licence by its short name, such as MIT. Missing when GitHub can't tell. */
  licence?: string;
  topics: string[];
  /** When something was last pushed to it. */
  updated: string;
  /** Its size on GitHub in kilobytes, with its whole history. */
  size: number;
  archived?: boolean;
  url: string;
}

export interface Found {
  repos: Repo[];
  /** How many GitHub has in all. */
  total: number;
  page: number;
  more: boolean;
}

/** A repository that was loaded into a project. */
export interface Loaded {
  full: string;
  /** Its folder inside the project's payloads folder. */
  folder: string;
  about: string;
  stars?: number;
  licence?: string;
  /** The file in it that holds its licence, when it has one at the top. */
  licenceFile?: string;
  url: string;
  /** The commit it was at. */
  commit?: string;
  loadedAt: string;
  files: number;
  bytes: number;
  /** Files that were left out: too big, or with a name this computer can't keep. */
  skipped: number;
  /** True when it was too big to load whole. */
  partial?: boolean;
}

/** What the screen is given about a project's payloads. */
export interface PayloadState {
  loaded: Loaded[];
  /** The folder they are in, as a path on this computer. */
  folder: string;
}

/** The folder in a project's files that payloads go into. */
export const PAYLOADS = "payloads";
/** A note Bubbles leaves in each one, which is also how it knows a folder as its own. */
export const PAYLOAD_NOTE = ".bubbles-payload.json";
/** What is shown when nothing is picked or typed. */
export const MOST_STARRED = "stars:>80000";
export const PER_PAGE = 20;

/** owner/name, the way GitHub allows them to be written. */
const REPO = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;

/** owner/name out of what was typed or pasted: the name itself, or its address on GitHub. */
export function repoName(typed: string): string | undefined {
  const text = typed
    .trim()
    .replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, "")
    .replace(/\.git$/i, "")
    .replace(/\/+$/, "");
  const full = text.split(/[/?#]/).slice(0, 2).join("/");
  if (!REPO.test(full)) return undefined;
  const name = full.split("/")[1]!;
  return name === "." || name === ".." ? undefined : full;
}

/** What GitHub's search is asked: the words that were typed, inside the topic that is picked. */
export function searchFor(topicId: string | undefined, text: string): string {
  const words = text.replace(/\s+/g, " ").trim().slice(0, 200);
  const topic = topicId ? topicOf(topicId) : undefined;
  return [words, topic?.find].filter(Boolean).join(" ") || MOST_STARRED;
}

/** The folder a repository is loaded into: lower case, and safe on every system. */
export function folderFor(full: string): string {
  const name = full
    .toLowerCase()
    .replace(/\//g, "-")
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "")
    .slice(0, 80)
    .replace(/[-.]+$/, "");
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/.test(name) || !name ? `repo-${name}` : name;
}

/** A folder name of the kind folderFor makes, and nothing that could be a path. */
export const isPayloadFolder = (name: string): boolean => /^[a-z0-9][a-z0-9._-]{0,90}$/.test(name) && !name.includes("..");

const text = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");

/**
 * A licence's short name, the way GitHub writes one (MIT, Apache-2.0, GPL-3.0-or-later).
 * Anything else is dropped: the name is among what the models are told, so it can't be a sentence.
 */
export const licenceName = (v: unknown): string => (typeof v === "string" && /^[A-Za-z0-9][A-Za-z0-9.+-]{0,39}$/.test(v) ? v : "");

/** Reads GitHub's answer to a search, and keeps only what is used. Anything odd in it is dropped. */
export function readFound(answer: unknown, page: number): Found {
  const a = (answer && typeof answer === "object" ? answer : {}) as { total_count?: unknown; items?: unknown };
  const items = Array.isArray(a.items) ? a.items : [];
  const repos: Repo[] = [];
  for (const item of items) {
    const r = readRepo(item);
    if (r) repos.push(r);
  }
  const total = typeof a.total_count === "number" && a.total_count >= 0 ? a.total_count : repos.length;
  // GitHub's search hands out the first thousand and no more.
  return { repos, total, page, more: repos.length === PER_PAGE && page * PER_PAGE < Math.min(total, 1000) };
}

/** One repository out of GitHub's answer. */
export function readRepo(item: unknown): Repo | undefined {
  if (!item || typeof item !== "object") return undefined;
  const r = item as Record<string, unknown>;
  const full = repoName(text(r.full_name, 200));
  if (!full) return undefined;
  const licence = r.license && typeof r.license === "object" ? licenceName((r.license as Record<string, unknown>).spdx_id) : "";
  return {
    full,
    about: text(r.description, 300).replace(/\s+/g, " ").trim(),
    stars: typeof r.stargazers_count === "number" ? r.stargazers_count : 0,
    ...(text(r.language, 40) ? { language: text(r.language, 40) } : {}),
    // GitHub says NOASSERTION when it found a licence file it couldn't name.
    ...(licence && licence !== "NOASSERTION" ? { licence } : {}),
    topics: Array.isArray(r.topics) ? r.topics.filter((t): t is string => typeof t === "string").slice(0, 8) : [],
    updated: text(r.pushed_at, 40) || text(r.updated_at, 40),
    size: typeof r.size === "number" ? r.size : 0,
    ...(r.archived === true ? { archived: true } : {}),
    url: `https://github.com/${full}`,
  };
}

/** 1234 as 1.2k, 1234567 as 1.2M. */
export function short(n: number): string {
  if (n >= 999_500) return `${(n / 1_000_000).toFixed(n >= 9_950_000 ? 0 : 1).replace(/\.0$/, "")}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 9950 ? 0 : 1).replace(/\.0$/, "")}k`;
  return String(Math.round(n));
}

/** A size in bytes, as people say it. */
export function sizeWords(bytes: number): string {
  if (bytes >= 1_000_000_000) return `${(bytes / 1_000_000_000).toFixed(1).replace(/\.0$/, "")} GB`;
  if (bytes >= 1_000_000) return `${Math.round(bytes / 1_000_000)} MB`;
  if (bytes >= 1000) return `${Math.round(bytes / 1000)} kB`;
  return `${bytes} bytes`;
}

/** What the models are asked when the person wants to know what is in one. */
export const askAbout = (p: Pick<Loaded, "full" | "folder">): string =>
  `Read ${PAYLOADS}/${p.folder} (${p.full}) and tell me what it is, how it is laid out, and which parts of it would help with what we're working on.`;

/** What a loaded repository's licence is, as far as it is known, in a sentence. */
export function licenceWords(p: Pick<Loaded, "licence" | "licenceFile">): string {
  if (p.licence) return `Licence: ${p.licence}${p.licenceFile ? ` (see ${p.licenceFile})` : ""}.`;
  return p.licenceFile ? `Its licence is in ${p.licenceFile}.` : "No licence was found in it.";
}
