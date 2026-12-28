"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { encode } from "uqr";
import type { PhoneStatus } from "@/shared/types";
import { call, copyText, messageOf } from "./client";
import { moveRadio } from "./a11y";

function Code({ text }: { text: string }) {
  const path = useMemo(() => {
    const { data } = encode(text, { border: 2 });
    // Runs of dark squares as one piece, so no hairlines show between them.
    return { size: data.length, d: data.flatMap((row, y) => [...row.map((on) => (on ? "1" : "0")).join("").matchAll(/1+/g)].map((m) => `M${m.index} ${y}h${m[0].length}v1h-${m[0].length}z`)).join("") };
  }, [text]);
  return (
    <svg className="qr" viewBox={`0 0 ${path.size} ${path.size}`} shapeRendering="crispEdges" role="img" aria-label="Code to scan with your phone's camera">
      <rect width={path.size} height={path.size} fill="#fff" />
      <path d={path.d} fill="#000" />
    </svg>
  );
}

function ago(iso: string | undefined): string {
  if (!iso) return "Not used yet";
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (minutes < 3) return "Used just now";
  if (minutes < 60) return `Used ${minutes} minutes ago`;
  if (minutes < 24 * 60) return `Used ${Math.round(minutes / 60)} ${minutes < 90 ? "hour" : "hours"} ago`;
  return `Used ${new Date(iso).toLocaleDateString([], { day: "numeric", month: "long" })}`;
}

const MACHINE: Record<string, string> = { darwin: "Mac", win32: "PC" };

/** Using this computer's Bubbles from a phone, and its screen from another computer. */
export function Devices() {
  const [status, setStatus] = useState<PhoneStatus>();
  const [place, setPlace] = useState<"home" | "tailscale">("home");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = useCallback(() => call<PhoneStatus>("GET", "/api/phone").then(setStatus, (e) => setProblem(messageOf(e))), []);
  useEffect(() => {
    void load();
    // So it says so when the phone has made it.
    const t = setInterval(load, 2500);
    return () => clearInterval(t);
  }, [load]);

  const act = async (data: object) => {
    setBusy(true);
    setProblem("");
    try {
      setStatus(await call<PhoneStatus>("POST", "/api/phone", data));
    } catch (e) {
      setProblem(messageOf(e));
    }
    setBusy(false);
  };

  if (!status) return <p className={problem ? "problem" : "quiet"} role={problem ? "alert" : undefined}>{problem || "One moment."}</p>;
  if (status.me) return <p className="quiet">You&apos;re on {status.me.name}. Devices are added and removed on the computer itself.</p>;

  const machine = MACHINE[status.system] ?? "computer";
  const both = new Set(status.places.map((p) => p.via)).size > 1;
  const url = (status.places.find((p) => p.via === place) ?? status.places[0])?.url;
  const p = status.pairing;

  return (
    <>
      <label className="hand-over">
        <input type="checkbox" className="switch" checked={status.on} disabled={busy} onChange={(e) => act({ do: e.target.checked ? "on" : "off" })} />
        <span>
          <b>Let your other devices in</b> Use these chats from your phone, or let Bubbles on another computer of yours work this screen.
          Everything still runs on this {machine}, and only what you pair here gets in.
        </span>
      </label>
      {(problem || status.problem) && (
        <p className="problem" role="alert">
          {problem || status.problem}
        </p>
      )}

      {status.on && !url && (
        <p className="problem" role="alert">
          This {machine} isn&apos;t on a network your other devices can reach. Join the same Wi-Fi as they are on.
        </p>
      )}
      {status.on && url && (
        <div className="sheet stack">
          {both && (
            <div className="choices" role="radiogroup" aria-label="Where the other device is" onKeyDown={moveRadio}>
              {(["home", "tailscale"] as const).map((w) => (
                <button key={w} type="button" role="radio" aria-checked={place === w} tabIndex={place === w ? 0 : -1} onClick={() => setPlace(w)}>
                  {w === "home" ? "On the same Wi-Fi" : "Anywhere, with Tailscale"}
                </button>
              ))}
            </div>
          )}
          {p?.for === "computer" ? (
            <>
              <h4>Pair a computer</h4>
              <p className="quiet">
                Open Bubbles on the other computer, then Screen, and press the plus. Write this there. It will then be able to see this {machine}
                &apos;s screen and work it.
              </p>
              <p className="pair-words">
                <small>Address</small> <b className="code-word">{url.replace("https://", "")}</b>
                <small>Code</small> <b className="code-word">{p.code}</b>
              </p>
              <p className="quiet">The code works once, for five minutes.</p>
              <button className="button small" style={{ justifySelf: "start" }} onClick={() => act({ do: "cancel" })}>
                Cancel
              </button>
            </>
          ) : p ? (
            <>
              <Code text={`${url}/#pair=${p.token}`} />
              <ol className="steps">
                <li>Scan this with your phone&apos;s camera.</li>
                <li>
                  The phone will say the connection isn&apos;t private. That&apos;s because this {machine} made its own certificate. Choose the
                  details, then go to the page.
                </li>
              </ol>
              <p className="quiet">
                No camera? Open <b>{url.replace("https://", "https:\u200b//")}</b> on the phone and write <b className="code-word">{p.code}</b>. The
                code works once, for five minutes.
              </p>
              <button className="button small" style={{ justifySelf: "start" }} onClick={() => act({ do: "cancel" })}>
                Cancel
              </button>
            </>
          ) : (
            <>
              <div className="row wrap">
                <button className="button main" disabled={busy} onClick={() => act({ do: "pair" })}>
                  Pair a phone
                </button>
                <button className="button" disabled={busy} onClick={() => act({ do: "pair", for: "computer" })}>
                  Pair a computer
                </button>
                <button
                  className="plain"
                  onClick={async () => {
                    setCopied(await copyText(url));
                    setTimeout(() => setCopied(false), 1500);
                  }}
                >
                  {copied ? "Copied" : url}
                </button>
              </div>
              <p className="quiet">If this {machine} asks whether Bubbles may accept connections, say yes.</p>
            </>
          )}
        </div>
      )}

      {status.devices.length > 0 && (
        <div className="group">
          <h3>Paired</h3>
          <div className="items">
            {status.devices.map((d) => (
              <section key={d.id} className="item">
                <div className="row">
                  <b>{d.name}</b>
                  <span className="state push">{d.connected ? "Connected" : ago(d.seenAt)}</span>
                </div>
                {d.screenOnly ? (
                  <p className="quiet">Bubbles there can see this {machine}&apos;s screen and work it. It can&apos;t get at your chats.</p>
                ) : (
                  <label className="tick">
                    <input type="checkbox" checked={d.computer} disabled={busy} onChange={(e) => act({ do: "allow", id: d.id, computer: e.target.checked })} />
                    <span>
                      May see this {machine}&apos;s screen and work it
                      <small>The browser and the chats don&apos;t need this.</small>
                    </span>
                  </label>
                )}
                <button className="plain" style={{ justifySelf: "start", marginLeft: -6 }} disabled={busy} onClick={() => act({ do: "remove", id: d.id })}>
                  Remove it
                </button>
              </section>
            ))}
          </div>
        </div>
      )}

      {status.on && !status.places.some((x) => x.via === "tailscale") && (
        <div className="group">
          <h3>Away from home</h3>
          <p className="quiet">
            This works on the Wi-Fi you share with this {machine}. To reach it from anywhere, install Tailscale on both and sign in to the same
            account. It&apos;s free for personal use, and its address then shows up here. Don&apos;t open a port on your router for this.
          </p>
        </div>
      )}
      <p className="quiet">A paired phone can do what you can do here, so remove it if you lose it. This {machine} has to stay on and awake.</p>
    </>
  );
}
