import { route } from "@/server/http";
import { allSteps } from "@/server/providers/common";

export const dynamic = "force-dynamic";

/** The commands the desktop app may run in a terminal when a button is pressed. */
export const GET = route(() => allSteps());
