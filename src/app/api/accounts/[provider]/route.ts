import type { ProviderId } from "@/shared/types";
import { PROVIDERS } from "@/shared/types";
import { MAIN, addAccount, dropAccount, renameAccount, useAccount } from "@/server/accounts";
import { isAnswering } from "@/server/answers";
import { PersonError } from "@/server/files";
import { body, route } from "@/server/http";
import { restartCodex } from "@/server/providers/codex";
import { signOut } from "@/server/providers/common";
import { copilotSignOut, restartCopilot } from "@/server/providers/copilot";
import { restartGrok } from "@/server/providers/grok";
import { allStatuses, forgetStatus, statusOf } from "@/server/status";

export const dynamic = "force-dynamic";

// More than one account with the same company. Which one answers is always the
// person's pick: nothing here moves on to another account by itself.

function known(provider: string | undefined): Exclude<ProviderId, "local"> {
  if (!PROVIDERS.includes(provider as ProviderId)) throw new PersonError("That isn't one of the models.", 404);
  // Models on this computer belong to nobody's account.
  if (provider === "local") throw new PersonError("Local models have no accounts. They run on this computer.");
  return provider as Exclude<ProviderId, "local">;
}

/** Closes copies of the tools that nobody is using, such as the one for the account that was just put aside. */
function letGo(): void {
  restartCodex();
  restartGrok();
  restartCopilot();
}

/** Adds an account and switches to it. */
export const POST = route(async (req, params) => {
  const { name } = await body<{ name: string }>(req);
  addAccount(known(params.provider), String(name ?? ""));
  letGo();
  return allStatuses();
});

/** Switches to an account, or renames one. */
export const PUT = route(async (req, params) => {
  const provider = known(params.provider);
  const { use, rename } = await body<{ use: string; rename: { id: string; name: string } }>(req);
  if (rename) renameAccount(provider, String(rename.id), String(rename.name ?? ""));
  if (use) {
    useAccount(provider, use);
    letGo();
    // It may have been signed in, or out, since it was last looked at.
    await statusOf(provider, use, true);
  }
  return allStatuses();
});

/** Signs an extra account out on this computer and takes it off the list. The account itself isn't touched. */
export const DELETE = route(async (req, params) => {
  const provider = known(params.provider);
  const { id } = await body<{ id: string }>(req);
  if (!id || id === MAIN) throw new PersonError("The first account can't be removed here. Sign it out instead.");
  if (isAnswering(provider, id)) throw new PersonError("That account is writing an answer. Wait for it to finish, or stop it first.", 409);
  letGo();
  if (provider === "copilot") await copilotSignOut(id);
  else if (provider !== "gemini") await signOut(provider, id);
  dropAccount(provider, id);
  forgetStatus(provider, id);
  return allStatuses();
});
