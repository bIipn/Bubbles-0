import { route } from "@/server/http";
import { findRepos } from "@/server/payloads";

export const dynamic = "force-dynamic";

/** Public repositories on GitHub for a topic, for words, or for both: the most-starred first. */
export const GET = route((req) => {
  const q = new URL(req.url).searchParams;
  return findRepos({ topic: q.get("topic") ?? undefined, text: q.get("text") ?? "", page: Number(q.get("page") ?? 1) });
});
