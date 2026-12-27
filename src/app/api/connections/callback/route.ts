import { finishSignIn } from "@/server/connections";
import { knownHost } from "@/server/http";
import { restartCodex } from "@/server/providers/codex";
import { restartGrok } from "@/server/providers/grok";

export const dynamic = "force-dynamic";

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function page(title: string, line: string, status = 200): Response {
  return new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><title>${escape(title)}</title>
<meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light dark">
<body style="font:17px/1.5 system-ui;display:grid;place-content:center;min-height:90vh;text-align:center;padding:24px">
<h1 style="font-size:24px;margin:0 0 8px">${escape(title)}</h1><p style="margin:0">${escape(line)}</p></body></html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8", "Referrer-Policy": "no-referrer" } },
  );
}

// A service sends the person's browser here after they sign in, so this is the
// one page that another site may lead to. The secret in "state" proves we asked.
export async function GET(req: Request): Promise<Response> {
  if (!knownHost(req.headers.get("host"))) return page("Not allowed", "This address isn't allowed.", 403);
  const q = new URL(req.url).searchParams;
  const code = q.get("code");
  if (!code) return page("Not connected", q.get("error_description") ?? "The sign-in was cancelled. You can close this tab.", 400);
  try {
    const name = await finishSignIn(q.get("state") ?? "", code);
    restartCodex();
    restartGrok();
    return page(`${name} is connected`, "Every model can use it now. You can close this tab.");
  } catch (e) {
    return page("Not connected", (e as Error).message, 400);
  }
}
