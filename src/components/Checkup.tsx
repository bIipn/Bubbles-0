"use client";

import { useCallback, useEffect, useState } from "react";
import { REPO, commandLine, installLine, installPlace, reportPage, wrongPart } from "@/shared/install";
import type { CheckLine, Checkup as Report, UpdateState } from "@/shared/types";
import { call, copyText, desktop, messageOf, pageSoon } from "./client";

const WORD: Record<CheckLine["state"], string> = { good: "Fine", fix: "Needs a look", off: "Off" };

function ago(iso: string | undefined): string {
  if (!iso) return "";
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (minutes < 2) return "Looked just now.";
  if (minutes < 60) return `Looked ${minutes} minutes ago.`;
  if (minutes < 36 * 60) return `Looked ${Math.round(minutes / 60)} ${minutes < 90 ? "hour" : "hours"} ago.`;
  return `Looked on ${new Date(iso).toLocaleDateString([], { day: "numeric", month: "long" })}.`;
}

/** What to say about updates in one line. The sidebar and the panel both use it. */
export function updateWords(u: UpdateState): string {
  if (u.off) return "Updates are for the installed app. This one runs from its source folder.";
  const next = u.latest?.version;
  if (u.phase === "checking") return "Looking for a newer version.";
  if (u.phase === "downloading") return `Getting ${next}. ${Math.round((u.progress ?? 0) * 100)}%`;
  if (u.phase === "ready") return `${next} is here, ready to switch to.`;
  if (u.phase === "available") return `${next} is out.`;
  if (u.phase === "reinstall") return `${next} is out. It needs a fresh install, because the app around the screen changed too.`;
  // A newer one that was set aside here isn't offered, and this isn't the newest then.
  if (u.latest) return `Staying on ${u.version}. ${ago(u.checkedAt)}`.trim();
  return `This is the newest version. ${ago(u.checkedAt)}`.trim();
}

function Line({ text, place }: { text: string; place: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="codeblock">
      {/* A row above the code, not the top of a page. */}
      <header role="none">
        Paste into {place}
        <button
          className="plain push"
          onClick={async () => {
            setCopied(await copyText(text));
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </header>
      {/* On a phone the line is longer than its box. A box that scrolls has to be reachable with the keyboard, or its end can't be read without a mouse. */}
      <pre tabIndex={0}>{text}</pre>
    </div>
  );
}

interface Props {
  update?: UpdateState;
  version: string;
  system: string;
  /** Looked at from a paired phone. */
  onDevice: boolean;
  onUpdate: (u: UpdateState) => void;
}

function Updates({ update, version, system, onDevice, onUpdate }: Props) {
  const app = desktop()?.updates;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const ask = async (what: () => Promise<UpdateState | undefined>) => {
    setBusy(true);
    setProblem("");
    try {
      const next = await what();
      if (next) onUpdate(next);
    } catch (e) {
      setProblem(messageOf(e, "The update couldn't be done. Try again."));
    } finally {
      setBusy(false);
    }
  };

  // In a browser or on a phone, the app is updated where it runs.
  if (!app || !update) {
    const old = Boolean(desktop());
    return (
      <div className="group">
        <h3>Version {version}</h3>
        <p className="quiet">
          {onDevice
            ? "This is the version on your computer. It's updated there, under Check-up."
            : old
              ? "This install is from before updates came with the app. Install it once more, and from then on it keeps itself up to date."
              : "Started from Terminal, it's updated there. This fetches the newest version:"}
        </p>
        {!onDevice && <Line text={old ? installLine(system) : commandLine} place={old ? installPlace(system) : "Terminal"} />}
      </div>
    );
  }

  const next = update.latest;
  const working = busy || update.phase === "checking" || update.phase === "downloading";
  return (
    <div className="group">
      <h3>
        Version {update.version}
        {update.shell !== update.version && <small className="state"> in the app {update.shell}</small>}
      </h3>
      {update.wentBack && (
        <div className="sheet stack">
          <p>
            <b>{update.wentBack.version} didn&apos;t work on this computer, so it was taken back.</b> You&apos;re on {update.version}, and nothing was lost.
          </p>
          <p className="quiet">{update.wentBack.why}</p>
          <div className="row wrap">
            <button className="button small" disabled={working} onClick={() => ask(app.retry)}>
              Try it again
            </button>
            <button className="button small" disabled={working} onClick={() => ask(app.dismiss)}>
              OK
            </button>
          </div>
        </div>
      )}
      <p className="quiet" aria-live="polite">
        {updateWords(update)}
      </p>
      {update.phase === "downloading" && <progress max={1} value={update.progress ?? 0} aria-label="How much has arrived" />}
      {next?.notes && update.phase !== "idle" && <p className="notes">{next.notes}</p>}
      {(problem || update.problem) && (
        <p className="problem" role="alert">
          {problem || update.problem}
        </p>
      )}
      {update.phase === "reinstall" && (
        <>
          <Line text={installLine(system)} place={installPlace(system)} />
          <p className="quiet">Your chats, memory and sign-ins stay where they are.</p>
        </>
      )}
      {!update.off && (
        <div className="row wrap">
          {update.phase === "ready" && (
            <button className="button main" disabled={working} onClick={() => void app.use()}>
              Switch to {next?.version}
            </button>
          )}
          {update.phase === "available" && (
            <button className="button main" disabled={working} onClick={() => ask(app.get)}>
              Get {next?.version}
            </button>
          )}
          {(update.phase === "idle" || update.phase === "reinstall") && (
            <button className="button" disabled={working} onClick={() => ask(app.check)}>
              Look now
            </button>
          )}
          {next && (
            <button className="plain" onClick={() => pageSoon().go(next.page)}>
              What&apos;s in it
            </button>
          )}
        </div>
      )}
      {update.phase === "ready" && <p className="quiet">Switching takes a few seconds. An answer that is being written stops.</p>}
      {!update.off && (
        <label className="hand-over">
          <input type="checkbox" className="switch" checked={update.auto} onChange={(e) => ask(() => app.auto(e.target.checked))} />
          <span>
            <b>Fetch updates by itself</b> Looks on GitHub every few hours and fetches what it finds. Nothing about you is sent, and you choose when to switch.
          </span>
        </label>
      )}
    </div>
  );
}

/** How this device is doing, and the app's updates. */
export function Checkup({ update, version, system, onDevice, onUpdate }: Props) {
  const [report, setReport] = useState<Report>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [copied, setCopied] = useState(false);

  const look = useCallback(async () => {
    setBusy(true);
    setProblem("");
    try {
      setReport(await call<Report>("GET", "/api/checkup"));
    } catch (e) {
      setProblem(messageOf(e));
    }
    setBusy(false);
  }, []);
  useEffect(() => void look(), [look]);

  // The app's own line about updates goes in the report too. Only the window knows it. What went wrong lately comes last.
  const text = report
    ? `${report.report}${update && !update.off ? `\n${update.wentBack ? "FIX" : "ok "} Updates: ${update.wentBack ? `${update.wentBack.version} was taken back (${update.wentBack.why})` : updateWords(update)}` : ""}${wrongPart(report.problems ?? [])}`
    : "";
  const toFix = report?.lines.filter((l) => l.state === "fix").length ?? 0;
  const wrong = report?.problems?.length ?? 0;

  return (
    <>
      <Updates update={update} version={version} system={system} onDevice={onDevice} onUpdate={onUpdate} />

      <div className="group">
        <div className="row">
          <h3>This device</h3>
          <button className="plain push" disabled={busy} onClick={look}>
            {busy ? "Looking" : "Look again"}
          </button>
        </div>
        {problem && (
          <p className="problem" role="alert">
            {problem}
          </p>
        )}
        {!report && !problem && <p className="quiet">Looking at what&apos;s set up. This takes a few seconds.</p>}
        {report && (
          <>
            <p className="quiet">
              {report.about.slice(1).join(". ")}. {toFix ? `${toFix} ${toFix === 1 ? "thing needs" : "things need"} a look.` : "Nothing needs fixing."}
            </p>
            {/* This is where "The app ran into a problem" sends people, so it says what the problem was. */}
            {wrong > 0 && (
              <p className="quiet">
                Something went wrong since Bubbles started{wrong > 1 ? ", more than once" : ""}. What it was is at the end of the report below.
              </p>
            )}
            <div className="items">
              {report.lines.map((l) => (
                <section key={l.name} className="item check" data-state={l.state}>
                  <div className="row">
                    <b>{l.name}</b>
                    <span className="state push">{WORD[l.state]}</span>
                  </div>
                  <p>{l.says}</p>
                  {l.fix && <p className="quiet">{l.fix}</p>}
                </section>
              ))}
            </div>
          </>
        )}
      </div>

      {report && (
        <div className="group">
          <h3>Something not working?</h3>
          <p className="quiet">
            This report says what the check found. It names no person, no computer and no address, so it&apos;s safe to pass on. Problems are written up on GitHub, where anyone can read them.
          </p>
          <div className="codeblock">
            <pre className="report" tabIndex={0}>
              {text}
            </pre>
          </div>
          <div className="row wrap">
            <button
              className="button"
              onClick={async () => {
                setCopied(await copyText(text));
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              {copied ? "Copied" : "Copy the report"}
            </button>
            <button className="button" onClick={() => pageSoon().go(reportPage(text))}>
              Write up a problem
            </button>
            <button className="plain" onClick={() => pageSoon().go(`${REPO}/issues`)}>
              Known problems
            </button>
          </div>
        </div>
      )}
    </>
  );
}
