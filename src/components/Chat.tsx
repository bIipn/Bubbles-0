"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { castWords } from "@/shared/plays";
import type { CSSProperties, ReactNode } from "react";
import type { Approval, Decision, FormField, FormValues, How, Message, ProviderId, ProviderStatus } from "@/shared/types";
import { PROVIDERS, PROVIDER_NAME } from "@/shared/types";
import { nameList } from "@/shared/words";
import { ChatId, Reply } from "./MessageView";
import { SwarmView } from "./SwarmView";
import type { Helper } from "./SwarmView";
import { call } from "./client";
import type { Talk } from "./useThread";

/** The bit of the screen around where the model wants to click. */
function Spot({ screen }: { screen: NonNullable<Approval["screen"]> }) {
  const { picture, width, height, x, y, size } = screen;
  if (x === undefined || y === undefined) return <img className="whole-screen" src={picture} alt="What the model sees" />;
  const around = { backgroundImage: `url(${picture})`, backgroundSize: `${width}px ${height}px`, backgroundPosition: `calc(50cqw - ${x}px) calc(90px - ${y}px)` };
  return (
    <div className="spot" role="img" aria-label={`The spot on the ${screen.of === "browser" ? "page" : "screen"} it means`}>
      <div style={around}>
        {/* A frame around the whole thing when it fits, so its words can be read. */}
        {size && size.width < 300 && size.height < 140 ? <i className="framed" style={{ width: size.width + 12, height: size.height + 12, margin: `${-size.height / 2 - 6}px 0 0 ${-size.width / 2 - 6}px` }} /> : <i />}
      </div>
    </div>
  );
}

function Question({ approval, by, onProblem }: { approval: Approval; by?: string; onProblem: (e: Error) => void }) {
  const fields = approval.fields ?? [];
  const [sent, setSent] = useState(false);
  const [values, setValues] = useState<FormValues>(() => Object.fromEntries(fields.flatMap((f) => (f.start === undefined ? [] : [[f.name, f.start]]))));
  const answer = async (decision: Decision) => {
    setSent(true);
    try {
      await call("POST", `/api/approvals/${approval.id}`, { decision, values });
    } catch (e) {
      setSent(false);
      onProblem(e as Error);
    }
  };
  const put = (name: string, value: FormValues[string]) => setValues((now) => ({ ...now, [name]: value }));
  const filled = fields.every((f) => !f.required || (Array.isArray(values[f.name]) ? (values[f.name] as string[]).length > 0 : values[f.name] !== undefined && values[f.name] !== ""));

  return (
    <section className="ask" data-model={approval.provider} aria-label="Needs your answer">
      <h3>{approval.from ? `${approval.from} asks: ${approval.title}` : `${by ?? PROVIDER_NAME[approval.provider]} wants to: ${approval.title}`}</h3>
      {approval.screen && <Spot screen={approval.screen} />}
      {approval.detail && <pre>{approval.detail}</pre>}
      {fields.length > 0 && (
        <div className="stack">
          {fields.map((f) => (
            <Field key={f.name} field={f} value={values[f.name]} onChange={(v) => put(f.name, v)} />
          ))}
        </div>
      )}
      <div className="row wrap">
        <button className="button cord" disabled={sent || !filled} onClick={() => answer("allow")}>
          {fields.length > 0 ? "Continue" : "Yes"}
        </button>
        {approval.canRemember && (
          <button className="button" disabled={sent} onClick={() => answer("always")}>
            Yes, always in this chat
          </button>
        )}
        <button className="button" disabled={sent} onClick={() => answer("deny")}>
          No
        </button>
      </div>
    </section>
  );
}

function Field({ field: f, value, onChange }: { field: FormField; value: FormValues[string] | undefined; onChange: (v: FormValues[string]) => void }) {
  const about = f.about && <small>{f.about}</small>;
  if (f.kind === "yes_no") {
    return (
      <label className="tick">
        <input type="checkbox" checked={value === true} onChange={(e) => onChange(e.target.checked)} />
        <span>
          {f.label}
          {about}
        </span>
      </label>
    );
  }
  if (f.kind === "choices") {
    const picked = Array.isArray(value) ? value : [];
    return (
      <fieldset className="asked">
        <legend>{f.label}</legend>
        {about}
        {f.options?.map((o) => (
          <label key={o.value} className="tick">
            <input type="checkbox" checked={picked.includes(o.value)} onChange={(e) => onChange(e.target.checked ? [...picked, o.value] : picked.filter((x) => x !== o.value))} />
            <span>{o.label}</span>
          </label>
        ))}
      </fieldset>
    );
  }
  return (
    <label className="asked">
      <span>{f.label}</span>
      {about}
      {f.kind === "choice" ? (
        <select className="field" value={typeof value === "string" ? value : ""} onChange={(e) => onChange(e.target.value)}>
          <option value="">Choose one</option>
          {f.options?.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      ) : (
        <input className="field" type={f.kind === "number" ? "number" : "text"} value={value === undefined ? "" : String(value)} onChange={(e) => onChange(e.target.value)} />
      )}
    </label>
  );
}

const missed = (n: number) => (n === 1 ? "message" : `${n} messages`);

function Handoff({ message }: { message: Message }) {
  const { from, caughtUp, turn } = message.handoff!;
  const picked = turn ? "'s turn." : ` picked up here${caughtUp > 0 ? ` and read the ${missed(caughtUp)} it had missed` : ""}.`;
  return (
    <div className="turn handoff" data-model={message.provider} style={{ "--from": `var(--${from})` } as CSSProperties}>
      <span className="plug" />
      <strong>{PROVIDER_NAME[message.provider!]}</strong>
      {message.status === "failed" ? " was next, but couldn't answer." : picked}
    </div>
  );
}

/** One strand for each model, side by side. The sockets below carry them on. */
export function strands(ids: readonly ProviderId[]): CSSProperties {
  const inOrder = PROVIDERS.filter((id) => ids.includes(id));
  return {
    "--strands": inOrder.map((id, i) => `linear-gradient(var(--${id}), var(--${id})) ${i * 5}px 0 / 3px 100% no-repeat`).join(", "),
    "--bundle": `${inOrder.length * 5 - 2}px`,
  } as CSSProperties;
}

interface Props {
  talk: Talk;
  how: How;
  on: ProviderId[];
  accounts: ProviderStatus[];
  /** What an empty chat should say. Nothing at all until the accounts are known. */
  opening?: "start" | "set up";
  onAskAgain: (provider: ProviderId) => void;
  onStop: (answer: string) => void;
  /** Lets the last swarm go on from where it is. */
  onGoOn: () => void;
  onSetUp: () => void;
  /** The eyes, for a chat with nothing in it yet. */
  face: ReactNode;
  onBring: () => void;
  onProblem: (e: Error) => void;
}

/** Something the person said, and every answer it got. */
interface Exchange {
  id: string;
  question?: Message;
  answers: Message[];
}

function exchanges(messages: Message[]): Exchange[] {
  const out: Exchange[] = [];
  for (const m of messages) {
    if (m.role === "user" || out.length === 0) out.push({ id: m.id, question: m.role === "user" ? m : undefined, answers: [] });
    if (m.role === "assistant") out.at(-1)!.answers.push(m);
  }
  return out;
}

/** Where the view should rest: at the end, or at the top of answers that sit side by side. */
function resting(el: HTMLElement): number {
  const end = el.scrollHeight - el.clientHeight;
  const set = el.querySelector(".talk > .several:nth-last-child(2)");
  return set ? Math.min(end, set.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop - 4) : end;
}

export function Chat(p: Props) {
  const { talk, how, on, opening } = p;
  const { messages, approvals, running } = talk;
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const list = useMemo(() => exchanges(messages), [messages]);
  const next = on[0] ?? "claude";

  // Follow the answer down, unless the person has scrolled away to read.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && pinned.current) el.scrollTop = resting(el);
  }, [messages, approvals]);
  useEffect(() => {
    pinned.current = true;
    const el = scroller.current;
    if (el) el.scrollTop = resting(el);
  }, [talk.id]);

  const answering = messages.filter((m) => m.status === "running").map((m) => m.provider!);
  const swarm = running ? talk.thread?.swarms?.findLast((w) => w.state === "running") : undefined;
  const strandsFor = swarm ? swarm.crew : running ? answering : on;
  const several = swarm ? swarm.crew.length > 1 : running ? answering.length > 1 : (how === "once" || how === "swarm") && on.length > 1;

  return (
    <div
      className="scroll"
      ref={scroller}
      onScroll={(e) => {
        const el = e.currentTarget;
        pinned.current = Math.abs(resting(el) - el.scrollTop) < 60;
      }}
    >
      <p className="hidden-label" role="status">
        {running ? `${answering.map((id) => PROVIDER_NAME[id]).join(", ") || "A model"} ${answering.length > 1 ? "are" : "is"} answering.` : ""}
      </p>
      {/* Words arrive a few at a time. A live log would read every scrap out loud, so the status above says when an answer starts. */}
      <div className="talk" role="log" aria-live="off" aria-label="Chat" aria-busy={running}>
        <ChatId.Provider value={talk.id ?? ""}>
          {list.map((x, i) => (
            <Round key={x.id} {...p} exchange={x} first={i === 0} last={i === list.length - 1} next={next} />
          ))}
        </ChatId.Provider>
        {messages.length === 0 && !talk.id && opening === "start" && (
          <div className="start">
            {p.face}
            <h2>Start with any of them</h2>
            <p>
              Pick a model below and say what you need. Switch whenever you like. With several on, they can answer side by side, take turns,
              or swarm it: make it together until they all agree it&apos;s done.
            </p>
            <p>
              Type <kbd>/</kbd> to see everything they can do.
            </p>
            <button className="button" onClick={p.onBring}>
              Bring in memory from another AI
            </button>
          </div>
        )}
        {messages.length === 0 && !talk.id && opening === "set up" && (
          <div className="start">
            {p.face}
            <h2>First, sign in to one of them</h2>
            <p>
              Each model runs on the account you already have with that company. One is enough to start, and you can add the rest any time. Or
              run one on this computer with no account at all: that&apos;s under Local.
            </p>
            <button className="button main" onClick={p.onSetUp}>
              Set up accounts
            </button>
          </div>
        )}
        {messages.length > 0 && (
          <div className={`tail ${several ? "bundle" : ""}`} data-model={running ? (answering[0] ?? next) : next} style={several ? strands(strandsFor) : undefined} />
        )}
      </div>
    </div>
  );
}

function Round({ exchange, first, last, next, talk, accounts, onAskAgain, onStop, onGoOn, onSetUp, onProblem }: Props & { exchange: Exchange; first: boolean; last: boolean; next: ProviderId }) {
  const { question, answers } = exchange;
  const { approvals, running } = talk;
  const beside = answers.filter((m) => m.set);
  const isSet = beside.length > 0;
  const latest = answers.at(-1);
  const asked = answers.map((m) => m.provider);
  const needsSetUp = (id: ProviderId) => accounts.some((a) => a.id === id && a.state !== "ready");

  const mine = question && (
    <div className={`turn mine ${first ? "first" : ""}`} data-model={answers[0]?.provider ?? next}>
      {/* Not typed here: another app passed it on through the bridge. */}
      {question.via && <p className="through">Asked through {question.via}</p>}
      {question.play && <p className="through">{question.play.name}{question.play.roles.length > 0 && `: ${castWords({ crew: [...new Set(question.play.roles.map((r) => r.who))], roles: question.play.roles })}`}</p>}
      <div>{question.typed ?? question.parts.map((p) => (p.type === "text" ? p.text : "")).join("\n")}</div>
    </div>
  );
  const asks = (m: Message, by?: string) =>
    approvals.filter((a) => (a.answer ? a.answer === m.id : a.provider === m.provider)).map((a) => <Question key={a.id} approval={a} by={by} onProblem={onProblem} />);

  const swarm = question && talk.thread?.swarms?.find((w) => w.question === question.id);
  if (swarm) {
    const helpers = answers.filter((m): m is Helper => m.work?.swarm === swarm.id);
    // The answer is whatever the latest one to put it together has written.
    const result = helpers.findLast((m) => m.work.stage === "combine" && m.status !== "failed" && m.parts.some((p) => p.type === "text" && p.text.trim()));
    const waiting = helpers.filter((m) => m.status === "running");
    return (
      <div className={`several bundle ${first ? "first" : ""}`} style={strands(swarm.crew)}>
        {mine}
        <SwarmView swarm={swarm} helpers={helpers} running={running} last={last} onStop={onStop} onGoOn={onGoOn}>
          {waiting.flatMap((m) => asks(m, `${PROVIDER_NAME[m.provider]}${m.work.part ? `, making ${m.work.part},` : m.work.version ? `, making version ${m.work.version},` : ""}`))}
        </SwarmView>
        {result && (
          <div className="beside n1">
            <Reply message={result} />
          </div>
        )}
      </div>
    );
  }

  const reply = (m: Message) => {
    // Side by side, each can be tried again. One at a time, only the latest can.
    const busy = isSet ? answers.some((x) => x.provider === m.provider && x.status === "running") : running;
    const canRetry = last && !busy && (isSet || m === latest);
    const others = accounts.filter((a) => a.state === "ready" && !asked.includes(a.id));
    return (
      <Reply key={m.id} message={m} onStop={isSet && beside.length > 1 ? () => onStop(m.id) : undefined}>
        {m.status === "failed" && (
          <div className="failed">
            <p className={m.limitReached ? undefined : "problem"}>{m.error}</p>
            {canRetry && (
              <div className="row wrap">
                {others.map((a) => (
                  <button key={a.id} className="button cord" data-model={a.id} onClick={() => onAskAgain(a.id)}>
                    Ask {PROVIDER_NAME[a.id]} instead
                  </button>
                ))}
                {needsSetUp(m.provider!) && (
                  <button className="button main" onClick={onSetUp}>
                    Set up {PROVIDER_NAME[m.provider!]}
                  </button>
                )}
                <button className="button" onClick={() => onAskAgain(m.provider!)}>
                  Try {PROVIDER_NAME[m.provider!]} again
                </button>
              </div>
            )}
          </div>
        )}
        {m.status === "running" && asks(m)}
      </Reply>
    );
  };

  if (isSet) {
    const joined = beside.filter((m) => m.handoff);
    const caughtUp = Math.max(0, ...joined.map((m) => m.handoff!.caughtUp));
    return (
      <div className={`several bundle ${first ? "first" : ""}`} style={strands(beside.map((m) => m.provider!))}>
        {joined.length > 0 && (
          <p className="joined">
            <strong>{nameList(joined.map((m) => PROVIDER_NAME[m.provider!]))}</strong> joined here
            {caughtUp > 0 && ` and read the ${missed(caughtUp)} ${joined.length > 1 ? "they" : "it"} had missed`}.
          </p>
        )}
        {mine}
        <div className={`beside n${beside.length}`}>{beside.map(reply)}</div>
      </div>
    );
  }
  return (
    <>
      {answers.map((m, i) => (
        <div key={m.id}>
          {m.handoff && <Handoff message={m} />}
          {/* The new model takes over before the question it answers. */}
          {i === 0 && mine}
          {reply(m)}
        </div>
      ))}
      {answers.length === 0 && mine}
    </>
  );
}
