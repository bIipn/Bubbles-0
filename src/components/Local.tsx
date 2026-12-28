"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { sizeWords } from "@/shared/localmodels";
import type { LocalDownload, LocalModel, LocalOffer, LocalState } from "@/shared/types";
import { call, desktop, messageOf } from "./client";

// The part of the Accounts panel for models that run on this computer: which are
// here, which are worth getting, and how far a download is.

const LIBRARY = "https://ollama.com/library";

/** What a model can do, in a few words. */
function can(m: { tools: boolean; thinks: boolean; sees: boolean }): string {
  return [m.tools ? "uses files and tools" : "only chats", m.thinks ? "thinks first" : "", m.sees ? "sees pictures" : ""].filter(Boolean).join(", ");
}

interface Props {
  /** Changes when the accounts were checked again, so this looks again too. */
  checked: string;
  /** A model was added or removed, so the rest of the screen should hear of it. */
  onChanged: () => void;
}

export function LocalModels({ checked, onChanged }: Props) {
  const [state, setState] = useState<LocalState>();
  const [name, setName] = useState("");
  const [problem, setProblem] = useState("");
  const [sure, setSure] = useState<string>();
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setState(await call<LocalState>("GET", "/api/local"));
    } catch (e) {
      setProblem(messageOf(e));
    }
  }, []);
  useEffect(() => void load(), [load, checked]);

  // While something is downloading, keep looking. When the last one is in, tell the rest of the screen.
  const going = state?.downloads.some((d) => d.state === "going") ?? false;
  const was = useRef(false);
  useEffect(() => {
    if (was.current && !going) onChanged();
    was.current = going;
    if (!going) return;
    const timer = setInterval(() => void load(), 1000);
    return () => clearInterval(timer);
  }, [going, load, onChanged]);

  const act = async (what: "download" | "stop" | "forget" | "remove", model: string): Promise<boolean> => {
    setProblem("");
    setBusy(true);
    try {
      setState(await call<LocalState>("POST", "/api/local", { do: what, model }));
      if (what === "remove") onChanged();
      return true;
    } catch (e) {
      setProblem(messageOf(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (!state || state.ollama !== "running")
    return problem ? (
      <p className="problem" role="alert">
        {problem}
      </p>
    ) : null;

  const getting = (id: string) => state.downloads.some((d) => d.model === id && d.state !== "done");
  const offers = state.offers.filter((o) => !o.have && !getting(o.id));
  const shown = all ? offers : offers.slice(0, 3);
  const tight = (gb: number) => state.free !== undefined && gb + 1 > state.free;

  const have = (m: LocalModel) => (
    <li key={m.id}>
      <span>
        <code>{m.id}</code>
        <small>
          {sizeWords(m.size)}, {can(m)}
          {m.fit === "slow" && ". Slow on this computer"}
          {m.fit === "no" && ". Too big for this computer's memory"}
        </small>
      </span>
      {sure === m.id ? (
        <span className="row">
          <button
            className="button small"
            disabled={busy}
            onClick={async () => {
              await act("remove", m.id);
              setSure(undefined);
            }}
          >
            Delete it
          </button>
          <button className="plain" onClick={() => setSure(undefined)}>
            Keep
          </button>
        </span>
      ) : (
        <button className="plain" onClick={() => setSure(m.id)}>
          Remove
        </button>
      )}
    </li>
  );

  const download = (d: LocalDownload) => (
    <li key={d.model} className="getting">
      <span>
        <code>{d.model}</code>
        <small role="status">
          {d.state === "going" && `Downloading, ${d.percent}%: ${d.says}`}
          {d.state === "done" && "Downloaded. It's ready to use."}
          {d.state === "stopped" && d.says}
          {d.state === "failed" && (d.problem ?? "It didn't work.")}
        </small>
      </span>
      {d.state === "going" && (
        <button className="plain" onClick={() => act("stop", d.model)}>
          Stop
        </button>
      )}
      {(d.state === "stopped" || d.state === "failed") && (
        <span className="row">
          <button className="button small" disabled={busy} onClick={() => act("download", d.model)}>
            {d.state === "stopped" ? "Go on" : "Try again"}
          </button>
          <button className="plain" onClick={() => act("forget", d.model)}>
            Dismiss
          </button>
        </span>
      )}
      {d.state === "going" && (
        <div className="meter">
          <div role="progressbar" aria-label={`Downloading ${d.model}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={d.percent}>
            <i style={{ width: `${d.percent}%` }} />
          </div>
        </div>
      )}
    </li>
  );

  const offer = (o: LocalOffer) => (
    <li key={o.id}>
      <span>
        <code>{o.id}</code>
        <small>
          {sizeWords(o.gb * 1e9)} from {o.maker}, {can(o)}
          {o.best && ". A good one to start with here"}
          {o.fit === "slow" && ". It runs here, but slowly"}
          {tight(o.gb) && ". Not enough free disk space"}
        </small>
      </span>
      <button className={`button small ${o.best ? "main" : ""}`} disabled={busy || tight(o.gb)} onClick={() => act("download", o.id)}>
        Download
      </button>
    </li>
  );

  return (
    <div className="local">
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      {state.models.length > 0 && <ul aria-label="Models on this computer">{state.models.map(have)}</ul>}
      {state.downloads.length > 0 && <ul aria-label="Downloads">{state.downloads.map(download)}</ul>}

      <h3>{state.models.length ? "Get another" : "Get a model"}</h3>
      <p className="quiet">
        This computer has {state.memory} GB of memory, which decides how big a model it can run
        {state.free !== undefined && `, and ${state.free} GB of free disk space`}. Bigger ones answer better and more slowly.
      </p>
      {shown.length > 0 && <ul aria-label="Models to download">{shown.map(offer)}</ul>}
      {offers.length > 3 && (
        <button className="plain" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show ${offers.length - 3} more`}
        </button>
      )}
      <form
        className="row wrap"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await act("download", name.trim())) setName("");
        }}
      >
        <input className="field" aria-label="Any other model, by its name" placeholder="Any other model, by its name" value={name} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(e) => setName(e.target.value)} />
        <button className="button small" disabled={busy || !name.trim()}>
          Download
        </button>
      </form>
      <p className="quiet">
        Ollama lists every model at{" "}
        <a
          href={LIBRARY}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => {
            const app = desktop();
            if (!app) return;
            e.preventDefault();
            app.openPage(LIBRARY);
          }}
        >
          ollama.com/library
        </a>
        . Ones that run on Ollama&apos;s servers bill for what they use, so they&apos;re left out here.
      </p>
    </div>
  );
}
