// npm run test:hands: the part that sees the screen and works the mouse and
// keyboard, on this computer's real screen, with a real browser window to try it
// on. For a Mac or a Windows computer. It moves the mouse and types, so run it
// when you aren't using the computer. (Linux has tests/computer.mjs, which uses
// a desktop of its own.)
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { createRequire } from "node:module";
import { promisify } from "node:util";

const require = createRequire(import.meta.url);
const jpeg = require("jpeg-js");
const { chromium } = require("playwright-core");
const run = promisify(execFile);
const MAC = process.platform === "darwin";
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const where = `${MAC ? "Mac" : "Windows"} ${os.arch()}`;

/** On GitHub, what was found is kept as a note on the run. */
const note = async (kind, title, text) => {
  if (!process.env.GITHUB_ACTIONS) return;
  const notes = await import("../scripts/notes.mjs");
  notes.note(kind, title, text);
};

function helper() {
  const child = spawn(process.execPath, [path.join(import.meta.dirname, "../helpers/computer/main.mjs")], { stdio: ["pipe", "pipe", "inherit"] });
  const waiting = new Map();
  readline.createInterface({ input: child.stdout }).on("line", (l) => {
    const { id, ...r } = JSON.parse(l);
    waiting.get(id)?.(r);
  });
  let count = 0;
  const ask = (r) => new Promise((ok) => (waiting.set(++count, ok), child.stdin.write(`${JSON.stringify({ id: count, ...r })}\n`)));
  const act = async (action, byModel = true, answered = false) => {
    const r = await ask({ do: "act", action, byModel, answered });
    await wait(200);
    return r;
  };
  return { ask, act, close: () => child.stdin.end() };
}

const { ask, act, close } = helper();
const lines = [];
let failures = 0;
const report = async (name, fn) => {
  try {
    await fn();
    lines.push(`ok    ${name}`);
  } catch (e) {
    failures++;
    lines.push(`FAIL  ${name}\n      ${String(e.message).split("\n").slice(0, 5).join("\n      ")}`);
  }
  console.log(`  ${lines.at(-1)}`);
};

const hello = await ask({ do: "hello" });
if (hello.error || !hello.screen) {
  console.log(`\nThe screen can't be used here: ${hello.error}\n`);
  await note("error", `The screen can't be worked on ${where}`, hello.error ?? "No screen was found.");
  process.exit(1);
}
console.log(`\n${where}: a screen of ${hello.screen.width} by ${hello.screen.height}${hello.missing.length ? `, still to be allowed: ${hello.missing.join(", ")}` : ""}\n`);
const { width: W, height: H } = hello.screen;

const browser = await chromium.launch({ headless: false, channel: process.env.BROWSER_CHANNEL || "chrome", args: ["--window-size=1000,680", "--window-position=10,40", "--no-first-run", "--no-default-browser-check", "--disable-search-engine-choice-screen"] });
const page = await browser.newPage({ viewport: null });
const seen = () => page.evaluate(() => window.seen.splice(0));
await page.setContent(`<title>Trial page</title><style>body{margin:0;height:3000px;background:#1a5c2a}textarea{position:fixed;left:60px;top:60px;width:480px;height:160px;font-size:20px}#box{position:fixed;left:620px;top:80px;width:80px;height:80px;background:red}</style><textarea></textarea><div id="box"></div>`);
await page.evaluate(() => {
  window.seen = [];
  for (const t of ["click", "dblclick", "contextmenu", "keydown"])
    addEventListener(t, (e) => window.seen.push(`${t} ${e.key ?? e.button}${e.ctrlKey ? "+ctrl" : ""}${e.shiftKey ? "+shift" : ""}${e.altKey ? "+alt" : ""}${e.metaKey ? "+meta" : ""}`), true);
  addEventListener("contextmenu", (e) => e.preventDefault());
  let from;
  addEventListener("mousedown", (e) => (from = [e.clientX, e.clientY]));
  addEventListener("mousemove", () => from && (window.moves = (window.moves ?? 0) + 1));
  addEventListener("mouseup", (e) => from && ((window.dragged = [e.clientX - from[0], e.clientY - from[1]]), (from = undefined)));
});
await page.bringToFront();
await wait(1200);
/** Where the page starts on the screen, and how many of the screen's dots one of the page's is. */
const at = await page.evaluate(() => ({ x: screenX + (outerWidth - innerWidth) / 2, y: screenY + outerHeight - innerHeight, ratio: devicePixelRatio, w: innerWidth, h: innerHeight }));
console.log(`  the page starts at ${Math.round(at.x)}, ${Math.round(at.y)} and is ${at.w} by ${at.h}; one of its dots is ${at.ratio} of the screen's\n`);
const on = (x, y) => ({ x: at.x + x, y: at.y + y });

await report("it sees the screen", async () => {
  let r, red, green;
  for (let i = 0; i < 20; i++) {
    r = await ask({ do: "look", most: 1280 });
    assert.equal(r.error, undefined, r.error);
    const { data, width } = jpeg.decode(Buffer.from(r.jpeg, "base64"));
    const spot = ({ x, y }) => [...data.subarray((Math.round((y * r.height) / H) * width + Math.round((x * r.width) / W)) * 4).subarray(0, 3)];
    [red, green] = [spot(on(660, 120)), spot(on(300, 400))];
    if (red[0] > 180 && red[1] < 90 && green[1] > 60 && green[0] < 80) break;
    await wait(300);
  }
  assert.ok(r.width <= 1280 && r.height > 100, `the picture is ${r.width} by ${r.height}`);
  assert.ok(red[0] > 180 && red[1] < 90, `where the red box is, the picture shows ${red}`);
  assert.ok(green[1] > 60 && green[0] < 80, `where the green page is, the picture shows ${green}`);
  assert.match(r.title, /Trial page/, `the window in front is "${r.title}"`);
});
await report("it clicks where it was told", async () => {
  assert.deepEqual(await act({ do: "click", ...on(300, 140) }), {});
  assert.equal(await page.evaluate(() => document.activeElement.tagName), "TEXTAREA");
  assert.ok((await seen()).includes("click 0"));
});
/** What the box holds once nothing more arrives, and how long that took. */
const typed = async (wanted) => {
  const start = Date.now();
  let value = "";
  for (let same = 0, last; same < 4 && Date.now() - start < 8000; await wait(250)) {
    value = await page.evaluate(() => document.querySelector("textarea").value);
    if (value === wanted) break;
    same = value === last ? same + 1 : 0;
    last = value;
  }
  return { value, ms: Date.now() - start };
};
const fresh = async () => {
  await wait(300);
  await page.evaluate(() => (document.querySelector("textarea").value = ""));
  await act({ do: "click", ...on(300, 140) });
};
const slow = [];
for (const [what, text] of [["plain letters and signs", "Hello, World! 123 @#$%^&*()_+-=[]{}|;:'\",.<>/?`~\\"], ["the same letter twice", "Hello, bookkeeper!! 1100 aabbcc"], ["letters with accents", "wörld € ñ ß ø Ł ş İ"], ["other scripts", "你好，世界 こんにちは Привет שלום"], ["emoji", "Done 👍🎉 ok"], ["two lines", "one\ntwo"]]) {
  await report(`it types ${what}`, async () => {
    await fresh();
    const r = await act({ do: "type", text });
    assert.equal(r.error, undefined, r.error);
    const got = await typed(text);
    if (got.ms > 400) slow.push(`${what}: all of it had arrived ${got.ms} ms after the helper said it was done`);
    assert.equal(got.value, text);
  });
}
await report("it presses keys and combinations", async () => {
  const all = MAC ? ["cmd+a", "keydown a+meta"] : ["ctrl+a", "keydown a+ctrl"];
  for (const [keys, wanted] of [["Enter", "keydown Enter"], all, ["esc", "keydown Escape"], ["shift+Tab", "keydown Tab+shift"], ["F2", "keydown F2"], ["Page_Down", "keydown PageDown"]]) {
    await act({ do: "click", ...on(300, 140) });
    await seen();
    const r = await act({ do: "key", keys });
    assert.equal(r.error, undefined, r.error);
    const got = await seen();
    assert.ok(got.includes(wanted), `${keys} arrived as: ${got.join(" | ") || "nothing"}`);
  }
});
await report("it right-clicks and double-clicks", async () => {
  await seen();
  await act({ do: "click", ...on(700, 400), button: "right" });
  assert.ok((await seen()).includes("contextmenu 2"));
  await act({ do: "click", ...on(700, 400), count: 2 });
  assert.ok((await seen()).includes("dblclick 0"));
});
await report("it scrolls", async () => {
  const before = await page.evaluate(() => scrollY);
  await act({ do: "scroll", ...on(700, 400), dy: 300 });
  await wait(600);
  const after = await page.evaluate(() => scrollY);
  assert.ok(after > before + 50, `the page went from ${before} to ${after}`);
  await page.evaluate(() => scrollTo(0, 0));
});
await report("it drags", async () => {
  await act({ do: "drag", ...on(700, 400), toX: on(820, 340).x, toY: on(820, 340).y });
  const [dx, dy] = (await page.evaluate(() => window.dragged)) ?? [];
  assert.ok(Math.abs(dx - 120) <= 3 && Math.abs(dy + 60) <= 3, `it was dragged by ${dx}, ${dy}`);
});
await report("it says so when a spot isn't on the screen", async () => {
  assert.match((await act({ do: "click", x: W + 500, y: 10 })).error, /isn't on the screen/);
});
await report("it holds back when the person has the mouse", async () => {
  await act({ do: "click", ...on(300, 140) });
  // A second helper stands in for the person's hand: to the first one, the pointer moved by itself.
  const person = helper();
  await person.ask({ do: "hello" });
  await person.act({ do: "move", ...on(500, 500) }, false);
  person.close();
  await seen();
  assert.deepEqual(await act({ do: "click", ...on(300, 140) }), { person: true });
  assert.deepEqual(await seen(), [], "nothing was clicked");
  assert.deepEqual(await act({ do: "click", ...on(300, 140) }), {}, "once it's still again it can go on");
});
await report("an AI can't work this app's own window, but the person can", async () => {
  await act({ do: "click", ...on(300, 140) });
  await page.evaluate(() => (document.title = "👀 Bubbles"));
  await wait(800);
  await seen();
  for (const action of [{ do: "click", ...on(300, 140) }, { do: "type", text: "yes" }, { do: "key", keys: "Enter" }, { do: "scroll", ...on(700, 400), dy: 200 }]) {
    const r = await act(action);
    assert.match(r.ours ?? "", /Bubbles/, `asked to ${action.do}, it answered ${JSON.stringify(r)}`);
  }
  assert.deepEqual(await seen(), [], "nothing reached the window");
  assert.deepEqual(await act({ do: "click", ...on(300, 140) }, false), {}, "the person's own click goes through");
  assert.ok((await seen()).includes("click 0"));
  // A page that only has the name in it is not this app.
  await page.evaluate(() => (document.title = "Bubbles and how to blow them"));
  await wait(800);
  assert.deepEqual(await act({ do: "click", ...on(300, 140) }), {});
  await page.evaluate(() => (document.title = "Trial page"));
  await wait(400);
});
await report("it opens a program by name", async () => {
  const [name, shows] = MAC ? ["TextEdit", /TextEdit|Untitled|Open|Documents/i] : ["Notepad", /Notepad|Untitled/i];
  const r = await act({ do: "open", what: name });
  assert.equal(r.error, undefined, r.error);
  let title = "";
  for (let i = 0; i < 40 && !shows.test(title); i++) {
    await wait(250);
    title = (await ask({ do: "look", most: 640 })).title ?? "";
  }
  assert.match(title, shows, `the window in front is "${title}"`);
  assert.match((await act({ do: "open", what: "No such program 123" })).error ?? "", /no app called|couldn't open/i);
  // Put away again, so the machine is left as it was.
  await (MAC ? run("/usr/bin/osascript", ["-e", 'tell application "TextEdit" to quit']) : run("taskkill", ["/IM", "notepad.exe", "/F"])).catch(() => {});
});

// Windows only: which way of typing gets every letter there. The one in use sends a key going down and never
// coming up, and the same letter twice in a row was seen to arrive once.
const ways = [];
if (!MAC) {
  const lib = require("@nut-tree-fork/libnut-win32/build/Release/libnut.node");
  const robot = require("../helpers/computer/vendor/robotjs-win32-x64.node");
  const sample = "Hello, bookkeeper!! 1100 aabbcc wörld ñ 你好 👍";
  const each = async (fn) => {
    for (let i = 0; i < sample.length; i++) await fn(sample.charCodeAt(i), sample.charCodeAt(i - 1));
  };
  for (const [name, type] of [
    ["the mouse library's own typing", async () => lib.typeString(sample)],
    ["key by key, as it is now", () => each((c) => robot.unicodeTap(c))],
    ["key by key, with a pause before a letter that repeats", () => each(async (c, before) => (c === before && (await wait(60)), robot.unicodeTap(c)))],
    ["key by key, with a pause after every letter", () => each(async (c) => (robot.unicodeTap(c), await wait(15)))],
  ]) {
    try {
      await fresh();
      await type();
      const got = await typed(sample);
      ways.push(`${got.value === sample ? "ok  " : "no  "} ${name}: ${got.value === sample ? "all of it" : JSON.stringify(got.value)}`);
    } catch (e) {
      ways.push(`no   ${name}: ${e.message}`);
    }
  }
  console.log(`\n  Ways of typing ${JSON.stringify(sample)}\n  ${ways.join("\n  ")}\n`);
}

await browser.close().catch(() => {});
close();
const summary = `${where}, a screen of ${W} by ${H}${hello.missing.length ? `. Still to be allowed in System Settings: ${hello.missing.join(", ")}` : ""}\n\n${lines.join("\n")}${slow.length ? `\n\n${slow.join("\n")}` : ""}${ways.length ? `\n\nWays of typing on Windows:\n${ways.join("\n")}` : ""}`;
await note(failures ? "error" : "notice", failures ? `Working the screen on ${where}: ${failures} of ${lines.length} didn't work` : `Working the screen works on ${where}`, summary);
console.log(failures ? `\n${failures} failed.\n` : "\nAll good.\n");
process.exit(failures ? 1 : 0);
