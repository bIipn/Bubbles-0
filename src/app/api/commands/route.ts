import { ownCommands } from "@/server/commands";
import { route } from "@/server/http";
import { getProject } from "@/server/store";

export const dynamic = "force-dynamic";

/** The person's own commands for the / menu. The built-in ones are in the screen itself. */
export const GET = route((req) => ownCommands(getProject(new URL(req.url).searchParams.get("project") ?? "general")));
