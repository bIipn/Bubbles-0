import type { Choice, How, Mode } from "@/shared/types";
import { body, route } from "@/server/http";
import { createThread } from "@/server/store";

export const POST = route(async (req) => {
  const { projectId, how, choices, mode } = await body<{ projectId: string; how: How; choices: Choice[]; mode: Mode }>(req);
  return createThread(projectId ?? "general", {
    how: how ?? "one",
    choices: choices?.length ? choices : [{ provider: "claude", model: "" }],
    mode: mode ?? "ask",
  });
});
