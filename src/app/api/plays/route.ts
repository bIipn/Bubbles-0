import { route } from "@/server/http";
import { ownPlays } from "@/server/plays";

export const dynamic = "force-dynamic";

/** The person's own plays, for the Hub. The ones that come with the app are in the screen itself. */
export const GET = route(() => ownPlays());
