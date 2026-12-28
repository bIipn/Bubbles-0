import type { Activity } from "@/shared/types";
import { activity } from "@/server/activity";
import { route } from "@/server/http";

export const dynamic = "force-dynamic";

/** Who is at work right now, in any chat, and what finished lately. */
export const GET = route((): Activity => activity());
