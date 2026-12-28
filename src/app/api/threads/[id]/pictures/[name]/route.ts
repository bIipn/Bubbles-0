import fs from "node:fs";
import { PersonError } from "@/server/files";
import { route } from "@/server/http";
import { kindOf, pictureFile } from "@/server/pictures";
import { getThread, picturesOf } from "@/server/store";

export const dynamic = "force-dynamic";

/** One picture a model made in this chat. Only a picture that is in the chat can be asked for. */
export const GET = route((_req, { id, name }) => {
  const thread = getThread(id!);
  // The name may arrive as it was sent or already made plain, and a name can hold a % of its own. So both are looked for.
  const given = name ?? "";
  let plain = given;
  try {
    plain = decodeURIComponent(given);
  } catch {
    // It was plain already.
  }
  const wanted = thread.messages.flatMap(picturesOf).find((p) => p.file === given || p.file === plain)?.file;
  if (!wanted) throw new PersonError("That picture isn't in this chat.", 404);
  const data = fs.readFileSync(pictureFile(thread.projectId, wanted));
  const kind = kindOf(data);
  if (!kind) throw new PersonError("That isn't a picture this app can show.", 415);
  return new Response(new Uint8Array(data), {
    headers: { "content-type": kind.type, "content-length": String(data.length), "cache-control": "private, max-age=3600", "x-content-type-options": "nosniff" },
  });
});
