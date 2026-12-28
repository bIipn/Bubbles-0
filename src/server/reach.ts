import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { realOf } from "./files.ts";

// What a command could reach, judged from its words alone.
//
// A model's tool asks before it runs a command, and the question shows the
// command. Two things are decided here before anyone is asked:
//
//  "private"  The command names a place where sign-ins and keys are kept, by
//             whatever path leads there: straight, through a link, through a
//             pattern such as .a*, or after a cd. It is refused, and nobody is
//             asked, because a person who is shown `cat link.json` can't know
//             where the link goes.
//  "inside"   Every word of it is understood, it only looks, and everything it
//             names is in a folder the answer may read. Where a tool leaves the
//             choice to this app, such a command may run without a question.
//  "unsure"   Anything else. The person is asked.
//
// It is deliberately narrow. A command it doesn't fully understand is "unsure",
// never "inside". It reads nothing but folder listings and where links lead.

export type Reach = "inside" | "private" | "unsure";

export interface Reaching {
  /** The project's folder, which the command may read and usually starts in. */
  folder: string;
  /** Where it starts, when that is somewhere else. */
  from?: string;
  /** Other folders it may read. */
  look?: string[];
  /** True for a place where sign-ins and keys are kept. */
  kept: (full: string) => boolean;
  /** The person's own folder, which ~ stands for. */
  home?: string;
  /** A command for Windows: PowerShell's names for things, and \ between folders. */
  windows?: boolean;
  /** Names are matched whatever their capitals, as Mac and Windows disks do. */
  caseless?: boolean;
}

interface Word {
  text: string;
  /** It has a *, ? or [ outside quotes, which the shell fills in with file names. */
  glob: boolean;
}

/** Signs that a command does more than its words say, when they stand outside quotes. */
const MORE_THAN_WORDS = new Set(["$", "`", "(", ")", "{", "}", "<", ">", "!", "#", "\n", "\r"]);

/**
 * Cuts a command into its simple commands, and those into words, the way a
 * shell would. `odd` is true when something in it can't be read that simply:
 * a variable, a command inside a command, a redirect, an escape.
 */
export function wordsOf(command: string, windows = false): { commands: Word[][]; odd: boolean } {
  const commands: Word[][] = [[]];
  let odd = false;
  let word: Word | undefined;
  let quote = "";
  const end = () => {
    if (word) commands.at(-1)!.push(word);
    word = undefined;
  };
  for (let i = 0; i < command.length; i++) {
    const c = command[i]!;
    if (quote) {
      if (c === quote) quote = "";
      // Inside double quotes a shell still fills in variables and commands, and \ changes what follows.
      else if (quote === '"' && (c === "$" || c === "`" || (c === "\\" && !windows))) odd = true;
      else word!.text += c;
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      word ??= { text: "", glob: false };
      continue;
    }
    if (c === " " || c === "\t") {
      end();
      continue;
    }
    if (c === "|" || c === "&" || c === ";") {
      end();
      const two = command.slice(i, i + 2);
      if (two === "&&" || two === "||") i++;
      else if (c === "&") odd = true; // Left running in the background.
      commands.push([]);
      continue;
    }
    if (MORE_THAN_WORDS.has(c) || (c === "\\" && !windows) || (windows && (c === "%" || c === "@" || c === "^"))) odd = true;
    word ??= { text: "", glob: false };
    if (c === "*" || c === "?" || c === "[") word.glob = true;
    word.text += c;
  }
  if (quote) odd = true;
  end();
  return { commands: commands.filter((words) => words.length > 0), odd };
}

/** A file-name pattern as a rule for one name. Nothing when it has no closing bracket to go on. */
function nameRule(pattern: string, caseless: boolean): RegExp {
  let rule = "";
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i]!;
    if (c === "*") rule += ".*";
    else if (c === "?") rule += ".";
    else if (c === "[" && pattern.indexOf("]", i + 2) !== -1) {
      const close = pattern.indexOf("]", i + 2);
      const inside = pattern.slice(i + 1, close);
      rule += `[${inside.startsWith("!") ? `^${inside.slice(1)}` : inside}]`.replace(/\\/g, "\\\\");
      i = close;
    } else rule += c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  try {
    return new RegExp(`^${rule}$`, caseless ? "i" : "");
  } catch {
    // A pattern this can't make sense of matches every name, which errs on the careful side.
    return /^/;
  }
}

/** The most file names a pattern is followed to. Past that, the command is left for the person to judge. */
const MOST = 400;

/**
 * Every file a pattern stands for, as the shell would fill it in. Names that
 * start with a dot are included, which a shell usually leaves out: more to
 * look at, never less. Nothing when the pattern is of a kind this doesn't follow.
 */
export function filesFor(pattern: string, from: string, caseless: boolean): string[] | undefined {
  // "**" goes down every folder, and ".." after a pattern depends on where a link leads: neither is followed.
  if (pattern.includes("**") || pattern.split(/[\\/]/).includes("..")) return undefined;
  const full = path.resolve(from, pattern);
  const root = path.parse(full).root;
  let found = [root];
  for (const part of full.slice(root.length).split(path.sep)) {
    if (part === "") continue;
    if (!/[*?[]/.test(part)) {
      found = found.map((dir) => path.join(dir, part));
      continue;
    }
    const rule = nameRule(part, caseless);
    const next: string[] = [];
    for (const dir of found) {
      let names: string[];
      try {
        names = fs.readdirSync(/*turbopackIgnore: true*/ dir);
      } catch {
        continue;
      }
      for (const name of names) if (rule.test(name)) next.push(path.join(dir, name));
      if (next.length > MOST) return undefined;
    }
    found = next;
  }
  // With nothing to fill it in, a shell hands the pattern over as it is written.
  return found.length ? found : [full];
}

/**
 * Where a path leads, going through it the way the system does when a file is
 * opened: ".." steps up from where a link really is, not from where it was
 * written. Windows is the exception. It takes ".." off the written path first.
 */
export function leadsTo(from: string, name: string, windows = false): string {
  if (windows) return path.resolve(from, name);
  let at = path.isAbsolute(name) ? path.parse(name).root : from;
  for (const part of name.split("/")) {
    if (part === "" || part === ".") continue;
    at = part === ".." ? path.dirname(realOf(at)) : path.join(at, part);
  }
  return at;
}

// Programs that only show what they are pointed at. Anything not here is left
// for the person, also when the model's tool takes it for harmless: a program
// can give away a sign-in without a file being named (printenv, gh auth token).
const LOOKS = new Set([
  ..."ls dir cat head tail wc nl tac sort uniq cut tr grep egrep fgrep rg find pwd echo printf true false date whoami hostname uname id which stat file du df tree diff cmp".split(" "),
  ..."basename dirname realpath readlink md5sum sha1sum sha256sum sha512sum shasum cksum od xxd hexdump strings git".split(" "),
]);
const LOOKS_WINDOWS = new Set([
  ..."get-childitem gci dir ls get-content gc cat type select-string sls findstr get-location gl pwd test-path get-item gi resolve-path rvpa".split(" "),
  ..."write-output echo write-host measure-object measure sort-object sort select-object select get-date hostname whoami get-filehash format-list fl format-table ft out-string git tree".split(" "),
]);
/** On Windows, the ones that read what is in a file. After a |, they read whatever files they are handed. */
const READS_WINDOWS = new Set("get-content gc cat type select-string sls findstr get-filehash".split(" "));

const GOES_TO = new Set(["cd", "pushd", "chdir", "set-location", "sl"]);

// Ways of asking these programs for more than a look: following links as they
// go down a folder, running another program, writing a file, or taking the
// names of the files to read from somewhere this can't see.
const MORE: Record<string, RegExp> = {
  grep: /^(-[A-Za-z]*R[A-Za-z]*|--dereference-recursive)$/,
  rg: /^(-[A-Za-z]*[Lz][A-Za-z]*|--follow|--search-zip|--pre(-glob)?(=.*)?|--hostname-bin(=.*)?)$/,
  find: /^-(L|H|follow|exec|execdir|ok|okdir|delete|fprint|fprint0|fprintf|fls|files0-from)$/,
  sort: /^(-o.*|-T.*|--output(=.*)?|--compress-program(=.*)?|--files0-from(=.*)?|--temporary-directory(=.*)?)$/,
  wc: /^--files0-from(=.*)?$/,
  du: /^--files0-from(=.*)?$/,
  diff: /^(-[A-Za-z]*r[A-Za-z]*|--recursive|--from-file(=.*)?|--to-file(=.*)?)$/,
  file: /^(-[A-Za-z]*f[A-Za-z]*|--files-from(=.*)?)$/,
  tree: /^(-o|-l|--fromfile)$/,
  date: /^(-s|--set(=.*)?)$/,
  xxd: /^-[A-Za-z]*r[A-Za-z]*$/,
  hostname: /^[^-]/,
  git: /^(-c|-C|-o|-O.*|--config-env(=.*)?|--exec-path(=.*)?|--git-dir(=.*)?|--work-tree(=.*)?|--output(=.*)?|--ext-diff|--textconv|--open-files-in-pager.*)$/,
  "get-content": /^-(stream|wait)$/i,
  "get-childitem": /^-followsymlink$/i,
};
for (const same of ["egrep", "fgrep"]) MORE[same] = MORE.grep!;
for (const [alias, of] of [["gc", "get-content"], ["cat", "get-content"], ["type", "get-content"], ["gci", "get-childitem"], ["dir", "get-childitem"], ["ls", "get-childitem"]] as const) MORE[`windows ${alias}`] = MORE[of]!;

/** What git is asked to do that shows settings, which can hold a sign-in, or that isn't a look. */
const GIT_NOT_A_LOOK = new Set(["config", "credential", "var", "help", "daemon", "credential-cache", "credential-store"]);

/** A program asked only for its version says nothing about any file. */
const ONLY_VERSION = /^(--version|-V|-v|version)$/;

export function reachOf(command: string, o: Reaching): Reach {
  const windows = o.windows ?? false;
  const caseless = o.caseless ?? process.platform !== "linux";
  const home = o.home ?? os.homedir();
  const sep = windows ? /[\\/]/ : /\//;
  const { commands, odd } = wordsOf(command, windows);

  let unsure = odd;
  let secret = false;
  // Where the command is by now: where that really is, and the path as the shell knows it. Unknown after a cd
  // that can't be followed.
  let here: string | undefined = realOf(o.from ?? o.folder);
  let written: string | undefined = path.resolve(o.from ?? o.folder);
  const allowed = [o.folder, ...(o.look ?? [])].map(realOf);
  const within = (real: string): boolean =>
    allowed.some((dir) => {
      const rel = path.relative(dir, real);
      return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
    });

  /** One place a word names. */
  const check = (full: string): void => {
    const real = realOf(full);
    if (o.kept(full) || o.kept(real)) secret = true;
    else if (!within(real)) unsure = true;
  };

  /** The places a word names, when it names any. */
  const look = (word: Word): void => {
    let text = word.text;
    if (text === "" || text === "-") return;
    if (text.startsWith("-")) {
      // --from=there carries a place of its own. A place glued to a short flag can't be told from the flag.
      const equals = text.indexOf("=");
      if (equals === -1) {
        if (sep.test(text)) unsure = true;
        return;
      }
      text = text.slice(equals + 1);
      if (text === "") return;
    }
    // On Windows several files can be named in one word, with commas between.
    const names = windows ? text.split(",").filter(Boolean) : [text];
    for (let name of names) {
      if (name === "~" || /^~[\\/]/.test(name)) name = path.join(home, name.slice(1));
      else if (name.startsWith("~")) {
        unsure = true; // Someone else's own folder.
        continue;
      }
      if (windows) {
        // Git's shell writes C:\Users as /c/Users.
        const drive = name.match(/^\/([A-Za-z])(\/.*)?$/);
        if (drive) name = `${drive[1]}:${drive[2] ?? "/"}`;
        // Env:, HKLM: and the like aren't folders, and a second colon names a stream inside a file.
        if (/^[A-Za-z]{2,}:/.test(name) || name.indexOf(":", 2) !== -1) {
          unsure = true;
          continue;
        }
      }
      const isPlace = sep.test(name) || name === "." || name === ".." || word.glob || path.isAbsolute(name) || (here !== undefined && fs.existsSync(/*turbopackIgnore: true*/ path.join(here, name)));
      if (!isPlace) continue;
      if (here === undefined && !path.isAbsolute(name)) {
        unsure = true;
        continue;
      }
      const from = here ?? path.parse(path.resolve(name)).root;
      if (!word.glob) {
        check(leadsTo(from, name, windows));
        continue;
      }
      const files = filesFor(name, from, caseless);
      if (!files) unsure = true;
      else files.forEach(check);
    }
  };

  commands.forEach((words, at) => {
    const [first, ...rest] = words as [Word, ...Word[]];
    const program = windows ? first.text.toLowerCase().replace(/\.(exe|cmd|bat|ps1)$/, "") : first.text;

    if (GOES_TO.has(program)) {
      const flag = (w: Word): boolean => w.text.startsWith("-") && !sep.test(w.text);
      const to = rest.filter((w) => !flag(w));
      const target = to[0];
      // PowerShell names the folder with -Path. Any other flag changes what cd does.
      const plainFlags = rest.filter(flag).every((w) => windows && /^-(path|literalpath)$/i.test(w.text));
      let name = target?.text ?? "";
      if (name === "~" || /^~[\\/]/.test(name)) name = path.join(home, name.slice(1));
      // Anything but one plain folder, and where it ends up isn't known any more.
      if (to.length !== 1 || !target || target.glob || !plainFlags || name.startsWith("~") || (here === undefined && !path.isAbsolute(name))) {
        rest.forEach(look);
        unsure = true;
        here = written = undefined;
        return;
      }
      // A shell goes by the path as it is written, so "linked/.." brings it back. The system goes by where a link
      // really is. Both are looked at, and when they part ways nothing is taken for granted from there on.
      const asWritten = path.resolve(written ?? here ?? "", name);
      const asOpened = leadsTo(here ?? path.parse(asWritten).root, name, windows);
      check(asWritten);
      check(asOpened);
      const [one, other] = [realOf(asWritten), realOf(asOpened)];
      if (one === other && fs.existsSync(/*turbopackIgnore: true*/ one)) [here, written] = [one, asWritten];
      else {
        here = written = undefined;
        unsure = true;
      }
      return;
    }

    // A program run by its path, or picked by a pattern, isn't one of the known ones.
    const known = !sep.test(first.text) && !first.glob && (LOOKS.has(program) || (windows && LOOKS_WINDOWS.has(program)));
    const onlyVersion = /^[\w.+-]+$/.test(first.text) && rest.length === 1 && ONLY_VERSION.test(rest[0]!.text);
    if (!known && !onlyVersion) unsure = true;
    if (sep.test(first.text) || first.glob) look(first);

    const more = (windows ? MORE[`windows ${program}`] : undefined) ?? MORE[program];
    if (more && rest.some((w) => more.test(w.text))) unsure = true;
    if (program === "git" && !onlyVersion) {
      const asked = rest.find((w) => !w.text.startsWith("-"));
      if (!asked || GIT_NOT_A_LOOK.has(asked.text)) unsure = true;
    }
    // After a |, one that reads files reads the ones it is handed, which aren't named here.
    if (windows && at > 0 && READS_WINDOWS.has(program)) unsure = true;
    rest.forEach(look);
  });

  return secret ? "private" : unsure || commands.length === 0 ? "unsure" : "inside";
}
