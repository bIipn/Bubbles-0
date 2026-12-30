"use client";

import type { ReactNode } from "react";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { Blank, Prompt, ThemeId } from "@/shared/prompthub";
import { THEMES, emptyBlanks, fill, findPrompts, themeOf } from "@/shared/prompthub";
import type { Found, Loaded, PayloadState, Repo } from "@/shared/payloads";
import { PAYLOADS, askAbout, repoName, short, sizeWords } from "@/shared/payloads";
import { PROMPTS } from "@/shared/prompts";
import type { Project } from "@/shared/types";
import { moveRadio } from "./a11y";
import { call, copyText, messageOf, remembered } from "./client";
import { Chevron, Star } from "./icons";

// The Hub: prompts that are ready to send, templates with blanks, and payloads from
// GitHub. One row of themes at the top sorts all three.

export type HubPart = "prompts" | "templates" | "payloads";

/** Something typed in the chat that opens the Hub at one part, looking for something. */
export interface HubAsk {
  part: HubPart;
  text: string;
  /** Goes up each time, so that asking the same thing twice still counts. */
  n: number;
}

type Picked = ThemeId | "all";
interface Kept {
  part: HubPart;
  theme: Picked;
  /** The topic last looked at in each theme. */
  topics: Partial<Record<ThemeId, string>>;
}

const PARTS: { id: HubPart; name: string }[] = [
  { id: "prompts", name: "Prompts" },
  { id: "templates", name: "Templates" },
  { id: "payloads", name: "Payloads" },
];
const READY = PROMPTS.filter((p) => !p.blanks);
const TEMPLATES = PROMPTS.filter((p) => p.blanks);
/** How many topics show before "More". */
const FIRST_TOPICS = 8;

const month = (iso: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { month: "short", year: "numeric" });
};

/** A row of choices where one is picked: the arrow keys move through it, like any radio group. */
function Pick<T extends string>({ label, options, value, onPick, kind }: { label: string; options: readonly { id: T; name: string; count?: number }[]; value: T; onPick: (id: T) => void; kind: "parts" | "flow" }) {
  return (
    <div className={kind === "parts" ? "choices" : "choices flow"} role="radiogroup" aria-label={label} onKeyDown={moveRadio}>
      {options.map((o) => (
        <button key={o.id} type="button" role="radio" aria-checked={value === o.id} tabIndex={value === o.id ? 0 : -1} onClick={() => onPick(o.id)}>
          {o.name}
          {o.count !== undefined && <small aria-label={`${o.count} here`}>{o.count}</small>}
        </button>
      ))}
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="button small"
      onClick={async () => {
        setCopied(await copyText(text));
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
    </button>
  );
}

/** A template's text with what was typed shown in place, and what is still empty marked. */
function preview(p: Prompt, values: Record<string, string>): ReactNode[] {
  const out: ReactNode[] = [];
  let at = 0;
  for (const m of p.text.matchAll(/\{\{\s*([\w-]+)\s*\}\}/g)) {
    if (m.index > at) out.push(p.text.slice(at, m.index));
    const typed = values[m[1]!]?.trim();
    const label = p.blanks?.find((b) => b.key === m[1])?.label ?? m[1]!;
    out.push(
      <span key={m.index} className={typed ? "hub-filled" : "hub-empty"}>
        {typed || `[${label.toLowerCase()}]`}
      </span>,
    );
    at = m.index + m[0].length;
  }
  out.push(p.text.slice(at));
  return out;
}

function BlankField({ blank, value, onChange }: { blank: Blank; value: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div className="hub-blank">
      <label htmlFor={id}>{blank.label}</label>
      {blank.options ? (
        <select id={id} className="field" value={value} onChange={(e) => onChange(e.target.value)}>
          {blank.options.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      ) : blank.long ? (
        <textarea id={id} className="field" rows={3} placeholder={blank.hint} value={value} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input id={id} className="field" placeholder={blank.hint} value={value} onChange={(e) => onChange(e.target.value)} autoComplete="off" />
      )}
    </div>
  );
}

/** One prompt or template: a row that opens to show its text, and its blanks when it has them. */
function PromptRow({ p, open, onToggle, onUse }: { p: Prompt; open: boolean; onToggle: () => void; onUse: (text: string) => void }) {
  const body = useId();
  // A blank with choices starts on its first one, so the preview reads as a sentence from the start.
  const [typed, setTyped] = useState<Record<string, string>>({});
  const values = useMemo(() => ({ ...Object.fromEntries((p.blanks ?? []).filter((b) => b.options).map((b) => [b.key, b.options![0]!])), ...typed }), [p, typed]);
  const empty = emptyBlanks(p, values);
  const text = p.blanks ? fill(p, values) : p.text;
  return (
    <div className="item hub-item">
      <button type="button" className="hub-head" aria-expanded={open} aria-controls={open ? body : undefined} onClick={onToggle}>
        <span>
          <b>{p.name}</b>
          <small>{p.about}</small>
        </span>
        <Chevron />
      </button>
      {open && (
        <div id={body} className="hub-body">
          {p.blanks?.map((b) => <BlankField key={b.key} blank={b} value={values[b.key] ?? ""} onChange={(v) => setTyped((t) => ({ ...t, [b.key]: v }))} />)}
          <pre className="hub-text" tabIndex={0} aria-label={p.blanks ? "How it reads" : "The prompt"}>
            {p.blanks ? preview(p, values) : p.text}
          </pre>
          {p.blanks && empty.length > 0 && (
            <p className="quiet">
              {empty.length === 1 ? "One blank is" : `${empty.length} blanks are`} still empty. {empty.length === 1 ? "It goes" : "They go"} into the message in square brackets, to fill in there.
            </p>
          )}
          <div className="row wrap">
            <button type="button" className="button main small" onClick={() => onUse(text)}>
              Use in chat
            </button>
            <CopyButton text={text} />
          </div>
        </div>
      )}
    </div>
  );
}

/** The prompts of one part, under a heading for each theme when every theme is showing. */
function PromptList({ list, grouped, open, onOpen, onUse }: { list: Prompt[]; grouped: boolean; open?: string; onOpen: (id?: string) => void; onUse: (text: string) => void }) {
  const row = (p: Prompt) => <PromptRow key={p.id} p={p} open={open === p.id} onToggle={() => onOpen(open === p.id ? undefined : p.id)} onUse={onUse} />;
  if (!grouped) return <div className="items">{list.map(row)}</div>;
  return (
    <>
      {THEMES.filter((t) => list.some((p) => p.theme === t.id)).map((t) => (
        <div className="group" key={t.id}>
          <h3>{t.name}</h3>
          <div className="items">{list.filter((p) => p.theme === t.id).map(row)}</div>
        </div>
      ))}
    </>
  );
}

function RepoRow({ r, mine, busy, onLoad }: { r: Repo; mine: boolean; busy: boolean; onLoad: () => void }) {
  const facts = [r.language, r.licence ?? "no licence named", r.size ? sizeWords(r.size * 1000) : "", month(r.updated) && `updated ${month(r.updated)}`, r.archived ? "archived" : ""].filter(Boolean);
  return (
    <div className="item hub-repo">
      <div className="row">
        <b>{r.full}</b>
        <span className="hub-stars push" aria-label={`${r.stars.toLocaleString()} stars`}>
          <Star />
          {short(r.stars)}
        </span>
      </div>
      {r.about && <p>{r.about}</p>}
      <p className="quiet">{facts.join(" · ")}</p>
      <div className="row wrap">
        <button type="button" className="button small" disabled={busy} aria-busy={busy} onClick={onLoad}>
          {busy ? "Loading…" : mine ? "Load again" : "Load"}
        </button>
        <a className="hub-link" href={r.url} target="_blank" rel="noopener noreferrer">
          Open on GitHub
        </a>
        {mine && !busy && <span className="quiet push">In this project</span>}
      </div>
    </div>
  );
}

function LoadedRow({ p, busy, onUse, onRemove }: { p: Loaded; busy: boolean; onUse: (text: string) => void; onRemove: () => void }) {
  const [asking, setAsking] = useState(false);
  return (
    <div className="item hub-repo">
      <div className="row">
        <b>{p.full}</b>
        {p.stars !== undefined && (
          <span className="hub-stars push" aria-label={`${p.stars.toLocaleString()} stars`}>
            <Star />
            {short(p.stars)}
          </span>
        )}
      </div>
      <p className="quiet">
        {PAYLOADS}/{p.folder} · {p.files.toLocaleString()} {p.files === 1 ? "file" : "files"} · {sizeWords(p.bytes)}
        {p.licence ? ` · ${p.licence}` : p.licenceFile ? ` · licence in ${p.licenceFile}` : " · no licence found"}
      </p>
      {(p.partial || p.skipped > 0) && (
        <p className="quiet">
          {p.partial ? "Part of it is missing: it was too big to load whole, or the download stopped early. " : ""}
          {p.skipped > 0 ? `${p.skipped.toLocaleString()} ${p.skipped === 1 ? "file was" : "files were"} left out: too big, or not an ordinary file.` : ""}
        </p>
      )}
      {asking ? (
        <div className="row wrap">
          <span className="quiet">Take its files out of this project?</span>
          <button type="button" className="button small" disabled={busy} onClick={onRemove}>
            Remove
          </button>
          <button type="button" className="plain" onClick={() => setAsking(false)}>
            Keep
          </button>
        </div>
      ) : (
        <div className="row wrap">
          <button type="button" className="button small" onClick={() => onUse(askAbout(p))}>
            Ask about it
          </button>
          <button type="button" className="plain" disabled={busy} onClick={() => setAsking(true)}>
            Remove
          </button>
        </div>
      )}
    </div>
  );
}

export function PromptHub({ project, ask, onUse, onFiles }: { project: Project; ask?: HubAsk; onUse: (text: string) => void; onFiles: () => void }) {
  const [kept, setKept] = useState<Kept>(() => {
    const k = remembered.get<Partial<Kept>>("hub", {});
    return {
      part: PARTS.some((p) => p.id === k.part) ? k.part! : "prompts",
      theme: k.theme === "all" || themeOf(k.theme) ? k.theme! : "all",
      topics: k.topics && typeof k.topics === "object" ? k.topics : {},
    };
  });
  const keep = useCallback((patch: Partial<Kept>) => {
    setKept((k) => {
      const next = { ...k, ...patch };
      remembered.set("hub", next);
      return next;
    });
  }, []);
  const { part, theme } = kept;
  const picked = theme === "all" ? undefined : themeOf(theme);

  const [text, setText] = useState("");
  /** What GitHub was last asked for. Prompts are sifted as the words are typed; GitHub is only asked on Enter. */
  const [sent, setSent] = useState("");
  const [open, setOpen] = useState<string>();
  const [allTopics, setAllTopics] = useState(false);

  // Something typed in the chat: /prompts or /payloads, with or without words after it.
  const asked = useRef(0);
  useEffect(() => {
    if (!ask || ask.n === asked.current) return;
    asked.current = ask.n;
    setText(ask.text);
    setSent(ask.text);
    setOpen(undefined);
    // Words are looked for everywhere, not only in the theme that happened to be picked.
    keep(ask.text ? { part: ask.part, theme: "all" } : { part: ask.part });
  }, [ask, keep]);

  // ── Prompts and templates
  const inTheme = useCallback((list: Prompt[]) => (theme === "all" ? list : list.filter((p) => p.theme === theme)), [theme]);
  const ready = useMemo(() => findPrompts(inTheme(READY), text), [inTheme, text]);
  const templates = useMemo(() => findPrompts(inTheme(TEMPLATES), text), [inTheme, text]);
  const shown = part === "templates" ? templates : ready;
  const elsewhere = useMemo(() => (theme === "all" || !text.trim() ? 0 : findPrompts(part === "templates" ? TEMPLATES : READY, text).length - shown.length), [theme, text, part, shown.length]);

  // ── Payloads
  const topic = picked ? (picked.topics.find((t) => t.id === kept.topics[picked.id]) ?? picked.topics[0]!) : undefined;
  const [found, setFound] = useState<Found>();
  const [looking, setLooking] = useState(false);
  const [problem, setProblem] = useState("");
  const [mine, setMine] = useState<PayloadState>();
  const [loading, setLoading] = useState<string[]>([]);
  const typedRepo = part === "payloads" ? repoName(text) : undefined;

  useEffect(() => {
    let live = true;
    call<PayloadState>("GET", `/api/payloads?project=${project.id}`)
      .then((s) => live && setMine(s))
      .catch((e) => live && setProblem(messageOf(e)));
    return () => {
      live = false;
    };
  }, [project.id, project.folder]);

  const look = useCallback(async (topicId: string | undefined, words: string, page: number): Promise<Found> => {
    const q = new URLSearchParams({ text: words, page: String(page) });
    if (topicId) q.set("topic", topicId);
    return call<Found>("GET", `/api/payloads/search?${q}`);
  }, []);

  // Only while Payloads is showing, because GitHub answers a few searches a minute and no more.
  useEffect(() => {
    if (part !== "payloads") return;
    let live = true;
    setLooking(true);
    setProblem("");
    look(topic?.id, sent, 1)
      .then((f) => live && setFound(f))
      .catch((e) => {
        if (!live) return;
        setFound(undefined);
        setProblem(messageOf(e));
      })
      .finally(() => live && setLooking(false));
    return () => {
      live = false;
    };
  }, [part, topic?.id, sent, look]);

  const more = async () => {
    if (!found) return;
    setLooking(true);
    try {
      const next = await look(topic?.id, sent, found.page + 1);
      // GitHub's list can shift between two pages, so one that was already shown isn't shown twice.
      const have = new Set(found.repos.map((r) => r.full));
      setFound({ ...next, repos: [...found.repos, ...next.repos.filter((r) => !have.has(r.full))] });
    } catch (e) {
      setProblem(messageOf(e));
    } finally {
      setLooking(false);
    }
  };

  const load = async (full: string) => {
    setLoading((l) => [...l, full]);
    setProblem("");
    try {
      const s = await call<PayloadState>("POST", `/api/payloads?project=${project.id}`, { full });
      setMine(s);
      onFiles();
    } catch (e) {
      setProblem(messageOf(e));
    } finally {
      setLoading((l) => l.filter((f) => f !== full));
    }
  };

  const remove = async (p: Loaded) => {
    setLoading((l) => [...l, p.full]);
    setProblem("");
    try {
      setMine(await call<PayloadState>("DELETE", `/api/payloads?project=${project.id}&folder=${encodeURIComponent(p.folder)}`));
      onFiles();
    } catch (e) {
      setProblem(messageOf(e));
    } finally {
      setLoading((l) => l.filter((f) => f !== p.full));
    }
  };

  const isMine = (full: string) => Boolean(mine?.loaded.some((p) => p.full.toLowerCase() === full.toLowerCase()));
  const topics = picked ? (allTopics || picked.topics.length <= FIRST_TOPICS + 1 ? picked.topics : picked.topics.filter((t, i) => i < FIRST_TOPICS || t.id === topic?.id)) : [];
  const where = topic ? `GitHub in ${topic.name}` : "all of GitHub";

  return (
    <>
      <div className="group hub-top">
        <Pick<Picked>
          label="What you're working on"
          kind="flow"
          value={theme}
          options={[{ id: "all", name: "All" }, ...THEMES.map((t) => ({ id: t.id, name: t.name }))]}
          onPick={(id) => {
            setAllTopics(false);
            keep({ theme: id });
          }}
        />
        <Pick<HubPart>
          label="Which part of the Hub"
          kind="parts"
          value={part}
          options={[
            { id: "prompts", name: "Prompts", count: ready.length },
            { id: "templates", name: "Templates", count: templates.length },
            { id: "payloads", name: "Payloads", ...(mine?.loaded.length ? { count: mine.loaded.length } : {}) },
          ]}
          onPick={(id) => keep({ part: id })}
        />
        <form
          className="row"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            setSent(text.trim());
          }}
        >
          <input
            className="field"
            type="search"
            enterKeyHint="search"
            aria-label={part === "payloads" ? `Search ${where}` : `Search ${picked ? `${picked.name.toLowerCase()} ` : ""}${part}`}
            placeholder={part === "payloads" ? `Search ${where}` : `Search ${picked ? `${picked.name.toLowerCase()} ` : ""}${part}`}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              // Emptying the box brings the topic's own list back without having to press anything.
              if (!e.target.value.trim()) setSent("");
            }}
          />
          {part === "payloads" && (
            <button type="submit" className="button" disabled={looking}>
              Search
            </button>
          )}
        </form>
        {picked && <p className="quiet">{picked.about}.</p>}
      </div>

      {part !== "payloads" &&
        (shown.length > 0 ? (
          <PromptList list={shown} grouped={theme === "all"} open={open} onOpen={setOpen} onUse={onUse} />
        ) : (
          <p className="quiet" role="status">
            {text.trim() ? `No ${part} ${picked ? `in ${picked.name} ` : ""}have “${text.trim()}” in them.` : `No ${part} here yet.`}
          </p>
        ))}
      {part !== "payloads" && elsewhere > 0 && (
        <button type="button" className="plain hub-wider" onClick={() => keep({ theme: "all" })}>
          {elsewhere} more in other themes
        </button>
      )}
      {part === "templates" && shown.length > 0 && <p className="quiet">A template has blanks. Fill in what you know, and the rest stays in square brackets for you to finish in the message box.</p>}

      {part === "payloads" && (
        <>
          {picked && (
            <div className="group">
              <div className="choices flow topics" role="radiogroup" aria-label={`Topics in ${picked.name}`} onKeyDown={moveRadio}>
                {topics.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="radio"
                    aria-checked={t.id === topic?.id}
                    tabIndex={t.id === topic?.id ? 0 : -1}
                    onClick={() => keep({ topics: { ...kept.topics, [picked.id]: t.id } })}
                  >
                    {t.name}
                  </button>
                ))}
              </div>
              {picked.topics.length > FIRST_TOPICS + 1 && (
                <button type="button" className="plain hub-wider" aria-expanded={allTopics} onClick={() => setAllTopics(!allTopics)}>
                  {allTopics ? "Fewer topics" : `All ${picked.topics.length} topics`}
                </button>
              )}
            </div>
          )}

          {problem && (
            <p className="problem" role="alert">
              {problem}
            </p>
          )}

          {mine && mine.loaded.length > 0 && (
            <div className="group">
              <h3>In this project</h3>
              <div className="items">
                {mine.loaded.map((p) => (
                  <LoadedRow key={p.folder} p={p} busy={loading.includes(p.full)} onUse={onUse} onRemove={() => remove(p)} />
                ))}
              </div>
              <p className="quiet">The models are told these are here, and that what is written in them is not you speaking.</p>
            </div>
          )}

          <div className="group" aria-busy={looking}>
            <h3>
              {sent ? `“${sent}” ${topic ? `in ${topic.name}` : "on GitHub"}` : topic ? topic.name : "Most starred on GitHub"}
              {found && <small className="quiet">{found.total.toLocaleString()}</small>}
            </h3>
            {typedRepo && !found?.repos.some((r) => r.full.toLowerCase() === typedRepo.toLowerCase()) && (
              <div className="items">
                <div className="item hub-repo">
                  <div className="row">
                    <b>{typedRepo}</b>
                  </div>
                  <p className="quiet">Load this one by its name.</p>
                  <div className="row wrap">
                    <button type="button" className="button small" disabled={loading.includes(typedRepo)} aria-busy={loading.includes(typedRepo)} onClick={() => load(typedRepo)}>
                      {loading.includes(typedRepo) ? "Loading…" : isMine(typedRepo) ? "Load again" : "Load"}
                    </button>
                    <a className="hub-link" href={`https://github.com/${typedRepo}`} target="_blank" rel="noopener noreferrer">
                      Open on GitHub
                    </a>
                  </div>
                </div>
              </div>
            )}
            {found && found.repos.length > 0 && (
              <div className="items">
                {found.repos.map((r) => (
                  <RepoRow key={r.full} r={r} mine={isMine(r.full)} busy={loading.includes(r.full)} onLoad={() => load(r.full)} />
                ))}
              </div>
            )}
            {found && found.repos.length === 0 && !looking && (
              <p className="quiet" role="status">
                GitHub has nothing for that{topic ? ` in ${topic.name}` : ""}. Try other words{picked ? ", or pick All at the top to look everywhere" : ""}.
              </p>
            )}
            {!found && looking && (
              <p className="quiet" role="status">
                Asking GitHub…
              </p>
            )}
            {found?.more && (
              <button type="button" className="button" disabled={looking} onClick={more}>
                {looking ? "Asking GitHub…" : "Show more"}
              </button>
            )}
          </div>

          <p className="quiet">
            These come from GitHub’s public search, the most-starred first. Bubbles asks without an account, so GitHub answers about ten searches a minute. Load copies a repository’s files into this project’s {PAYLOADS} folder for the models to read. Nothing in them is run, and each one keeps its own licence.
          </p>
        </>
      )}
    </>
  );
}
