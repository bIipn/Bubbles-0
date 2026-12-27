import type { Mode } from "@/shared/types";
import { emit } from "@/server/events";
import { PersonError } from "@/server/files";
import { body, route } from "@/server/http";
import { stopAnswer } from "@/server/runs";
import { deleteThread, getThread, saveThread, writeReadableCopy } from "@/server/store";

export const dynamic = "force-dynamic";

export const PATCH = route(async (req, { id }) => {
  const thread = getThread(id!);
  const patch = await body<{ title: string; mode: Mode }>(req);
  if (patch.title !== undefined) {
    const title = patch.title.trim().slice(0, 80);
    if (!title) throw new PersonError("Give the chat a name.");
    thread.title = title;
    emit(thread.id, { type: "title", title });
    if (thread.messages.length) writeReadableCopy(thread);
  }
  if (patch.mode) {
    if (!["read", "ask", "auto"].includes(patch.mode)) throw new PersonError("Pick how much it may do.");
    // Picking one by hand counts for what is running now as well.
    thread.mode = patch.mode;
    if (thread.usual) thread.usual.mode = patch.mode;
  }
  saveThread(thread);
});

export const DELETE = route(async (_req, { id }) => {
  await stopAnswer(id!);
  deleteThread(id!);
});
