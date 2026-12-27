import type { ProviderId, ProviderStatus } from "../shared/types.ts";
import { PROVIDERS } from "../shared/types.ts";
import { accountInfo, accountKey, inUse, noteAccount } from "./accounts.ts";
import { once } from "./files.ts";
import { claudeStatus } from "./providers/claude.ts";
import { codexStatus } from "./providers/codex.ts";
import { limits } from "./providers/common.ts";
import { geminiStatus } from "./providers/gemini.ts";
import { grokStatus } from "./providers/grok.ts";

const CHECK: Record<ProviderId, (account: string) => Promise<ProviderStatus>> = {
  claude: claudeStatus,
  chatgpt: codexStatus,
  grok: grokStatus,
  gemini: geminiStatus,
};

const known = once("status", () => new Map<string, { at: number; status: Promise<ProviderStatus> }>());

/** Checks an account, or uses the last check if it's recent. */
export function statusOf(id: ProviderId, account = inUse(id), fresh = false): Promise<ProviderStatus> {
  const key = accountKey(id, account);
  const last = known.get(key);
  if (last && !fresh && Date.now() - last.at < 10 * 60_000) return last.status;
  const status = CHECK[id](account).catch(
    (e): ProviderStatus => ({ id, state: "error", models: [], help: (e as Error).message }),
  );
  known.set(key, { at: Date.now(), status });
  void status.then((s) => {
    // Someone who isn't ready is probably fixing it right now, so don't hold on to that.
    if (s.state !== "ready") known.delete(key);
    // The list of accounts says who each one belongs to, also while another one is in use.
    if (s.state === "ready") noteAccount(id, account, { email: s.account, plan: s.plan });
    if (s.state === "signed_out") noteAccount(id, account, {});
  });
  return status;
}

/** After an account is taken away, or signs in as someone else. */
export const forgetStatus = (id: ProviderId, account: string): void => void known.delete(accountKey(id, account));

export async function allStatuses(fresh = false): Promise<ProviderStatus[]> {
  const list = await Promise.all(PROVIDERS.map((id) => statusOf(id, inUse(id), fresh)));
  // Usage moves with every answer, so always show the latest.
  return list.map((s) => ({ ...s, limits: limits.get(accountKey(s.id, inUse(s.id))) ?? s.limits, accounts: accountInfo(s.id) }));
}
