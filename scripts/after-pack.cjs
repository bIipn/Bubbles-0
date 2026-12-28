// Runs once for each system and chip the desktop app is packed for, after
// Electron's own files are in place and before the download is made.
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");

exports.default = async function afterPack(context) {
  const system = context.electronPlatformName; // darwin, win32 or linux
  const name = context.packager.appInfo.productFilename;
  const app = system === "darwin" ? path.join(context.appOutDir, `${name}.app`) : context.appOutDir;
  const resources = system === "darwin" ? path.join(app, "Contents", "Resources") : path.join(app, "resources");

  // 1. The app's server, built by "npm run bundle". It is plain JavaScript, so the same copy goes in every download.
  const server = path.join(root, ".next", "standalone");
  if (!fs.existsSync(path.join(server, "server.js"))) throw new Error('Run "npm run bundle" before packing the app.');
  fs.cpSync(server, path.join(resources, "server"), { recursive: true });
  // A link would name a place on the computer that packed it, and break everywhere else.
  const links = fs.readdirSync(path.join(resources, "server"), { withFileTypes: true, recursive: true }).filter((e) => e.isSymbolicLink());
  if (links.length) throw new Error(`The app's server still has links in it: ${links.map((e) => e.name).join(", ")}. Run "npm run bundle" again.`);
  // What moves the mouse is made for one system each. The others' stay out.
  const modules = path.join(resources, "server", "node_modules");
  if (system !== "darwin") fs.rmSync(path.join(modules, "@nut-tree-fork", "libnut-darwin"), { recursive: true, force: true });
  if (system !== "win32") {
    fs.rmSync(path.join(modules, "@nut-tree-fork", "libnut-win32"), { recursive: true, force: true });
    fs.rmSync(path.join(resources, "server", "helpers", "computer", "vendor"), { recursive: true, force: true });
  }
  if (system !== "linux") fs.rmSync(path.join(modules, "x11"), { recursive: true, force: true });
  // Electron's own sample app isn't part of this one.
  fs.rmSync(path.join(resources, "default_app.asar"), { force: true });

  // 2. A Windows build made on another system: give the program its icon and name here, since Windows isn't there to do it.
  if (system === "win32" && process.platform !== "win32") await dressWindowsProgram(path.join(app, `${name}.exe`), context.packager.appInfo);

  // 3. A Mac build made on another system: Apple chips won't start a program with no signature at all, so give it a plain one.
  if (system === "darwin" && process.platform !== "darwin") {
    const signer = process.env.RCODESIGN;
    if (!signer) throw new Error("To pack the Mac app on another system, set RCODESIGN to the path of rcodesign (github.com/indygreg/apple-platform-rs).");
    execFileSync(signer, ["sign", app], { stdio: ["ignore", "ignore", "inherit"] });
  }
};

async function dressWindowsProgram(exe, info) {
  const { NtExecutable, NtExecutableResource, Resource, Data } = await import("resedit");
  const program = NtExecutable.from(fs.readFileSync(exe), { ignoreCert: true });
  const res = NtExecutableResource.from(program);

  const icon = Data.IconFile.from(fs.readFileSync(path.join(root, "build", "icon.ico")));
  const group = Resource.IconGroupEntry.fromEntries(res.entries)[0];
  Resource.IconGroupEntry.replaceIconsForResource(res.entries, group?.id ?? 1, group?.lang ?? 1033, icon.icons.map((i) => i.data));

  const [version] = Resource.VersionInfo.fromEntries(res.entries);
  const numbers = info.version.split(".").map(Number);
  version.setFileVersion(numbers[0], numbers[1], numbers[2], 0, 1033);
  version.setProductVersion(numbers[0], numbers[1], numbers[2], 0, 1033);
  version.setStringValues({ lang: 1033, codepage: 1200 }, { ProductName: info.productName, FileDescription: info.productName, CompanyName: info.productName, LegalCopyright: info.copyright, OriginalFilename: path.basename(exe), InternalName: info.productName });
  version.outputToResourceEntries(res.entries);

  res.outputResource(program);
  fs.writeFileSync(exe, Buffer.from(program.generate()));
}
