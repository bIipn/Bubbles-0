import { body, route } from "@/server/http";
import { createProject } from "@/server/store";

export const POST = route(async (req) => {
  const { name, folder } = await body<{ name: string; folder: string }>(req);
  return createProject(name ?? "", folder || undefined);
});
