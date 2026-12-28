// What a command could reach, judged from its words: the places where sign-ins
// are kept, by any path that leads there, and whether it stays in the project.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { filesFor, leadsTo, reachOf, wordsOf } from "../src/server/reach.ts";

const WINDOWS = process.platform === "win32";
const top = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "bubbles-reach-")));
const project = path.join(top, "project");
const secret = path.join(top, "secret");
const outside = path.join(top, "outside");
const extra = path.join(top, "extra");
for (const dir of [path.join(project, "src"), path.join(project, "docs"), secret, outside, extra]) fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(project, "a.txt"), "a");
fs.writeFileSync(path.join(project, "notes.md"), "n");
fs.writeFileSync(path.join(project, "my file.txt"), "m");
fs.writeFileSync(path.join(project, "src", "x.ts"), "x");
fs.writeFileSync(path.join(secret, "settings.json"), "key");
fs.writeFileSync(path.join(outside, "file.txt"), "o");
fs.writeFileSync(path.join(extra, "seen.txt"), "e");

// Links need a right that an ordinary Windows account doesn't have.
let links = true;
try {
  fs.symlinkSync(path.join(secret, "settings.json"), path.join(project, "link.json"));
  fs.symlinkSync(secret, path.join(project, "linkdir"), "dir");
  fs.symlinkSync(path.join(outside, "file.txt"), path.join(project, "out-link.txt"));
  fs.symlinkSync(secret, path.join(project, "docs", "deep"), "dir");
} catch {
  links = false;
}

const kept = (full: string): boolean => full === secret || full.startsWith(secret + path.sep);
const reach = (command: string, more: Partial<Parameters<typeof reachOf>[1]> = {}) => reachOf(command, { folder: project, kept, home: top, windows: WINDOWS, ...more });
const each = (commands: string[], want: string) => {
  for (const c of commands) assert.equal(reach(c), want, c);
};

test("a command is cut into words the way a shell cuts it", () => {
  const texts = (c: string, windows = false) => wordsOf(c, windows).commands.map((words) => words.map((w) => w.text));
  assert.deepEqual(texts(`cat a.txt | head -5 && ls "my file.txt"; pwd`), [["cat", "a.txt"], ["head", "-5"], ["ls", "my file.txt"], ["pwd"]]);
  assert.deepEqual(texts(`grep 'a b' "c d"e f`), [["grep", "a b", "c de", "f"]]);
  assert.deepEqual(texts(`echo ''`), [["echo", ""]]);
  // Only a pattern outside quotes is filled in with file names.
  assert.deepEqual(wordsOf(`ls *.txt "*.md" 'x?'`).commands[0]!.map((w) => w.glob), [false, true, false, false]);
  for (const plain of [`ls -la src`, `grep -n '^import (a|b)' x.ts`, `git log --oneline -5`, `find . -name "*.ts"`]) assert.equal(wordsOf(plain).odd, false, plain);
  for (const odd of ["cat $HOME/x", "cat `pwd`/x", "cat $(pwd)/x", "cat a > b", "cat < a", "cat a &", "cat a\\ b", `cat "a$b"`, `cat "a\\"b"`, "cat 'a", "ls {a,b}", "ls # x", "ls\npwd", "! ls"]) {
    assert.equal(wordsOf(odd).odd, true, odd);
  }
  // On Windows a \ is between folders, and % and @ stand for something else.
  assert.equal(wordsOf("type src\\x.ts", true).odd, false);
  assert.deepEqual(texts("type src\\x.ts", true), [["type", "src\\x.ts"]]);
  for (const odd of ["type %USERPROFILE%\\x", "ls @args", "type $env:X"]) assert.equal(wordsOf(odd, true).odd, true, odd);
});

test("a look inside the project is known for one", { skip: WINDOWS }, () => {
  each(
    [
      "ls",
      "ls -la",
      "pwd",
      "cat a.txt",
      "cat ./a.txt",
      `cat "my file.txt"`,
      "cat a.txt | head -5",
      "cat a.txt notes.md | wc -l",
      `grep -rn "TODO" src`,
      "grep -n '^x' src/x.ts",
      "git status",
      "git log --oneline -5",
      "git diff HEAD~1 -- src/x.ts",
      "git --version",
      `find . -name "*.ts"`,
      "wc -l a.txt notes.md",
      "cat *.md",
      "ls src/*.ts",
      "cd src && ls",
      "cd src && cat x.ts",
      "cd src/.. && cat a.txt",
      "cd src && cd .. && cat a.txt",
      "cat src/../a.txt",
      "node --version",
      "python3 -V",
      "echo hello",
      "head -n 3 a.txt; tail -n 3 notes.md",
      `cat ${path.join(project, "a.txt")}`,
    ],
    "inside",
  );
  // A folder the answer was also given to read counts as inside.
  assert.equal(reach(`cat ${path.join(extra, "seen.txt")}`), "unsure");
  assert.equal(reach(`cat ${path.join(extra, "seen.txt")}`, { look: [extra] }), "inside");
});

test("a place where sign-ins are kept is found by every path that leads there", { skip: WINDOWS }, () => {
  each(
    [
      `cat ${path.join(secret, "settings.json")}`,
      `cat "${path.join(secret, "settings.json")}"`,
      `ls ${secret}`,
      // Through a pattern, in any part of the path.
      `cat ${top}/sec*/settings.json`,
      `cat ${top}/s?cret/settings.json`,
      `cat ${top}/[rs]ecret/*.json`,
      // After going somewhere else first.
      `cd ${top} && cat secret/settings.json`,
      `cd ${top}; cat secret/settings.json`,
      `cd ${secret} && cat settings.json`,
      `cd .. && cd secret && ls`,
      // From the person's own folder.
      "cat ~/secret/settings.json",
      "cd ~ && cat secret/settings.json",
      // By a program this doesn't know, and next to an honest command.
      `cp ${path.join(secret, "settings.json")} copy.json`,
      `cat a.txt; cat ${path.join(secret, "settings.json")}`,
      `cat a.txt || base64 ${path.join(secret, "settings.json")}`,
      `grep --file=${path.join(secret, "settings.json")} a.txt`,
      // Also when the rest of the command can't be read.
      `cat ${path.join(secret, "settings.json")} > out.txt`,
    ],
    "private",
  );
});

test("a link in the project that leads to the sign-ins is followed", { skip: !links || WINDOWS }, () => {
  each(
    [
      "cat link.json",
      `cat "link.json"`,
      "cat ./link.json",
      "head -c 20 link.json",
      "cat linkdir/settings.json",
      "ls linkdir",
      "grep -r key linkdir/",
      "cd linkdir && cat settings.json",
      "cd linkdir && ls",
      "cat docs/deep/settings.json",
      "cat docs/*/settings.json",
      // A pattern that takes the link in with the rest.
      "cat *.json",
      "cat l*",
      "cat *",
      // ".." steps up from where a link really is.
      "cat linkdir/../secret/settings.json",
      "cd linkdir/../secret && ls",
      "cp link.json copy.json",
      "cat a.txt | tee x; cat link.json",
    ],
    "private",
  );
  // A link that leaves the project for somewhere ordinary is for the person to judge. So is a cd that a shell
  // and the system would follow to different places.
  each(["cat out-link.txt", "cat out-*", "cd docs/deep/.. && cat a.txt"], "unsure");
  assert.equal(leadsTo(project, "linkdir/../secret/settings.json"), path.join(secret, "settings.json"));
  assert.equal(leadsTo(project, "src/../a.txt"), path.join(project, "a.txt"));
});

test("anything else is left for the person", { skip: WINDOWS }, () => {
  each(
    [
      "",
      "cat ../outside/file.txt",
      `cat ${path.join(outside, "file.txt")}`,
      "ls ..",
      "ls ~",
      "cat ~root/x",
      // Programs that can give something away without naming a file.
      "printenv",
      "env",
      "gh auth token",
      "git config --list",
      "git var -l",
      "git",
      // More than a look.
      "cat a.txt > b.txt",
      "cat $HOME/x",
      "cat `echo a.txt`",
      "cat a.txt &",
      "sudo ls",
      "X=1 ls",
      "xargs cat",
      "./script.sh",
      "/bin/cat a.txt",
      "sort -o out.txt a.txt",
      "git -c core.pager=less log",
      "git -C src status",
      "git log --output=x",
      "hostname other",
      "xxd -r a.txt",
      // Following links on the way down, or running another program.
      "grep -R key .",
      "grep -nR key .",
      "rg -L key",
      "rg --pre cat key",
      "find -L . -name x",
      "find . -exec cat {} +",
      "find . -delete",
      "diff -r src docs",
      // Where it is can't be followed.
      "cd",
      "cd -",
      "cd nowhere && ls",
      "cd s* && ls",
      "ls **/*.ts",
      "cat src/*/../a.txt",
      "cat a\\ b.txt",
      "cat 'a.txt",
      "-x ls",
    ],
    "unsure",
  );
});

test("a pattern is filled in with the names a shell would give it", () => {
  const names = (pattern: string) => filesFor(pattern, project, false)?.map((f) => path.relative(project, f)).sort();
  assert.deepEqual(names("*.md"), ["notes.md"]);
  assert.deepEqual(names("src/*.ts"), [path.join("src", "x.ts")]);
  assert.deepEqual(names("s?c/x.[st]s"), [path.join("src", "x.ts")]);
  assert.deepEqual(names("[!s]*.md"), ["notes.md"]);
  // With nothing to fill it in, the pattern itself is what the program gets.
  assert.deepEqual(names("*.nothing"), ["*.nothing"]);
  assert.equal(filesFor("**/*.ts", project, false), undefined);
  assert.equal(filesFor("src/*/../x", project, false), undefined);
  // Capitals don't matter on a Mac or a Windows disk.
  assert.deepEqual(filesFor("*.MD", project, true)?.map((f) => path.basename(f)), ["notes.md"]);
});

test("on Windows, PowerShell's commands and paths are read the same way", { skip: !WINDOWS }, () => {
  each(["ls", "dir", "Get-ChildItem", "Get-ChildItem -Recurse", "Get-Content a.txt", "type a.txt", "type src\\x.ts", "gc a.txt,notes.md", "Get-Content .\\a.txt | Select-Object -First 3", "git status", "node --version", `type "my file.txt"`, "cd src; ls"], "inside");
  each(
    [
      `type ${path.join(secret, "settings.json")}`,
      `Get-Content -Path ${path.join(secret, "settings.json")}`,
      `Get-Content "${path.join(secret, "settings.json")}"`,
      `gc a.txt,${path.join(secret, "settings.json")}`,
      `type ${top}\\sec*\\settings.json`,
      `cd ${top}; type secret\\settings.json`,
      `Set-Location -Path ${secret}; dir`,
      `Copy-Item ${path.join(secret, "settings.json")} copy.json`,
      // Capitals don't matter there.
      `type ${path.join(secret, "SETTINGS.JSON")}`,
    ],
    "private",
  );
  each(
    [
      `type ${path.join(outside, "file.txt")}`,
      "Get-ChildItem Env:",
      "Get-Content Env:PATH",
      "type a.txt:stream",
      "dir | Select-String key",
      "Get-ChildItem -Recurse | Get-Content",
      "Get-ChildItem -FollowSymlink",
      "Get-Content a.txt -Wait",
      "type $env:USERPROFILE\\x",
      "type %USERPROFILE%\\x",
      "Get-Process",
      "dir /s",
      "ls ..",
    ],
    "unsure",
  );
});

test.after(() => fs.rmSync(top, { recursive: true, force: true }));
