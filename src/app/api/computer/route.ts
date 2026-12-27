import { actOnComputer, stopGuest, usingComputer, viewComputer } from "@/server/computer";
import { body, route } from "@/server/http";
import { stopAnswer } from "@/server/runs";
import type { HandAction } from "@/shared/types";

export const dynamic = "force-dynamic";

/** The screen as it is now with ?live, and otherwise as a model last saw it. */
export const GET = route((req) => {
  const q = new URL(req.url).searchParams;
  return viewComputer({ live: q.has("live"), seen: q.get("seen") ?? undefined, most: Number(q.get("most")) || undefined });
});

/** What the person does by hand. With ?stop it does nothing but stop whoever is at the mouse. */
export const POST = route(async (req) => {
  const q = new URL(req.url).searchParams;
  if (q.has("stop")) {
    const by = usingComputer();
    if (stopGuest()) return viewComputer({ live: false });
    if (by) await stopAnswer(by.thread.id, by.answer);
  } else await actOnComputer(await body<HandAction>(req));
  return viewComputer({ live: false, seen: q.get("seen") ?? undefined });
});
