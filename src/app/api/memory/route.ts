import type { MemoryFile } from "@/shared/types";
import { emitAll } from "@/server/events";
import { PersonError } from "@/server/files";
import { body, route } from "@/server/http";
import { listMemory, memoryToPaste, writeMemoryFile } from "@/server/memory";
import { getProject } from "@/server/store";

export const dynamic = "force-dynamic";

const view = (projectId: string) => ({ files: listMemory(projectId), paste: memoryToPaste(projectId) });

export const GET = route((req) => {
  const project = getProject(new URL(req.url).searchParams.get("project") ?? "general");
  return view(project.id);
});

export const PUT = route(async (req) => {
  const input = await body<{ project: string; scope: MemoryFile["scope"]; file: string; text: string }>(req);
  const project = getProject(input.project ?? "general");
  if (input.scope !== "everywhere" && input.scope !== "project") throw new PersonError("Say which memory to change.");
  writeMemoryFile(input.scope, input.file ?? "", input.text ?? "", project.id);
  emitAll({ type: "memory" });
  return view(project.id);
});
