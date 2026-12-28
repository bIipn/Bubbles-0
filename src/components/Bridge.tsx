"use client";

import { useCallback, useEffect, useState } from "react";
import type { BridgeState, ProviderId } from "@/shared/types";
import { PROVIDER_NAME } from "@/shared/types";
import { moveRadio } from "./a11y";
import { call, copyText, messageOf } from "./client";

// The bridge: another AI app on this computer asks the models here, and gets
// the answer back. This panel turns it on and off, connects an app, and sets
// who a question goes to.

/** A path or a word as a terminal takes it. */
function quoted(text: string, windows: boolean): string {
  if (/^[\w./:=@%+-]+$/.test(text)) return text;
  return windows ? `"${text.replaceAll('"', '\\"')}"` : `'${text.replaceAll("'", `'\\''`)}'`;
}

const TOOLS = ["Claude Code", "Codex", "Another tool"] as const;
type Tool = (typeof TOOLS)[number];

/** What a tool is given to start the bridge's small program. Each has its own way of being told. */
export function lineFor(tool: Tool, run: BridgeState["run"], windows: boolean): string {
  const program = [run.command, ...run.args].map((w) => quoted(w, windows)).join(" ");
  const env = Object.entries(run.env ?? {});
  if (tool === "Claude Code") return `claude mcp add bubbles --scope user${env.map(([k, v]) => ` -e ${k}=${v}`).join("")} -- ${program}`;
  if (tool === "Codex") return `codex mcp add bubbles${env.map(([k, v]) => ` --env ${k}=${v}`).join("")} -- ${program}`;
  return JSON.stringify({ mcpServers: { bubbles: { command: run.command, args: run.args, ...(env.length ? { env: run.env } : {}) } } }, null, 2);
}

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

export function Bridge({ system, onDevice }: { system: string; onDevice: boolean }) {
  const [state, setState] = useState<BridgeState>();
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const [tool, setTool] = useState<Tool>("Claude Code");

  const load = useCallback(() => call<BridgeState>("GET", "/api/bridge/state").then(setState, (e) => setProblem(messageOf(e))), []);
  useEffect(() => {
    // A phone has nothing to set up here, and isn't let in to ask.
    if (onDevice) return;
    void load();
    // Who is at their limit, and which app asked last, change while the panel is open.
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
  }, [load, onDevice]);

  const change = async (patch: Partial<Pick<BridgeState, "on" | "order" | "passOn" | "memory">>) => {
    setBusy(true);
    setProblem("");
    try {
      setState(await call<BridgeState>("POST", "/api/bridge/state", patch));
    } catch (e) {
      setProblem(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  if (onDevice) return <p className="quiet">The bridge connects apps on the computer itself, so it is set up there.</p>;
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
          <b>Let other AI apps ask your models</b> In Claude, say &ldquo;ask Grok what it thinks&rdquo;, and Grok&apos;s answer comes back there. Each model
          answers on your own plan, and all it does is answer: it can&apos;t change files, use the browser or use this computer.
        </span>
      </label>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}

      {state.on && (
        <>
          <div className="group">
            <h3>Connect an app</h3>
            <div className="items">
              <section className="item">
                <div className="row">
                  <b>Claude&apos;s desktop app</b>
                </div>
                <ol className="steps">
                  <li>
                    <a className="button main" href="/api/bridge/extension" download="Bubbles.mcpb">
                      Download the extension
                    </a>
                  </li>
                  <li>Open the file. Claude shows what it is and asks before it installs.</li>
                  <li>In a chat with Claude, say what you want from whom: &ldquo;Have ChatGPT make a picture of a red kite.&rdquo;</li>
                </ol>
              </section>
              <section className="item">
                <div className="row">
                  <b>A tool you set up with a line</b>
                </div>
                <div className="choices" role="radiogroup" aria-label="Which tool" onKeyDown={moveRadio}>
                  {TOOLS.map((t) => (
                    <button key={t} type="button" role="radio" aria-checked={tool === t} tabIndex={tool === t ? 0 : -1} onClick={() => setTool(t)}>
                      {t}
                    </button>
                  ))}
                </div>
                <Line text={lineFor(tool, state.run, system === "win32")} place={tool === "Another tool" ? "For its list of connectors" : system === "win32" ? "Paste into PowerShell" : "Paste into Terminal"} />
                {tool === "Another tool" && <p className="quiet">Most editors and command-line tools take a connector this way. Theirs may be called an MCP server.</p>}
              </section>
            </div>
            <p className="quiet">
              Bubbles has to be open for an app to get an answer. An app on your phone or on the web can&apos;t reach this computer yet. That comes next.
            </p>
          </div>

          <div className="group">
            <h3>Who answers</h3>
            <p className="quiet">
              When nobody is named, the question goes to the first one here that is ready.
              {state.passOn && ready.length > 1 && " When that one is at its limit, it moves down the list."}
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
