import type { Decision } from "@/shared/types";
import { answer } from "@/server/events";
import { PersonError } from "@/server/files";
import { body, route } from "@/server/http";

export const POST = route(async (req, { id }) => {
  const { decision, values } = await body<{ decision: Decision; values: Record<string, unknown> }>(req);
  if (decision !== "allow" && decision !== "always" && decision !== "deny") throw new PersonError("Answer yes or no.");
  if (!answer(id!, decision, values)) throw new PersonError("That question has already been answered.", 409);
});
