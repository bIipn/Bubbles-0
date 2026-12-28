// Seeing and working a Mac or Windows screen. Moving the mouse and pressing keys
// takes a small native library there, and on a Mac the picture comes from Apple's
// own screenshot tool, because newer systems no longer let a library take it.
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { OURS } from "./ours.mjs";

const run = promisify(execFile);
const require = createRequire(import.meta.url);
const MAC = process.platform === "darwin";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const MODIFIER = { shift: "shift", control: "control", alt: "alt", meta: MAC ? "cmd" : "win" };
const KEY = { enter: "return" };

export async function open() {
  if (!MAC && process.arch !== "x64") throw new Error("Working this computer isn't possible yet on Windows with an ARM chip. The browser is.");
  const lib = require(MAC ? "@nut-tree-fork/libnut-darwin/build/Release/libnut.node" : "@nut-tree-fork/libnut-win32/build/Release/libnut.node");
  // That library only types plain English letters on Windows. This one types anything. It's kept beside this file: see vendor/README.md.
  const writer = MAC ? undefined : require("./vendor/robotjs-win32-x64.node");
  lib.setMouseDelay(8);
  lib.setKeyboardDelay(6);
  const dir = MAC ? await fs.mkdtemp(path.join(os.tmpdir(), "bubbles-screen-")) : "";

  const pointer = async () => lib.getMousePos();
  return {
    size: async () => lib.getScreenSize(),
    pointer,
    async shot(most) {
      if (!MAC) {
        const b = lib.captureScreen();
        return { pixels: b.image, width: b.width, height: b.height, stride: b.byteWidth };
      }
      const [full, small] = [path.join(dir, "full.jpg"), path.join(dir, "small.jpg")];
      // -x: no sound, -C: with the pointer, -m: the main screen
      await run("/usr/sbin/screencapture", ["-x", "-C", "-m", "-t", "jpg", full]);
      await run("/usr/bin/sips", ["-Z", String(most), "-s", "formatOptions", "70", full, "--out", small]);
      const jpeg = await fs.readFile(small);
      return { jpeg, ...sizeOf(jpeg) };
    },
    async move(x, y) {
      lib.moveMouse(x, y);
      await wait(30);
      // Without permission a Mac ignores this without a word. The pointer not being there is how it shows.
      const at = await pointer();
      if (MAC && (Math.abs(at.x - x) > 3 || Math.abs(at.y - y) > 3)) throw Object.assign(new Error("macOS hasn't let Bubbles use the mouse and keyboard yet."), { needs: "accessibility" });
    },
    button: async (name, down) => lib.mouseToggle(down ? "down" : "up", name),
    drag: async (x, y) => lib.dragMouse(x, y),
    async click(name, count) {
      if (count === 2) lib.mouseClick(name, true);
      else for (let i = 0; i < count; i++) lib.mouseClick(name, false);
    },
    scroll: async (dx, dy) => lib.scrollMouse(Math.round(dx), Math.round(-dy)),
    async keys(modifiers, key) {
      const held = modifiers.map((m) => MODIFIER[m]);
      if (key === undefined) {
        const [last, ...rest] = held.reverse();
        if (last) lib.keyTap(last, rest);
        return;
      }
      lib.keyTap(KEY[key] ?? key, held);
    },
    async type(text) {
      await typeIt(text);
      // The keys are handed to the system at once, and a busy program takes them in at its own speed.
      // A picture taken right away would show half of it, so it waits about as long as that takes.
      await wait(Math.min(2500, 60 + text.length * 25));
    },
    front,
    active,
    activate: async (id) => lib.focusWindow(id),
    next,
    titleAt,
    close: () => (dir ? fs.rm(dir, { recursive: true, force: true }) : undefined),
  };

  async function typeIt(text) {
    let before;
    // Return is a key, not a character, so each line is typed on its own.
    for (const part of text.replace(/\r\n/g, "\n").split(/([\n\t]|\p{Extended_Pictographic}[\uFE0F\u200D\p{Extended_Pictographic}\p{Emoji_Modifier}]*)/u)) {
      if (part === "\n") lib.keyTap("return", []);
      else if (part === "\t") lib.keyTap("tab", []);
      else if (writer) {
        for (let i = 0; i < part.length; i++) {
          const letter = part.charCodeAt(i);
          // This sends each letter as a key going down that never comes up, and Windows takes the same one
          // twice in a row for a single press: on a real PC "Hello" arrived as "Helo". A pause tells them apart.
          if (letter === before) await wait(70);
          writer.unicodeTap(letter);
          before = letter;
          await wait(4);
        }
        continue;
      } else if (/[\u{10000}-\u{10FFFF}]/u.test(part)) await paste(part);
      else if (part) lib.typeString(part);
      before = undefined;
    }
  }

  async function front() {
    try {
      return lib.getWindowTitle(lib.getActiveWindow()) ?? "";
    } catch {
      return "";
    }
  }
  async function active() {
    const id = lib.getActiveWindow();
    return { id, title: lib.getWindowTitle(id) ?? "" };
  }

  /** The window that is the furthest in front, leaving out the ones with such a title. */
  async function next(not) {
    if (MAC) {
      try {
        return (await macWindows()).find((w) => w.layer === 0 && w.owner !== "Bubbles" && w.title && !not.test(w.title) && w.width > 120 && w.height > 80)?.id;
      } catch {
        // The library's own list will do.
      }
    }
    try {
      return lib.getWindows().find((w) => {
        const title = lib.getWindowTitle(w);
        const r = lib.getWindowRect(w);
        return title && !not.test(title) && r.width > 120 && r.height > 80;
      });
    } catch {
      return undefined;
    }
  }

  /** The title of the window a click at this spot would land in. */
  async function titleAt(x, y) {
    if (MAC) {
      try {
        for (const w of await macWindows(x, y)) {
          // This app's own windows, the bar included, whatever they are called and however far up they float.
          if (w.owner === "Bubbles" || OURS.test(w.title)) return OURS.test(w.title) ? w.title : "👀 Bubbles";
          // Another app's ordinary window lies over what is behind it. The Dock, the menu bar and
          // Notification Center each lie over the whole screen, see-through, so they are looked past.
          if (w.layer === 0) return w.title || w.owner;
        }
        return "";
      } catch {
        // The library's own list will do.
      }
    }
    try {
      // Both systems list their windows from front to back.
      for (const w of lib.getWindows()) {
        const r = lib.getWindowRect(w);
        const title = lib.getWindowTitle(w);
        if (title && r.width > 1 && r.height > 1 && x >= r.x && y >= r.y && x < r.x + r.width && y < r.y + r.height) return title;
      }
    } catch {
      // A window can close while they're being looked at.
    }
    return "";
  }
}

/**
 * Every window on a Mac's screen, from the front to the back, with which app it belongs to and which
 * layer it is on (0 for an ordinary window). With a spot, only the windows under it. The library that
 * moves the mouse can't tell an app's window from the Dock's, which covers the whole screen.
 */
async function macWindows(x, y) {
  const script = `ObjC.import("CoreGraphics");
function run(argv) {
  const all = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionOnScreenOnly | $.kCGWindowListExcludeDesktopElements, 0)));
  const at = argv.length ? argv.map(Number) : null;
  const under = (b) => !at || (at[0] >= b.X && at[1] >= b.Y && at[0] < b.X + b.Width && at[1] < b.Y + b.Height);
  return JSON.stringify(all.filter((w) => w.kCGWindowBounds && under(w.kCGWindowBounds)).map((w) => ({ id: w.kCGWindowNumber, layer: w.kCGWindowLayer, owner: w.kCGWindowOwnerName || "", title: w.kCGWindowName || "", width: w.kCGWindowBounds.Width, height: w.kCGWindowBounds.Height })));
}`;
  const { stdout } = await run("/usr/bin/osascript", ["-l", "JavaScript", "-e", script, ...(x === undefined ? [] : [String(Math.round(x)), String(Math.round(y))])], { timeout: 6000 });
  return JSON.parse(stdout);
}

/** Emoji can't be typed key by key on a Mac, so they go by way of the clipboard, which gets its text back after. */
async function paste(text) {
  const env = { ...process.env, LANG: "en_US.UTF-8" };
  const copy = (value) =>
    new Promise((ok, no) => {
      const child = execFile("/usr/bin/pbcopy", { env }, (e) => (e ? no(e) : ok()));
      child.stdin.end(value);
    });
  const before = await run("/usr/bin/pbpaste", { env }).then((r) => r.stdout, () => "");
  await copy(text);
  require("@nut-tree-fork/libnut-darwin/build/Release/libnut.node").keyTap("v", ["cmd"]);
  await wait(250);
  if (before) await copy(before);
}

/** A JPEG says how big it is a little way in. */
function sizeOf(jpeg) {
  for (let i = 2; i < jpeg.length - 9; ) {
    if (jpeg[i] !== 0xff) return { width: 0, height: 0 };
    const kind = jpeg[i + 1];
    if (kind >= 0xc0 && kind <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(kind)) return { width: jpeg.readUInt16BE(i + 7), height: jpeg.readUInt16BE(i + 5) };
    i += 2 + jpeg.readUInt16BE(i + 2);
  }
  return { width: 0, height: 0 };
}

/** What a Mac still has to be told, in System Settings. Undefined when it can't be found out. */
export async function missing() {
  if (!MAC) return [];
  const script = 'ObjC.import("ApplicationServices"); ObjC.import("CoreGraphics"); JSON.stringify([Boolean($.AXIsProcessTrusted()), Boolean($.CGPreflightScreenCaptureAccess())])';
  try {
    const { stdout } = await run("/usr/bin/osascript", ["-l", "JavaScript", "-e", script], { timeout: 8000 });
    const [mouse, screen] = JSON.parse(stdout);
    return [...(screen ? [] : ["screen"]), ...(mouse ? [] : ["accessibility"])];
  } catch {
    return undefined;
  }
}
