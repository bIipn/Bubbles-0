import fs from "node:fs";
import path from "node:path";
import type { AccountInfo, ProviderId } from "../shared/types.ts";
import { ACCOUNTS, PersonError, ensureDir, newId, slug } from "./files.ts";
import { getSettings, saveSettings } from "./store.ts";
import type { KeptAccount } from "./store.ts";

// More than one account with the same company, such as a work one and a personal
// one, each signed in its own way: Google, X, Apple, email.
//
// Each company's tool keeps its sign-in in a folder, and can be pointed at another
// one. So every extra account gets a folder of its own, and switching only changes
// which folder the tool is started with. Nobody is signed out by it. The tools do
// the signing in, as always, and this app never reads what they keep there.

/** The account a tool already has on this computer, in its usual folder. */
export const MAIN = "main";

/** What tells each tool where its folder is. Gemini has no tool, only a key. */
export const HOME_VARIABLE: Partial<Record<ProviderId, string>> = {
  claude: "CLAUDE_CONFIG_DIR",
  chatgpt: "CODEX_HOME",
  grok: "GROK_HOME",
  copilot: "COPILOT_HOME",
};

const kept = (provider: ProviderId) => getSettings().accounts?.[provider];

function keep(provider: ProviderId, using: string, list: KeptAccount[]): void {
  saveSettings({ accounts: { ...getSettings().accounts, [provider]: { using, list } } });
}

/** Every account with one company. The one its tool came with is always first. */
export function accountsOf(provider: ProviderId): KeptAccount[] {
  const list = kept(provider)?.list ?? [];
  const main = list.find((a) => a.id === MAIN) ?? { id: MAIN, name: "First account" };
  return [main, ...list.filter((a) => a.id !== MAIN)];
}

/** The account that answers now. */
export function inUse(provider: ProviderId): string {
  const using = kept(provider)?.using ?? MAIN;
  return accountsOf(provider).some((a) => a.id === using) ? using : MAIN;
}

export function accountInfo(provider: ProviderId): AccountInfo[] {
  const using = inUse(provider);
  return accountsOf(provider).map(({ id, name, email, plan }) => ({ id, name, email, plan, inUse: id === using }));
}

function find(provider: ProviderId, id: string): KeptAccount {
  const account = accountsOf(provider).find((a) => a.id === id);
  if (!account) throw new PersonError("That account isn't here any more.", 404);
  return account;
}

/** The folder of an extra account. The first one stays wherever its tool put it. */
export function homeFor(provider: ProviderId, id: string): string | undefined {
  return id === MAIN || !HOME_VARIABLE[provider] ? undefined : path.join(ACCOUNTS, provider, id);
}

/** What an account's usage, status and copies of chats are filed under: "claude", or "claude@work-1a2b". */
export const accountKey = (provider: ProviderId, id: string): string => (id === MAIN ? provider : `${provider}@${id}`);

const cleanName = (name: string): string => {
  const clean = name.replace(/\s+/g, " ").trim().slice(0, 30);
  if (!clean) throw new PersonError("Give the account a name, such as Work.");
  return clean;
};

/** Makes room for another account and switches to it. Signing in comes next, in the company's own tool. */
export function addAccount(provider: ProviderId, name: string): KeptAccount {
  const list = accountsOf(provider);
  const clean = cleanName(name);
  if (list.some((a) => a.name.toLowerCase() === clean.toLowerCase())) throw new PersonError(`There's already an account called ${clean}.`);
  const account: KeptAccount = { id: `${slug(clean, 24)}-${newId().slice(0, 4)}`, name: clean };
  const home = homeFor(provider, account.id);
  if (home) {
    ensureDir(home);
    // The tools lock their own files. This keeps the folder itself to this user as well.
    fs.chmodSync(home, 0o700);
  }
  keep(provider, account.id, [...list, account]);
  return account;
}

export function useAccount(provider: ProviderId, id: string): void {
  find(provider, id);
  keep(provider, id, accountsOf(provider));
}

export function renameAccount(provider: ProviderId, id: string, name: string): void {
  find(provider, id);
  const clean = cleanName(name);
  keep(provider, inUse(provider), accountsOf(provider).map((a) => (a.id === id ? { ...a, name: clean } : a)));
}

/** Remembers who an account belongs to, so the list can say so while another one is in use. */
export function noteAccount(provider: ProviderId, id: string, who: { email?: string; plan?: string }): void {
  const now = accountsOf(provider).find((a) => a.id === id);
  if (!now || (now.email === who.email && now.plan === who.plan)) return;
  keep(provider, inUse(provider), accountsOf(provider).map((a) => (a.id === id ? { ...a, email: who.email, plan: who.plan } : a)));
}

/** Takes an extra account away, with its folder. Sign it out first. */
export function dropAccount(provider: ProviderId, id: string): void {
  if (id === MAIN) throw new PersonError("The first account can't be removed here. Sign it out in its own tool.");
  find(provider, id);
  const left = accountsOf(provider).filter((a) => a.id !== id);
  keep(provider, inUse(provider) === id ? MAIN : inUse(provider), left);
  const home = homeFor(provider, id);
  // On Windows a tool that is just closing may still hold on to a file for a moment.
  if (home) fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}

// ── Gemini's keys ───────────────────────────────────────────────────────────

export function geminiKey(id: string): string | undefined {
  return id === MAIN ? getSettings().geminiKey : accountsOf("gemini").find((a) => a.id === id)?.key;
}

export function saveGeminiKey(id: string, key: string | undefined): void {
  if (id === MAIN) return saveSettings({ geminiKey: key });
  find("gemini", id);
  keep("gemini", inUse("gemini"), accountsOf("gemini").map((a) => (a.id === id ? { ...a, key } : a)));
}
