// npm run test:github: the real GitHub, asked the way the app asks it: without an
// account, a key or a token. It searches one topic and loads one tiny public
// repository. It needs the internet, and nothing else.
//
// The other tests use a stand-in for GitHub. This one finds out whether the real
// one still answers the way the stand-in does. GitHub only answers so many
// questions an hour from one address when nobody is signed in, and GitHub's own
// test machines share theirs, so being told "too often" is not a failure here:
// it is written down as a note, and the check passes.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "bubbles-real-github-")));
process.env.BUBBLES_HOME = path.join(home, "app");
// Whatever this machine has set, the app's code is what is being tried, and it must not use it.
const had = ["GH_TOKEN", "GITHUB_TOKEN"].filter((k) => process.env[k]);
delete process.env.BUBBLES_GITHUB_API;
delete process.env.BUBBLES_GITHUB_DOWNLOADS;

const where = `${{ darwin: "Mac", win32: "Windows", linux: "Linux" }[process.platform] ?? process.platform} ${os.arch()}`;
const note = async (kind, title, text) => {
  console.log(`${kind === "notice" ? "  " : "! "}${title}: ${text}`);
  if (!process.env.GITHUB_ACTIONS) return;
  const notes = await import("../scripts/notes.mjs");
  notes.note(kind, title, text);
};

// Every request this program makes is looked at before it leaves, to see that none carries a sign-in.
const real = globalThis.fetch;
const asked = [];
globalThis.fetch = (url, init = {}) => {
  const headers = new Headers(init.headers);
  asked.push({ url: String(url), signedIn: headers.has("authorization") || [...headers.values()].some((v) => had.some((k) => v.includes(process.env[k]))) });
  return real(url, init);
};

const { findRepos, loadPayload, payloadsForModel } = await import("../src/server/payloads.ts");
const { createProject, workFolder } = await import("../src/server/store.ts");

let failed = false;
const tooOften = [];
const tryIt = async (name, fn) => {
  try {
    await fn();
    console.log(`  ok    ${name}`);
  } catch (e) {
    if (e?.name === "PersonError" && e.status === 429) {
      tooOften.push(name);
      return console.log(`  --    ${name}: GitHub said this address had asked too often`);
    }
    failed = true;
    console.log(`  FAIL  ${name}\n        ${String(e?.message ?? e).split("\n").slice(0, 8).join("\n        ")}`);
  }
};

try {
  let top;
  await tryIt("GitHub lists a topic's repositories, most-starred first, to someone who isn't signed in", async () => {
    const found = await findRepos({ topic: "robots/esp32" });
    assert.ok(found.total > 1000, `${found.total} in all`);
    assert.equal(found.repos.length, 20);
    const stars = found.repos.map((r) => r.stars);
    assert.deepEqual(stars, [...stars].sort((a, b) => b - a), "most-starred first");
    for (const r of found.repos) {
      assert.match(r.full, /^[\w.-]+\/[\w.-]+$/);
      assert.equal(r.url, `https://github.com/${r.full}`);
      assert.ok(r.size > 0 && r.updated.length > 0, r.full);
    }
    top = found.repos[0];
  });

  const project = createProject("Real");
  await tryIt("a public repository comes down and is unpacked, with the commit it was at", async () => {
    const loaded = await loadPayload(project, "octocat/Hello-World");
    assert.equal(loaded.full, "octocat/Hello-World");
    assert.ok(loaded.files >= 1 && !loaded.partial, `${loaded.files} files`);
    assert.match(loaded.commit ?? "", /^[0-9a-f]{40}$/);
    assert.ok(fs.existsSync(path.join(workFolder(project), "payloads", "octocat-hello-world", "README")));
    assert.match(payloadsForModel(project).text, /octocat-hello-world is octocat\/Hello-World/);
  });

  await tryIt("a repository that isn't there is said to be missing", async () => {
    await assert.rejects(loadPayload(project, "octocat/this-repository-does-not-exist-1a2b3c"), (e) => e.name === "PersonError" && e.status === 404);
  });

  assert.ok(asked.length >= 2, "something was asked");
  const signedIn = asked.filter((a) => a.signedIn);
  if (signedIn.length) {
    failed = true;
    console.log(`  FAIL  a request carried a sign-in: ${signedIn.map((a) => new URL(a.url).pathname).join(", ")}`);
  } else console.log(`  ok    none of the ${asked.length} requests carried a key or a token${had.length ? `, though ${had.join(" and ")} ${had.length === 1 ? "is" : "are"} set here` : ""}`);

  if (failed) await note("error", `The real GitHub didn't answer as expected on ${where}`, "See this step's log for which part.");
  else if (tooOften.length) await note("notice", `The real GitHub was busy for ${where}`, `GitHub said this machine's address had asked too often for: ${tooOften.join("; ")}. The rest passed. Nothing is wrong with the app: these machines share an address.`);
  else await note("notice", `The real GitHub answered on ${where}`, `Without a sign-in: a search of one topic (${top?.full} is at the top, with ${top?.stars.toLocaleString("en")} stars) and one repository loaded.`);
} finally {
  fs.rmSync(home, { recursive: true, force: true });
}
console.log(failed ? "\nFailed." : "\nAll good.");
process.exit(failed ? 1 : 0);
