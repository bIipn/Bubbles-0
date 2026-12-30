import { PersonError } from "@/server/files";
import { body, route } from "@/server/http";
import { loadPayload, payloadsOf, removePayload } from "@/server/payloads";
import { getProject } from "@/server/store";

export const dynamic = "force-dynamic";
// A big repository takes a while to come down.
export const maxDuration = 600;

const projectOf = (req: Request) => getProject(new URL(req.url).searchParams.get("project") ?? "general");

/** The payloads loaded into a project. */
export const GET = route((req) => payloadsOf(projectOf(req)));

/** Loads a public repository into the project, or brings one that is loaded up to date. */
export const POST = route(async (req) => {
  const { full } = await body<{ full: string }>(req);
  if (typeof full !== "string" || !full.trim()) throw new PersonError("Say which repository to load.");
  const project = projectOf(req);
  const added = await loadPayload(project, full);
  return { ...(await payloadsOf(project)), added };
});

/** Takes one out again. */
export const DELETE = route(async (req) => {
  const project = projectOf(req);
  await removePayload(project, new URL(req.url).searchParams.get("folder") ?? "");
  return payloadsOf(project);
});
