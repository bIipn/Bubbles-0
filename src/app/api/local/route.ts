import type { LocalState } from "@/shared/types";
import { PersonError } from "@/server/files";
import { body, route } from "@/server/http";
import { download, forgetDownload, localState, remove, stopDownload } from "@/server/providers/local";

export const dynamic = "force-dynamic";

// Models that run on this computer: which are here, which are worth getting,
// and how far a download is.

export const GET = route((): Promise<LocalState> => localState());

interface Ask {
  /** download: start getting a model. stop: stop getting it. forget: take a finished or failed download off the list. remove: delete a model from this computer. */
  do: "download" | "stop" | "forget" | "remove";
  model: string;
}

export const POST = route(async (req): Promise<LocalState> => {
  const ask = await body<Ask>(req);
  if (ask.do === "download") await download(ask.model);
  else if (ask.do === "stop") stopDownload(ask.model);
  else if (ask.do === "forget") forgetDownload(ask.model);
  else if (ask.do === "remove") await remove(ask.model);
  else throw new PersonError("That isn't something to do with a local model.");
  return localState();
});
