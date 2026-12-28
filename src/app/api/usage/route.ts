import type { UsageReport } from "@/shared/types";
import { usageReport } from "@/server/activity";
import { route } from "@/server/http";

export const dynamic = "force-dynamic";

/** What each model has done: today, in the last 7 days and in the last 30, and how much of its plan is used. */
export const GET = route((): UsageReport => usageReport());
