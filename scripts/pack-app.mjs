// node scripts/pack-app.mjs --mac | --win | --linux
// Packs the desktop app's downloads for one system, around the server in
// .next/standalone. The build workflow runs it on a machine of each system.
import { spawnSync } from "node:child_process";
import path from "node:path";

const root = path.join(import.meta.dirname, "..");

// A signing key that isn't set arrives from the workflow as an empty value, which the packer
// would take for a key file with no name. Empty means there is none.
for (const key of ["CSC_LINK", "CSC_KEY_PASSWORD", "CSC_NAME", "WIN_CSC_LINK", "WIN_CSC_KEY_PASSWORD", "APPLE_ID", "APPLE_APP_SPECIFIC_PASSWORD", "APPLE_TEAM_ID", "APPLE_API_KEY"]) {
  if (!process.env[key]) delete process.env[key];
}

// Never to anywhere: putting a release out is the workflow's job, after everything was tried.
const done = spawnSync(process.execPath, [path.join(root, "node_modules", "electron-builder", "cli.js"), "--config", "electron-builder.config.cjs", "--publish", "never", ...process.argv.slice(2)], { cwd: root, stdio: "inherit" });
process.exit(done.status ?? 1);
