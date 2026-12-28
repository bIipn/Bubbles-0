// node scripts/feed.mjs <folder> [--notes <file>]
// Writes what a release says about itself, next to its downloads:
//   latest.json       which version this is, and the fingerprint of the update the app fetches
//   SHA256SUMS.txt    the fingerprint of every download, for the install lines to check
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const REPO = "https://github.com/bIipn/Bubbles-0";

/** The version, and the oldest desktop app that can run this version's server. */
export function about(root) {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const shell = pkg.bubbles?.needsApp;
  if (!/^\d+\.\d+\.\d+$/.test(pkg.version) || !/^\d+\.\d+\.\d+$/.test(shell ?? "")) throw new Error('package.json needs a version, and "bubbles": { "needsApp": "x.y.z" }.');
  return { version: pkg.version, shell };
}

const sha256 = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");

/** `base` is where the downloads will be reachable. For a release, that's its own page on GitHub. */
export function writeFeed(dir, { version, shell, notes = "", base = `${REPO}/releases/download/v${version}/`, page = `${REPO}/releases/tag/v${version}`, date = new Date().toISOString() }) {
  const pack = path.join(dir, "bubbles-server.pack");
  if (!fs.existsSync(pack)) throw new Error(`There's no bubbles-server.pack in ${dir}.`);
  const names = fs.readdirSync(dir).filter((n) => !["latest.json", "SHA256SUMS.txt"].includes(n) && fs.statSync(path.join(dir, n)).isFile()).sort();
  const sums = Object.fromEntries(names.map((n) => [n, sha256(path.join(dir, n))]));
  const feed = {
    version,
    shell,
    date,
    notes: notes.trim().slice(0, 2000),
    base,
    page,
    server: { file: "bubbles-server.pack", size: fs.statSync(pack).size, sha256: sums["bubbles-server.pack"] },
    downloads: Object.fromEntries(names.filter((n) => n !== "bubbles-server.pack").map((n) => [n, { size: fs.statSync(path.join(dir, n)).size, sha256: sums[n] }])),
  };
  fs.writeFileSync(path.join(dir, "latest.json"), JSON.stringify(feed, null, 2) + "\n");
  // The layout sha256sum and shasum read with -c.
  fs.writeFileSync(path.join(dir, "SHA256SUMS.txt"), names.map((n) => `${sums[n]}  ${n}\n`).join(""));
  return feed;
}

/** What CHANGELOG.md says under this version's heading. */
export function changes(root, version) {
  let text = "";
  try {
    text = fs.readFileSync(path.join(root, "CHANGELOG.md"), "utf8");
  } catch {
    return "";
  }
  const lines = text.split("\n");
  const start = lines.findIndex((l) => l.trim() === `## ${version}`);
  if (start < 0) return "";
  const end = lines.findIndex((l, i) => i > start && l.startsWith("## "));
  return lines.slice(start + 1, end < 0 ? undefined : end).join("\n").trim();
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [dir, ...rest] = process.argv.slice(2);
  if (!dir) {
    console.error("Use it like this: node scripts/feed.mjs <folder with the downloads> [--notes-to <file>]");
    process.exit(2);
  }
  const root = path.join(import.meta.dirname, "..");
  const { version, shell } = about(root);
  const notes = changes(root, version);
  const feed = writeFeed(dir, { version, shell, notes });
  // The words for the release's page: what changed, then how to get it.
  if (rest.includes("--notes-to")) {
    const raw = "https://raw.githubusercontent.com/bIipn/Bubbles-0/main";
    const page = [
      notes || `Bubbles ${version}.`,
      "",
      "## Getting it",
      "",
      "An installed Bubbles offers this by itself, under Check-up. For a first install, paste one line.",
      "",
      "Mac or Linux, in Terminal:",
      "```",
      `curl -fsSL ${raw}/install.sh | bash`,
      "```",
      "Windows, in PowerShell:",
      "```",
      `irm ${raw}/install.ps1 | iex`,
      "```",
      "",
      `Older installs need at least the app ${shell} to take this as an update. \`SHA256SUMS.txt\` lists each download's fingerprint.`,
    ].join("\n");
    fs.writeFileSync(rest[rest.indexOf("--notes-to") + 1], page + "\n");
  }
  console.log(`Bubbles ${feed.version}: ${Object.keys(feed.downloads).length + 1} files listed in latest.json and SHA256SUMS.txt`);
}
