import { serveHub } from "@/server/hub";
import { failed, knownHost } from "@/server/http";

export const dynamic = "force-dynamic";

// Claude Code, Codex and Grok Build reach the shared tools here. They carry a
// secret made when the app started, so nothing else on the computer can.
async function handle(req: Request): Promise<Response> {
  if (!knownHost(req.headers.get("host"))) return new Response("Not allowed", { status: 403 });
  try {
    return await serveHub(req);
  } catch (e) {
    return failed(e);
  }
}

export { handle as GET, handle as POST, handle as DELETE };
