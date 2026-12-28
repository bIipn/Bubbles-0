import { timingSafeEqual } from "node:crypto";
import { justPressed } from "./computer.ts";
import { setOrigin } from "./connections.ts";
import { PersonError } from "./files.ts";
import { deviceOf } from "./phone.ts";
import { keepProblem } from "./problems.ts";

// This app can change files and run commands, so only its own screen may talk to
// it. Without these checks, any website open in the same browser could.

const extraHosts = (process.env.BUBBLES_HOSTS ?? "")
  .split(",")
  .map((h) => h.trim().toLowerCase())
  .filter(Boolean);

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

export function knownHost(host: string | null): boolean {
  if (!host) return false;
  const h = host.toLowerCase();
  return LOCAL.test(h) || extraHosts.includes(h) || extraHosts.includes(h.replace(/:\d+$/, ""));
}

/** The desktop app makes a key each time it opens, and gives it only to its own window. */
function hasKey(req: Request, key: string): boolean {
  const given = Buffer.from((req.headers.get("cookie") ?? "").match(/(?:^|;\s*)bubbles_key=([0-9a-f]+)/)?.[1] ?? "");
  const wanted = Buffer.from(key);
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}

export function guard(req: Request): void {
  const host = req.headers.get("host");
  if (!knownHost(host)) throw new PersonError("This address isn't allowed.", 403);

  const key = process.env.BUBBLES_KEY;
  if (key && !hasKey(req, key)) throw new PersonError("Only the Bubbles window can do that.", 403);

  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") throw new PersonError("Only Bubbles's own page can do that.", 403);

  const origin = req.headers.get("origin");
  if (origin && URL.parse(origin)?.host !== host) throw new PersonError("Only Bubbles's own page can do that.", 403);

  // Another site can't add this without the browser asking us first, and we say no.
  const changes = req.method !== "GET" && req.method !== "HEAD";
  if (changes && req.headers.get("x-bubbles") !== "1") throw new PersonError("Only Bubbles's own page can do that.", 403);

  // A model that works the mouse could press this app's own buttons, and say yes to itself. It can't reach
  // the person's phone, and stopping is always all right, whoever does it.
  const { pathname, searchParams } = new URL(req.url);
  const isStop = pathname.endsWith("/stop") || searchParams.has("stop");
  if (changes && justPressed() && !isStop && !deviceOf(req)) throw new PersonError("A model was using the mouse just now, so that didn't count. Press it again.", 409);
}

export function originOf(req: Request): string {
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || "http";
  return `${proto}://${req.headers.get("host")}`;
}

/** Where the command-line tools reach the app. They are always on this computer. */
export function localOrigin(req: Request): string {
  const host = req.headers.get("host") ?? "";
  const port = LOCAL.test(host) ? (host.match(/:(\d+)$/)?.[1] ?? "80") : (process.env.PORT ?? "4141");
  return `http://127.0.0.1:${port}`;
}

type Context = { params: Promise<Record<string, string>> };

/** Wraps a route: checks who is asking, answers in JSON, and explains errors. */
export function route(fn: (req: Request, params: Record<string, string>) => unknown) {
  return async (req: Request, ctx: Context): Promise<Response> => {
    try {
      guard(req);
      setOrigin(originOf(req));
      const result = await fn(req, (await ctx?.params) ?? {});
      return result instanceof Response ? result : Response.json(result ?? { ok: true });
    } catch (e) {
      return failed(e, req);
    }
  };
}

export function failed(e: unknown, req?: Request): Response {
  if (e instanceof PersonError) return Response.json({ error: e.message }, { status: e.status });
  const where = req ? `${req.method} ${new URL(req.url).pathname}` : "request";
  console.error(`[${where}]`, e);
  // The person gets a sentence that doesn't leak paths or internals. The log keeps the real reason,
  // and so does the check-up's report, which is where that sentence sends them.
  keepProblem(where, e);
  return Response.json({ error: "The app ran into a problem. Try again, or open Check-up." }, { status: 500 });
}

export async function body<T extends object>(req: Request): Promise<Partial<T>> {
  try {
    const text = await req.text();
    const value: unknown = text ? JSON.parse(text) : {};
    return value && typeof value === "object" ? (value as Partial<T>) : {};
  } catch {
    throw new PersonError("That request wasn't readable.");
  }
}
