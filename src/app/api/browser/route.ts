import { act, look, usingBrowser } from "@/server/browser";
import { body, route } from "@/server/http";
import { stopAnswer } from "@/server/runs";
import type { HandAction } from "@/shared/types";

export const dynamic = "force-dynamic";

export const GET = route((req) => look(new URL(req.url).searchParams.get("seen") ?? undefined));

/** What the person does by hand. With ?stop it does nothing but stop whoever is using it. */
export const POST = route(async (req) => {
  const q = new URL(req.url).searchParams;
  const seen = q.get("seen") ?? undefined;
  if (!q.has("stop")) return act(await body<HandAction>(req), seen);
  const by = usingBrowser();
  if (by) await stopAnswer(by.thread.id, by.answer);
  return look(seen);
});
