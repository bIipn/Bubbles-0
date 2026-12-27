import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { UnauthorizedError } from "@modelcontextprotocol/sdk/client/auth.js";
import type { OAuthClientProvider } from "@modelcontextprotocol/sdk/client/auth.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import { StdioClientTransport, getDefaultEnvironment } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { OAuthClientInformationMixed, OAuthTokens } from "@modelcontextprotocol/sdk/shared/auth.js";
import type { CallToolResult, Tool } from "@modelcontextprotocol/sdk/types.js";
import { ElicitRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { GOOGLE } from "../shared/google.ts";
import type { BrowserPlace, Connection, ConnectionStatus, ProviderId, Thread } from "../shared/types.ts";
import { VERSION } from "../shared/version.ts";
import { APP, PROJECTS, PersonError, ensureDir, once, readJson, slug, writeJson } from "./files.ts";
import { connectionTools } from "./describe.ts";
import { askForm } from "./events.ts";
import { SignedOut, finishGoogleSignIn, forgetGoogle, googleFetch, googleGranted, googleHasKey, googleSignInPage, googleSignedIn, googleUrl, saveGoogleKey } from "./google.ts";
import { hidePrivateBoxes } from "./privacy.ts";
import { getSettings } from "./store.ts";
import { SYSTEM, nodeProgram } from "./system.ts";

// Connections are services and tools the person adds once and every model can
// use: a browser, Notion, GitHub, a program on this computer. The app holds the
// sign-in. The models never see it.

interface Stored extends Connection {
  /** A token pasted by hand, for services without a sign-in page. */
  token?: string;
  env?: Record<string, string>;
}

const FILE = path.join(APP, "connections.json");
const SIGNINS = path.join(APP, "sign-ins");
const BROWSER_OUTPUT = path.join(APP, "browser-output");

const BROWSER: Stored = { id: "browser", name: "Browser", kind: "browser", enabled: true, place: "visible" };

function load(): Stored[] {
  const list = readJson<Stored[]>(FILE, []);
  return list.some((c) => c.id === "browser") ? list : [BROWSER, ...list];
}
const save = (list: Stored[]) => writeJson(FILE, list, { secret: true });

/** Google is one line in the panel, and a server of its own for each service that's ticked. */
const googleId = (product: string) => `google-${product}`;
function servers(): Stored[] {
  return load().flatMap((c): Stored[] =>
    c.kind !== "google"
      ? [c]
      : GOOGLE.filter((p) => c.products?.includes(p.id)).map((p) => ({ id: googleId(p.id), name: p.name, kind: "google", enabled: c.enabled, url: googleUrl(p.id) })),
  );
}

function find(id: string): Stored {
  const c = servers().find((x) => x.id === id) ?? load().find((x) => x.id === id);
  if (!c) throw new PersonError("That connection isn't here any more.", 404);
  return c;
}

// ── Signing in to a service ─────────────────────────────────────────────────

interface SignInFile {
  client?: OAuthClientInformationMixed;
  tokens?: OAuthTokens;
  verifier?: string;
}

/** Keeps one service's sign-in in a file only this user can read. */
class SignIn implements OAuthClientProvider {
  readonly file: string;
  readonly redirectUrl: string;
  readonly stateValue = randomBytes(24).toString("hex");
  /** Where the person has to go to approve it. */
  approveAt?: string;

  constructor(id: string, origin: string) {
    this.file = path.join(SIGNINS, `${id}.json`);
    this.redirectUrl = `${origin}/api/connections/callback`;
  }
  private get(): SignInFile {
    return readJson<SignInFile>(this.file, {});
  }
  private set(patch: SignInFile): void {
    writeJson(this.file, { ...this.get(), ...patch }, { secret: true });
  }
  get clientMetadata() {
    return {
      client_name: "Bubbles",
      redirect_uris: [this.redirectUrl],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    };
  }
  state() {
    return this.stateValue;
  }
  clientInformation() {
    const client = this.get().client;
    // Registered for another address, as when the app had to open on another port. Register again.
    const uris = (client as { redirect_uris?: string[] } | undefined)?.redirect_uris;
    return uris && !uris.includes(this.redirectUrl) ? undefined : client;
  }
  saveClientInformation(client: OAuthClientInformationMixed) {
    this.set({ client });
  }
  tokens() {
    return this.get().tokens;
  }
  saveTokens(tokens: OAuthTokens) {
    this.set({ tokens });
  }
  redirectToAuthorization(url: URL) {
    this.approveAt = url.toString();
  }
  saveCodeVerifier(verifier: string) {
    this.set({ verifier });
  }
  codeVerifier() {
    return this.get().verifier ?? "";
  }
  invalidateCredentials(scope: "all" | "client" | "tokens" | "verifier" | "discovery") {
    if (scope === "all") return fs.rmSync(this.file, { force: true });
    if (scope === "client") this.set({ client: undefined });
    if (scope === "tokens") this.set({ tokens: undefined });
    if (scope === "verifier") this.set({ verifier: undefined });
  }
}

// ── Live connections ────────────────────────────────────────────────────────

interface Live {
  state: ConnectionStatus["state"];
  client?: Client;
  tools: Tool[];
  error?: string;
  signIn?: SignIn;
  waitingOn?: StreamableHTTPClientTransport;
  connecting?: Promise<void>;
  /** Calls to the browser take turns, so two models can't fight over a page. */
  queue: Promise<unknown>;
  busy: number;
  used: boolean;
  /** The calls in progress, so a question from the service lands in the right chat. */
  calls: Set<OnBehalfOf>;
}

/** Whose answer a tool is being used for. */
export interface OnBehalfOf {
  thread: Thread;
  provider: ProviderId;
  /** The answer it's for. */
  answer?: string;
  signal?: AbortSignal;
}
const callFor = new AsyncLocalStorage<OnBehalfOf>();
const live = once("connections", () => new Map<string, Live>());
/** The address this app is open at, needed to come back from a sign-in page. */
const here = once("origin", () => ({ origin: `http://127.0.0.1:${process.env.PORT ?? 4141}` }));

export function setOrigin(origin: string): void {
  here.origin = origin;
}

function stateOf(id: string): Live {
  let s = live.get(id);
  if (!s) live.set(id, (s = { state: "idle", tools: [], queue: Promise.resolve(), busy: 0, used: false, calls: new Set() }));
  return s;
}

const words = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Chrome if it's installed. If not, Edge, which every Windows computer has, or Chromium on Linux. */
export function whichBrowser(exists: (p: string) => boolean = fs.existsSync, platform: string = SYSTEM, env: Record<string, string | undefined> = process.env): string[] {
  const dirs = (...names: string[]) => names.map((n) => env[n]).filter((d): d is string => Boolean(d));
  const at = (folders: string[], rest: string) => folders.map((f) => path.join(/*turbopackIgnore: true*/ f, rest));
  const home = os.homedir();
  const chrome = {
    darwin: at(["/Applications", path.join(home, "Applications")], "Google Chrome.app"),
    win32: at(dirs("PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA"), "Google/Chrome/Application/chrome.exe"),
  }[platform] ?? ["/opt/google/chrome/chrome", "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable"];
  if (chrome.some(exists)) return ["--browser", "chrome"];
  const edge = {
    darwin: at(["/Applications", path.join(home, "Applications")], "Microsoft Edge.app"),
    win32: at(dirs("PROGRAMFILES(X86)", "PROGRAMFILES"), "Microsoft/Edge/Application/msedge.exe"),
  }[platform] ?? ["/opt/microsoft/msedge/msedge", "/usr/bin/microsoft-edge", "/usr/bin/microsoft-edge-stable"];
  if (edge.some(exists)) return ["--browser", "msedge"];
  const chromium = platform === "linux" ? ["/usr/bin/chromium", "/usr/bin/chromium-browser", "/snap/bin/chromium"].find(exists) : undefined;
  return chromium ? ["--browser", "chrome", "--executable-path", chromium] : ["--browser", "chrome"];
}

function browserArgs(place: BrowserPlace): string[] {
  const cli = path.join(process.cwd(), "node_modules", "@playwright", "mcp", "cli.js");
  return [
    cli,
    ...whichBrowser(),
    // Its own profile: sites stay signed in between chats, apart from your everyday Chrome.
    "--user-data-dir", ensureDir(path.join(APP, "browser-profile")),
    "--output-dir", ensureDir(BROWSER_OUTPUT),
    "--output-max-size", "50000000",
    "--viewport-size", "1280x800",
    "--caps", "vision",
    "--ignore-roots",
    ...(place === "hidden" ? ["--headless"] : []),
    ...(getSettings().browserArgs ?? []),
  ];
}

function newClient(c: Stored, s: Live): Client {
  const client = new Client({ name: "Bubbles", version: VERSION }, { capabilities: { elicitation: { form: {} } } });
  client.setRequestHandler(ElicitRequestSchema, async ({ params }) => {
    const who = callFor.getStore() ?? [...s.calls].at(-1);
    if (!who || !("requestedSchema" in params)) return { action: "decline" };
    return askForm({ ...who, from: c.name, title: params.message, schema: params.requestedSchema });
  });
  return client;
}

async function openClient(c: Stored, s: Live): Promise<Client> {
  const client = newClient(c, s);

  if (c.kind === "google") {
    // Google's servers list their tools to anyone, so being signed in has to be checked here.
    if (!googleSignedIn()) throw new SignedOut();
    await client.connect(new StreamableHTTPClientTransport(new URL(c.url!), { fetch: googleFetch }));
    return client;
  }

  if (c.kind === "local" || (c.kind === "browser" && c.place !== "cloud")) {
    const isBrowser = c.kind === "browser";
    const transport = new StdioClientTransport({
      command: isBrowser ? nodeProgram().command : c.command!,
      args: isBrowser ? browserArgs(c.place ?? "visible") : (c.args ?? []),
      env: { ...getDefaultEnvironment(), ...(isBrowser ? { ...displayEnv(), ...nodeProgram().env } : {}), ...(c.env ?? {}) },
      cwd: ensureDir(PROJECTS),
      stderr: "ignore",
    });
    await client.connect(transport);
    return client;
  }

  if (!c.url) throw new PersonError(c.kind === "browser" ? "Add the cloud browser's address." : "This connection has no address.");
  const url = new URL(c.url);
  const headers = c.token ? { Authorization: `Bearer ${c.token}` } : undefined;
  const signIn = c.token ? undefined : new SignIn(c.id, here.origin);
  s.signIn = signIn;
  const transport = new StreamableHTTPClientTransport(url, { authProvider: signIn, requestInit: { headers } });
  try {
    await client.connect(transport);
    return client;
  } catch (e) {
    if (e instanceof UnauthorizedError) {
      s.waitingOn = transport;
      throw e;
    }
    // Some services still use the older way of streaming.
    if (/\b(400|404|405)\b/.test(words(e)) || /Method Not Allowed|Not Found/i.test(words(e))) {
      const old = newClient(c, s);
      await old.connect(new SSEClientTransport(url, { authProvider: signIn, requestInit: { headers } }));
      return old;
    }
    throw e;
  }
}

/** The visible browser needs to know which screen to open on (Linux only). */
function displayEnv(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of ["DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY", "XDG_RUNTIME_DIR", "DBUS_SESSION_BUS_ADDRESS"]) {
    const v = process.env[k];
    if (v) out[k] = v;
  }
  return out;
}

export async function connect(id: string): Promise<void> {
  const c = find(id);
  const s = stateOf(id);
  if (!c.enabled || s.state === "ready") return;
  if (s.connecting) return s.connecting;

  s.state = "connecting";
  s.error = undefined;
  s.connecting = (async () => {
    try {
      const client = await openClient(c, s);
      const tools: Tool[] = [];
      let cursor: string | undefined;
      do {
        const page = await client.listTools({ cursor });
        tools.push(...page.tools);
        cursor = page.nextCursor;
      } while (cursor);
      client.onclose = () => {
        if (s.client !== client) return;
        s.client = undefined;
        s.state = "idle";
      };
      Object.assign(s, { client, tools, state: "ready", waitingOn: undefined });
      for (const t of tools) connectionTools.set(publicName(c.id, t.name), `${c.name}: ${toolTitle(t)}`);
    } catch (e) {
      if (e instanceof SignedOut || (e instanceof UnauthorizedError && s.signIn?.approveAt)) {
        s.state = "needs_signin";
      } else {
        s.state = "error";
        s.error = /dynamic client registration/i.test(words(e))
          ? "This service doesn't offer a sign-in page here. Add a token from its website instead."
          : words(e);
      }
    } finally {
      s.connecting = undefined;
    }
  })();
  return s.connecting;
}

export async function disconnect(id: string): Promise<void> {
  const s = live.get(id);
  if (!s) return;
  live.delete(id);
  const client = s.client;
  s.client = undefined;
  await client?.close().catch(() => {});
}

export async function closeConnections(): Promise<void> {
  await Promise.all([...live.keys()].map(disconnect));
}

/** Comes back from a service's sign-in page. */
export async function finishSignIn(state: string, code: string): Promise<string> {
  if (await finishGoogleSignIn(state, code)) {
    await reconnectGoogle();
    return "Google";
  }
  for (const [id, s] of live) {
    if (!s.signIn || !s.waitingOn || s.signIn.stateValue !== state) continue;
    await s.waitingOn.finishAuth(code);
    s.waitingOn = undefined;
    s.state = "idle";
    await connect(id);
    return find(id).name;
  }
  throw new PersonError("That sign-in link has expired. Press Sign in again.");
}

export function signInPage(id: string): string | undefined {
  const s = live.get(id);
  return s?.state === "needs_signin" ? s.signIn?.approveAt : undefined;
}

// ── What the panel shows and changes ────────────────────────────────────────

export function listConnections(): ConnectionStatus[] {
  return load().map(({ token, env: _env, ...c }) => {
    if (c.kind === "google") return googleStatus(c);
    const s = live.get(c.id);
    return {
      ...c,
      state: c.enabled ? (s?.state ?? "idle") : "off",
      tools: s?.tools.length ?? 0,
      error: s?.error,
      hasSecret: Boolean(token),
    };
  });
}

function googleStatus(c: Connection): ConnectionStatus {
  const each = (c.products ?? []).map((p) => live.get(googleId(p)));
  const failed = each.find((s) => s?.state === "error");
  const state: ConnectionStatus["state"] = !c.enabled
    ? "off"
    : !googleSignedIn()
      ? "needs_signin"
      : each.some((s) => s?.state === "connecting")
        ? "connecting"
        : failed
          ? "error"
          : each.length && each.every((s) => s?.state === "ready")
            ? "ready"
            : "idle";
  return {
    ...c,
    state,
    tools: each.reduce((n, s) => n + (s?.tools.length ?? 0), 0),
    error: failed?.error,
    hasSecret: googleHasKey(),
    granted: googleSignedIn() ? googleGranted() : [],
  };
}

/** Saves what's ticked, and gives back Google's page to say yes on. */
export async function setUpGoogle(input: {
  json?: string;
  clientId?: string;
  clientSecret?: string;
  products: string[];
  access: "look" | "change";
}): Promise<string> {
  if (input.json || input.clientId || !googleHasKey()) saveGoogleKey(input);
  const products = GOOGLE.map((p) => p.id).filter((id) => input.products.includes(id));
  const list = load().filter((c) => c.id !== "google");
  save([...list, { id: "google", name: "Google", kind: "google", enabled: true, products, access: input.access }]);
  await reconnectGoogle();
  return googleSignInPage(products, input.access, here.origin);
}

async function reconnectGoogle(): Promise<void> {
  await Promise.all(GOOGLE.map((p) => disconnect(googleId(p.id))));
  if (googleSignedIn()) await Promise.all(servers().filter((c) => c.kind === "google" && c.enabled).map((c) => connect(c.id)));
}

export function addConnection(input: { name: string; url?: string; command?: string; token?: string }): string {
  const name = input.name.trim().slice(0, 40);
  if (!name) throw new PersonError("Give the connection a name.");
  const list = load();
  let id = slug(name, 24);
  for (let n = 2; list.some((c) => c.id === id); n++) id = `${slug(name, 24)}-${n}`;

  if (input.url?.trim()) {
    const url = checkUrl(input.url);
    list.push({ id, name, kind: "remote", enabled: true, url, token: input.token?.trim() || undefined });
  } else if (input.command?.trim()) {
    const [command, ...args] = splitCommand(input.command);
    list.push({ id, name, kind: "local", enabled: true, command, args });
  } else {
    throw new PersonError("Add an address or a command.");
  }
  save(list);
  return id;
}

export async function updateConnection(
  id: string,
  patch: { enabled?: boolean; place?: BrowserPlace; url?: string; token?: string | null },
): Promise<void> {
  const list = load();
  const c = list.find((x) => x.id === id);
  if (!c) throw new PersonError("That connection isn't here any more.", 404);
  if (patch.enabled !== undefined) c.enabled = patch.enabled;
  if (patch.place && c.kind === "browser") c.place = patch.place;
  if (patch.url !== undefined) c.url = patch.url.trim() ? checkUrl(patch.url) : undefined;
  if (patch.token === null) delete c.token;
  else if (patch.token?.trim()) c.token = patch.token.trim();
  save(list);
  if (c.kind === "google") await reconnectGoogle();
  else await disconnect(id);
}

export async function removeConnection(id: string): Promise<void> {
  if (id === "browser") throw new PersonError("The browser can be turned off, but not removed.");
  await disconnect(id);
  if (id === "google") {
    await forgetGoogle();
    await reconnectGoogle();
  }
  save(load().filter((c) => c.id !== id));
  fs.rmSync(path.join(SIGNINS, `${id}.json`), { force: true });
}

function checkUrl(text: string): string {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    throw new PersonError("That isn't a full web address. It should start with https://");
  }
  const local = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|\[::1\])/.test(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && (local || url.hostname.endsWith(".ts.net")))) {
    throw new PersonError("Use an https:// address. Plain http:// only works for your own network.");
  }
  return url.toString();
}

/** Splits `npx -y "some thing"` the way a terminal would, without running a shell. */
export function splitCommand(text: string): string[] {
  const words = text.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? [];
  return words.map((w) => w.replace(/"([^"]*)"|'([^']*)'/g, (_, a?: string, b?: string) => a ?? b ?? ""));
}

// ── Using them ──────────────────────────────────────────────────────────────

export interface ConnectedTool {
  /** The name the models see. */
  name: string;
  connection: Pick<Connection, "id" | "name" | "kind">;
  tool: Tool;
}

/** Code that runs outside the page, blind clicks, and one that shows a request's cookies and passwords. */
const NOT_FOR_MODELS = /^browser_(run_code|mouse_|install|network_request$)/;

function publicName(connectionId: string, tool: string): string {
  const prefix = connectionId.replace(/-/g, "_");
  const full = tool.startsWith(`${prefix}_`) ? tool : `${prefix}_${tool}`;
  return full.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 60);
}

export function toolTitle(t: Tool): string {
  return t.title ?? t.annotations?.title ?? t.name.replace(/[_-]+/g, " ");
}

/** Every tool from every connection that is on. One that is down is skipped. */
export async function connectedTools(): Promise<ConnectedTool[]> {
  // Google's servers stay out of it until there's a sign-in to use them with.
  const on = servers().filter((c) => c.enabled && (c.kind !== "google" || googleSignedIn()));
  const soon = (id: string) =>
    Promise.race([connect(id), new Promise<void>((r) => setTimeout(r, 12_000).unref?.())]);
  await Promise.all(on.map((c) => soon(c.id)));
  return on.flatMap((c) =>
    (live.get(c.id)?.state === "ready" ? live.get(c.id)!.tools : [])
      .filter((t) => !(c.kind === "browser" && NOT_FOR_MODELS.test(t.name)))
      .map((tool) => ({
        name: publicName(c.id, tool.name),
        connection: { id: c.id, name: c.name, kind: c.kind },
        tool,
      })),
  );
}

export async function callTool(
  id: string,
  name: string,
  args: Record<string, unknown>,
  o: { signal?: AbortSignal; forModel?: OnBehalfOf } = {},
): Promise<CallToolResult> {
  const c = find(id);
  if (!c.enabled) throw new PersonError(`${c.name} is turned off.`);
  if (c.kind === "google" && !googleSignedIn()) throw new SignedOut();
  await connect(id);
  const s = stateOf(id);
  if (s.state === "needs_signin") throw c.kind === "google" ? new SignedOut() : new PersonError(`${c.name} needs you to sign in. Open Connections and press Sign in.`);
  if (!s.client) throw new PersonError(`${c.name} isn't connected: ${s.error ?? "no answer"}`);

  s.used = true;
  const run = async () => {
    s.busy++;
    try {
      const use = async (tool: string, given: Record<string, unknown>) =>
        (await s.client!.callTool({ name: tool, arguments: given }, undefined, {
          signal: o.signal,
          timeout: 10 * 60_000,
          resetTimeoutOnProgress: true,
        })) as CallToolResult;
      const result = await use(name, args);
      if (c.kind !== "browser") return result;
      // Still this call's turn, so the page is the one that was just read.
      if (o.forModel) {
        await withPage(result, c.place === "cloud", () => use("browser_snapshot", {}));
        const canAsk = s.tools.some((t) => t.name === "browser_run_code_unsafe");
        await hidePrivateBoxes(name, result, canAsk ? (code) => use("browser_run_code_unsafe", { code }) : undefined);
      }
      return result;
    } catch (e) {
      // However the error was wrapped on its way here, a lost sign-in is what it was.
      if (c.kind === "google" && !googleSignedIn()) {
        await disconnect(id);
        throw new SignedOut();
      }
      if (e instanceof UnauthorizedError) {
        await disconnect(id);
        throw new PersonError(`${c.name} signed you out. Open Connections and press Sign in.`);
      }
      throw e;
    } finally {
      s.busy--;
    }
  };
  if (c.kind !== "browser") {
    if (!o.forModel) return run();
    s.calls.add(o.forModel);
    return callFor.run(o.forModel, run).finally(() => s.calls.delete(o.forModel!));
  }
  const turn = s.queue.then(run, run);
  s.queue = turn.catch(() => {});
  return turn;
}

const SAVED_PAGE = /- \[Snapshot\]\(([^)]+\.yml)\)/;

/**
 * After most actions the browser saves the page to a file and gives back a link
 * to it. Models need the page itself. The file isn't kept.
 */
function savedPage(link: string): string | undefined {
  const full = path.join(BROWSER_OUTPUT, path.basename(link));
  try {
    const page = fs.readFileSync(full, "utf8");
    fs.rmSync(full, { force: true });
    return page;
  } catch {
    return undefined;
  }
}

async function withPage(result: CallToolResult, inCloud: boolean, read: () => Promise<CallToolResult>): Promise<void> {
  for (const part of result.content ?? []) {
    const link = part.type === "text" ? part.text.match(SAVED_PAGE) : undefined;
    if (part.type !== "text" || !link) continue;
    // In the cloud the file is on the other computer, so ask for the page again.
    const page = inCloud ? (await read()).content?.map((c) => (c.type === "text" ? c.text : "")).join("\n").match(/```yaml\n([\s\S]*?)\n```/)?.[1] : savedPage(link[1]!);
    if (page === undefined) continue;
    const cut = page.length > 20_000 ? `${page.slice(0, 20_000)}\n(page is longer, use browser_find)` : page;
    part.text = part.text.replace(SAVED_PAGE, () => `\`\`\`yaml\n${cut}\n\`\`\``);
  }
}

/** True while a model is using the browser, so the live picture waits its turn. */
export function browserBusy(): boolean {
  return (live.get("browser")?.busy ?? 0) > 0;
}
/** True once a model or the person has done something in the browser. */
export function browserUsed(): boolean {
  const s = live.get("browser");
  return Boolean(s?.used && s.state === "ready");
}
