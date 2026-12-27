import { addConnection, connect, listConnections } from "@/server/connections";
import { body, route } from "@/server/http";
import { restartCodex } from "@/server/providers/codex";
import { restartGrok } from "@/server/providers/grok";

export const dynamic = "force-dynamic";

export const GET = route(() => listConnections());

export const POST = route(async (req) => {
  const input = await body<{ name: string; url: string; command: string; token: string }>(req);
  const id = addConnection({ name: input.name ?? "", url: input.url, command: input.command, token: input.token });
  await connect(id);
  restartCodex();
  restartGrok();
  return listConnections();
});
