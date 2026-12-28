"use client";

import { useState } from "react";
import type { ReactNode } from "react";
import type { AppState, Project, ProviderStatus, UpdateState } from "@/shared/types";
import { PROVIDERS, PROVIDER_NAME } from "@/shared/types";
import { desktop } from "./client";
import { Close, Phone, Plus, Sun } from "./icons";

interface Props {
  eyes: ReactNode;
  /** On a phone the chats sit off to the side until they're opened. */
  narrow?: boolean;
  state: AppState;
  accounts: ProviderStatus[];
  threadId?: string;
  projectId: string;
  open: boolean;
  onNew: (projectId: string) => void;
  onOpen: (threadId: string) => void;
  onAddProject: (name: string) => Promise<boolean>;
  onAccounts: () => void;
  /** Not there on a phone itself. */
  onPhone?: () => void;
  onLook: () => void;
  /** What the desktop app says about updates. Not there in a browser or on a phone. */
  update?: UpdateState;
  onCheckup: () => void;
  onClose?: () => void;
}

/** Something about updates worth a line of its own: one that is ready, on its way, or was taken back. */
function updateNote(u: UpdateState | undefined): { text: string; act?: string } | undefined {
  if (!u || u.off) return undefined;
  if (u.wentBack) return { text: `${u.wentBack.version} didn't work here` };
  const next = u.latest?.version;
  if (u.phase === "ready") return { text: `${next} is here`, act: "Switch" };
  if (u.phase === "downloading") return { text: `Getting ${next}` };
  if (u.phase === "available") return { text: `${next} is out` };
  if (u.phase === "reinstall") return { text: `${next} needs a fresh install` };
  return undefined;
}

const WORD: Record<ProviderStatus["state"], string> = {
  ready: "Ready",
  signed_out: "Sign in",
  missing: "Set up",
  needs_key: "Add a key",
  needs_model: "Get a model",
  error: "Needs a look",
};

export function Sidebar(p: Props) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const note = updateNote(p.update);

  const project = (it: Project) => {
    const chats = p.state.threads.filter((t) => t.projectId === it.id);
    return (
      <section key={it.id} className="project">
        <div className="project-head">
          <h2>{it.name}</h2>
          <button className="plain push icon" style={{ width: 26, height: 26 }} aria-label={`New chat in ${it.name}`} title={`New chat in ${it.name}`} onClick={() => p.onNew(it.id)}>
            <Plus />
          </button>
        </div>
        {chats.map((t) => (
          <button key={t.id} className="chat-link" aria-current={t.id === p.threadId ? "page" : undefined} title={t.title} onClick={() => p.onOpen(t.id)}>
            <span>{t.title}</span>
            <span className={`marks ${p.state.running.includes(t.id) ? "busy" : ""}`} aria-hidden="true">
              {PROVIDERS.filter((id) => t.providers.includes(id)).map((id) => (
                <i key={id} data-model={id} />
              ))}
            </span>
            <span className="hidden-label">
              {t.providers.map((id) => PROVIDER_NAME[id]).join(", ")}
              {p.state.running.includes(t.id) ? ", working" : ""}
            </span>
          </button>
        ))}
      </section>
    );
  };

  return (
    // Beside the chat it is the page's list of places to go. On a phone it slides over the chat,
    // and while it is open it is a dialog. A nav may not be called a dialog, and a section may be either, so it is a section that says which.
    <section
      className={`side ${p.open ? "open" : ""}`}
      aria-label="Chats"
      role={p.narrow && p.open ? "dialog" : "navigation"}
      aria-modal={p.narrow && p.open ? true : undefined}
      inert={p.narrow && !p.open ? true : undefined}
    >
      <div className="brand">
        {p.eyes}
        Bubbles
        <span className="push">
          {p.onClose && (
            <button className="plain icon close-side" aria-label="Close chats" onClick={p.onClose}>
              <Close />
            </button>
          )}
          {p.onPhone && (
            <button className="plain icon" aria-label="Devices" title="Use it from your phone or another computer" onClick={p.onPhone}>
              <Phone />
            </button>
          )}
          <button className="plain icon" aria-label="Switch between light and dark" title="Light or dark" onClick={p.onLook}>
            <Sun />
          </button>
        </span>
      </div>
      <button className="button new" onClick={() => p.onNew(p.projectId)}>
        New chat
      </button>
      <div className="chats">
        {p.state.projects.map(project)}
        {adding ? (
          <form
            className="stack"
            style={{ padding: "0 4px" }}
            onSubmit={async (e) => {
              e.preventDefault();
              if (await p.onAddProject(name)) {
                setAdding(false);
                setName("");
              }
            }}
          >
            <input className="field" autoFocus aria-label="Project name" placeholder="Project name" value={name} onChange={(e) => setName(e.target.value)} />
            <div className="row">
              <button className="button small main" disabled={!name.trim()}>
                Add project
              </button>
              <button type="button" className="button small" onClick={() => setAdding(false)}>
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <button className="plain" onClick={() => setAdding(true)}>
            New project
          </button>
        )}
      </div>
      <div className="lines">
        {PROVIDERS.map((id) => {
          const a = p.accounts.find((x) => x.id === id);
          const used = a?.limits?.length ? Math.max(...a.limits.map((l) => l.usedPercent)) : undefined;
          const account = (a?.accounts?.length ?? 0) > 1 ? a!.accounts!.find((x) => x.inUse)?.name : undefined;
          return (
            <button key={id} className="line-link" data-model={id} onClick={p.onAccounts}>
              <span className={`socket ${a?.state === "ready" ? "in" : "off"}`} />
              <span className="line-name">
                {PROVIDER_NAME[id]}
                {account && <em>{account}</em>}
              </span>
              <small>{!a ? "Checking" : a.state === "ready" && used !== undefined ? `${used}% used` : WORD[a.state]}</small>
            </button>
          );
        })}
      </div>
      {note && (
        <div className="update-note" role="status">
          <button className="plain" onClick={p.onCheckup}>
            {note.text}
          </button>
          {note.act && (
            <button className="button small main" onClick={() => void desktop()?.updates?.use()}>
              {note.act}
            </button>
          )}
        </div>
      )}
      <button className="plain version" onClick={p.onCheckup} title="How this device is doing, and updates">
        {p.state.version ? `Version ${p.update?.version ?? p.state.version}` : "Bubbles"}
        <span>Check-up</span>
      </button>
    </section>
  );
}
