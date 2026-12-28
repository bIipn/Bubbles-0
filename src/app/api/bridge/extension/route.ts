import { bridgeExtension } from "@/server/bridge";
import { route } from "@/server/http";

export const dynamic = "force-dynamic";

/** The file Claude's desktop app installs the bridge from. */
export const GET = route(() => {
  const file = bridgeExtension();
  return new Response(new Uint8Array(file), {
    headers: {
      "content-type": "application/zip",
      "content-disposition": 'attachment; filename="Bubbles.mcpb"',
      "content-length": String(file.length),
      "cache-control": "no-store",
    },
  });
});
