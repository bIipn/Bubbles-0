"use client";

import { useCallback, useEffect, useState } from "react";
import { LIST_GOES, LOCAL_WAYS, WEB_APPS, lineFor } from "@/shared/bridge";
import type { LocalWay, WebApp } from "@/shared/bridge";
import type { BridgeState, ProviderId, WebDoorState } from "@/shared/types";
import { PROVIDER_NAME } from "@/shared/types";
import { moveRadio } from "./a11y";
import { call, copyText, messageOf } from "./client";

// The bridge: another AI app asks the models here, and gets the answer back.
// It is for every app that takes connectors, not for one of them: ChatGPT,
// Claude, Gemini, Grok, Copilot, an editor. This panel turns it on and off,
// connects an app on this computer or on the web, says yes to an app that
// wants in, and sets who a question goes to.

function Line({ text, place }: { text: string; place: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="codeblock">
      {/* A row above the line, not the top of a page. */}
      <header role="none">
        {place}
        <button
          className="plain push"
          onClick={async () => {
            setCopied(await copyText(text));
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
        </button>
      </header>
      <pre tabIndex={0}>{text}</pre>
    </div>
  );
}

function when(iso: string): string {
  const d = new Date(iso);
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? `today at ${time}` : `${d.toLocaleDateString([], { weekday: "long" })} at ${time}`;
}

/** One of a few, picked like a radio button. */
function Choice<T extends string>({ label, options, value, onPick, many }: { label: string; options: readonly { id: T; name: string }[]; value: T; onPick: (id: T) => void; many?: boolean }) {
  return (
    <div className={many ? "choices many" : "choices"} role="radiogroup" aria-label={label} onKeyDown={moveRadio}>
      {options.map((o) => (
        <button key={o.id} type="button" role="radio" aria-checked={value === o.id} tabIndex={value === o.id ? 0 : -1} onClick={() => onPick(o.id)}>
          {o.name}
        </button>
      ))}
    </div>
  );
}

const called = (a: { label: string; known: boolean }): string => (a.known ? a.label : `An app at ${a.label}`);

/** An app on this computer: Claude, Codex, Gemini CLI, Grok Build, Copilot, an editor. */
function OnComputer({ run, system }: { run: BridgeState["run"]; system: string }) {
  const [way, setWay] = useState<LocalWay>("claude");
  const picked = LOCAL_WAYS.find((w) => w.id === way)!;
  const terminal = system === "win32" ? "PowerShell" : "Terminal";
  return (
    <>
      <Choice label="Which app" options={LOCAL_WAYS} value={way} onPick={setWay} many />
      {picked.kind === "file" && (
        <ol className="steps">
          <li>
            <a className="button main" href="/api/bridge/extension" download="Bubbles.mcpb">
              Download the extension
            </a>
          </li>
          <li>Open the file. Claude shows what it is and asks before it installs.</li>
          <li>In a chat, say what you want from whom: &ldquo;Have ChatGPT make a picture of a red kite.&rdquo;</li>
        </ol>
      )}
      {picked.kind === "line" && (
        <>
          <Line text={lineFor(way, run, system === "win32")} place={`Paste into ${terminal}`} />
          <p className="quiet">This is for {picked.about}. Start a new chat in it afterwards, and say what you want from whom: &ldquo;Ask Grok what it thinks.&rdquo;</p>
        </>
      )}
      {picked.kind === "list" && (
        <>
          <p className="quiet">{LIST_GOES[way]}</p>
          <Line text={lineFor(way, run, system === "win32")} place="For its list of connectors" />
        </>
      )}
      <p className="quiet">Bubbles has to be open for an app to get an answer.</p>
    </>
  );
}

/** An app on the web or on a phone: ChatGPT, Claude, Gemini, Grok. */
function OnWeb({ web, busy, change, system }: { web: WebDoorState; busy: boolean; change: (patch: Record<string, unknown>) => Promise<void>; system: string }) {
  const [app, setApp] = useState<WebApp>("chatgpt");
  const [own, setOwn] = useState(web.own ?? "");
  const steps = WEB_APPS.find((a) => a.id === app)!;
  const way = web.ways.find((w) => w.id === web.way);
  const says = { closed: "It is shut.", opening: "Getting an address. This takes a few seconds.", open: "It is open.", problem: "It couldn't open." }[web.state];
  return (
    <>
      <p className="quiet">
        ChatGPT, Claude, Gemini and Grok on the web and on your phone find a connector at a web address. This gives the bridge one. The address leads to the
        bridge and to nothing else on this computer, and an app gets in only after you say yes here.
      </p>
      <div className="items">
        <section className="item">
          <label className="hand-over">
            <input type="checkbox" className="switch" checked={web.on} disabled={busy} onChange={(e) => change({ on: e.target.checked })} />
            <span>
              <b>Give the bridge a web address</b> <span role="status">{says}</span>
            </span>
          </label>
          {web.state === "problem" && (
            <p className="problem" role="alert">
              {web.problem}
            </p>
          )}
        </section>
        <section className="item">
          <div className="row">
            <b>Where the address comes from</b>
          </div>
          <Choice label="Where the address comes from" options={[...web.ways.map((w) => ({ id: w.id, name: w.name })), { id: "own" as const, name: "My own" }]} value={web.way} onPick={(id) => void change({ way: id })} />
          {way ? (
            <>
              <p className="quiet">
                {way.about} {way.found ? "It is on this computer." : "It isn't on this computer yet."}
              </p>
              {!way.found && <Line text={way.install} place={`To install it, paste into ${system === "win32" ? "PowerShell" : "Terminal"}`} />}
            </>
          ) : (
            <form
              className="row"
              onSubmit={(e) => {
                e.preventDefault();
                void change({ address: own });
              }}
            >
              <input className="field" aria-label="Your own web address" placeholder="https://your-name.example" value={own} onChange={(e) => setOwn(e.target.value)} />
              <button className="button" disabled={busy}>
                Use it
              </button>
            </form>
          )}
          {!way && <p className="quiet">For a program of your own that gives this computer a web address. Point it at port {web.port} of this computer.</p>}
        </section>
      </div>

      {web.address && (
        <>
          <Line text={web.address} place="The address to give an app" />
          {way && !way.stays && <p className="quiet">This address is new each time the door opens, so an app has to be given the new one then.</p>}
          <Choice label="Which app" options={WEB_APPS} value={app} onPick={setApp} many />
          <ol className="steps">
            {steps.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
            <li>The app sends you to a page with a code. The same code shows up here, with an Allow button.</li>
          </ol>
          {steps.note && <p className="quiet">{steps.note}</p>}
        </>
      )}

      {web.allowed.length > 0 && (
        <>
          <h4>Allowed to ask from the web</h4>
          <ul className="items">
            {web.allowed.map((a) => (
              <li key={a.id} className="item">
                <div className="row">
                  <b>{called(a)}</b>
                  <span className="state">{a.lastAt ? `${a.asked} ${a.asked === 1 ? "question" : "questions"}, the last ${when(a.lastAt)}` : `allowed ${when(a.at)}`}</span>
                  <button className="plain push" disabled={busy} aria-label={`Take ${called(a)} off`} onClick={() => change({ remove: a.id })}>
                    Take off
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

export function Bridge({ system, onDevice }: { system: string; onDevice: boolean }) {
  const [state, setState] = useState<BridgeState>();
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const [where, setWhere] = useState<"computer" | "web">("computer");
  const webOn = state?.web.on === true;

  const load = useCallback(() => call<BridgeState>("GET", "/api/bridge/state").then(setState, (e) => setProblem(messageOf(e))), []);
  useEffect(() => {
    // A phone has nothing to set up here, and isn't let in to ask.
    if (onDevice) return;
    void load();
    // Who is at their limit, and which app asked last, change while the panel is open. With the
    // web door open, an app may be waiting for a yes, so the panel looks more often.
    const t = setInterval(load, webOn ? 2500 : 8000);
    return () => clearInterval(t);
  }, [load, onDevice, webOn]);

  const send = async (url: string, patch: Record<string, unknown>) => {
    setBusy(true);
    setProblem("");
    try {
      setState(await call<BridgeState>("POST", url, patch));
    } catch (e) {
      setProblem(messageOf(e));
    } finally {
      setBusy(false);
    }
  };
  const change = (patch: Partial<Pick<BridgeState, "on" | "order" | "passOn" | "memory">>) => send("/api/bridge/state", patch);
  const web = (patch: Record<string, unknown>) => send("/api/bridge/web", patch);

  if (onDevice) return <p className="quiet">The bridge is set up on the computer itself, and a yes to an app is given there too.</p>;
  if (!state) return <p className={problem ? "problem" : "quiet"} role={problem ? "alert" : undefined}>{problem || "One moment."}</p>;

  const move = (id: ProviderId, by: -1 | 1) => {
    const order = [...state.order];
    const at = order.indexOf(id);
    const to = at + by;
    if (to < 0 || to >= order.length) return;
    [order[at], order[to]] = [order[to]!, order[at]!];
    void change({ order });
  };
  const ready = state.models.filter((m) => m.ready);

  return (
    <>
      <label className="hand-over">
        <input type="checkbox" className="switch" checked={state.on} disabled={busy} onChange={(e) => change({ on: e.target.checked })} />
        <span>
          <b>Let other AI apps ask your models</b> In ChatGPT, Claude, Gemini, Grok or any other AI app, say &ldquo;ask Grok what it thinks&rdquo;, and
          Grok&apos;s answer comes back there. Each model answers on your own plan, and all it does is answer: it can&apos;t change files, use the browser or
          use this computer.
        </span>
      </label>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}

      {state.on && (
        <>
          {state.web.waiting.length > 0 && (
            <div className="group">
              <h3>Waiting for your yes</h3>
              <ul className="items">
                {state.web.waiting.map((w) => (
                  <li key={w.id} className="item">
                    <div className="row wrap">
                      <b>{called(w)}</b>
                      <span className="state">code {w.code}</span>
                      <span className="push row">
                        <button className="button small" disabled={busy} onClick={() => web({ refuse: w.id })}>
                          Don&apos;t allow
                        </button>
                        <button className="button small main" disabled={busy} onClick={() => web({ allow: w.id })}>
                          Allow
                        </button>
                      </span>
                    </div>
                    <p className="quiet">
                      It wants to ask your models from the web. Allow it only if you just added Bubbles to it yourself, and this code is the one on the page
                      it sent you to. A yes sends you back to {w.host}.
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="group">
            <h3>Connect an app</h3>
            <Choice
              label="Where the app is"
              options={[
                { id: "computer", name: "On this computer" },
                { id: "web", name: "On the web or a phone" },
              ]}
              value={where}
              onPick={setWhere}
            />
            {where === "computer" ? <OnComputer run={state.run} system={system} /> : <OnWeb web={state.web} busy={busy} change={web} system={system} />}
          </div>

          <div className="group">
            <h3>Who answers</h3>
            <p className="quiet">
              When nobody is named, the question goes to the first one here that is ready. The app that asks is never asked itself.
              {state.passOn && ready.length > 1 && " When one is at its limit, the question moves down the list."}
            </p>
            <ol className="items order">
              {state.order.map((id, i) => {
                const m = state.models.find((x) => x.id === id);
                const says = !m?.ready ? (m?.says ?? "not ready") : m.limited ? `at its limit${m.limited.until ? ` until ${when(m.limited.until)}` : " when last asked"}` : "ready";
                return (
                  <li key={id} className="item" data-model={id}>
                    <div className="row">
                      <span className={`socket ${m?.ready ? "in" : "off"}`} />
                      <b>{PROVIDER_NAME[id]}</b>
                      <span className="state">{says}</span>
                      <span className="push row">
                        <button className="plain" disabled={busy || i === 0} aria-label={`Move ${PROVIDER_NAME[id]} up`} onClick={() => move(id, -1)}>
                          Up
                        </button>
                        <button className="plain" disabled={busy || i === state.order.length - 1} aria-label={`Move ${PROVIDER_NAME[id]} down`} onClick={() => move(id, 1)}>
                          Down
                        </button>
                      </span>
                    </div>
                  </li>
                );
              })}
            </ol>
            <label className="tick">
              <input type="checkbox" checked={state.passOn} disabled={busy} onChange={(e) => change({ passOn: e.target.checked })} />
              <span>
                Pass a question on when a model is at its limit
                <small>Only ever to another model. Never to a second account with the same company.</small>
              </span>
            </label>
            <label className="tick">
              <input type="checkbox" checked={state.memory} disabled={busy} onChange={(e) => change({ memory: e.target.checked })} />
              <span>
                Let them read your memory for these questions
                <small>Off, a model knows only what the other app put in its question. On, what it reads can end up in that app&apos;s chat.</small>
              </span>
            </label>
          </div>

          <div className="group">
            <h3>Asked so far</h3>
            {state.apps.length === 0 ? (
              <p className="quiet">No app has asked yet.</p>
            ) : (
              <ul className="items">
                {state.apps.map((a) => (
                  <li key={a.name} className="item">
                    <div className="row">
                      <b>{a.name}</b>
                      <span className="state push">
                        {a.asked} {a.asked === 1 ? "question" : "questions"}, the last {when(a.lastAt)}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <p className="quiet">Every question and its answer is kept as a chat, in the project called Bridge.</p>
          </div>
        </>
      )}
    </>
  );
}
