// npm run pack:npm: makes dist/bubbles-npm.tgz, which installs the
// "bubbles" command with: npm install -g ./bubbles-npm.tgz
// It carries the built app, so nothing is built or downloaded when it's installed.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const root = path.join(import.meta.dirname, "..");
const { version, description, engines } = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const server = path.join(root, ".next", "standalone");
if (!fs.existsSync(path.join(server, "server.js"))) {
  console.error('Run "npm run bundle" first.');
  process.exit(1);
}

// npm leaves node_modules out of anything it packs itself, so the file is put together here.
const stage = fs.mkdtempSync(path.join(os.tmpdir(), "bubbles-npm-"));
const pkg = path.join(stage, "package");
fs.mkdirSync(path.join(pkg, "bin"), { recursive: true });
fs.cpSync(server, path.join(pkg, "server"), { recursive: true });
fs.copyFileSync(path.join(root, "bin", "bubbles.mjs"), path.join(pkg, "bin", "bubbles.mjs"));
fs.copyFileSync(path.join(root, "README.md"), path.join(pkg, "README.md"));
fs.writeFileSync(
  path.join(pkg, "package.json"),
  JSON.stringify({ name: "bubbles", version, description, private: true, type: "module", bin: { bubbles: "bin/bubbles.mjs" }, engines }, null, 2) + "\n",
);

fs.mkdirSync(path.join(root, "dist"), { recursive: true });
// The same name for every version, like the other downloads.
const out = path.join(root, "dist", "bubbles-npm.tgz");
execFileSync("tar", ["-czf", out, "-C", stage, "package"]);
fs.rmSync(stage, { recursive: true, force: true });
console.log(`${path.relative(root, out)}  ${Math.round(fs.statSync(out).size / 1e6)} MB`);
