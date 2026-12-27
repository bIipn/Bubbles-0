// Opens an app, a file or a web page, the way each system does it.
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { onPath } from "./desktop.mjs";

const run = promisify(execFile);
const isPlace = (what) => /^https?:\/\//i.test(what) || (path.isAbsolute(what) && fs.existsSync(what));

export async function openIt(what, env) {
  if (process.platform === "darwin") {
    await run("/usr/bin/open", isPlace(what) ? [what] : ["-a", what]).catch(() => {
      throw new Error(`There's no app called ${what} on this Mac.`);
    });
    return;
  }
  if (process.platform === "win32") {
    // The name goes in as a setting, so nothing in it can be read as a command.
    const script = `$n = $env:BUBBLES_OPEN
$a = @(Get-StartApps | Where-Object { $_.Name -eq $n }) + @(Get-StartApps | Where-Object { $_.Name -like "*$n*" })
if ($env:BUBBLES_PLACE -ne '1' -and $a.Count) { Start-Process "shell:AppsFolder\\$($a[0].AppID)" } else { Start-Process -FilePath $n }`;
    await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { env: { ...env, BUBBLES_OPEN: what, BUBBLES_PLACE: isPlace(what) ? "1" : "0" }, windowsHide: true }).catch(() => {
      throw new Error(`Windows couldn't open ${what}.`);
    });
    return;
  }
  const start = (program, args) =>
    new Promise((ok, no) => {
      const child = spawn(program, args, { env, detached: true, stdio: "ignore", cwd: os.homedir() });
      child.once("error", no);
      child.once("spawn", () => (child.unref(), ok()));
    });
  if (isPlace(what)) return start("xdg-open", [what]);
  const app = findApp(what);
  if (app) return start(app[0], app.slice(1));
  const program = /^[\w.+-]+$/.test(what) && onPath(what);
  if (!program) throw new Error(`There's no app called ${what} on this computer.`);
  return start(program, []);
}

/** Looks through the apps this computer's own menu lists. */
function findApp(name) {
  const places = [path.join(os.homedir(), ".local/share"), ...(process.env.XDG_DATA_DIRS ?? "/usr/local/share:/usr/share").split(":"), "/var/lib/flatpak/exports/share", "/var/lib/snapd/desktop"];
  const wanted = name.toLowerCase();
  const found = [];
  for (const place of places) {
    let files = [];
    try {
      files = fs.readdirSync(path.join(place, "applications"), { recursive: true });
    } catch {
      continue;
    }
    for (const f of files) {
      if (!String(f).endsWith(".desktop")) continue;
      let text;
      try {
        text = fs.readFileSync(path.join(place, "applications", String(f)), "utf8").split(/\n\[Desktop Action/)[0];
      } catch {
        continue;
      }
      const field = (key) => text.match(new RegExp(`^${key}=(.*)$`, "m"))?.[1]?.trim() ?? "";
      const [title, command] = [field("Name").toLowerCase(), field("Exec")];
      if (!command || field("NoDisplay") === "true" || field("Terminal") === "true") continue;
      const rank = title === wanted ? 0 : title.startsWith(wanted) ? 1 : title.includes(wanted) ? 2 : field("GenericName").toLowerCase() === wanted ? 3 : 9;
      if (rank < 9) found.push({ rank, command });
    }
  }
  const best = found.sort((a, b) => a.rank - b.rank)[0];
  // %u and the like stand for files to open, and there are none.
  return best?.command.match(/"[^"]*"|\S+/g)?.map((w) => w.replace(/^"|"$/g, "")).filter((w) => !/^%[a-zA-Z]$/.test(w));
}
