import { body, route } from "@/server/http";
import { updateProject } from "@/server/store";

export const PATCH = route(async (req, { id }) =>
  updateProject(id!, await body<{ name: string; folder: string | null }>(req)),
);
