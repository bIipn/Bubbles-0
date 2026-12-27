import fs from "node:fs";
import path from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { GOOGLE } from "../shared/google.ts";
import { APP, PersonError, once, readJson, writeJson } from "./files.ts";
import { getSettings } from "./store.ts";

// One Google sign-in for the whole app. It belongs to Bubbles and not to
// any model, so switching from one model to another can't sign it out.

const FILE = path.join(APP, "sign-ins", "google.json");
const SCOPE = "https://www.googleapis.com/auth/";

interface SignIn {
  clientId?: string;
  clientSecret?: string;
  refresh?: string;
  access?: string;
  /** When the access token stops working, in milliseconds. */
  until?: number;
  scopes?: string[];
}
const get = () => readJson<SignIn>(FILE, {});
const set = (patch: SignIn) => writeJson(FILE, { ...get(), ...patch }, { secret: true });

/** Google's addresses. A test can point these at a stand-in. */
function places() {
  const own = getSettings().google;
  return {
    approve: own?.approve ?? "https://accounts.google.com/o/oauth2/v2/auth",
    token: own?.token ?? "https://oauth2.googleapis.com/token",
    revoke: own?.revoke ?? "https://oauth2.googleapis.com/revoke",
    server: (host: string) => (own?.servers ? `${own.servers}/${host}/mcp/v1` : `https://${host}.googleapis.com/mcp/v1`),
  };
}
export const googleUrl = (product: string): string => places().server(GOOGLE.find((p) => p.id === product)!.host);

export const googleHasKey = (): boolean => Boolean(get().clientId);
export const googleSignedIn = (): boolean => Boolean(get().refresh);

/** Which services the last sign-in covers. Google lets people untick some on its page. */
export function googleGranted(): string[] {
  const has = new Set((get().scopes ?? []).map((s) => s.replace(SCOPE, "")));
  return GOOGLE.filter((p) => p.look.every((s) => has.has(s))).map((p) => p.id);
}

/** Takes the file Google offers to download, or the two values typed in. */
export function saveGoogleKey(input: { json?: string; clientId?: string; clientSecret?: string }): void {
  let { clientId, clientSecret } = input;
  if (input.json) {
    try {
      const file = JSON.parse(input.json);
      const inner = file.installed ?? file.web ?? file;
      clientId = inner.client_id;
      clientSecret = inner.client_secret;
    } catch {
      throw new PersonError("That isn't the file from Google. It's called client_secret and ends in .json.");
    }
  }
  if (!clientId?.trim().endsWith(".apps.googleusercontent.com")) throw new PersonError("That Client ID doesn't look right. It ends in .apps.googleusercontent.com.");
  if (!clientSecret?.trim()) throw new PersonError("Add the client secret too. Google shows it next to the Client ID.");
  // A sign-in made with another key is no use to this one.
  if (get().clientId !== clientId.trim()) fs.rmSync(FILE, { force: true });
  set({ clientId: clientId.trim(), clientSecret: clientSecret.trim() });
}

interface Pending {
  state: string;
  verifier: string;
  redirect: string;
}
const pending = once("google-pending", () => ({ now: undefined as Pending | undefined }));

/** The page where the person says yes, with everything that is ticked asked for at once. */
export function googleSignInPage(products: string[], access: "look" | "change", origin: string): string {
  const { clientId } = get();
  if (!clientId) throw new PersonError("Add the key from Google first.");
  const picked = GOOGLE.filter((p) => products.includes(p.id));
  if (picked.length === 0) throw new PersonError("Tick at least one Google service.");
  const scopes = new Set(picked.flatMap((p) => [...p.look, ...(access === "change" ? p.change : [])]));
  const verifier = randomBytes(48).toString("base64url");
  pending.now = { state: randomBytes(24).toString("hex"), verifier, redirect: `${origin}/api/connections/callback` };
  const url = new URL(places().approve);
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: pending.now.redirect,
    response_type: "code",
    scope: [...scopes].map((s) => SCOPE + s).join(" "),
    state: pending.now.state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    // Together these make Google hand over a sign-in that lasts.
    access_type: "offline",
    prompt: "consent",
  }).toString();
  return url.toString();
}

/** Comes back from Google's page. False means that sign-in was for something else. */
export async function finishGoogleSignIn(state: string, code: string): Promise<boolean> {
  const now = pending.now;
  if (!now || now.state !== state) return false;
  pending.now = undefined;
  const t = await exchange({ grant_type: "authorization_code", code, code_verifier: now.verifier, redirect_uri: now.redirect });
  if (!t.refresh_token) throw new PersonError("Google didn't give a sign-in that lasts. Press Sign in again.");
  keep(t);
  return true;
}

interface Tokens {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
}
function keep(t: Tokens): void {
  set({
    access: t.access_token,
    until: Date.now() + (t.expires_in ?? 3600) * 1000,
    ...(t.refresh_token ? { refresh: t.refresh_token } : {}),
    ...(t.scope ? { scopes: t.scope.split(" ") } : {}),
  });
}

async function exchange(params: Record<string, string>): Promise<Tokens> {
  const { clientId = "", clientSecret = "" } = get();
  const res = await fetch(places().token, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, ...params }),
    signal: AbortSignal.timeout(20_000),
  });
  const said = (await res.json().catch(() => ({}))) as Tokens & { error?: string; error_description?: string };
  if (res.ok && said.access_token) return said;
  if (said.error === "invalid_grant") {
    set({ refresh: undefined, access: undefined, until: undefined });
    throw new SignedOut();
  }
  if (said.error === "invalid_client") throw new PersonError("Google didn't accept the Client ID and secret. Set up Google again in Connections.");
  throw new PersonError(`Google didn't complete the sign-in: ${said.error_description ?? said.error ?? res.status}`);
}

/** The person took the permission back, or it ran out. */
export class SignedOut extends PersonError {
  constructor() {
    super("Google needs you to sign in again. Open Connections and press Sign in.");
  }
}

const refreshing = once("google-refresh", () => ({ now: undefined as Promise<string> | undefined }));

/**
 * A working access token. Four models asking at the same moment share one
 * refresh. `stale` is a token Google just turned down, so it isn't given again.
 */
export function googleToken(stale?: string): Promise<string> {
  const s = get();
  if (!s.refresh) return Promise.reject(new SignedOut());
  if (s.access && s.access !== stale && (s.until ?? 0) > Date.now() + 60_000) return Promise.resolve(s.access);
  refreshing.now ??= exchange({ grant_type: "refresh_token", refresh_token: s.refresh })
    .then((t) => (keep(t), t.access_token))
    .finally(() => (refreshing.now = undefined));
  return refreshing.now;
}

/** Adds the sign-in to every request to Google's servers, and renews it when Google says it's stale. */
export async function googleFetch(url: string | URL, init?: RequestInit): Promise<Response> {
  const go = async (token: string) => {
    const headers = new Headers(init?.headers);
    headers.set("authorization", `Bearer ${token}`);
    return fetch(url, { ...init, headers });
  };
  const token = await googleToken();
  const first = await go(token);
  if (first.status !== 401) return first;
  await first.body?.cancel();
  return go(await googleToken(token));
}

/** Tells Google to forget this app, then forgets the sign-in here. */
export async function forgetGoogle(): Promise<void> {
  const { refresh } = get();
  if (refresh) {
    await fetch(places().revoke, { method: "POST", body: new URLSearchParams({ token: refresh }), signal: AbortSignal.timeout(8000) }).catch(() => {});
  }
  fs.rmSync(FILE, { force: true });
}
