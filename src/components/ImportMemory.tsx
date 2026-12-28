"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Project } from "@/shared/types";
import type { Fact, Reviewed } from "@/shared/importing";
import { REQUEST, factsFromFile, factsFromText, review } from "@/shared/importing";
import { call, copyText, messageOf } from "./client";
import { logProblem } from "@/shared/errors";
import { moveRadio } from "./a11y";
import { Back } from "./icons";

const SOURCES = [
  { name: "ChatGPT", url: "https://chatgpt.com/", export: "In ChatGPT: Settings, Data controls, Export data." },
  { name: "Claude", url: "https://claude.ai/new", export: "In Claude on a computer: Settings, Privacy, Export data." },
  { name: "Gemini", url: "https://gemini.google.com/app" },
  { name: "Grok", url: "https://grok.com/" },
  { name: "Other" },
];

interface Found {
  from: string;
  facts: Reviewed[];
}

interface Props {
  project: Project;
  /** Facts that are already saved, so the same thing isn't brought in twice. */
  known: string[];
  onClose: () => void;
  onSaved: (n: number) => void;
}

export function ImportMemory({ project, known, onClose, onSaved }: Props) {
  const [source, setSource] = useState(SOURCES[0]!);
  const [text, setText] = useState("");
  const [here, setHere] = useState<{ name: string; facts: Fact[] }[]>([]);
  const [found, setFound] = useState<Found>();
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [over, setOver] = useState(false);
  const [problem, setProblem] = useState("");
  const picker = useRef<HTMLInputElement>(null);

  useEffect(() => {
    call<{ name: string; facts: Fact[] }[]>("GET", "/api/memory/import").then(setHere, (e) => {
      logProblem("memory already here", e);
      setProblem(messageOf(e));
    });
  }, []);

  const show = (from: string, facts: Fact[]) => {
    if (facts.length === 0) return setProblem("There was nothing about you in that. Check that the whole answer was copied, or choose another file.");
    setProblem("");
    setFound({ from, facts: review(facts, known) });
  };
  const open = async (files: Iterable<File>) => {
    setBusy(true);
    setProblem("");
    try {
      const facts: Fact[] = [];
      for (const f of files) facts.push(...(await factsFromFile(f.name, f)));
      show(source.name === "Other" ? "a file" : source.name, facts);
    } catch (e) {
      setProblem(messageOf(e));
    }
    setBusy(false);
  };

  if (found) {
    return <Review found={found} project={project} onBack={() => setFound(undefined)} onSaved={onSaved} />;
  }
  return (
    <>
      <div>
        <button className="plain back" onClick={onClose}>
          <Back /> Memory
        </button>
      </div>
      <div className="group">
        <h3>Where is it now?</h3>
        <div className="choices" role="radiogroup" aria-label="Where the memory is now" onKeyDown={moveRadio}>
          {SOURCES.map((s) => (
            <button key={s.name} type="button" role="radio" aria-checked={s === source} tabIndex={s === source ? 0 : -1} onClick={() => setSource(s)}>
              {s.name}
            </button>
          ))}
        </div>
      </div>
      <div className="group">
        <h3>Ask {source.name === "Other" ? "it" : source.name} to write it out</h3>
        <ol className="steps">
          <li>
            <p>Copy this request, and paste it into a new chat there.</p>
            <div className="row wrap">
              <button
                className="button small main"
                onClick={async () => {
                  setCopied(await copyText(REQUEST));
                  setTimeout(() => setCopied(false), 2000);
                }}
              >
                {copied ? "Copied" : "Copy the request"}
              </button>
              {source.url && (
                <a className="button small" href={source.url} target="_blank" rel="noopener noreferrer">
                  Open {source.name}
                </a>
              )}
            </div>
          </li>
          <li>
            <p>Copy its whole answer and paste it here.</p>
            <textarea className="field" aria-label="Its answer" rows={5} value={text} onChange={(e) => setText(e.target.value)} />
            <button className="button small main" disabled={!text.trim()} onClick={() => show(source.name === "Other" ? "another assistant" : source.name, factsFromText(text))}>
              Look through it
            </button>
          </li>
        </ol>
      </div>
      <div className="group">
        <h3>Or use a file</h3>
        <button
          className={`dropzone ${over ? "over" : ""}`}
          disabled={busy}
          onClick={() => picker.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            void open(e.dataTransfer.files);
          }}
        >
          {busy ? "Reading it" : "Choose a file, or drop one here"}
          <small>A ChatGPT or Claude export (.zip), or notes in .md, .txt or .json</small>
        </button>
        <input
          ref={picker}
          className="hidden-label"
          type="file"
          tabIndex={-1}
          aria-label="Memory file"
          multiple
          accept=".zip,.json,.md,.markdown,.txt"
          onChange={(e) => {
            if (e.target.files?.length) void open([...e.target.files]);
            e.target.value = "";
          }}
        />
        <p className="quiet">
          {source.export ? `${source.export} ` : ""}The file is read in this window and goes nowhere else. Nothing is saved until you&apos;ve looked through it.
        </p>
      </div>
      {here.length > 0 && (
        <div className="group">
          <h3>Already on this computer</h3>
          <div className="items">
            {here.map((h) => (
              <div key={h.name} className="item row">
                <b>{h.name}</b>
                <span className="state">
                  {h.facts.length} {h.facts.length === 1 ? "note" : "notes"}
                </span>
                <button className="button small push" onClick={() => show(h.name, h.facts)}>
                  Look through them
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
    </>
  );
}

function Review({ found, project, onBack, onSaved }: { found: Found; project: Project; onBack: () => void; onSaved: (n: number) => void }) {
  const { facts, from } = found;
  const [on, setOn] = useState(() => new Set(facts.flatMap((f, i) => (f.already || f.secret ? [] : [i]))));
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  const groups = useMemo(() => {
    const byTopic = new Map<string, number[]>();
    facts.forEach((f, i) => byTopic.set(f.topic, [...(byTopic.get(f.topic) ?? []), i]));
    return [...byTopic];
  }, [facts]);
  const already = facts.filter((f) => f.already).length;
  const flip = (ids: number[], to: boolean) => {
    const next = new Set(on);
    for (const i of ids) if (!facts[i]!.secret) to ? next.add(i) : next.delete(i);
    setOn(next);
  };

  const save = async () => {
    setSaving(true);
    setProblem("");
    try {
      const { saved } = await call<{ saved: number; left: number }>("POST", "/api/memory/import", {
        project: project.id,
        from,
        facts: facts.filter((_, i) => on.has(i)).map(({ text, topic }) => ({ text, topic })),
      });
      onSaved(saved);
    } catch (e) {
      setProblem(messageOf(e));
      setSaving(false);
    }
  };

  return (
    <>
      <div>
        <button className="plain back" onClick={onBack}>
          <Back /> Start over
        </button>
      </div>
      <p className="quiet">
        Found {facts.length} {facts.length === 1 ? "thing" : "things"} about you. Untick anything that&apos;s wrong, out of date or none of the other
        models&apos; business.{already > 0 && ` ${already === 1 ? "One you already have is" : `The ${already} you already have are`} unticked.`}
      </p>
      <div className="group">
        {groups.map(([topic, ids]) => {
          const ticked = ids.filter((i) => on.has(i)).length;
          return (
            <section key={topic} className="sheet">
              <h4>
                {topic}
                <button className="plain push" onClick={() => flip(ids, ticked === 0)}>
                  {ticked ? "Untick all" : "Tick all"}
                </button>
              </h4>
              <ul className="facts ticks">
                {ids.map((i) => {
                  const f = facts[i]!;
                  return (
                    <li key={i}>
                      <label>
                        <input type="checkbox" checked={on.has(i)} disabled={Boolean(f.secret)} onChange={(e) => flip([i], e.target.checked)} />
                        <span>
                          {f.secret ? f.text.replace(/\S{6,}/g, (w) => (/\d/.test(w) ? "•".repeat(8) : w)) : f.text}
                          {f.already && <small>You already have this</small>}
                          {f.secret && <small>Looks like {f.secret}, so it can&apos;t be saved</small>}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      <div className="save-bar">
        <button className="button main" disabled={saving || on.size === 0} onClick={save}>
          {saving ? "Saving" : `Save ${on.size} to memory`}
        </button>
      </div>
    </>
  );
}
