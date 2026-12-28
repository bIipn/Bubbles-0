import type { Checkup } from "@/shared/types";
import { checkup } from "@/server/checkup";
import { route } from "@/server/http";

export const dynamic = "force-dynamic";

/** Looks this computer over. Nothing is changed by it. */
export const GET = route((): Promise<Checkup> => checkup());
