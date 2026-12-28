import type { BridgeState } from "../shared/types.ts";
import { bridgeState } from "./bridge.ts";
import { webState } from "./webdoor.ts";

/** Everything the Bridge panel shows: the bridge itself, and its door to the web. */
export async function panelState(): Promise<BridgeState> {
  return { ...(await bridgeState()), web: webState() };
}
