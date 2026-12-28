"use client";

import { useCallback, useEffect, useState } from "react";
import type { BrowserPlace, ConnectionStatus, ProviderStatus } from "@/shared/types";
import { PROVIDER_NAME } from "@/shared/types";
import { GOOGLE, GOOGLE_SETUP } from "@/shared/google";
import { nameList } from "@/shared/words";
import { call, pageSoon } from "./client";
import { moveRadio } from "./a11y";

const KNOWN = [
  { name: "Notion", url: "https://mcp.notion.com/mcp" },
  { name: "Linear", url: "https://mcp.linear.app/mcp" },
  { name: "Supabase", url: "https://mcp.supabase.com/mcp" },
  { name: "Stripe", url: "https://mcp.stripe.com" },
];

const PLACES: { id: BrowserPlace; name: string; about: string }[] = [
  { id: "visible", name: "In a window", about: "Opens its own Chrome window on this computer. Sites you sign in to there stay signed in." },
  { id: "hidden", name: "Hidden", about: "Runs on this computer without a window. Watch it in the Screen panel." },
  { id: "cloud", name: "In the cloud", about: "Runs on a server, so it keeps its own connection and never touches this computer's screen." },
];

function word(c: ConnectionStatus): string {
  switch (c.state) {
    case "off":
      return "Off";
    case "ready":
      return c.kind === "browser" ? "Ready" : `Ready, ${c.tools} ${c.tools === 1 ? "tool" : "tools"}`;
    case "connecting":
      return "Connecting";
    case "needs_signin":
      return "Needs you to sign in";
    case "error":
      return "Not connected";
    default:
      return "Starts when needed";
  }
}

export function Connections({ accounts, onProblem }: { accounts: ProviderStatus[]; onProblem: (e: Error) => void }) {
  const [list, setList] = useState<ConnectionStatus[]>([]);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState("");

  const load = useCallback(() => call<ConnectionStatus[]>("GET", "/api/connections").then(setList, onProblem), [onProblem]);
  useEffect(() => {
    void load();
    // Coming back from a sign-in page in another tab.
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, [load]);

  const change = async (id: string, work: () => Promise<ConnectionStatus[]>) => {
    setBusy(id);
    try {
      setList(await work());
      return true;
    } catch (e) {
      onProblem(e as Error);
      return false;
    } finally {
      setBusy("");
    }
  };
  const patch = (id: string, data: object) => change(id, () => call("PATCH", `/api/connections/${id}`, data));

  const signIn = (id: string) => {
    const page = pageSoon();
    void change(id, async () => {
      const r = await call<{ connections: ConnectionStatus[]; signIn?: string }>("POST", `/api/connections/${id}/connect`);
      page.go(r.signIn);
      return r.connections;
    });
  };
  const signInToGoogle = (data: object) => {
    const page = pageSoon();
    return change("google", async () => {
      try {
        const r = await call<{ connections: ConnectionStatus[]; signIn: string }>("POST", "/api/connections/google", data);
        page.go(r.signIn);
        return r.connections;
      } catch (e) {
        page.go(undefined);
        throw e;
      }
    });
  };

  const browser = list.find((c) => c.kind === "browser");
  const google = list.find((c) => c.kind === "google");
  const others = list.filter((c) => c.kind !== "browser" && c.kind !== "google");
  const account = accounts.filter((a) => a.accountConnections?.length);

  return (
    <>
      {browser && (
        <div className="items">
          <section className="item">
            <div className="row">
              <b>Browser</b>
              <span className="state">{word(browser)}</span>
              <input type="checkbox" role="switch" className="switch push" aria-label="Browser" checked={browser.enabled} disabled={busy === browser.id} onChange={(e) => patch(browser.id, { enabled: e.target.checked })} />
            </div>
            <p className="quiet">One browser that every model shares, along with the sites it&apos;s signed in to.</p>
            {browser.enabled && <Place browser={browser} busy={busy === browser.id} onPatch={(d) => patch(browser.id, d)} />}
            {browser.state === "error" && (
              <p className="problem" role="alert">
                {browser.error}
              </p>
            )}
          </section>
        </div>
      )}

      <div className="group">
        <h3>Services</h3>
        <p className="quiet">Sign in once here and every model can use it.</p>
        <Google
          google={google}
          busy={busy === "google"}
          onSignIn={signInToGoogle}
          onSwitch={(enabled) => patch("google", { enabled })}
          onRemove={() => change("google", () => call("DELETE", "/api/connections/google"))}
        />
        {others.length > 0 && (
          <div className="items">
            {others.map((c) => (
              <section key={c.id} className="item">
                <div className="row">
                  <b>{c.name}</b>
                  <span className="state">{word(c)}</span>
                  <input type="checkbox" role="switch" className="switch push" aria-label={c.name} checked={c.enabled} disabled={busy === c.id} onChange={(e) => patch(c.id, { enabled: e.target.checked })} />
                </div>
                {c.state === "error" && (
                  <p className="problem" role="alert">
                    {c.error}
                  </p>
                )}
                <div className="row">
                  {c.enabled && c.state !== "ready" && (
                    <button className={`button small ${c.state === "needs_signin" ? "main" : ""}`} disabled={busy === c.id} onClick={() => signIn(c.id)}>
                      {c.state === "needs_signin" ? "Sign in" : "Connect now"}
                    </button>
                  )}
                  <button className="button small" disabled={busy === c.id} onClick={() => change(c.id, () => call("DELETE", `/api/connections/${c.id}`))}>
                    Remove
                  </button>
                </div>
              </section>
            ))}
          </div>
        )}
        {adding ? (
          <AddForm taken={others.map((c) => c.url)} onAdd={(d) => change("new", () => call("POST", "/api/connections", d))} busy={busy === "new"} onDone={() => setAdding(false)} />
        ) : (
          <button className="button" style={{ justifySelf: "start" }} onClick={() => setAdding(true)}>
            Add a service
          </button>
        )}
      </div>

      {account.map((a) => (
        <div key={a.id} className="group">
          <h3>From your {PROVIDER_NAME[a.id]} account</h3>
          <p className="quiet">
            These come with your sign-in and work when you&apos;re talking to {PROVIDER_NAME[a.id]}.
            {a.id === "chatgpt" && " Type @ and a name, such as @Gmail, to point it at one."}
          </p>
          <div className="items">
            <div className="item names">
              {a.accountConnections!.map((c) => (c.ready ? <span key={c.name}>{c.name}</span> : <s key={c.name}>{c.name} (off)</s>))}
            </div>
          </div>
        </div>
      ))}
    </>
  );
}

function Place({ browser, busy, onPatch }: { browser: ConnectionStatus; busy: boolean; onPatch: (d: object) => Promise<boolean> }) {
  const place = browser.place ?? "visible";
  const [picked, setPicked] = useState<BrowserPlace>(place);
  const [url, setUrl] = useState(browser.url ?? "");
  const [token, setToken] = useState("");
  useEffect(() => setPicked(place), [place]);

  return (
    <div className="stack">
      <div className="choices" role="radiogroup" aria-label="Where the browser runs" onKeyDown={moveRadio}>
        {PLACES.map((p) => (
          <button
            key={p.id}
            type="button"
            role="radio"
            aria-checked={picked === p.id}
            tabIndex={picked === p.id ? 0 : -1}
            disabled={busy}
            onClick={() => {
              setPicked(p.id);
              // The cloud needs an address first.
              if (p.id !== "cloud" || browser.url) void onPatch({ place: p.id });
            }}
          >
            {p.name}
          </button>
        ))}
      </div>
      <p className="quiet">{PLACES.find((p) => p.id === picked)!.about}</p>
      {picked === "cloud" && (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void onPatch({ place: "cloud", url, ...(token ? { token } : {}) });
          }}
        >
          <input className="field" aria-label="Cloud browser address" placeholder="https://your-server/mcp" value={url} onChange={(e) => setUrl(e.target.value)} />
          <input className="field" type="password" autoComplete="off" aria-label="Token, if it needs one" placeholder={browser.hasSecret ? "Token saved" : "Token, if it needs one"} value={token} onChange={(e) => setToken(e.target.value)} />
          <button className="button small main" style={{ justifySelf: "start" }} disabled={busy || !url.trim()}>
            Use this browser
          </button>
          <p className="quiet">The README shows how to run one on your own server for free.</p>
        </form>
      )}
    </div>
  );
}

interface NewService {
  name: string;
  url?: string;
  command?: string;
  token?: string;
}

function AddForm({ taken, busy, onAdd, onDone }: { taken: (string | undefined)[]; busy: boolean; onAdd: (d: NewService) => Promise<boolean>; onDone: () => void }) {
  const [name, setName] = useState("");
  const [where, setWhere] = useState("");
  const [token, setToken] = useState("");
  const isUrl = /^https?:\/\//i.test(where.trim());
  const known = KNOWN.filter((k) => !taken.includes(k.url));

  return (
    <section className="sheet stack">
      {known.length > 0 && (
        <div className="row wrap">
          {known.map((k) => (
            <button key={k.name} className="button small" disabled={busy} onClick={async () => (await onAdd(k)) && onDone()}>
              {k.name}
            </button>
          ))}
        </div>
      )}
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await onAdd({ name, ...(isUrl ? { url: where, token } : { command: where }) })) onDone();
        }}
      >
        <p className="quiet">Or add any other MCP server by its address, or by the command that starts it.</p>
        <input className="field" aria-label="Name" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
        <input className="field" aria-label="Address or command" placeholder="https://… or npx …" value={where} onChange={(e) => setWhere(e.target.value)} />
        {isUrl && (
          <input className="field" type="password" autoComplete="off" aria-label="Token, if it needs one" placeholder="Token, if it doesn't have a sign-in page" value={token} onChange={(e) => setToken(e.target.value)} />
        )}
        {where.trim() && !isUrl && <p className="quiet">This runs on your computer with your access. Only add a command you trust.</p>}
        <div className="row">
          <button className="button small main" disabled={busy || !name.trim() || !where.trim()}>
            Add
          </button>
          <button type="button" className="button small" onClick={onDone}>
            Cancel
          </button>
        </div>
      </form>
    </section>
  );
}

interface GoogleProps {
  google?: ConnectionStatus;
  busy: boolean;
  onSignIn: (d: object) => Promise<boolean>;
  onSwitch: (on: boolean) => void;
  onRemove: () => void;
}

/** Gmail, Calendar, Drive and the rest, on one sign-in that belongs to the app and not to any model. */
function Google({ google, busy, onSignIn, onSwitch, onRemove }: GoogleProps) {
  const [open, setOpen] = useState(false);
  const [products, setProducts] = useState<string[]>(GOOGLE.map((p) => p.id));
  const [access, setAccess] = useState<"look" | "change">("change");
  const [key, setKey] = useState<{ json?: string; clientId?: string; clientSecret?: string; name?: string }>({});
  const [byHand, setByHand] = useState(false);
  const [newKey, setNewKey] = useState(false);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    if (google?.products) setProducts(google.products);
    if (google?.access) setAccess(google.access);
  }, [google?.products, google?.access]);

  const hasKey = Boolean(google?.hasSecret) && !newKey;
  const keyReady = hasKey || Boolean(key.json || (key.clientId?.trim() && key.clientSecret?.trim()));
  const missing = google?.state === "ready" || google?.state === "idle" ? GOOGLE.filter((p) => google.products?.includes(p.id) && !google.granted?.includes(p.id)) : [];
  const names = GOOGLE.filter((p) => google?.products?.includes(p.id)).map((p) => p.name);

  const form = (
    <div className="stack">
      {hasKey ? (
        <p className="quiet">
          Your key from Google is saved.{" "}
          <button className="plain" onClick={() => setNewKey(true)}>
            Use another
          </button>
        </p>
      ) : (
        <ol className="steps">
          <li>
            <p>
              Google has each person make their own key. It&apos;s free, takes a minute, and only works for your Google account. On its page,
              leave &quot;Use this client for an AI-powered agent&quot; on, then download the file it offers.
            </p>
            <a className="button small" href={GOOGLE_SETUP} target="_blank" rel="noopener noreferrer">
              Open Google&apos;s page
            </a>
          </li>
          <li>
            <p>Add that file here.</p>
            <label className="button small file">
              {key.name ?? "Choose the file"}
              <input
                type="file"
                accept=".json,application/json"
                className="hidden-label"
                tabIndex={-1}
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f) setKey({ json: await f.text(), name: f.name });
                }}
              />
            </label>{" "}
            <button className="plain" onClick={() => setByHand(!byHand)}>
              or type it in
            </button>
            {byHand && (
              <div className="stack">
                <input className="field" aria-label="Client ID" placeholder="Client ID" value={key.clientId ?? ""} onChange={(e) => setKey({ clientId: e.target.value, clientSecret: key.clientSecret })} />
                <input className="field" type="password" autoComplete="off" aria-label="Client secret" placeholder="Client secret" value={key.clientSecret ?? ""} onChange={(e) => setKey({ clientId: key.clientId, clientSecret: e.target.value })} />
              </div>
            )}
          </li>
        </ol>
      )}
      <fieldset className="ticks products">
        <legend>What the models may use</legend>
        {GOOGLE.map((p) => (
          <label key={p.id}>
            <input type="checkbox" checked={products.includes(p.id)} onChange={(e) => setProducts(e.target.checked ? [...products, p.id] : products.filter((x) => x !== p.id))} />
            <span>{p.name}</span>
          </label>
        ))}
      </fieldset>
      <div className="choices" role="radiogroup" aria-label="How much they may do there" onKeyDown={moveRadio}>
        <button type="button" role="radio" aria-checked={access === "look"} tabIndex={access === "look" ? 0 : -1} onClick={() => setAccess("look")}>
          Look only
        </button>
        <button type="button" role="radio" aria-checked={access === "change"} tabIndex={access === "change" ? 0 : -1} onClick={() => setAccess("change")}>
          Look and change
        </button>
      </div>
      <p className="quiet">
        {access === "look" ? "They can read, and can't send, write or delete." : "They can also send, write and delete. In Ask first, you're asked every time."}
      </p>
      {problem && <p className="problem">{problem}</p>}
      <div className="row">
        <button
          className="button small main"
          disabled={busy || !keyReady || products.length === 0}
          onClick={async () => {
            setProblem("");
            const { name: _, ...sent } = key;
            if (await onSignIn({ ...(hasKey ? {} : sent), products, access })) {
              setOpen(false);
              setNewKey(false);
            }
          }}
        >
          Sign in with Google
        </button>
        <button className="button small" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </div>
  );

  if (!google) {
    return (
      <div className="items">
        <section className="item">
          <div className="row">
            <b>Google</b>
            {!open && (
              <button className="button small push" onClick={() => setOpen(true)}>
                Set up
              </button>
            )}
          </div>
          <p className="quiet">Gmail, Calendar, Drive, Docs, Sheets, Slides and Tasks. One sign-in, kept by this app, so it stays signed in whichever model you switch to.</p>
          {open && form}
        </section>
      </div>
    );
  }
  return (
    <div className="items">
      <section className="item">
        <div className="row">
          <b>Google</b>
          <span className="state">{word(google)}</span>
          <input type="checkbox" role="switch" className="switch push" aria-label="Google" checked={google.enabled} disabled={busy} onChange={(e) => onSwitch(e.target.checked)} />
        </div>
        {!open && <p className="quiet">{nameList(names)}. {google.access === "look" ? "Look only." : "Look and change."}</p>}
        {google.state === "error" && (
          <p className="problem" role="alert">
            {google.error}
          </p>
        )}
        {missing.length > 0 && !open && (
          <p className="problem" role="alert">
            Google didn&apos;t get your yes for {nameList(missing.map((p) => p.name))}. Sign in again and leave {missing.length > 1 ? "them" : "it"} ticked on Google&apos;s
            page.
          </p>
        )}
        {open ? (
          form
        ) : (
          <div className="row">
            <button className={`button small ${google.state === "needs_signin" ? "main" : ""}`} disabled={busy} onClick={() => (google.state === "needs_signin" ? void onSignIn({ products, access }) : setOpen(true))}>
              {google.state === "needs_signin" ? "Sign in" : "Change"}
            </button>
            <button className="button small" disabled={busy} onClick={onRemove}>
              Remove
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
