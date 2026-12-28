import { appName } from "./bridge.ts";

// The bridge's web door: a web address through which ChatGPT, Claude, Gemini,
// Grok and other chat apps on the web and on a phone reach the bridge. These are
// the rules for it that need no server: which small programs can give this
// computer a web address, what an address looks like, and what an app that
// signs in is called.

/**
 * The free programs that give a computer a web address. The person installs one
 * and runs it under their own name; Bubbles only starts it and reads the address
 * it says. "stays" is whether the address is the same next time.
 */
export const TUNNELS = {
  tailscale: {
    name: "Tailscale",
    program: "tailscale",
    stays: true,
    about: "Free for your own devices. The address stays the same. Needs a Tailscale account, with Funnel allowed once on its website.",
    install: { darwin: "brew install tailscale", win32: "winget install --id Tailscale.Tailscale", linux: "curl -fsSL https://tailscale.com/install.sh | sh" },
    says: /https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.ts\.net/i,
  },
  ngrok: {
    name: "ngrok",
    program: "ngrok",
    stays: true,
    about: "Free with an ngrok account, which comes with one address that stays the same.",
    install: { darwin: "brew install ngrok", win32: "winget install ngrok -s msstore", linux: "snap install ngrok" },
    says: /\burl=(https:\/\/[a-z0-9.-]+)/i,
  },
  cloudflared: {
    name: "Cloudflare",
    program: "cloudflared",
    stays: false,
    about: "Free, with no account. The address is new each time it opens, so it is good for trying this out.",
    install: { darwin: "brew install cloudflared", win32: "winget install --id Cloudflare.cloudflared", linux: "See pkg.cloudflare.com for your system's line" },
    says: /https:\/\/[a-z0-9-]+\.trycloudflare\.com/i,
  },
} as const;
export type Tunnel = keyof typeof TUNNELS;
export const TUNNEL_IDS = Object.keys(TUNNELS) as Tunnel[];
/** "own": the person runs something of their own that gives the address, and types it in. */
export type WebWay = Tunnel | "own";

/** What a tunnel program is started with, to send the web to one port of this computer. */
export function tunnelArgs(way: Tunnel, port: number): string[] {
  if (way === "tailscale") return ["funnel", String(port)];
  if (way === "ngrok") return ["http", String(port), "--log", "stdout", "--log-format", "logfmt"];
  return ["tunnel", "--no-autoupdate", "--url", `http://127.0.0.1:${port}`];
}

/** The web address in what a tunnel program printed, if it has said one yet. */
export function tunnelAddress(way: Tunnel, printed: string): string | undefined {
  const found = printed.match(TUNNELS[way].says);
  const address = found?.[1] ?? found?.[0];
  return address ? ownAddress(address) : undefined;
}

/**
 * An address the person typed, down to the part before any path: https://name.example.
 * Only encrypted addresses count, except this computer itself, which is how the door is tried out.
 */
export function ownAddress(given: unknown): string | undefined {
  const url = URL.parse(String(given ?? "").trim());
  if (!url || url.username || url.password) return undefined;
  if (url.protocol === "https:" || (url.protocol === "http:" && isLoopback(url.hostname))) return `${url.protocol}//${url.host}`;
  return undefined;
}

export const isLoopback = (hostname: string): boolean => /^(localhost|127\.0\.0\.1|\[::1\]|::1)$/i.test(hostname);

/**
 * Where an app may be sent back to after the person said yes. An encrypted
 * address, or a port of the computer the person is signing in on, which is
 * how command-line tools take it.
 */
export function goodRedirect(uri: unknown): uri is string {
  if (typeof uri !== "string" || uri.length > 2000) return false;
  const url = URL.parse(uri);
  if (!url || url.hash || url.username || url.password) return false;
  return url.protocol === "https:" || (url.protocol === "http:" && isLoopback(url.hostname));
}

/** The chat apps by the site they send the person back to. That can't be made up: the yes is only ever sent there. */
const SITES: [RegExp, string][] = [
  [/(^|\.)(chatgpt\.com|openai\.com)$/, "ChatGPT"],
  [/(^|\.)(claude\.ai|claude\.com|anthropic\.com)$/, "Claude"],
  [/(^|\.)google\.com$/, "Gemini"],
  [/(^|\.)(grok\.com|x\.ai)$/, "Grok"],
  [/(^|\.)mistral\.ai$/, "Le Chat"],
  [/(^|\.)perplexity\.ai$/, "Perplexity"],
  [/(^|\.)(microsoft\.com|live\.com)$/, "Copilot"],
];

export interface Asker {
  /** What the screen calls it, and what its chats are marked with. */
  label: string;
  /** The site the person is sent back to, as the app wrote it. */
  host: string;
  /** One of the well-known chat apps, told by its site. */
  known: boolean;
}

/**
 * What an app that wants in is called. A well-known site gives the name. A
 * program on the person's own computer is called what it says it is. Anything
 * else is called by its site, because a name is only what the app says.
 */
export function askerOf(redirect: string, declared?: string | null): Asker {
  const url = URL.parse(redirect);
  const host = (url?.hostname ?? "").toLowerCase();
  const site = SITES.find(([like]) => like.test(host))?.[1];
  if (site) return { label: site, host, known: true };
  if (isLoopback(host)) return { label: appName(declared), host: "a program on the computer you are signing in on", known: false };
  return { label: host.slice(0, 40) || "another app", host, known: false };
}
