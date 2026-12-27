import { body, route } from "@/server/http";
import { stopAnswer } from "@/server/runs";

/** Stops everything this chat is doing, or only the answer that is named. */
export const POST = route(async (req, { id }) => {
  const { answer } = await body<{ answer: string }>(req);
  await stopAnswer(id!, answer);
});
