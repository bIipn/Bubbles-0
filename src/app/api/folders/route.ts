import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { PersonError } from "@/server/files";
import { route } from "@/server/http";

export const dynamic = "force-dynamic";

/** Folder names only, for choosing where a project lives. */
export const GET = route(async (req) => {
  const at = path.resolve(new URL(req.url).searchParams.get("path") || os.homedir());
  const entries = await fsp.readdir(at, { withFileTypes: true }).catch(() => {
    throw new PersonError("That folder can't be opened.");
  });
  return {
    path: at,
    parent: path.dirname(at) === at ? null : path.dirname(at),
    folders: entries
      .filter((e) => e.isDirectory() && !e.name.startsWith("."))
      .map((e) => e.name)
      .sort((a, b) => a.localeCompare(b)),
  };
});
