"use client";

import type { UpdateState } from "../shared/types.ts";
import { AppError, NetworkError, friendlyStatus, logProblem, messageOf } from "../shared/errors.ts";

export { AppError, NetworkError, messageOf };

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function readBody(res: Response): Promise<{ error?: string; paths?: string[] } & Record<string, unknown>> {
  const text = await res.text();
  if (!text) return {};
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === "object" ? (value as { error?: string } & Record<string, unknown>) : {};
  } catch (e) {
    logProblem("read reply", e, { status: res.status });
    return { error: friendlyStatus(res.status) };
  }
}

function fail(res: Response, body: { error?: string }, fallback: string): AppError {
  const message = (typeof body.error === "string" && body.error.trim()) || friendlyStatus(res.status) || fallback;
  return new AppError(message, { status: res.status, retryable: res.status === 429 || res.status >= 500 });
}

async function request(method: string, path: string, init: RequestInit, tries: number): Promise<Response> {
  let last: unknown;
  for (let n = 0; n < tries; n++) {
    try {
      return await fetch(path, init);
    } catch (e) {
      last = e;
      logProblem("reach the app", e, { method, path, try: n + 1 });
      if (n + 1 < tries) await wait(250 * 2 ** n);
    }
  }
  throw new NetworkError(lostTouch(), last);
}

/** Talks to the app's own server. Errors come back as sentences worth showing. */
export async function call<T = { ok: true }>(method: string, path: string, data?: unknown): Promise<T> {
  // A look can be asked again. A change is sent once, so it isn't done twice.
  const tries = method === "GET" || method === "HEAD" ? 3 : 1;
  const res = await request(
    method,
    path,
    {
      method,
      headers: { "x-bubbles": "1", ...(data === undefined ? {} : { "content-type": "application/json" }) },
      body: data === undefined ? undefined : JSON.stringify(data),
    },
    tries,
  );
  const result = await readBody(res);
  if (!res.ok) {
    const error = fail(res, result, "Something went wrong.");
    logProblem("app request", error, { method, path, status: res.status });
    throw error;
  }
  return result as T;
}

/** Copies files into the project, so any model can open them. Returns where they went. */
export async function upload(projectId: string, files: File[]): Promise<string[]> {
  const form = new FormData();
  for (const f of files) form.append("files", f);
  const path = `/api/files?project=${encodeURIComponent(projectId)}`;
  const res = await request("POST", path, { method: "POST", headers: { "x-bubbles": "1" }, body: form }, 1);
  const result = await readBody(res);
  if (!res.ok) {
    const error = fail(res, result, "Those files couldn't be added.");
    logProblem("add files", error, { path, status: res.status, count: files.length });
    throw error;
  }
  if (!Array.isArray(result.paths)) throw new AppError("Those files couldn't be added.");
  return result.paths;
}

/** What to do when the app's own server has gone quiet. */
export const lostTouch = (): string => {
  if (desktop()) return "Lost touch with the app. If this stays, quit Bubbles and open it again.";
  // On a phone, the app is on the computer.
  if (!/^(localhost|127\.|\[::1\])/.test(location.hostname)) return "Lost touch with your computer. It has to be on and awake, with Bubbles open.";
  return "Lost touch with the app. If this stays, start it again in Terminal with npm start.";
};

/** What the desktop app adds to the window. In a browser there is none of it. */
interface Desktop {
  platform: string;
  openPage: (url: string) => void;
  runInTerminal: (id: string) => Promise<string | undefined>;
  pickFolder: () => Promise<string | undefined>;
  /** Brings the app's own window back, from the bar. */
  openWindow?: () => void;
  /** Not there in an app installed before updates were. */
  updates?: {
    /** Also tells the app that this page came up. */
    state: () => Promise<UpdateState>;
    check: () => Promise<UpdateState>;
    get: () => Promise<UpdateState>;
    use: () => Promise<void>;
    auto: (on: boolean) => Promise<UpdateState>;
    retry: () => Promise<UpdateState>;
    dismiss: () => Promise<UpdateState>;
    onChange: (fn: (state: UpdateState) => void) => () => void;
  };
}
export const desktop = (): Desktop | undefined => (globalThis as { bubbles?: Desktop }).bubbles;

/**
 * Opens a page whose address isn't known yet. A browser only allows a new tab
 * during the click itself, so the tab is opened first and pointed there after.
 */
export function pageSoon(): { go: (url: string | undefined) => void } {
  const app = desktop();
  const tab = app ? null : window.open("about:blank", "_blank");
  return {
    go(url) {
      if (!url) return void tab?.close();
      if (app) return app.openPage(url);
      if (!tab) return;
      tab.opener = null;
      tab.location.href = url;
    },
  };
}

/** Remembers small choices in this browser. Losing them is never a problem. */
export const remembered = {
  get<T>(key: string, fallback: T): T {
    try {
      const text = localStorage.getItem(`bubbles:${key}`);
      return text === null ? fallback : (JSON.parse(text) as T);
    } catch (e) {
      logProblem("read a remembered choice", e, { key });
      return fallback;
    }
  },
  set(key: string, value: unknown): void {
    try {
      localStorage.setItem(`bubbles:${key}`, JSON.stringify(value));
    } catch (e) {
      logProblem("remember a choice", e, { key });
    }
  },
};

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    logProblem("copy", e);
    return false;
  }
}
