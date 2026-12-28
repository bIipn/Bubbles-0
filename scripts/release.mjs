// npm run release -- patch        0.4.0 becomes 0.4.1
// npm run release -- minor        0.4.1 becomes 0.5.0
// npm run release -- 1.0.0        or any version, written out
//
// Writes the new version everywhere it's kept. Pushed to main, a version that has
// no release yet is built on every system and released by GitHub (see
// .github/workflows/build.yml), and every installed app then offers it.
//
// Add --app when something in desktop/ changed that the server relies on. That
// says older installs can't run this version's server, so they're told to
// install the app again instead of fetching an update that wouldn't work.
import fs from "node:fs";
import path from "node:path";

const root = path.join(import.meta.dirname, "..");
const args = process.argv.slice(2);
const how = args.find((a) => !a.startsWith("--"));
const read = (file) => JSON.parse(fs.readFileSync(path.join(root, file), "utf8"));
const write = (file, data) => fs.writeFileSync(path.join(root, file), JSON.stringify(data, null, 2) + "\n");

const pkg = read("package.json");
const [major, minor, patch] = pkg.version.split(".").map(Number);
const next = how === "patch" ? `${major}.${minor}.${patch + 1}` : how === "minor" ? `${major}.${minor + 1}.0` : how === "major" ? `${major + 1}.0.0` : how;
if (!/^\d+\.\d+\.\d+$/.test(next ?? "")) {
  console.error("Say which: patch, minor, major, or a version such as 0.5.0.");
  process.exit(2);
}

pkg.version = next;
pkg.bubbles = { ...pkg.bubbles, needsApp: args.includes("--app") ? next : (pkg.bubbles?.needsApp ?? next) };
write("package.json", pkg);

const lock = read("package-lock.json");
lock.version = next;
if (lock.packages?.[""]) lock.packages[""].version = next;
write("package-lock.json", lock);

const desktop = read("desktop/package.json");
desktop.version = next;
write("desktop/package.json", desktop);

const versionFile = path.join(root, "src", "shared", "version.ts");
fs.writeFileSync(versionFile, fs.readFileSync(versionFile, "utf8").replace(/VERSION = "[^"]+"/, `VERSION = "${next}"`));

console.log(`Bubbles ${next}. Older installs need at least the app ${pkg.bubbles.needsApp} to take it as an update.`);
console.log(`Next: say what's new at the top of CHANGELOG.md, then commit and push to main.`);
