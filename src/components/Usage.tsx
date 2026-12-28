"use client";

import { useCallback, useEffect, useState } from "react";
import type { ProviderStatus, ProviderUsage, UsageReport, UsageRow } from "@/shared/types";
import { PROVIDER_NAME } from "@/shared/types";
import { countWords, timeWords } from "@/shared/words";
import { standing } from "./Accounts";
import { call, messageOf } from "./client";

// What each model has done from this app on this computer, and how much of its
// plan is used. Counted here, as answers end. The companies' own numbers are the
// bars at the top of each: those are what decides when a plan runs out.

function when(iso: string): string {
  const d = new Date(iso);
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString([], { weekday: "long" })} ${time}`;
}

const COLUMNS = ["today", "week", "month"] as const;

/** "12 answers, 4 min, 12k tokens written" */
function inShort(row: UsageRow): string {
  if (!row.answers) return "Nothing yet";
  return [`${row.answers} ${row.answers === 1 ? "answer" : "answers"}`, timeWords(row.seconds), row.written !== undefined && `${countWords(row.written)} tokens written`]
    .filter(Boolean)
    .join(", ");
}

function Model({ u, account }: { u: ProviderUsage; account?: ProviderStatus }) {
  const [open, setOpen] = useState(false);
  // The bars as of the last answer. Before any, the ones from when the account was last looked at.
  const bars = u.limits ?? account?.limits;
  const any = u.month.answers > 0;
  const counted = u.month.read !== undefined || u.month.written !== undefined;
  const line = (label: string, say: (row: UsageRow) => string) => (
    <tr>
      <th scope="row">{label}</th>
      {COLUMNS.map((c) => (
        <td key={c}>{say(u[c])}</td>
      ))}
    </tr>
  );
  // With one version and one account there is nothing to split, only a line to say which.
  const split = u.versions.length > 1 || u.accounts !== undefined;
  const only = u.versions[0]?.name;
  return (
    <section className="item" data-model={u.id}>
      <div className="row">
        <span className={`socket ${account?.state === "ready" ? "in" : "off"}`} />
        <b>{PROVIDER_NAME[u.id]}</b>
        {account && <span className="state push">{standing(account)}</span>}
      </div>
      {bars?.map((l) => (
        <div key={l.label} className="meter">
          <span>
            {l.label}: {l.usedPercent}% used{l.resetsAt && `, resets ${when(l.resetsAt)}`}
          </span>
          <div role="meter" aria-label={l.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round(l.usedPercent))}>
            <i style={{ width: `${Math.min(100, l.usedPercent)}%` }} />
          </div>
        </div>
      ))}
      {any ? (
        <table className="used">
          <thead>
            <tr>
              <td />
              <th scope="col">Today</th>
              <th scope="col">7 days</th>
              <th scope="col">30 days</th>
            </tr>
          </thead>
          <tbody>
            {line("Answers", (r) => `${r.answers}`)}
            {line("Time at work", (r) => (r.answers ? timeWords(r.seconds) : "0"))}
            {line("Tools used", (r) => `${r.tools}`)}
            {counted && line("Tokens read", (r) => countWords(r.read ?? 0))}
            {counted && line("Tokens written", (r) => countWords(r.written ?? 0))}
            {u.month.limited > 0 && line("Stopped by a limit", (r) => `${r.limited}`)}
            {u.month.failed > u.month.limited && line("Went wrong", (r) => `${r.failed - r.limited}`)}
          </tbody>
        </table>
      ) : (
        <p className="quiet">Nothing in the last 30 days.</p>
      )}
      {any && !split && only && <p className="state">All with {only}.</p>}
      {any && split && (
        <>
          <button className="plain" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? "Hide the split" : u.accounts ? "Split by version and account" : "Split by version"}
          </button>
          {open && (
            <div className="split">
              <h4>Versions, 30 days</h4>
              <ul>
                {u.versions.map((v) => (
                  <li key={v.name}>
                    <span>{v.name || "Its usual version"}</span>
                    <small>{inShort(v.row)}</small>
                  </li>
                ))}
              </ul>
              {u.accounts && (
                <>
                  <h4>Accounts, 30 days</h4>
                  <ul>
                    {u.accounts.map((a, i) => (
                      <li key={`${a.name} ${i}`}>
                        <span>
                          {a.name}
                          {a.inUse && <em> in use</em>}
                        </span>
                        <small>{inShort(a.row)}</small>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}

export function Usage({ accounts }: { accounts: ProviderStatus[] }) {
  const [report, setReport] = useState<UsageReport>();
  const [problem, setProblem] = useState("");
  const load = useCallback(
    () =>
      call<UsageReport>("GET", "/api/usage").then(
        (next) => {
          setReport(next);
          setProblem("");
        },
        (e) => setProblem(messageOf(e)),
      ),
    [],
  );
  useEffect(() => {
    void load();
    const t = setInterval(() => !document.hidden && void load(), 10_000);
    return () => clearInterval(t);
  }, [load]);

  if (!report) return <p className={problem ? "problem" : "quiet"} role={problem ? "alert" : undefined}>{problem || "One moment."}</p>;
  const since = report.since && new Date(report.since);
  const young = since && Date.now() - since.getTime() < 30 * 86_400_000;
  const of = (u: ProviderUsage) => accounts.find((a) => a.id === u.id);
  const bars = report.providers.some((u) => (u.limits ?? of(u)?.limits)?.length);
  return (
    <>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      <p className="quiet">
        What each model has done from this app, on this computer
        {young && `, counted since ${since.toLocaleDateString([], { day: "numeric", month: "long" })}`}.
        {bars && " The bars are each company's own count of your plan. That count is what decides when it runs out."}
      </p>
      <div className="items">
        {report.providers.map((u) => (
          <Model key={u.id} u={u} account={of(u)} />
        ))}
      </div>
      <p className="quiet">
        Tokens are how the models measure text: one is about three quarters of a word. They&apos;re shown where a model says how many it used.
        What you use in each company&apos;s own app isn&apos;t counted here, but it does count toward your plan.
      </p>
    </>
  );
}
