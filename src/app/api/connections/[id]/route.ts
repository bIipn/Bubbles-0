import type { BrowserPlace } from "@/shared/types";
import { listConnections, removeConnection, updateConnection } from "@/server/connections";
import { body, route } from "@/server/http";
import { restartCodex } from "@/server/providers/codex";
import { restartGrok } from "@/server/providers/grok";

export const PATCH = route(async (req, { id }) => {
  await updateConnection(id!, await body<{ enabled: boolean; place: BrowserPlace; url: string; token: string | null }>(req));
  restartCodex();
  restartGrok();
  return listConnections();
});

export const DELETE = route(async (_req, { id }) => {
  await removeConnection(id!);
  restartCodex();
  restartGrok();
  return listConnections();
});
