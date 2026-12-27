import fsp from "node:fs/promises";
import path from "node:path";
import { PersonError, ensureDir, resolveInside } from "@/server/files";
import { route } from "@/server/http";
import { getProject, workFolder } from "@/server/store";

export const dynamic = "force-dynamic";

/** One folder of the project, or the text of one file in it. */
export const GET = route(async (req) => {
  const q = new URL(req.url).searchParams;
  const root = workFolder(getProject(q.get("project") ?? "general"));
  const rel = q.get("path") ?? "";
  const full = await resolveInside(root, rel);
  const stat = await fsp.stat(full).catch(() => null);
  if (!stat) throw new PersonError("That file isn't there any more.", 404);

  if (stat.isDirectory()) {
    const entries = (await fsp.readdir(full, { withFileTypes: true }))
      .filter((e) => e.name !== ".DS_Store" && e.name !== ".git")
      .map((e) => ({ name: e.name, folder: e.isDirectory() }))
      .sort((a, b) => Number(b.folder) - Number(a.folder) || a.name.localeCompare(b.name));
    return { root, path: rel, entries: entries.slice(0, 500) };
  }
  if (stat.size > 1_500_000) throw new PersonError(`${path.basename(full)} is too big to show here.`);
  const data = await fsp.readFile(full);
  if (data.subarray(0, 8000).includes(0)) throw new PersonError(`${path.basename(full)} isn't a text file.`);
  return { root, path: rel, text: data.toString("utf8") };
});

/** Adds files to the project, under "uploads". Never replaces one that is there. */
export const POST = route(async (req) => {
  const root = workFolder(getProject(new URL(req.url).searchParams.get("project") ?? "general"));
  const form = await req.formData();
  const paths: string[] = [];
  for (const file of form.getAll("files")) {
    if (typeof file === "string") continue;
    if (file.size > 50_000_000) throw new PersonError(`${file.name} is over 50 MB. Copy it into the project's folder yourself.`);
    const { name, ext } = path.parse(path.basename(file.name).replace(/[\u0000-\u001f\\/:*?"<>|]/g, "_"));
    const dir = ensureDir(await resolveInside(root, "uploads"));
    let target = `${name || "file"}${ext}`;
    for (let n = 2; await fsp.stat(path.join(dir, target)).catch(() => null); n++) target = `${name}-${n}${ext}`;
    await fsp.writeFile(path.join(dir, target), Buffer.from(await file.arrayBuffer()), { flag: "wx" });
    paths.push(`uploads/${target}`);
  }
  if (paths.length === 0) throw new PersonError("There were no files to add.");
  return { paths };
});
