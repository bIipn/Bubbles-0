"use client";

import { useState } from "react";
import type { AccountInfo, ProviderId, ProviderStatus, Step } from "@/shared/types";
import { BY_HAND, PROVIDER_NAME } from "@/shared/types";
import { LocalModels } from "./Local";
import { call, copyText, desktop, messageOf } from "./client";

/** A command from the company that makes the tool. The desktop app runs it at a press. In a browser it's copied. */
function Command({ step, onRan }: { step: Step; onRan: () => void }) {
  const [copied, setCopied] = useState(false);
  const [note, setNote] = useState("");
  const app = desktop();
  return (
    <>
      <div className="command">
        <code>{step.command}</code>
        {app && (
          <button
            className="button small main"
            onClick={async () => {
              setNote((await app.runInTerminal(step.id)) ?? `It opened in ${app.platform === "win32" ? "PowerShell" : "Terminal"}. Come back here when it's done.`);
              onRan();
            }}
          >
            {step.label}
          </button>
        )}
        <button
          className="plain"
          aria-label={copied ? `Copied ${step.command}` : `Copy ${step.command}`}
          onClick={async () => {
            setCopied(await copyText(step.command));
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      {note && <p className="state">{note}</p>}
    </>
  );
}

function when(iso: string): string {
  const d = new Date(iso);
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString([], { weekday: "long" })} ${time}`;
}

/** More than one account with the same company, each with a sign-in of its own that stays. */
function Several({ status, change }: { status: ProviderStatus; change: (method: string, data: unknown) => Promise<boolean> }) {
  const list = status.accounts ?? [];
  const [editing, setEditing] = useState<string>();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const company = PROVIDER_NAME[status.id];

  const doing = async (method: string, data: unknown) => {
    setBusy(true);
    const ok = await change(method, data);
    setBusy(false);
    if (ok) {
      setEditing(undefined);
      setAdding(false);
      setName("");
    }
  };
  const row = (a: AccountInfo) => (
    <li key={a.id}>
      <label>
        <input type="radio" name={`account-${status.id}`} checked={a.inUse} disabled={busy} onChange={() => doing("PUT", { use: a.id })} />
        <span>
          <b>{a.name}</b>
          <small>{a.email ?? (a.inUse && status.state !== "ready" ? "Not signed in yet" : status.id === "gemini" ? "A key of its own" : "")}</small>
        </span>
      </label>
      <button
        className="plain"
        aria-expanded={editing === a.id}
        onClick={() => {
          setEditing(editing === a.id ? undefined : a.id);
          setName(a.name);
          setAdding(false);
        }}
      >
        Edit
      </button>
      {editing === a.id && (
        <form
          className="row wrap"
          onSubmit={(e) => {
            e.preventDefault();
            void doing("PUT", { rename: { id: a.id, name } });
          }}
        >
          <input className="field" aria-label="Name for this account" value={name} maxLength={30} onChange={(e) => setName(e.target.value)} />
          <button className="button small main" disabled={busy || !name.trim()}>
            Save name
          </button>
          {a.id !== "main" && (
            <button type="button" className="button small" disabled={busy} onClick={() => doing("DELETE", { id: a.id })}>
              Sign out and remove
            </button>
          )}
        </form>
      )}
    </li>
  );

  return (
    <div className="several-accounts">
      {list.length > 1 && <ul aria-label={`Your ${company} accounts`}>{list.map(row)}</ul>}
      {adding ? (
        <form
          className="row wrap"
          onSubmit={(e) => {
            e.preventDefault();
            void doing("POST", { name });
          }}
        >
          <input className="field" autoFocus aria-label={`Name for the other ${company} account`} placeholder="Name it, such as Work" value={name} maxLength={30} onChange={(e) => setName(e.target.value)} />
          <button className="button small main" disabled={busy || !name.trim()}>
            Add
          </button>
          <button type="button" className="button small" onClick={() => setAdding(false)}>
            Cancel
          </button>
        </form>
      ) : (
        <button
          className="plain"
          onClick={() => {
            setAdding(true);
            setEditing(undefined);
            setName("");
          }}
        >
          Add another {company} account
        </button>
      )}
    </div>
  );
}

interface Props {
  accounts: ProviderStatus[];
  checking: boolean;
  onCheck: () => void;
  /** A local model was added or removed. Nothing else needs looking at again. */
  onLocal: () => void;
  onAccounts: (a: ProviderStatus[]) => void;
}

/** In a word or two, where an account stands. Local models and Copilot are extras, so not having them isn't "not ready". */
export function standing(a: ProviderStatus): string {
  if (a.state === "ready") return a.plan ?? "Ready";
  if (a.state === "needs_model") return "No model yet";
  return BY_HAND.includes(a.id) && a.state === "missing" ? "Not set up" : "Not ready";
}

export function Accounts({ accounts, checking, onCheck, onLocal, onAccounts }: Props) {
  const [key, setKey] = useState("");
  const [problem, setProblem] = useState("");

  const saveKey = async (geminiKey: string) => {
    setProblem("");
    try {
      onAccounts(await call<ProviderStatus[]>("PUT", "/api/accounts", { geminiKey }));
      setKey("");
    } catch (e) {
      setProblem(messageOf(e));
    }
  };

  const change = async (provider: ProviderId, method: string, data: unknown): Promise<boolean> => {
    setProblem("");
    try {
      onAccounts(await call<ProviderStatus[]>(method, `/api/accounts/${provider}`, data));
      return true;
    } catch (e) {
      setProblem(messageOf(e));
      return false;
    }
  };

  const pay = async (provider: ProviderId, on: boolean) => {
    setProblem("");
    try {
      onAccounts(await call<ProviderStatus[]>("PUT", "/api/accounts", { payPerUse: { provider, on } }));
    } catch (e) {
      setProblem(messageOf(e));
    }
  };

  return (
    <>
      <p className="quiet">
        You sign in on each company&apos;s own page, however you joined it: Google, X, Apple or email. This app never sees your passwords. Every
        account keeps its own sign-in, so switching never signs you out. Local models need no account at all.
      </p>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      <div className="items">
        {accounts.map((a) => (
          <section key={a.id} className="item" data-model={a.id}>
            <div className="row">
              <span className={`socket ${a.state === "ready" ? "in" : "off"}`} />
              <b>{PROVIDER_NAME[a.id]}</b>
              <span className="state push">{standing(a)}</span>
            </div>
            {a.account && (a.accounts?.length ?? 1) < 2 && <p className="state">Signed in as {a.account}</p>}
            {a.limits?.map((l) => (
              <div key={l.label} className="meter">
                <span>
                  {l.label}: {l.usedPercent}% used{l.resetsAt && `, resets ${when(l.resetsAt)}`}
                </span>
                <div role="meter" aria-label={l.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round(l.usedPercent))}>
                  <i style={{ width: `${Math.min(100, l.usedPercent)}%` }} />
                </div>
              </div>
            ))}
            {/* With Ollama there and no model yet, the list below says what to do. */}
            {a.help && a.state !== "needs_model" && <p className="quiet">{a.help}</p>}
            {a.commands?.map((c) => <Command key={c.id} step={c} onRan={onCheck} />)}
            {a.billed && (
              <button className="button small" style={{ justifySelf: "start" }} onClick={() => pay(a.id, true)}>
                Use the key, and pay for every message
              </button>
            )}
            {a.paying && (
              <button className="plain" style={{ justifySelf: "start", marginLeft: -6 }} onClick={() => pay(a.id, false)}>
                Stop using the pay-per-message key
              </button>
            )}
            {a.id === "gemini" &&
              (a.state === "ready" ? (
                <button className="plain" style={{ justifySelf: "start", marginLeft: -6 }} onClick={() => saveKey("")}>
                  Remove the key
                </button>
              ) : (
                <form
                  className="stack"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void saveKey(key);
                  }}
                >
                  <a className="state" href={a.link?.url ?? "https://aistudio.google.com/apikey"} target="_blank" rel="noopener noreferrer">
                    {a.link?.label ?? "Get a free key"}
                  </a>
                  <div className="row">
                    <input className="field" type="password" autoComplete="off" aria-label="Gemini key" placeholder="Paste the key" value={key} onChange={(e) => setKey(e.target.value)} />
                    <button className="button main" disabled={!key.trim()}>
                      Save key
                    </button>
                  </div>
                </form>
              ))}
            {a.id !== "gemini" && a.link && (
              <a className="state" href={a.link.url} target="_blank" rel="noopener noreferrer">
                {a.link.label}
              </a>
            )}
            {a.id === "local" ? <LocalModels checked={`${a.state} ${a.models.length} ${checking}`} onChanged={onLocal} /> : <Several status={a} change={(method, data) => change(a.id, method, data)} />}
          </section>
        ))}
      </div>
      <button className="button" style={{ justifySelf: "start" }} disabled={checking} onClick={onCheck}>
        {checking ? "Checking" : "Check again"}
      </button>
      <p className="quiet">
        Keys that bill for every message are kept away from these tools unless you choose otherwise, so they use your plan and can&apos;t run up a
        separate bill. Switching accounts is always your own pick. Nothing here moves to another account by itself when a limit is reached,
        because the companies don&apos;t allow that.
      </p>
    </>
  );
}
