// npm run pack:server: makes dist/bubbles-server.pack, the one file an update is.
// It holds the server "npm run bundle" built, and is the same for every system.
import fs from "node:fs";
import path from "node:path";
import packs from "../desktop/pack.cjs";
import { about } from "./feed.mjs";

const root = path.join(import.meta.dirname, "..");
const server = path.join(root, ".next", "standalone");
if (!fs.existsSync(path.join(server, "server.js"))) {
  console.error('Run "npm run bundle" first.');
  process.exit(1);
}
const { version, shell } = about(root);
const made = packs.pack(server, { version, shell });
fs.mkdirSync(path.join(root, "dist"), { recursive: true });
fs.writeFileSync(path.join(root, "dist", "bubbles-server.pack"), made.data);
console.log(`dist/bubbles-server.pack  ${Math.round(made.size / 1e6)} MB, ${made.files} files, version ${version}, for the desktop app ${shell} and newer`);
