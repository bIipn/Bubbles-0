import { serveBridge } from "@/server/bridge";
import { failed, knownHost, localOrigin } from "@/server/http";

export const dynamic = "force-dynamic";

// Other AI apps on this computer reach the bridge here, through the small program
// in helpers/bridge. It carries a key from a file only this computer's user can
// read, so a website open in a browser can't ask, and neither can another computer.
async function handle(req: Request): Promise<Response> {
  const host = req.headers.get("host");
  if (!knownHost(host)) return new Response("Not allowed", { status: 403 });
  // A browser says which page is asking. No page has any business here.
  if (req.headers.get("origin") || req.headers.get("sec-fetch-site")) return new Response("Not allowed", { status: 403 });
  try {
    return await serveBridge(req, localOrigin(req));
  } catch (e) {
    return failed(e, req);
  }
}

export { handle as GET, handle as POST, handle as DELETE };
