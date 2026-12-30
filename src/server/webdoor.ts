import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { execFileSync } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import http from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { isLoopback, TUNNELS, TUNNEL_IDS, askerOf, goodRedirect, ownAddress, tunnelAddress, tunnelArgs } from "../shared/webdoor.ts";
import type { Tunnel, WebWay } from "../shared/webdoor.ts";
import type { WebDoorState } from "../shared/types.ts";
import { PAGE_POLICY, allowPage, sorryPage } from "./allowpage.ts";
import { answerBridge, bridgeSettings, webAnswering } from "./bridge.ts";
import { APP, PersonError, newId, once, readJson, writeJson } from "./files.ts";
import { keepProblem } from "./problems.ts";
import { findNamed, startTool } from "./providers/common.ts";
import { MAC, SYSTEM, WINDOWS, plainEnv } from "./system.ts";

// The bridge's web door. ChatGPT, Claude, Gemini and Grok on the web and on a
// phone can't start a program on this computer: their companies' servers call a
// connector at a web address. So when the person turns this on, a second door
// opens, and a small free program they run themselves (a tunnel) gives it a web
// address.
//
// The door is a listener of its own, and the tunnel is pointed at it and at
// nothing else. So the only thing the web can reach is what is written in this
// file: the bridge's three tools, and the sign-in for them. The app itself, with
// its files and its screen, is not behind this door at all.
//
// Nobody gets in by knowing the address. An app signs in the way the chat apps
// expect (OAuth, as the Model Context Protocol asks), and the yes is given in
// the Bubbles window on this computer, next to a code the person can compare.

// ── What is kept ────────────────────────────────────────────────────────────

/** An app that has introduced itself. Anyone can, so this means nothing until the person says yes. */
interface Client {
  id: string;
  name: string;
  redirects: string[];
  /** A fingerprint of its secret, for the apps that ask for one. */
  secret?: string;
  at: number;
}
/** An app the person said yes to. Only a fingerprint of what it holds is kept. */
interface Grant {
  id: string;
  client: string;
  label: string;
  host: string;
  known: boolean;
  at: string;
  lastAt?: string;
  asked: number;
  /**
   * What the app renews its yes with, each numbered in the order it was handed out. Every renewal
   * hands out a new one. An older one stops working two minutes after a newer one was first used:
   * long enough for a renewal that got lost on the way, or for the app's own servers renewing at
   * the same moment, and short enough that one that leaked is soon worth nothing.
   */
  refresh: { hash: string; n: number }[];
  /** The newest one that has been used, and when it first was. */
  used?: { n: number; at: number };
}
interface Kept {
  on: boolean;
  port: number;
  way: WebWay;
  /** The address of the person's own tunnel, when that is the way. */
  address?: string;
  clients: Client[];
  grants: Grant[];
}

const FILE = path.join(APP, "webdoor.json");
const kept = (): Kept => ({ on: false, port: 4145, way: "cloudflared", clients: [], grants: [], ...readJson<Partial<Kept>>(FILE, {}) });
const keep = (patch: Partial<Kept>): void => writeJson(FILE, { ...kept(), ...patch }, { secret: true });

/** A sign-in waiting for the person's yes. */
interface Waiting {
  id: string;
  /** Known only to the page that is waiting. */
  key: string;
  code: string;
  client: string;
  label: string;
  host: string;
  known: boolean;
  redirect: string;
  said?: string;
  challenge: string;
  issuer: string;
  at: number;
  status: "waiting" | "allowed" | "refused";
  to?: string;
}
interface State {
  server?: http.Server;
  port?: number;
  child?: ChildProcess;
  opening: boolean;
  /** The web address, once the tunnel has said it. */
  address?: string;
  problem?: string;
  waiting: Map<string, Waiting>;
  /** A yes, on its way back to the app: good once, for two minutes. */
  codes: Map<string, { client: string; redirect: string; challenge: string; label: string; host: string; known: boolean; until: number }>;
  /** What an app shows with each question. Kept only while the app runs: after that the app asks for a new one. */
  access: Map<string, { grant: string; until: number }>;
  registered: number[];
  found: { at: number; where: Partial<Record<Tunnel, string>> };
}
const s = once("webdoor", (): State => ({ opening: false, waiting: new Map(), codes: new Map(), access: new Map(), registered: [], found: { at: 0, where: {} } }));

const seconds = (name: string, usual: number): number => (Number(process.env[name]) || usual) * 1000;
/** How long an app may ask before it has to show it is still allowed. */
const ACCESS_MS = (): number => seconds("BUBBLES_WEB_ACCESS_SECONDS", 3600);
const WAIT_MS = 10 * 60_000;
const CODE_MS = 2 * 60_000;
const GRACE_MS = 2 * 60_000;
/** Questions from the web being answered at once. More than this and the next one is asked to come back. */
const MOST_AT_ONCE = 4;

const hashOf = (secret: string): string => createHash("sha256").update(secret).digest("hex");
const secretOf = (): string => randomBytes(32).toString("base64url");
const same = (a: string, b: string): boolean => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;

// ── Answering ───────────────────────────────────────────────────────────────

const NO_STORE = { "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" };
const json = (res: ServerResponse, status: number, body: unknown, more: http.OutgoingHttpHeaders = {}): void => void res.writeHead(status, { "content-type": "application/json", ...NO_STORE, ...more }).end(JSON.stringify(body));
const words = (res: ServerResponse, status: number, text: string, more: http.OutgoingHttpHeaders = {}): void => void res.writeHead(status, { "content-type": "text/plain; charset=utf-8", ...NO_STORE, ...more }).end(text);
const page = (res: ServerResponse, status: number, html: string): void => void res.writeHead(status, { "content-type": "text/html; charset=utf-8", "content-security-policy": PAGE_POLICY, ...NO_STORE }).end(html);
/** The way sign-in answers say no, so the app on the other end understands it. */
const refused = (res: ServerResponse, status: number, error: string, about: string): void => json(res, status, { error, error_description: about });

/** What was sent, up to a size. More than that is nobody asking a question. */
function read(req: IncomingMessage, most: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const parts: Buffer[] = [];
    let size = 0;
    req.on("data", (d: Buffer) => {
      size += d.length;
      if (size > most) {
        reject(new PersonError("That was too much to send.", 413));
        req.destroy();
      } else parts.push(d);
    });
    req.on("end", () => resolve(Buffer.concat(parts).toString("utf8")));
    req.on("error", reject);
  });
}

/**
 * The address the one asking used, when it is one of this door's: the web
 * address the tunnel gave, or this computer itself, which is how the door is
 * tried out. Anything else has come to the wrong place.
 */
function addressOf(headers: http.IncomingHttpHeaders): string | undefined {
  const host = headers.host?.toLowerCase();
  if (!host) return undefined;
  if (isLoopback(host.replace(/:\d+$/, ""))) {
    // A tunnel that hands requests on under this computer's own name still says it carried them.
    const carried = headers["x-forwarded-for"] ?? headers["x-forwarded-host"] ?? headers["cf-connecting-ip"] ?? headers.forwarded;
    return carried && s.address ? s.address : `http://${host}`;
  }
  return s.address && URL.parse(s.address)?.host === host ? s.address : undefined;
}

function handle(req: IncomingMessage, res: ServerResponse): void {
  serve(req, res).catch((e: unknown) => {
    if (e instanceof PersonError) return res.headersSent ? res.destroy() : words(res, e.status, e.message);
    console.error("[web door]", e);
    keepProblem("the bridge's web door", e);
    if (res.headersSent) res.destroy();
    else words(res, 500, "Bubbles ran into a problem.");
  });
}

async function serve(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const { method = "GET", headers } = req;
  const url = new URL(req.url ?? "/", "http://door");
  const where = url.pathname.replace(/\/+$/, "") || "/";
  const from = addressOf(headers);
  if (!from) return words(res, 421, "This address isn't the bridge's.");
  // A page in a browser has no business here, except this door's own page asking whether the person said yes.
  if (headers.origin && headers.origin !== from) return words(res, 403, "Not allowed.");

  if (where.startsWith("/.well-known/oauth-protected-resource")) {
    const rest = where.slice("/.well-known/oauth-protected-resource".length);
    return json(res, 200, { resource: from + (rest === "/mcp" ? "/mcp" : ""), authorization_servers: [from], bearer_methods_supported: ["header"], scopes_supported: ["ask"], resource_name: "Bubbles" });
  }
  if (where.startsWith("/.well-known/oauth-authorization-server") || where.startsWith("/.well-known/openid-configuration")) {
    return json(res, 200, {
      issuer: from,
      authorization_endpoint: `${from}/authorize`,
      token_endpoint: `${from}/token`,
      registration_endpoint: `${from}/register`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
      scopes_supported: ["ask"],
      authorization_response_iss_parameter_supported: true,
    });
  }
  if (where === "/register" && method === "POST") return register(req, res);
  if (where === "/authorize" && method === "GET") return authorize(url, res, from);
  if (where === "/authorize/wait" && method === "GET") return wait(url, res);
  if (where === "/token" && method === "POST") return token(req, res);
  if (where === "/mcp" || where === "/") {
    if (method === "POST") return ask(req, res, from, where);
    if (where === "/" && method === "GET" && /text\/html/.test(headers.accept ?? "")) return page(res, 200, sorryPage("This is a Bubbles bridge", "It lets an AI app ask the models its owner has in Bubbles. To use it, its owner adds this address to their AI app as a connector."));
    return words(res, 405, "Ask with POST.", { allow: "POST" });
  }
  words(res, 404, "Nothing here.");
}

// ── An app introduces itself ────────────────────────────────────────────────

async function register(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const now = Date.now();
  s.registered = s.registered.filter((t) => now - t < 3_600_000);
  if (s.registered.length >= 40) return json(res, 429, { error: "temporarily_unavailable", error_description: "Too many apps introduced themselves in the last hour. Try again later." }, { "retry-after": "600" });
  let asked: Record<string, unknown>;
  try {
    asked = JSON.parse(await read(req, 16_000)) as Record<string, unknown>;
  } catch {
    return refused(res, 400, "invalid_client_metadata", "That wasn't readable.");
  }
  const given = Array.isArray(asked.redirect_uris) ? asked.redirect_uris : [];
  if (given.length === 0 || given.length > 10 || !given.every(goodRedirect)) return refused(res, 400, "invalid_redirect_uri", "Give up to ten places to send the person back to, each an https address or a port of their own computer.");
  const how = asked.token_endpoint_auth_method === "client_secret_post" || asked.token_endpoint_auth_method === "client_secret_basic" ? asked.token_endpoint_auth_method : "none";
  const secret = how === "none" ? undefined : secretOf();
  const client: Client = { id: newId("app-"), name: String(asked.client_name ?? "").slice(0, 80), redirects: given, at: now, ...(secret ? { secret: hashOf(secret) } : {}) };
  s.registered.push(now);

  // Introductions nobody said yes to are forgotten after a day, and only the last thirty are held at all.
  const k = kept();
  const used = new Set(k.grants.map((g) => g.client));
  const others = k.clients.filter((c) => !used.has(c.id) && now - c.at < 86_400_000).slice(-29);
  keep({ clients: [...k.clients.filter((c) => used.has(c.id)), ...others, client] });

  json(res, 201, {
    client_id: client.id,
    client_id_issued_at: Math.floor(now / 1000),
    client_name: client.name,
    redirect_uris: client.redirects,
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: how,
    ...(secret ? { client_secret: secret, client_secret_expires_at: 0 } : {}),
  });
}

// ── The person is asked ─────────────────────────────────────────────────────

function forget(): void {
  const now = Date.now();
  for (const [id, w] of s.waiting) if (now - w.at > WAIT_MS) s.waiting.delete(id);
  for (const [code, c] of s.codes) if (c.until < now) s.codes.delete(code);
  for (const [t, a] of s.access) if (a.until < now) s.access.delete(t);
}

/** Where the person goes back to, with what the app needs to carry on. The door says who it is, so no other door's answer is taken for this one's. */
function backTo(redirect: string, issuer: string, more: Record<string, string | undefined>): string {
  const to = new URL(redirect);
  for (const [name, value] of Object.entries(more)) if (value !== undefined) to.searchParams.set(name, value);
  to.searchParams.set("iss", issuer);
  return to.href;
}

function authorize(url: URL, res: ServerResponse, from: string): void {
  forget();
  const q = url.searchParams;
  const client = kept().clients.find((c) => c.id === q.get("client_id"));
  const redirect = q.get("redirect_uri") ?? (client?.redirects.length === 1 ? client.redirects[0] : undefined);
  // Without a known app and a known place to go back to, nobody is sent anywhere.
  if (!client || !redirect || !client.redirects.includes(redirect)) return page(res, 400, sorryPage("That sign-in can't be used", "It didn't come from an app this Bubbles knows. Go back to the app, take the connector off, and add it again."));
  const said = q.get("state") ?? undefined;
  const challenge = q.get("code_challenge") ?? "";
  // An app that asks the wrong way is told so on a page. Nobody is sent on anywhere without having pressed something,
  // or this door could be used to pass a link to any site off as its own.
  if (q.get("response_type") !== "code" || q.get("code_challenge_method") !== "S256" || !VERIFIER.test(challenge)) return page(res, 400, sorryPage("That sign-in can't be used", "The app asked in a way this Bubbles doesn't take. It has to ask for a code, with a S256 code challenge."));
  if (!bridgeSettings().on) return page(res, 403, sorryPage("The bridge is turned off", "Its owner can turn it back on in Bubbles, under Bridge."));
  if ([...s.waiting.values()].filter((w) => w.status === "waiting").length >= 8) return page(res, 503, sorryPage("Too many are waiting", "Several sign-ins are waiting for a yes in Bubbles. Answer those there, or try again in a few minutes."));

  const who = askerOf(redirect, client.name);
  const w: Waiting = { id: secretOf(), key: secretOf(), code: `${randomInt(100, 1000)} ${randomInt(100, 1000)}`, client: client.id, ...who, redirect, said, challenge, issuer: from, at: Date.now(), status: "waiting" };
  s.waiting.set(w.id, w);
  page(res, 200, allowPage({ label: w.label, host: w.host, known: w.known, code: w.code, id: w.id, key: w.key }));
}

/** The waiting page asks whether the person has answered yet. Only that page knows what to ask with. */
function wait(url: URL, res: ServerResponse): void {
  forget();
  const w = s.waiting.get(url.searchParams.get("id") ?? "");
  if (!w || !same(w.key, url.searchParams.get("k") ?? "")) return json(res, 200, { state: "gone" });
  json(res, 200, w.status === "waiting" ? { state: "waiting" } : { state: w.status, to: w.to });
}

function waitingNow(id: string): Waiting {
  forget();
  const w = s.waiting.get(id);
  if (!w || w.status !== "waiting") throw new PersonError("That sign-in is over. Start it again from the app.");
  return w;
}

/** The person pressed Allow, in the Bubbles window. */
export function allowWaiting(id: string): void {
  const w = waitingNow(id);
  const code = secretOf();
  s.codes.set(hashOf(code), { client: w.client, redirect: w.redirect, challenge: w.challenge, label: w.label, host: w.host, known: w.known, until: Date.now() + CODE_MS });
  w.status = "allowed";
  w.to = backTo(w.redirect, w.issuer, { code, state: w.said });
}

export function refuseWaiting(id: string): void {
  const w = waitingNow(id);
  w.status = "refused";
  w.to = backTo(w.redirect, w.issuer, { error: "access_denied", error_description: "The person said no in Bubbles.", state: w.said });
}

// ── The app collects what lets it ask ───────────────────────────────────────

function handOver(res: ServerResponse, grant: Grant, refresh: string): void {
  forget();
  const access = secretOf();
  s.access.set(hashOf(access), { grant: grant.id, until: Date.now() + ACCESS_MS() });
  json(res, 200, { access_token: access, token_type: "Bearer", expires_in: Math.floor(ACCESS_MS() / 1000), refresh_token: refresh, scope: "ask" }, { pragma: "no-cache" });
}

async function token(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const sent = await read(req, 16_000);
  let form: URLSearchParams;
  try {
    form = /json/.test(req.headers["content-type"] ?? "") ? new URLSearchParams(Object.entries(JSON.parse(sent) as Record<string, unknown>).map(([k, v]) => [k, String(v)])) : new URLSearchParams(sent);
  } catch {
    return refused(res, 400, "invalid_request", "That wasn't readable.");
  }
  let id = form.get("client_id") ?? undefined;
  let secret = form.get("client_secret") ?? undefined;
  const basic = req.headers.authorization?.match(/^Basic\s+(.+)$/i)?.[1];
  if (basic) {
    const [name = "", pass = ""] = Buffer.from(basic, "base64").toString("utf8").split(":");
    id ??= decodeURIComponent(name);
    secret ??= decodeURIComponent(pass);
  }
  const k = kept();
  const client = k.clients.find((c) => c.id === id);
  if (!client || (client.secret && !(secret && same(hashOf(secret), client.secret)))) return refused(res, 401, "invalid_client", "This Bubbles doesn't know that app. Add the connector again.");
  const now = Date.now();
  const kind = form.get("grant_type");

  if (kind === "authorization_code") {
    const hash = hashOf(form.get("code") ?? "");
    const yes = s.codes.get(hash);
    // Good once. Asking twice with the same one gets nothing the second time.
    s.codes.delete(hash);
    const redirect = form.get("redirect_uri");
    const verifier = form.get("code_verifier") ?? "";
    const proven = VERIFIER.test(verifier) && yes !== undefined && same(createHash("sha256").update(verifier).digest("base64url"), yes.challenge);
    if (!yes || yes.until < now || yes.client !== client.id || (redirect !== null && redirect !== yes.redirect) || !proven) return refused(res, 400, "invalid_grant", "That yes is used up, too old, or not this app's.");
    const refresh = secretOf();
    const grant: Grant = { id: newId("yes-"), client: client.id, label: yes.label, host: yes.host, known: yes.known, at: new Date().toISOString(), asked: 0, refresh: [{ hash: hashOf(refresh), n: 0 }] };
    keep({ grants: [...k.grants, grant] });
    return handOver(res, grant, refresh);
  }

  if (kind === "refresh_token") {
    const given = hashOf(form.get("refresh_token") ?? "");
    const stillGood = (g: Grant, n: number): boolean => !g.used || n >= g.used.n || now < g.used.at + GRACE_MS;
    const held = (g: Grant) => g.refresh.find((r) => same(r.hash, given) && stillGood(g, r.n));
    const grant = k.grants.find((g) => g.client === client.id && held(g));
    if (!grant) return refused(res, 400, "invalid_grant", "This app isn't allowed any more. The person can allow it again from the app.");
    const shown = held(grant)!;
    const used = !grant.used || shown.n > grant.used.n ? { n: shown.n, at: now } : grant.used;
    const refresh = secretOf();
    const newest = Math.max(...grant.refresh.map((r) => r.n)) + 1;
    const next: Grant = { ...grant, used, refresh: [...grant.refresh.filter((r) => r.n >= used.n || now < used.at + GRACE_MS), { hash: hashOf(refresh), n: newest }].slice(-8) };
    keep({ grants: k.grants.map((g) => (g.id === grant.id ? next : g)) });
    return handOver(res, next, refresh);
  }
  refused(res, 400, "unsupported_grant_type", "This door takes a yes from the person, or a renewal of one.");
}

// ── A question ──────────────────────────────────────────────────────────────

async function ask(req: IncomingMessage, res: ServerResponse, from: string, where: string): Promise<void> {
  forget();
  const shown = req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  const held = shown ? s.access.get(hashOf(shown)) : undefined;
  const k = kept();
  const grant = held && held.until > Date.now() ? k.grants.find((g) => g.id === held.grant) : undefined;
  if (!grant) {
    // Tells the app where to sign in. This is how every chat app finds the way in.
    const how = `Bearer resource_metadata="${from}/.well-known/oauth-protected-resource${where === "/mcp" ? "/mcp" : ""}"${shown ? ', error="invalid_token"' : ""}`;
    return json(res, 401, { error: shown ? "invalid_token" : "unauthorized", error_description: "Sign in first. The person allows it in Bubbles." }, { "www-authenticate": how });
  }

  const sent = await read(req, 2_000_000);
  let calls: { id?: unknown; method?: unknown; params?: { name?: unknown } }[] = [];
  try {
    const parsed: unknown = JSON.parse(sent);
    calls = (Array.isArray(parsed) ? parsed : [parsed]) as typeof calls;
  } catch {
    // Not readable. The bridge says so in the protocol's own words below.
  }
  const asking = calls.filter((c) => c?.method === "tools/call" && c.params?.name === "ask");
  if (asking.length && webAnswering() >= MOST_AT_ONCE) {
    const busy = asking.map((c) => ({ jsonrpc: "2.0", id: c.id ?? null, result: { content: [{ type: "text", text: "Bubbles is answering several questions from the web already. Ask again in a moment." }], isError: true } }));
    return json(res, 200, busy.length === 1 && calls.length === 1 ? busy[0] : busy);
  }
  if (asking.length) keep({ grants: k.grants.map((g) => (g.id === grant.id ? { ...g, asked: g.asked + asking.length, lastAt: new Date().toISOString() } : g)) });

  // When the app stops waiting, so does the answer.
  const gone = new AbortController();
  res.on("close", () => !res.writableEnded && gone.abort());
  const inside = new Request(`http://127.0.0.1:${s.port}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...(typeof req.headers["mcp-protocol-version"] === "string" ? { "mcp-protocol-version": req.headers["mcp-protocol-version"] } : {}) },
    body: sent,
    signal: gone.signal,
  });
  const answer = await answerBridge(inside, { app: grant.label, origin: `http://127.0.0.1:${process.env.PORT ?? 4141}`, own: true });
  const body = Buffer.from(await answer.arrayBuffer());
  if (res.destroyed) return;
  res.writeHead(answer.status, { "content-type": answer.headers.get("content-type") ?? "application/json", ...NO_STORE }).end(body);
}

// ── The door and the tunnel ─────────────────────────────────────────────────

/** A few more places a tunnel program lives, when it came with an app of its own. */
const ALSO: Record<Tunnel, string[]> = {
  tailscale: MAC ? ["/Applications/Tailscale.app/Contents/MacOS/Tailscale"] : WINDOWS ? [path.join(process.env.ProgramFiles ?? "C:\\Program Files", "Tailscale", "tailscale.exe")] : [],
  ngrok: [],
  cloudflared: WINDOWS ? [path.join(process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)", "cloudflared", "cloudflared.exe")] : [],
};

function foundTunnels(): Partial<Record<Tunnel, string>> {
  if (Date.now() - s.found.at > 10_000) s.found = { at: Date.now(), where: Object.fromEntries(TUNNEL_IDS.map((id) => [id, findNamed(TUNNELS[id].program, ALSO[id])])) };
  return s.found.where;
}

function open(): Promise<void> {
  if (s.server) return Promise.resolve();
  const server = http.createServer(handle);
  server.requestTimeout = 120_000;
  const first = kept().port;
  const listen = (port: number): Promise<void> =>
    new Promise((ok, no) => {
      server.once("error", no);
      // Only this computer can knock here. The web comes in through the tunnel, which runs on this computer.
      server.listen(port, "127.0.0.1", () => (server.off("error", no), ok()));
    });
  return (async () => {
    for (let port = first; ; port++) {
      try {
        await listen(port);
        s.server = server;
        s.port = port;
        return;
      } catch (e) {
        if (port >= first + 5) throw e;
      }
    }
  })();
}

/** Ends a tunnel program. On Windows one that was started through a script outlives the script, so everything it started is ended with it. */
function end(child: ChildProcess): void {
  if (WINDOWS && child.pid) {
    try {
      execFileSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore", timeout: 5000 });
      return;
    } catch {
      // Gone already, or it wouldn't be told. The plain way is tried below.
    }
  }
  child.kill();
}

/**
 * However the app goes, the program it started for the web address goes with it.
 * Closing properly ends it already (shut, below). This is for the ways that skip
 * that: a crash, or a server that is told to stop and leaves at once, as the one
 * a developer starts with "npm start" does.
 */
let goesWithTheApp = false;
function endWithTheApp(): void {
  if (goesWithTheApp) return;
  goesWithTheApp = true;
  process.once("exit", () => {
    if (s.child) end(s.child);
  });
}

function stopTunnel(): void {
  const child = s.child;
  s.child = undefined;
  s.opening = false;
  s.address = undefined;
  if (child) end(child);
}

function shut(): void {
  stopTunnel();
  s.server?.close();
  s.server?.closeAllConnections();
  s.server = undefined;
  s.port = undefined;
  s.waiting.clear();
  s.codes.clear();
}
export const closeWeb = shut;

/** The last thing a tunnel program said, for the person to act on: a line of its own, cut to size. */
const lastWords = (printed: string): string =>
  printed
    .split(/\r?\n/)
    .map((l) => l.replace(/\u001b\[[0-9;]*m/g, "").trim())
    .filter(Boolean)
    .slice(-3)
    .join(" ")
    .slice(0, 400);

function startTunnel(way: Tunnel): void {
  const name = TUNNELS[way].name;
  s.found.at = 0;
  const program = foundTunnels()[way];
  if (!program) {
    s.problem = `${name} isn't on this computer yet. Install it with the line below, then turn this on again.`;
    return;
  }
  s.opening = true;
  const child = startTool(program, tunnelArgs(way, s.port!), { env: plainEnv() as NodeJS.ProcessEnv, stdio: ["ignore", "pipe", "pipe"] });
  s.child = child;
  endWithTheApp();
  let printed = "";
  const said = (d: Buffer): void => {
    printed = (printed + d.toString()).slice(-20_000);
    if (s.child !== child || s.address) return;
    const address = tunnelAddress(way, printed);
    if (address) {
      s.address = address;
      s.opening = false;
    }
  };
  child.stdout?.on("data", said);
  child.stderr?.on("data", said);
  const ended = (why: string): void => {
    if (s.child !== child) return;
    s.child = undefined;
    s.opening = false;
    s.address = undefined;
    s.problem = why;
  };
  child.on("error", () => ended(`${name} couldn't be started.`));
  child.on("close", () => ended(`${name} stopped. ${lastWords(printed) ? `It said: ${lastWords(printed)}` : "It didn't say why."}`));
  setTimeout(() => {
    if (s.child !== child || s.address) return;
    end(child);
    ended(`${name} started, but didn't give an address. ${lastWords(printed) ? `It said: ${lastWords(printed)}` : ""}`.trim());
  }, seconds("BUBBLES_WEB_TUNNEL_SECONDS", 40)).unref();
}

async function begin(): Promise<void> {
  const k = kept();
  s.problem = undefined;
  try {
    await open();
  } catch {
    s.problem = "The web door couldn't open on this computer: something else is using its place. Close Bubbles, open it again, and turn this on.";
    return;
  }
  if (k.way !== "own") return startTunnel(k.way);
  s.address = k.address;
  if (!k.address) s.problem = "Type the web address your own program gives this computer.";
}

/** Run when the app starts: the door opens again if it was open. */
export async function startWeb(): Promise<void> {
  if (kept().on) await begin();
}

export async function turnWeb(patch: { on?: unknown; way?: unknown; address?: unknown }): Promise<void> {
  const next: Partial<Kept> = {};
  if (patch.way === "own" || TUNNEL_IDS.includes(patch.way as Tunnel)) next.way = patch.way as WebWay;
  if (patch.address !== undefined) {
    const typed = String(patch.address ?? "").trim();
    const address = ownAddress(typed);
    if (typed && !address) throw new PersonError("That doesn't look like a web address. It starts with https://");
    next.address = address;
  }
  if (typeof patch.on === "boolean") next.on = patch.on;
  keep(next);
  stopTunnel();
  if (kept().on) await begin();
  else shut();
}

/** The person took an app off the list. What it holds stops working at once. */
export function removeGrant(id: string): void {
  const k = kept();
  keep({ grants: k.grants.filter((g) => g.id !== id) });
  for (const [t, a] of s.access) if (a.grant === id) s.access.delete(t);
}

// ── For the Bridge panel ────────────────────────────────────────────────────

export function webState(): WebDoorState {
  forget();
  const k = kept();
  const found = foundTunnels();
  const system = SYSTEM === "darwin" || SYSTEM === "win32" ? SYSTEM : "linux";
  // With nothing picked that is on this computer, the panel points at one that is.
  const address = k.on ? s.address : undefined;
  const state: WebDoorState["state"] = !k.on ? "closed" : s.problem ? "problem" : address ? "open" : "opening";
  return {
    on: k.on,
    state,
    ...(k.on && s.problem ? { problem: s.problem } : {}),
    way: k.way,
    ways: TUNNEL_IDS.map((id) => ({ id, name: TUNNELS[id].name, found: Boolean(found[id]), stays: TUNNELS[id].stays, about: TUNNELS[id].about, install: TUNNELS[id].install[system] })),
    ...(address ? { address: `${address}/mcp` } : {}),
    ...(k.address ? { own: k.address } : {}),
    port: s.port ?? k.port,
    waiting: [...s.waiting.values()].filter((w) => w.status === "waiting").map((w) => ({ id: w.id, label: w.label, host: w.host, known: w.known, code: w.code })),
    allowed: k.grants.map((g) => ({ id: g.id, label: g.label, host: g.host, known: g.known, at: g.at, asked: g.asked, ...(g.lastAt ? { lastAt: g.lastAt } : {}) })),
  };
}
