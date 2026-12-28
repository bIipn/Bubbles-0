"use client";

import { useCallback, useEffect, useState } from "react";
import type { MemoryFile, Project } from "@/shared/types";
import { ImportMemory } from "./ImportMemory";
import { call, copyText, messageOf } from "./client";

interface View {
  files: MemoryFile[];
  paste: string;
}

/** Pulls "- fact <!-- Claude, 2026-12-23 -->" apart into the fact and who saved it. */
function facts(text: string): { fact: string; by?: string; day?: string }[] {
  return text
    .split("\n")
    .filter((l) => /^\s*[-*]\s+\S/.test(l))
    .map((l) => {
      const mark = l.match(/<!--\s*(.*?),\s*(\d{4}-\d{2}-\d{2})\s*-->/);
      return { fact: l.replace(/<!--.*?-->/g, "").replace(/^\s*[-*]\s+/, "").trim(), by: mark?.[1], day: mark?.[2] };
    });
}

const niceDay = (day: string) => new Date(`${day}T12:00`).toLocaleDateString([], { month: "short", day: "numeric" });

function Sheet({ file, project, onSave }: { file: MemoryFile; project: Project; onSave: (text: string) => Promise<boolean> }) {
  const [draft, setDraft] = useState<string>();
  const list = facts(file.text);
  return (
    <section className="sheet">
      <h4>
        {file.title}
        <small>{file.scope === "everywhere" ? "" : `only in ${project.name}`}</small>
        <button className="plain push" onClick={() => setDraft(draft === undefined ? file.text : undefined)}>
          {draft === undefined ? "Edit" : "Cancel"}
        </button>
      </h4>
      {draft === undefined ? (
        <ul className="facts">
          {list.map((f, i) => (
            <li key={i}>
              {f.fact}
              {f.by && (
                <small>
                  {f.by}, {niceDay(f.day!)}
                </small>
              )}
            </li>
          ))}
          {list.length === 0 && <li className="quiet">No facts here yet.</li>}
        </ul>
      ) : (
        <form
          className="stack"
          style={{ marginTop: 10 }}
          onSubmit={async (e) => {
            e.preventDefault();
            if (await onSave(draft)) setDraft(undefined);
          }}
        >
          <textarea className="field" aria-label={`${file.title}, as text`} value={draft} onChange={(e) => setDraft(e.target.value)} />
          <div className="row">
            <button className="button small main">Save</button>
            <button type="button" className="button small" onClick={async () => (await onSave("")) && setDraft(undefined)}>
              Delete this file
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

interface Props {
  project: Project;
  changed: number;
  /** True while memory is being brought in from somewhere else. */
  bringing: boolean;
  onBring: (on: boolean) => void;
}

export function Memory({ project, changed, bringing, onBring }: Props) {
  const [view, setView] = useState<View>();
  const [news, setNews] = useState("");
  const [problem, setProblem] = useState("");
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try {
      setView(await call<View>("GET", `/api/memory?project=${project.id}`));
      setProblem("");
    } catch (e) {
      setProblem(messageOf(e));
    }
  }, [project.id]);
  useEffect(() => void load(), [load, changed]);

  const save = (file: MemoryFile) => async (text: string) => {
    try {
      setView(await call<View>("PUT", "/api/memory", { project: project.id, scope: file.scope, file: file.file, text }));
      return true;
    } catch (e) {
      setProblem(messageOf(e));
      return false;
    }
  };

  const shown = view?.files.filter((f) => f.count > 0 || f.text.trim()) ?? [];
  if (bringing) {
    return (
      <ImportMemory
        project={project}
        known={shown.flatMap((f) => facts(f.text).map((x) => x.fact))}
        onClose={() => onBring(false)}
        onSaved={(n) => {
          setNews(n === 0 ? "Nothing new to save. You had all of it." : `Saved ${n} ${n === 1 ? "thing" : "things"}. Every model knows ${n === 1 ? "it" : "them"} from its next answer.`);
          onBring(false);
          void load();
        }}
      />
    );
  }
  return (
    <>
      <p className="quiet">
        Every model reads and writes these. They are plain files on this computer, so you can open and change them yourself.
      </p>
      <button className="button" style={{ justifySelf: "start" }} onClick={() => onBring(true)}>
        Bring in memory
      </button>
      {news && (
        <p className="news" role="status">
          {news}
        </p>
      )}
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      {view && shown.length === 0 && (
        <section className="sheet">
          <p>
            Nothing saved yet. Tell any model something worth keeping, such as how you like your answers, or bring over what ChatGPT, Claude,
            Gemini or Grok already know about you.
          </p>
        </section>
      )}
      <div className="group">
        {shown.map((f) => (
          <Sheet key={`${f.scope}/${f.file}`} file={f} project={project} onSave={save(f)} />
        ))}
      </div>
      {view?.paste && (
        <div className="group">
          <h3>Take it to their own apps</h3>
          <p className="quiet">
            Signing in here doesn&apos;t send memory back to your Claude, ChatGPT, Grok or Gemini account. To carry it over, copy it and paste
            it into a chat in one of their apps.
          </p>
          <button
            className="button"
            style={{ justifySelf: "start" }}
            onClick={async () => {
              setCopied(await copyText(view.paste));
              setTimeout(() => setCopied(false), 2000);
            }}
          >
            {copied ? "Copied" : "Copy memory"}
          </button>
        </div>
      )}
    </>
  );
}
