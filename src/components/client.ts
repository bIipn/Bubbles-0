"use client";

import type { UpdateState } from "@/shared/types";

/** Talks to the app's own server. Errors come back as sentences worth showing. */
export async function call<T = { ok: true }>(method: string, path: string, data?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: { "x-bubbles": "1", ...(data === undefined ? {} : { "content-type": "application/json" }) },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
  } catch {
    throw new Error(lostTouch());
  }
  const result = await res.json().catch(() => ({ error: `The app answered with an error (${res.status}).` }));
  if (!res.ok) throw new Error(result.error ?? "Something went wrong.");
  return result as T;
}

/** Copies files into the project, so any model can open them. Returns where they went. */
export async function upload(projectId: string, files: File[]): Promise<string[]> {
  const form = new FormData();
  for (const f of files) form.append("files", f);
  const res = await fetch(`/api/files?project=${encodeURIComponent(projectId)}`, {
    method: "POST",
    headers: { "x-bubbles": "1" },
    body: form,
  });
  const result = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(result.error ?? "Those files couldn't be added.");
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
    } catch {
      return fallback;
    }
  },
  set(key: string, value: unknown): void {
    try {
      localStorage.setItem(`bubbles:${key}`, JSON.stringify(value));
    } catch {}
  },
};

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
