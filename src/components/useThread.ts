"use client";

import { useEffect, useReducer, useRef } from "react";
import type { Approval, Message, Part, Thread, ThreadEvent } from "@/shared/types";
import { logProblem } from "@/shared/errors";

export interface Talk {
  id?: string;
  thread?: Thread;
  messages: Message[];
  running: boolean;
  approvals: Approval[];
  /** The connection to the app dropped. It comes back by itself. */
  lost: boolean;
}

type Action = ThreadEvent | { type: "open"; id?: string } | { type: "lost" };

const EMPTY: Talk = { messages: [], running: false, approvals: [], lost: false };

function change(talk: Talk, id: string, fn: (m: Message) => Message): Talk {
  return { ...talk, messages: talk.messages.map((m) => (m.id === id ? fn(m) : m)) };
}

function step(talk: Talk, a: Action): Talk {
  switch (a.type) {
    case "open":
      return { ...EMPTY, id: a.id };
    case "lost":
      return { ...talk, lost: true };
    case "snapshot":
      if (a.thread.id !== talk.id) return talk;
      return { ...talk, thread: a.thread, messages: a.thread.messages, running: a.running, approvals: a.approvals, lost: false };
    case "message":
      if (talk.messages.some((m) => m.id === a.message.id)) return talk;
      return {
        ...talk,
        messages: a.instead ? talk.messages.map((m) => (m.id === a.instead ? a.message : m)) : [...talk.messages, a.message],
        running: talk.running || a.message.status === "running",
      };
    case "delta":
      return change(talk, a.messageId, (m) => ({
        ...m,
        parts: m.parts.map((p, i): Part => (i === a.index && p.type === a.kind ? { ...p, text: p.text + a.text } : p)),
      }));
    case "part":
      return change(talk, a.messageId, (m) => {
        const parts = [...m.parts];
        parts[a.index] = a.part;
        return { ...m, parts };
      });
    case "approval":
      return { ...talk, approvals: [...talk.approvals.filter((x) => x.id !== a.approval.id), a.approval] };
    case "approval_done":
      return { ...talk, approvals: talk.approvals.filter((x) => x.id !== a.id) };
    case "swarm": {
      if (!talk.thread) return talk;
      const swarms = talk.thread.swarms ?? [];
      const known = swarms.some((w) => w.id === a.swarm.id);
      return {
        ...talk,
        running: a.running,
        thread: { ...talk.thread, swarms: known ? swarms.map((w) => (w.id === a.swarm.id ? a.swarm : w)) : [...swarms, a.swarm] },
      };
    }
    case "title":
      return talk.thread ? { ...talk, thread: { ...talk.thread, title: a.title } } : talk;
    case "finished":
      return {
        ...change(talk, a.message.id, () => a.message),
        running: a.running,
        approvals: talk.approvals.filter((x) => (x.answer ? x.answer !== a.message.id : x.provider !== a.message.provider)),
      };
    default:
      return talk;
  }
}

/** Follows one chat as it happens. Words are drawn once a frame, however fast they come. */
export function useThread(id: string | undefined, onEvent: (e: ThreadEvent) => void): Talk {
  const [talk, dispatch] = useReducer((t: Talk, actions: Action[]) => actions.reduce(step, t), { ...EMPTY, id });
  const listener = useRef(onEvent);
  listener.current = onEvent;

  useEffect(() => {
    dispatch([{ type: "open", id }]);
    if (!id) return;
    let waiting: Action[] = [];
    let cancel: (() => void) | undefined;
    const flush = () => {
      cancel = undefined;
      const batch = waiting;
      waiting = [];
      dispatch(batch);
    };
    const add = (a: Action) => {
      waiting.push(a);
      if (cancel) return;
      // A hidden window draws no frames, so fall back to a plain timer there.
      if (document.hidden) {
        const t = setTimeout(flush, 200);
        cancel = () => clearTimeout(t);
      } else {
        const f = requestAnimationFrame(flush);
        cancel = () => cancelAnimationFrame(f);
      }
    };
    let source: EventSource;
    let again: ReturnType<typeof setTimeout>;
    const connect = () => {
      clearTimeout(again);
      source?.close();
      source = new EventSource(`/api/threads/${id}/events`);
      source.onmessage = (e) => {
        let event: ThreadEvent;
        try {
          event = JSON.parse(e.data) as ThreadEvent;
        } catch (err) {
          logProblem("chat update", err, { thread: id });
          return;
        }
        add(event);
        listener.current(event);
      };
      source.onerror = () => {
        add({ type: "lost" });
        // It tries again by itself, except after an answer such as "not now".
        if (source.readyState === EventSource.CLOSED) again = setTimeout(connect, 3000);
      };
    };
    connect();
    // A phone that slept may still think it's connected. It starts over, and is told everything it missed.
    let away = 0;
    const seen = () => {
      if (document.hidden) away = Date.now();
      else if (away && Date.now() - away > 10_000) connect();
    };
    document.addEventListener("visibilitychange", seen);
    return () => {
      document.removeEventListener("visibilitychange", seen);
      clearTimeout(again);
      source.close();
      cancel?.();
    };
  }, [id]);

  return talk;
}
