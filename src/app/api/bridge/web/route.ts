import { panelState } from "@/server/bridgepanel";
import { PersonError } from "@/server/files";
import { body, route } from "@/server/http";
import { allowWaiting, refuseWaiting, removeGrant, turnWeb } from "@/server/webdoor";

export const dynamic = "force-dynamic";

/**
 * The bridge's door to the web: opening and shutting it, saying yes or no to an
 * app that wants in, and taking one off the list. Only the Bubbles window on
 * this computer can do any of it: a paired phone is not let through to here.
 */
export const POST = route(async (req) => {
  const asked = await body<{ on?: unknown; way?: unknown; address?: unknown; allow?: unknown; refuse?: unknown; remove?: unknown }>(req);
  if (typeof asked.allow === "string") allowWaiting(asked.allow);
  else if (typeof asked.refuse === "string") refuseWaiting(asked.refuse);
  else if (typeof asked.remove === "string") removeGrant(asked.remove);
  else if (asked.on !== undefined || asked.way !== undefined || asked.address !== undefined) await turnWeb(asked);
  else throw new PersonError("That request wasn't readable.");
  return panelState();
});
