"use client";

import { useCallback, useEffect, useState } from "react";
import type { Activity } from "@/shared/types";
import { PROVIDER_NAME } from "@/shared/types";
import { timeWords } from "@/shared/words";
import { call, messageOf } from "./client";

// Everyone who is at work right now, in any chat, and what finished lately.

function since(iso: string): string {
  return timeWords(Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000)));
}

function at(iso: string): string {
  const d = new Date(iso);
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? time : `yesterday ${time}`;
}

interface Props {
  /** The chat that is open, which needs no button to go to. */
  threadId?: string;
  onOpen: (threadId: string) => void;
  onProblem: (e: Error) => void;
}

export function ActivityPanel({ threadId, onOpen, onProblem }: Props) {
  const [activity, setActivity] = useState<Activity>();
  const [problem, setProblem] = useState("");
  const load = useCallback(
    () =>
      call<Activity>("GET", "/api/activity").then(
        (next) => {
          setActivity(next);
          setProblem("");
        },
        (e) => setProblem(messageOf(e)),
      ),
    [],
  );
  useEffect(() => {
    void load();
    const t = setInterval(() => !document.hidden && void load(), 1500);
    return () => clearInterval(t);
  }, [load]);

  if (!activity) return <p className={problem ? "problem" : "quiet"} role={problem ? "alert" : undefined}>{problem || "One moment."}</p>;
  const stop = (thread: string, answer?: string) => call("POST", `/api/threads/${thread}/stop`, { answer }).then(load, onProblem);
  const chats = [...new Set(activity.now.map((w) => w.thread))];

  return (
    <>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      {activity.now.length === 0 ? (
        <p className="quiet">Nobody is working right now. When a model is writing an answer, in this chat or any other, it shows up here.</p>
      ) : (
        <>
          <p className="quiet">
            {activity.now.length === 1 ? "One model is" : `${activity.now.length} are`} at work{chats.length > 1 ? `, in ${chats.length} chats` : ""}.
          </p>
          <div className="items">
            {activity.now.map((w) => (
              <section key={w.id} className="item working" data-model={w.provider}>
                <div className="row">
                  <span className="socket in" />
                  <b>{PROVIDER_NAME[w.provider]}</b>
                  {w.modelName && <small>{w.modelName}</small>}
                  <span className="state push">{since(w.startedAt)}</span>
                </div>
                <p className={w.asking ? "asking" : undefined}>{w.doing}</p>
                <div className="row wrap">
                  <span className="state where">
                    {w.job ? `${w.job[0]!.toUpperCase()}${w.job.slice(1)}, in ` : "In "}
                    {w.thread === threadId ? "this chat" : `“${w.chat}”`}
                  </span>
                  <span className="row push">
                    {w.thread !== threadId && (
                      <button className="button small" onClick={() => onOpen(w.thread)}>
                        {w.asking ? "Answer it" : "Go there"}
                      </button>
                    )}
                    <button className="plain" onClick={() => stop(w.thread, w.id)}>
                      Stop
                    </button>
                  </span>
                </div>
              </section>
            ))}
          </div>
          {activity.now.length > 1 && (
            <button className="button" style={{ justifySelf: "start" }} onClick={() => Promise.all(chats.map((c) => stop(c)))}>
              Stop everyone
            </button>
          )}
        </>
      )}
      {activity.lately.length > 0 && (
        <>
          <h3 className="lately-head">Finished lately</h3>
          <ul className="lately">
            {activity.lately.map((f, i) => (
              <li key={`${f.at}-${i}`} data-model={f.provider}>
                <button className="plain" onClick={() => onOpen(f.thread)} title={`Open “${f.chat}”`}>
                  <span className="socket in" />
                  <span>
                    <b>{PROVIDER_NAME[f.provider]}</b> in “{f.chat}”
                    <small className={f.status === "failed" ? "bad" : undefined}>
                      {/* One that failed before it began took no time worth naming. */}
                      {[at(f.at), f.seconds > 0 && timeWords(f.seconds), f.how].filter(Boolean).join(", ")}
                    </small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
