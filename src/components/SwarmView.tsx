"use client";

import { useState } from "react";
import type { ReactNode } from "react";
import type { Message, ProviderId, Stage, Swarm, Work } from "@/shared/types";
import { PROVIDER_NAME } from "@/shared/types";
import { nameList } from "@/shared/words";
import { Reply } from "./MessageView";
import { Chevron } from "./icons";

// How a swarm is getting on: who is doing what, what they thought of each other's
// work, and what still has to be true before it's done.

export type Helper = Message & { work: Work; provider: ProviderId };

interface Row {
  key: string;
  name: string;
  stage: Stage;
  round: number;
  list: Helper[];
}

const NAME: Record<Stage, string> = { plan: "Plan", make: "Make", compare: "Compare", combine: "Combine", check: "Check" };

function rows(swarm: Swarm, all: Helper[]): Row[] {
  const out: Row[] = (["plan", "make", "compare"] as const).map((stage) => ({ key: stage, name: NAME[stage], stage, round: 1, list: all.filter((m) => m.work.stage === stage) }));
  // Parts of one job don't compete, so nobody compares them. The same goes for a single version.
  if (!out[2]!.list.length && swarm.stage !== "compare") out.pop();
  for (let round = 1; round <= swarm.round; round++) {
    for (const stage of ["combine", "check"] as const) {
      const list = all.filter((m) => m.work.stage === stage && m.work.round === round);
      if (list.length || round === 1 || (round === swarm.round && swarm.stage === stage)) out.push({ key: `${stage}${round}`, name: round > 1 && stage === "combine" ? "Change" : NAME[stage], stage, round, list });
    }
  }
  return out;
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function headline(s: Swarm, running: boolean, helpers: number, everyone: boolean): string {
  if (s.state === "done") return `${everyone ? "Everyone agrees" : "Most of them agree"} it's done, after ${count(s.round, "round")} and ${count(helpers, "answer")}.`;
  if (s.state === "stopped") return "Stopped. What they made so far is kept.";
  if (s.state === "paused" || !running) return "Waiting for you.";
  switch (s.stage) {
    case "plan":
      return "Writing down when it's done.";
    case "make":
      return s.way === "parts" ? `Making ${count(s.parts?.length ?? 1, "part")}, each on their own.` : `Making ${count(s.wanted, "version")}, each on their own.`;
    case "compare":
      return "Comparing them, without a name on any.";
    case "combine":
      return s.round > 1 ? "Making the changes the others asked for." : s.way === "parts" ? "Putting the parts together." : "Taking the best of each.";
    case "check":
      return "Checking it against the list below.";
  }
}

/** What an answer came to, in a word or two. */
function outcome(m: Helper): string {
  if (m.status === "failed") return m.limitReached ? "Out of plan" : "Couldn't";
  if (m.status === "stopped") return "Stopped";
  if (m.status === "running") return "";
  const v = m.work.verdict;
  if (v) return v.done ? "Happy with it" : `Wants ${count(v.changes.length || 1, "change")}`;
  if (m.work.files?.length) return count(m.work.files.length, "file");
  return "";
}

function Scores({ swarm, all }: { swarm: Swarm; all: Helper[] }) {
  const makers = new Map(all.filter((m) => m.work.stage === "make" && m.status === "done").map((m) => [m.work.version!, m.provider]));
  const judges = all.filter((m) => m.work.stage === "compare" && m.work.scores);
  if (!judges.length || !swarm.ranking?.length) return null;
  const average = (letter: string) => {
    const given = judges.flatMap((j) => (makers.get(letter) !== j.provider || new Set(judges.map((x) => x.provider)).size === 1 ? [j.work.scores![letter]?.score] : [])).filter((x): x is number => x !== undefined);
    return given.length ? given.reduce((a, b) => a + b, 0) / given.length : undefined;
  };
  return (
    <div className="scores">
      <table>
        <thead>
          <tr>
            <th scope="col">Version</th>
            {judges.map((j) => (
              <th key={j.id} scope="col" data-model={j.provider}>
                <span className="judge">{PROVIDER_NAME[j.provider]}</span>
              </th>
            ))}
            <th scope="col">Counts as</th>
          </tr>
        </thead>
        <tbody>
          {swarm.ranking.map((letter, i) => {
            const maker = makers.get(letter);
            return (
              <tr key={letter} className={i === 0 ? "best" : undefined}>
                <th scope="row">
                  {letter} {maker && <small>by {PROVIDER_NAME[maker]}</small>}
                </th>
                {judges.map((j) => {
                  const s = j.work.scores![letter];
                  const own = maker === j.provider && judges.some((x) => x.provider !== j.provider);
                  return (
                    <td key={j.id} title={own ? "Its own work, so this one doesn't count" : [s?.good && `Good: ${s.good}`, s?.bad && `Not good: ${s.bad}`].filter(Boolean).join("\n")}>
                      {s ? own ? <s>{s.score}</s> : s.score : ""}
                    </td>
                  );
                })}
                <td>{average(letter)?.toFixed(1)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="note">Nobody was told whose version was whose. A score a model gave its own work is crossed out and doesn&apos;t count.</p>
    </div>
  );
}

interface Props {
  swarm: Swarm;
  helpers: Helper[];
  running: boolean;
  /** This is the latest message, so it can still go on. */
  last: boolean;
  onStop: (answer: string) => void;
  onGoOn: () => void;
  children?: ReactNode;
}

export function SwarmView({ swarm: s, helpers, running, last, onStop, onGoOn, children }: Props) {
  const [open, setOpen] = useState<string>();
  const [folded, setFolded] = useState(s.state === "done");
  const live = running && s.state === "running";
  const list = rows(s, helpers);
  const shown = helpers.find((m) => m.id === open);
  const checks = helpers.filter((m) => m.work.stage === "check" && m.work.verdict);
  const round = Math.max(0, ...checks.map((m) => m.work.round));
  const latest = checks.filter((m) => m.work.round === round);
  const isMet = (i: number) => s.state === "done" || (latest.length > 0 && latest.every((m) => m.work.verdict!.met.includes(i + 1)));
  const isNow = (r: Row) => live && r.stage === s.stage && (r.round === s.round || !["combine", "check"].includes(r.stage));

  return (
    <section className={`swarm ${live ? "live" : ""}`} aria-label="Swarm">
      <header>
        <p>
          <strong>Swarm</strong> <span role="status">{headline(s, live, helpers.length, latest.every((m) => m.work.verdict!.done))}</span>
        </p>
        <button className="plain" aria-expanded={!folded} onClick={() => setFolded(!folded)}>
          {folded ? "Show how" : "Fold up"}
        </button>
      </header>
      {!folded && (
        <>
          <div className="stages">
            {list.map((r) => {
              const waiting = isNow(r) ? Math.max(0, s.wanted - r.list.filter((m) => m.status === "running" || m.status === "done").length) : 0;
              const holds = r.list.some((m) => m.id === open);
              return (
                <div key={r.key} className={`stage-row ${isNow(r) ? "now" : r.list.length ? "" : "ahead"}`}>
                  <b>{r.name}</b>
                  <div className="helpers">
                    {r.list.map((m) => (
                      <button
                        key={m.id}
                        className={`helper ${m.status}`}
                        data-model={m.provider}
                        aria-expanded={open === m.id}
                        title={m.work.part ? `${PROVIDER_NAME[m.provider]}: ${m.work.part}` : undefined}
                        onClick={() => setOpen(open === m.id ? undefined : m.id)}
                      >
                        <span className={`socket ${m.status === "failed" || m.status === "stopped" ? "" : "in"}`} />
                        <span>
                          {r.stage === "make" && !m.work.part && <i>{m.work.version}</i>}
                          {m.work.part ?? PROVIDER_NAME[m.provider]}
                        </span>
                        {outcome(m) && <small>{outcome(m)}</small>}
                        <Chevron />
                      </button>
                    ))}
                    {waiting > 0 && <span className="helper waiting">{waiting} more in line</span>}
                  </div>
                  {holds && shown && (
                    <div className="opened">
                      <Reply message={shown} onStop={live ? () => onStop(shown.id) : undefined}>
                        {shown.error && <p className={shown.limitReached ? "note" : "problem"}>{shown.error}</p>}
                      </Reply>
                    </div>
                  )}
                  {r.stage === "compare" && <Scores swarm={s} all={helpers} />}
                </div>
              );
            })}
          </div>
          {/* The plan's own pick of who makes which part, and why. */}
          {s.way === "parts" && s.parts?.some((p) => p.who) && (
            <div className="dealt">
              <b>Parts</b>
              <ul>
                {s.parts.map((p) => (
                  <li key={p.name} data-model={p.who}>
                    <span className={`socket ${p.who ? "in" : "off"}`} />
                    <span>
                      {p.name}
                      {p.who && <em>{PROVIDER_NAME[p.who]}</em>}
                      {p.why && <small>{p.why}</small>}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {s.finish.length > 0 && (
            <div className="finish">
              <b>Done when</b>
              <ul>
                {s.finish.map((f, i) => (
                  <li key={f} className={isMet(i) ? "met" : undefined}>
                    <span className="mark" aria-label={isMet(i) ? "Yes" : "Not yet"} />
                    {f}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
      {s.notes.map((n) => (
        <p key={n} className="note">
          {n}
        </p>
      ))}
      {children}
      {last && !running && (s.state === "paused" || s.state === "stopped") && (
        <div className="row wrap">
          <button className="button main" onClick={onGoOn}>
            Keep going
          </button>
          <span className="quiet">
            {s.stage === "check" && latest.some((m) => !m.work.verdict!.done) ? `${nameList(latest.filter((m) => !m.work.verdict!.done).map((m) => PROVIDER_NAME[m.provider]))} still want${latest.filter((m) => !m.work.verdict!.done).length === 1 ? "s" : ""} changes.` : "It picks up where it was."}
          </span>
        </div>
      )}
    </section>
  );
}
