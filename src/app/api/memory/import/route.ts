import type { Fact } from "@/shared/importing";
import { emitAll } from "@/server/events";
import { PersonError } from "@/server/files";
import { body, route } from "@/server/http";
import { foundHere } from "@/server/importing";
import { saveMany } from "@/server/memory";
import { getProject } from "@/server/store";

export const dynamic = "force-dynamic";

/** Notes other tools on this computer already have. */
export const GET = route(() => foundHere());

/** Saves the lines the person ticked. */
export const POST = route(async (req) => {
  const { project, from, facts } = await body<{ project: string; from: string; facts: Fact[] }>(req);
  if (!Array.isArray(facts) || facts.length === 0) throw new PersonError("Tick at least one thing to save.");
  if (facts.length > 5000) throw new PersonError("That's more than 5,000 facts. Bring them over in smaller parts.");
  const clean = facts.map((f) => ({ text: String(f?.text ?? ""), topic: String(f?.topic ?? "") }));
  const result = saveMany(clean, `From ${String(from || "a file").slice(0, 40)}`, getProject(project ?? "general").id);
  emitAll({ type: "memory" });
  return result;
});
