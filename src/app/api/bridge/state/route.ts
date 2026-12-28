import { changeBridge } from "@/server/bridge";
import { panelState } from "@/server/bridgepanel";
import { body, route } from "@/server/http";

export const dynamic = "force-dynamic";

/** What the Bridge panel shows. */
export const GET = route(() => panelState());

/** Turns the bridge on or off, and changes who a question is passed on to. */
export const POST = route(async (req) => {
  changeBridge(await body<{ on?: unknown; order?: unknown; passOn?: unknown; memory?: unknown }>(req));
  return panelState();
});
