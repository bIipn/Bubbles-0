"use client";

import { useEffect, useState } from "react";
import type { ComputerView, Decision } from "@/shared/types";
import { PROVIDER_NAME } from "@/shared/types";
import { Eyes } from "./Eyes";
import { COMPUTER_NAME } from "./Screen";
import { call, desktop, messageOf } from "./client";
import { useThread } from "./useThread";

// The bar that stays on top while a model has the mouse: who it is, what it's
// doing, what it wants to know, and a way to stop it.

export function Bar() {
  const [view, setView] = useState<ComputerView>();
  const [sent, setSent] = useState("");
  const [problem, setProblem] = useState("");
  const talk = useThread(view?.by?.threadId, () => {});

  useEffect(() => {
    const look = () =>
      void call<ComputerView>("GET", "/api/computer?seen=none").then(
        (next) => {
          setView(next);
          setProblem("");
        },
        (e) => setProblem(messageOf(e)),
      );
    look();
    const t = setInterval(look, 700);
    return () => clearInterval(t);
  }, []);

  const by = view?.by;
  const mine = talk.approvals.find((a) => a.provider === by?.provider);
  const last = talk.messages.findLast((m) => m.status === "running" && m.provider === by?.provider)?.parts.findLast((p) => p.type === "tool" && p.source === "computer");
  const machine = (COMPUTER_NAME[view?.system ?? ""] ?? "This computer").replace("This", "this");

  const answer = (decision: Decision) => {
    if (!mine) return;
    setSent(mine.id);
    // If it's refused, the question is still there to answer.
    call("POST", `/api/approvals/${mine.id}`, { decision }).catch((e) => {
      setSent("");
      setProblem(messageOf(e));
    });
  };
  const name = by ? PROVIDER_NAME[by.provider] : (view?.guest ?? "");
  const asks = mine && sent !== mine.id;

  return (
    <div className="bar" data-model={by?.provider}>
      <button className="plain bar-eyes" title="Open Bubbles" aria-label="Open Bubbles" onClick={() => desktop()?.openWindow?.()}>
        <Eyes mood={asks ? "asking" : "watching"} models={by ? [by.provider] : ["claude"]} />
      </button>
      <div className="bar-words" role="status">
        <b>{asks ? `${name} wants to` : view?.held ? "You have it" : name ? `${name} is using ${machine}` : "Done"}</b>
        {/* What went wrong takes the place of the second line. The bar is a small window: one more thing in the row squeezed its words into each other. */}
        {problem ? (
          <span className="problem" role="alert">
            {problem}
          </span>
        ) : (
          <span>{asks ? mine.title : view?.held ? `${name} waits until you hand it back.` : last?.type === "tool" ? last.title : by ? "Having a look around." : "From another computer of yours."}</span>
        )}
      </div>
      {asks ? (
        <>
          <button className="button small cord" onClick={() => answer("allow")}>
            Yes
          </button>
          {mine.canRemember && (
            <button className="button small" title="Don't ask again in this chat" onClick={() => answer("always")}>
              Always
            </button>
          )}
          <button className="button small" onClick={() => answer("deny")}>
            No
          </button>
        </>
      ) : (
        view?.held && (
          <button
            className="button small"
            onClick={() =>
              call("POST", "/api/computer?seen=none", { do: "handBack" }).catch((e) => setProblem(messageOf(e)))
            }
          >
            Hand back
          </button>
        )
      )}
      <button
        className="button small"
        title="Ctrl+Alt+Esc does this too"
        onClick={() => call("POST", "/api/computer?stop&seen=none").catch((e) => setProblem(messageOf(e)))}
      >
        Stop
      </button>
    </div>
  );
}
