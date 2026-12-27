import os from "node:os";

// Which system the app is running on. It has to be asked while the app runs:
// written as process.platform, the build would bake in the system it was built
// on, and a Windows download built on Linux would think it was on Linux.

export const SYSTEM: string = os.platform();
export const WINDOWS = SYSTEM === "win32";
export const MAC = SYSTEM === "darwin";
export const LINUX = SYSTEM === "linux";

/** The app's own setup, which is nobody else's business, and would confuse a project a model is working on. */
const OURS = /^(NODE_ENV|PORT|HOSTNAME|INIT_CWD|TURBOPACK|NEXT_|__NEXT|npm_|BUBBLES_|ELECTRON_|CHROME_DESKTOP$|ORIGINAL_XDG_CURRENT_DESKTOP$|CLAUDECODE$|CLAUDE_CODE_(ENTRYPOINT|SESSION|SSE|REMOTE))/;

/** This computer's settings, without the app's own. */
export function plainEnv(): Record<string, string> {
  return Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined && !OURS.test(e[0])));
}

/** What runs this app's own helpers: Node itself, or the desktop app standing in for it. */
export function nodeProgram(): { command: string; env: Record<string, string> } {
  const inApp = process.env.BUBBLES_NODE;
  return inApp ? { command: inApp, env: { ELECTRON_RUN_AS_NODE: "1" } } : { command: process.execPath, env: {} };
}
