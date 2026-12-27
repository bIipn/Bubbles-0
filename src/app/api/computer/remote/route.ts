import { forAnother } from "@/server/computer";
import type { FromAnother } from "@/server/computer";
import { PersonError } from "@/server/files";
import { body, route } from "@/server/http";
import { deviceOf } from "@/server/phone";

/** For Bubbles on another computer of the person's, once it's paired and allowed to work this one. */
export const POST = route(async (req) => {
  const device = deviceOf(req);
  if (!device?.computer) throw new PersonError("Only a computer you paired may do that.", 403);
  return forAnother(device, await body<FromAnother>(req));
});
