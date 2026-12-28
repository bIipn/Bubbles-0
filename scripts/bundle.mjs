// npm run bundle: builds the server the desktop app carries inside it.
// What comes out is .next/standalone: the app, and only the parts of
// node_modules it uses.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.join(import.meta.dirname, "..");
const out = path.join(root, ".next", "standalone");

const built = spawnSync(process.execPath, [path.join(root, "node_modules/next/dist/bin/next"), "build"], {
  cwd: root,
  stdio: "inherit",
  env: { ...process.env, BUBBLES_BUNDLE: "1" },
});
if (built.status !== 0) process.exit(built.status ?? 1);

// The build guesses which files the server will read while it runs, and it guesses wide:
// anything in this folder whose path looks like one the app's own data uses gets swept in,
// which means the source, the README and whole downloads left in dist/ by an earlier run.
// The server needs none of that, so only what it runs on stays.
const KEEP = new Set([".next", "helpers", "node_modules", "package.json", "server.js"]);
for (const name of fs.readdirSync(out)) {
  if (!KEEP.has(name)) fs.rmSync(path.join(out, name), { recursive: true, force: true });
}

// The lists of which files each page was found to need are only read while building.
for (const e of fs.readdirSync(out, { withFileTypes: true, recursive: true })) {
  if (e.isFile() && e.name.endsWith(".nft.json")) fs.rmSync(path.join(e.parentPath, e.name));
}

// The pages' scripts, styles and fonts are served from here.
fs.cpSync(path.join(root, ".next", "static"), path.join(out, ".next", "static"), { recursive: true });
if (fs.existsSync(path.join(root, "public"))) fs.cpSync(path.join(root, "public"), path.join(out, "public"), { recursive: true });

// Next packs a picture-resizing tool whether or not it's used. It isn't, and it only runs on the computer that built it.
for (const unused of ["node_modules/sharp", "node_modules/@img"]) fs.rmSync(path.join(out, unused), { recursive: true, force: true });

// Next leaves a few links from one folder to another in there. A link names a place on
// the computer that built it, and Windows and npm don't carry links at all, so each
// one is swapped for a real copy of what it pointed to.
const links = fs.readdirSync(out, { withFileTypes: true, recursive: true }).filter((e) => e.isSymbolicLink()).map((e) => path.join(e.parentPath, e.name));
for (const link of links) {
  const target = fs.realpathSync(link);
  fs.rmSync(link);
  fs.cpSync(target, link, { recursive: true, dereference: true });
}
const left = fs.readdirSync(out, { withFileTypes: true, recursive: true }).filter((e) => e.isSymbolicLink());
if (left.length) {
  console.error(`\nThere are still links in the build:\n  ${left.map((e) => path.join(e.parentPath, e.name)).join("\n  ")}\n`);
  process.exit(1);
}

// The same build goes into the Mac, Windows and Linux downloads, so it must find out which
// system it's on while it runs. If both of these aren't in it, the build baked one system in.
const chunks = fs.readdirSync(path.join(out, ".next", "server"), { withFileTypes: true, recursive: true }).filter((e) => e.isFile() && e.name.endsWith(".js"));
const code = chunks.map((e) => fs.readFileSync(path.join(e.parentPath, e.name), "utf8")).join("\n");
for (const needed of ["https://claude.ai/install.ps1", "https://claude.ai/install.sh", "powershell.exe"]) {
  if (!code.includes(needed)) {
    console.error(`\nThe build has lost "${needed}", so it would only work on this kind of computer. Ask which system it is with src/server/system.ts, never with process.platform.\n`);
    process.exit(1);
  }
}

// Nothing that belongs to one kind of computer may be in it, so one build serves all of them. The parts
// that move the mouse on a Mac and on Windows are the exception. All of them are in, and the helper picks.
const HANDS = /^(node_modules[\\/]@nut-tree-fork[\\/]libnut-(darwin|win32)[\\/]|helpers[\\/]computer[\\/]vendor[\\/]robotjs-win32-x64\.node$)/;
const size = (dir) => fs.readdirSync(dir, { withFileTypes: true, recursive: true }).reduce((n, e) => n + (e.isFile() ? fs.statSync(path.join(e.parentPath, e.name)).size : 0), 0);
const native = fs.readdirSync(out, { withFileTypes: true, recursive: true }).filter((e) => e.isFile() && /\.(node|so|dylib|dll|exe)$/.test(e.name)).map((e) => path.relative(out, path.join(e.parentPath, e.name))).filter((f) => !HANDS.test(f));
if (native.length) {
  console.error(`\nThese files only work on one kind of computer, so they can't go in the app:\n  ${native.join("\n  ")}\n`);
  process.exit(1);
}
// The app must never write into its own folder (next.config.ts turns that off). A page cache in here means it did.
if (fs.existsSync(path.join(out, ".next", "server", "route-cache"))) {
  console.error("\nThe build has a saved page in .next/server/route-cache, so the server has been writing into its own folder.\n");
  process.exit(1);
}
for (const needed of ["server.js", "helpers/computer/main.mjs", "helpers/bridge/main.mjs", "helpers/bridge/tools.json", "helpers/bridge/manifest.json", "public/icon-512.png", "node_modules/x11/package.json", "node_modules/jpeg-js/package.json", "node_modules/@nut-tree-fork/libnut-darwin/build/Release/libnut.node", "node_modules/@nut-tree-fork/libnut-win32/build/Release/libnut.node", "helpers/computer/vendor/robotjs-win32-x64.node", "node_modules/@playwright/mcp/cli.js", "node_modules/playwright-core/package.json", "node_modules/@anthropic-ai/claude-agent-sdk/package.json", "node_modules/cross-spawn/package.json"]) {
  if (!fs.existsSync(path.join(out, needed))) {
    console.error(`\nThe build is missing ${needed}.\n`);
    process.exit(1);
  }
}
// It has been about 60 MB. Much more means something that doesn't belong got in again.
if (size(out) > 150e6) {
  console.error(`\nThe build is ${Math.round(size(out) / 1e6)} MB, far more than it should be. Look in .next/standalone for what got swept in.\n`);
  process.exit(1);
}
console.log(`\nBuilt the app's server: ${Math.round(size(out) / 1e6)} MB in .next/standalone\n`);
