"use client";

import { useState } from "react";
import type { ReactNode } from "react";
import type { AppState, Project, ProviderStatus } from "@/shared/types";
import { PROVIDERS, PROVIDER_NAME } from "@/shared/types";
import { Phone, Plus, Sun } from "./icons";

interface Props {
  eyes: ReactNode;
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
}

const WORD: Record<ProviderStatus["state"], string> = {
  ready: "Ready",
  signed_out: "Sign in",
  missing: "Set up",
  needs_key: "Add a key",
  error: "Needs a look",
};

export function Sidebar(p: Props) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");

  const project = (it: Project) => {
    const chats = p.state.threads.filter((t) => t.projectId === it.id);
    return (
      <section key={it.id} className="project">
        <div className="project-head">
          {it.name}
          <button className="plain push icon" style={{ width: 26, height: 26 }} aria-label={`New chat in ${it.name}`} title={`New chat in ${it.name}`} onClick={() => p.onNew(it.id)}>
            <Plus />
          </button>
        </div>
        {chats.map((t) => (
          <button key={t.id} className="chat-link" aria-current={t.id === p.threadId ? "page" : undefined} title={t.title} onClick={() => p.onOpen(t.id)}>
            <span>{t.title}</span>
            <span className={`marks ${p.state.running.includes(t.id) ? "busy" : ""}`} aria-label={t.providers.map((id) => PROVIDER_NAME[id]).join(", ")}>
              {PROVIDERS.filter((id) => t.providers.includes(id)).map((id) => (
                <i key={id} data-model={id} />
              ))}
            </span>
          </button>
        ))}
      </section>
    );
  };

  return (
    <nav className={`side ${p.open ? "open" : ""}`} aria-label="Chats">
      <div className="brand">
        {p.eyes}
        Bubbles
        <span className="push">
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
    </nav>
  );
}
