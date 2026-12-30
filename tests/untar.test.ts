// Unpacking an archive that came from the internet: what is written, and above all
// what is not. Run with: npm test
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { entry, header, notes, tar } from "./tar.mjs";

const { safeParts, untar } = await import("../src/server/untar.ts");

const home = fs.mkdtempSync(path.join(os.tmpdir(), "bubbles-untar-"));
after(() => fs.rmSync(home, { recursive: true, force: true }));

const ROOMY = { files: 1000, bytes: 10_000_000, file: 1_000_000, read: 100_000_000 };
let n = 0;
/** A fresh folder inside one of its own, so that anything written beside it shows. */
function place(): { dest: string; around: string } {
  const around = path.join(home, `case-${++n}`);
  const dest = path.join(around, "into");
  fs.mkdirSync(dest, { recursive: true });
  return { dest, around };
}
/** Hands the archive over in pieces of an awkward size, as a download does. */
async function* pieces(data: Buffer, size = 700): AsyncGenerator<Uint8Array> {
  for (let at = 0; at < data.length; at += size) yield data.subarray(at, at + size);
}
function listing(dir: string, under = ""): string[] {
  return fs.readdirSync(path.join(dir, under), { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? listing(dir, path.join(under, d.name)) : [path.join(under, d.name).split(path.sep).join("/")])).sort();
}

test("ordinary files land under the folder, without the archive's own top folder", async () => {
  const { dest } = place();
  const got = await untar(
    pieces(tar(notes({ comment: "a".repeat(40) }, "g"), entry({ name: "repo-abc/", type: "5" }), entry({ name: "repo-abc/README.md", data: "hello\n" }), entry({ name: "repo-abc/src/main.py", data: "print(1)\n" }))),
    dest,
    ROOMY,
  );
  assert.deepEqual(listing(dest), ["README.md", "src/main.py"]);
  assert.equal(fs.readFileSync(path.join(dest, "src/main.py"), "utf8"), "print(1)\n");
  assert.deepEqual(got, { files: 2, bytes: 15, skipped: 0, partial: false, commit: "a".repeat(40) });
});

test("it reads the same whatever size the pieces come in", async () => {
  const data = tar(entry({ name: "r/a.txt", data: "a".repeat(1500) }), entry({ name: "r/b.txt", data: "" }), entry({ name: "r/c.txt", data: "c".repeat(512) }));
  for (const size of [1, 7, 511, 512, 513, 100_000]) {
    const { dest } = place();
    const got = await untar(pieces(data, size), dest, ROOMY);
    assert.deepEqual([got.files, got.bytes, got.partial], [3, 2012, false], `pieces of ${size}`);
    assert.equal(fs.readFileSync(path.join(dest, "c.txt"), "utf8"), "c".repeat(512));
    assert.equal(fs.statSync(path.join(dest, "b.txt")).size, 0);
  }
});

test("nothing it writes can be run, whatever the archive says", { skip: process.platform === "win32" }, async () => {
  const { dest } = place();
  await untar(pieces(tar(entry({ name: "r/install.sh", data: "#!/bin/sh\nrm -rf ~\n", mode: 0o777 }))), dest, ROOMY);
  assert.equal(fs.statSync(path.join(dest, "install.sh")).mode & 0o111, 0);
});

test("a name that climbs out, starts at the top of the disk, or hides a backslash is left out", async () => {
  const { dest, around } = place();
  const got = await untar(
    pieces(
      tar(
        entry({ name: "r/ok.txt", data: "ok" }),
        entry({ name: "r/../../up.txt", data: "no" }),
        entry({ name: "r/a/../../../up2.txt", data: "no" }),
        entry({ name: "/abs.txt", data: "no" }),
        entry({ name: "r/back\\..\\..\\slash.txt", data: "no" }),
        entry({ name: "..", data: "no" }),
        entry({ name: "r/./dot.txt", data: "no" }),
      ),
    ),
    dest,
    ROOMY,
  );
  assert.deepEqual(listing(around), ["into/ok.txt"]);
  assert.equal(got.files, 1);
  assert.equal(got.skipped, 6);
});

test("links, devices and pipes are never made", async () => {
  const { dest, around } = place();
  const got = await untar(
    pieces(
      tar(
        entry({ name: "r/soft", type: "2", link: "/etc/passwd" }),
        entry({ name: "r/hard", type: "1", link: "r/real.txt" }),
        entry({ name: "r/device", type: "3" }),
        entry({ name: "r/pipe", type: "6" }),
        entry({ name: "r/real.txt", data: "real" }),
      ),
    ),
    dest,
    ROOMY,
  );
  assert.deepEqual(listing(around), ["into/real.txt"]);
  assert.equal(got.skipped, 4);
  for (const name of fs.readdirSync(dest)) assert.ok(fs.lstatSync(path.join(dest, name)).isFile());
});

test("names that Windows can't keep are left out on every system, and so is a .git folder", async () => {
  const { dest } = place();
  const got = await untar(
    pieces(
      tar(
        entry({ name: "r/con.txt", data: "x" }),
        entry({ name: "r/NUL", data: "x" }),
        entry({ name: "r/what?.txt", data: "x" }),
        entry({ name: "r/ends-in-dot.", data: "x" }),
        entry({ name: "r/.git/config", data: "x" }),
        entry({ name: "r/.github/workflows/ci.yml", data: "x" }),
      ),
    ),
    dest,
    ROOMY,
  );
  assert.deepEqual(listing(dest), [".github/workflows/ci.yml"]);
  assert.equal(got.skipped, 5);
});

test("the first of two files with one name stays, and nothing is written over", async () => {
  const { dest } = place();
  fs.writeFileSync(path.join(dest, "there.txt"), "was here");
  const got = await untar(pieces(tar(entry({ name: "r/there.txt", data: "new" }), entry({ name: "r/twice.txt", data: "first" }), entry({ name: "r/twice.txt", data: "second" }), entry({ name: "r/twice.txt/inside", data: "x" }))), dest, ROOMY);
  assert.equal(fs.readFileSync(path.join(dest, "there.txt"), "utf8"), "was here");
  assert.equal(fs.readFileSync(path.join(dest, "twice.txt"), "utf8"), "first");
  assert.deepEqual([got.files, got.skipped], [1, 3]);
});

test("long names are read both ways an archive writes them", async () => {
  const { dest } = place();
  const long = `r/${"deep/".repeat(40)}file.txt`;
  const gnu = `r/${"other/".repeat(30)}gnu.txt`;
  await untar(
    pieces(
      tar(
        notes({ path: long }),
        entry({ name: "short", data: "pax" }),
        entry({ name: "././@LongLink", type: "L", data: `${gnu}\0` }),
        entry({ name: "short", data: "gnu" }),
        // The older way: the folders in one field and the name in another.
        entry({ name: "name.txt", prefix: "r/in/prefix", data: "prefix" }),
        // And a note only speaks for the one file after it.
        entry({ name: "r/plain.txt", data: "plain" }),
      ),
    ),
    dest,
    ROOMY,
  );
  assert.equal(fs.readFileSync(path.join(dest, "deep/".repeat(40), "file.txt"), "utf8"), "pax");
  assert.equal(fs.readFileSync(path.join(dest, "other/".repeat(30), "gnu.txt"), "utf8"), "gnu");
  assert.equal(fs.readFileSync(path.join(dest, "in/prefix/name.txt"), "utf8"), "prefix");
  assert.equal(fs.readFileSync(path.join(dest, "plain.txt"), "utf8"), "plain");
});

test("a long name in a note can't climb out either", async () => {
  const { dest, around } = place();
  await untar(pieces(tar(notes({ path: "r/../../../out.txt" }), entry({ name: "r/in.txt", data: "x" }), entry({ name: "././@LongLink", type: "L", data: "/abs/out.txt\0" }), entry({ name: "r/in2.txt", data: "x" }))), dest, ROOMY);
  assert.deepEqual(listing(around), []);
});

test("a file over the limit is left out, and the ones after it are still read", async () => {
  const { dest } = place();
  const got = await untar(pieces(tar(entry({ name: "r/a.txt", data: "a" }), entry({ name: "r/big.bin", data: Buffer.alloc(5000, 1) }), entry({ name: "r/b.txt", data: "b" })), 900), dest, { ...ROOMY, file: 4000 });
  assert.deepEqual(listing(dest), ["a.txt", "b.txt"]);
  assert.deepEqual([got.files, got.skipped, got.partial], [2, 1, false]);
});

test("it stops at the number of files, and at the number of bytes, and says it isn't whole", async () => {
  const many = tar(...Array.from({ length: 10 }, (_, i) => entry({ name: `r/${i}.txt`, data: "x".repeat(100) })));
  const a = place();
  const byCount = await untar(pieces(many), a.dest, { ...ROOMY, files: 4 });
  assert.deepEqual([byCount.files, byCount.partial, listing(a.dest).length], [4, true, 4]);
  const b = place();
  const bySize = await untar(pieces(many), b.dest, { ...ROOMY, bytes: 350 });
  assert.deepEqual([bySize.files, bySize.bytes, bySize.partial], [3, 300, true]);
  // However much it claims to hold, only so much is read.
  const c = place();
  const byRead = await untar(pieces(tar(entry({ name: "r/a.txt", data: "a" }), entry({ name: "r/skipped.bin", data: Buffer.alloc(20_000) }), entry({ name: "r/b.txt", data: "b" }))), c.dest, { ...ROOMY, file: 100, read: 5000 });
  assert.deepEqual([byRead.files, byRead.partial], [1, true]);
});

test("a download that ends early gives what came, marked as not whole", async () => {
  const whole = tar(entry({ name: "r/a.txt", data: "a" }), entry({ name: "r/b.txt", data: "b".repeat(3000) }));
  for (const cut of [1024 + 200, 1024 + 512 + 1000, whole.length - 1024]) {
    const { dest } = place();
    const got = await untar(pieces(whole.subarray(0, cut)), dest, ROOMY);
    assert.equal(got.partial, true, `cut at ${cut}`);
    assert.ok(fs.existsSync(path.join(dest, "a.txt")));
  }
});

test("a file that claims to be bigger than what follows doesn't hang or spill", async () => {
  const { dest, around } = place();
  const got = await untar(pieces(Buffer.concat([header({ name: "r/liar.txt", size: 50_000 }), Buffer.from("short")])), dest, ROOMY);
  assert.deepEqual([got.files, got.partial], [0, true]);
  assert.deepEqual(listing(around), []);
});

test("a header that doesn't add up is refused, in words for a person", async () => {
  const { dest } = place();
  const bad = entry({ name: "r/a.txt", data: "a" });
  bad[0] = 90;
  await assert.rejects(untar(pieces(tar(bad)), dest, ROOMY), (e: Error) => e.name === "PersonError" && /wasn't readable/.test(e.message));
});

test("a note that is absurdly long is passed over, not kept in memory", async () => {
  const { dest } = place();
  const got = await untar(pieces(tar(entry({ name: "PaxHeader", type: "x", data: Buffer.alloc(200_000, 65) }), entry({ name: "r/a.txt", data: "a" }))), dest, ROOMY);
  assert.deepEqual(listing(dest), ["a.txt"]);
  assert.equal(got.partial, false);
});

test("which names are safe to write", () => {
  assert.deepEqual(safeParts("repo-1/src/a.ts"), ["src", "a.ts"]);
  assert.deepEqual(safeParts("repo-1/dir/"), ["dir"]);
  assert.deepEqual(safeParts("repo-1/.env.example"), [".env.example"]);
  assert.deepEqual(safeParts("repo-1/名前.txt"), ["名前.txt"]);
  for (const bad of ["", "repo-1", "repo-1/", "/etc/passwd", "repo/../x", "repo/a/../../x", "repo/a\\b", "repo/a\0b", "repo/C:", "repo/a:b", "repo/aux", "repo/COM1.txt", "repo/x ", "repo/x.", "repo/.git/HEAD", "repo/.GIT/HEAD", `repo/${"a".repeat(201)}`, `repo/${"ab/".repeat(140)}x`]) {
    assert.equal(safeParts(bad), undefined, JSON.stringify(bad));
  }
});
