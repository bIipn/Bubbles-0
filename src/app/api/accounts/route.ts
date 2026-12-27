import type { ProviderId } from "@/shared/types";
import { inUse, saveGeminiKey } from "@/server/accounts";
import { PersonError } from "@/server/files";
import { body, route } from "@/server/http";
import { restartCodex } from "@/server/providers/codex";
import { restartGrok } from "@/server/providers/grok";
import { allStatuses } from "@/server/status";
import { getSettings, saveSettings } from "@/server/store";

export const dynamic = "force-dynamic";

export const GET = route((req) => allStatuses(new URL(req.url).searchParams.has("fresh")));

interface Change {
  /** Saves or removes the free Gemini key of the account in use. It is never sent back to the screen. */
  geminiKey: string;
  /** Lets one tool use a key that bills for every message, or stops it. */
  payPerUse: { provider: ProviderId; on: boolean };
}

export const PUT = route(async (req) => {
  const change = await body<Change>(req);
  if (change.geminiKey !== undefined) saveGeminiKey(inUse("gemini"), change.geminiKey.trim() || undefined);
  if (change.payPerUse) {
    const { provider, on } = change.payPerUse;
    if (!["claude", "chatgpt", "grok"].includes(provider)) throw new PersonError("That isn't one of the tools.");
    const tools = getSettings().tools ?? {};
    saveSettings({ tools: { ...tools, [provider]: { ...tools[provider], payPerUse: on === true } } });
    // They read their keys when they start, so start them again.
    restartCodex();
    restartGrok();
  }
  return allStatuses(true);
});
