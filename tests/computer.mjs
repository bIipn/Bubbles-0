// npm run test:computer: the part that sees the screen and works the mouse and
// keyboard, on a separate desktop, with a real browser window to try it on.
// For Linux, with Xvfb and Chrome installed.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const jpeg = require("jpeg-js");
const { chromium } = require("playwright-core");
const chrome = [process.env.CHROME, "/opt/google/chrome/chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"].find((f) => f && fs.existsSync(f));

const helper = spawn(process.execPath, [path.join(import.meta.dirname, "../helpers/computer/main.mjs"), "--own-desktop"], { stdio: ["pipe", "pipe", "inherit"] });
const waiting = new Map();
readline.createInterface({ input: helper.stdout }).on("line", (l) => {
  const { id, ...r } = JSON.parse(l);
  waiting.get(id)(r);
});
let count = 0;
const ask = (r) => new Promise((ok) => (waiting.set(++count, ok), helper.stdin.write(`${JSON.stringify({ id: count, ...r })}\n`)));
const act = async (action, byModel = true, answered = false) => {
  const r = await ask({ do: "act", action, byModel, answered });
  await new Promise((ok) => setTimeout(ok, 150));
  return r;
};

let failures = 0;
const report = async (name, fn) => {
  try {
    await fn();
    console.log(`  ok    ${name}`);
  } catch (e) {
    failures++;
    console.log(`  FAIL  ${name}\n        ${e.message.split("\n").slice(0, 6).join("\n        ")}`);
  }
};

const hello = await ask({ do: "hello" });
assert.equal(hello.error, undefined, hello.error);
assert.deepEqual(hello.screen, { width: 1280, height: 800 });
// Its screen and the file that opens it, the way the helper hands them to programs it starts.
const [display, auth] = (() => {
  const dir = fs.readdirSync(os.tmpdir()).filter((d) => d.startsWith("bubbles-desktop-")).map((d) => path.join(os.tmpdir(), d)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
  const running = fs.readdirSync("/proc").filter((p) => /^\d+$/.test(p)).flatMap((p) => {
    try {
      const args = fs.readFileSync(`/proc/${p}/cmdline`, "utf8").split("\0");
      return /Xvfb$/.test(args[0]) && args.includes(path.join(dir, "key")) ? [args[1]] : [];
    } catch {
      return [];
    }
  });
  return [running[0], path.join(dir, "key")];
})();

const browser = await chromium.launch({ headless: false, executablePath: chrome, env: { ...process.env, DISPLAY: display, XAUTHORITY: auth }, args: ["--no-sandbox", "--window-size=1200,700", "--window-position=20,20", "--no-first-run"] });
const page = await browser.newPage({ viewport: null });
const seen = () => page.evaluate(() => window.seen.splice(0));
await page.setContent(`<title>Trial page</title><style>body{margin:0;height:3000px;background:#1a5c2a}textarea{position:fixed;left:100px;top:100px;width:600px;height:200px;font-size:20px}#box{position:fixed;left:800px;top:120px;width:80px;height:80px;background:red}</style><textarea></textarea><div id="box"></div>`);
await page.evaluate(() => {
  window.seen = [];
  for (const t of ["click", "dblclick", "contextmenu", "keydown", "mousedown", "mouseup"])
    addEventListener(t, (e) => window.seen.push(`${t} ${e.key ?? e.button}${e.ctrlKey ? "+ctrl" : ""}${e.shiftKey ? "+shift" : ""}${e.altKey ? "+alt" : ""}${e.metaKey ? "+meta" : ""}`), true);
  addEventListener("contextmenu", (e) => e.preventDefault());
  let from;
  addEventListener("mousedown", (e) => (from = [e.clientX, e.clientY]));
  addEventListener("mousemove", (e) => from && (window.moves = (window.moves ?? 0) + 1));
  addEventListener("mouseup", (e) => ((window.dragged = [e.clientX - from[0], e.clientY - from[1]]), (from = undefined)));
});
await new Promise((r) => setTimeout(r, 700));
/** Where the page starts on the screen. */
const at = await page.evaluate(() => ({ x: screenX + (outerWidth - innerWidth) / 2, y: screenY + outerHeight - innerHeight }));

await report("it sees the screen, at a size a model can take", async () => {
  // A slow machine may not have drawn the page yet, so it looks until the page is there.
  let r, red, green;
  for (let i = 0; i < 40; i++) {
    r = await ask({ do: "look", most: 1024 });
    const { data } = jpeg.decode(Buffer.from(r.jpeg, "base64"));
    const spot = (x, y) => [...data.subarray((Math.round((y * 640) / 800) * 1024 + Math.round((x * 1024) / 1280)) * 4).subarray(0, 3)];
    [red, green] = [spot(at.x + 840, at.y + 160), spot(at.x + 300, at.y + 450)];
    // The picture can be there a moment before the window is the one in front, and until it is, there is no name to read.
    // (On a machine where Chrome had already been opened once, it drew that fast.)
    if (red[0] > 200 && red[1] < 60 && green[1] > 70 && green[0] < 60 && /Trial page/.test(r.title ?? "")) break;
    await new Promise((ok) => setTimeout(ok, 250));
  }
  assert.deepEqual([r.width, r.height], [1024, 640]);
  assert.match(r.title, /Trial page/);
  assert.ok(red[0] > 200 && red[1] < 60, `red box: ${red}`);
  assert.ok(green[1] > 70 && green[0] < 60, `green page: ${green}`);
});
await report("it clicks where it was told, also in a smaller picture", async () => {
  const of = [640, 400];
  await act({ do: "click", x: ((at.x + 300) * 640) / 1280, y: ((at.y + 150) * 400) / 800, of });
  assert.equal(await page.evaluate(() => document.activeElement.tagName), "TEXTAREA");
  assert.ok((await seen()).includes("click 0"));
});
await report("it types anything, in any script", async () => {
  for (const text of ["Hello, World! 123 @#$%^&*()_+-=[]{}|;:'\",.<>/?`~\\", "wörld € ñ ß ø Ł ş İ", "你好，世界 こんにちは Привет שלום", "Done 👍🎉 ok", "two\nlines\tand a tab"]) {
    await page.evaluate(() => (document.querySelector("textarea").value = ""));
    if (text.includes("\t")) await page.evaluate(() => document.querySelector("textarea").addEventListener("keydown", (e) => e.key === "Tab" && (e.preventDefault(), document.execCommand("insertText", false, "\t"))));
    const r = await act({ do: "type", text });
    assert.equal(r.error, undefined);
    await new Promise((ok) => setTimeout(ok, 250));
    assert.equal(await page.evaluate(() => document.querySelector("textarea").value), text);
  }
  await seen();
});
await report("it presses keys and combinations", async () => {
  for (const [keys, wanted] of [["Enter", "keydown Enter"], ["ctrl+a", "keydown a+ctrl"], ["Ctrl+Shift+Z", "keydown Z+ctrl+shift"], ["esc", "keydown Escape"], ["Page_Down", "keydown PageDown"], ["shift+Tab", "keydown Tab+shift"], ["F2", "keydown F2"], ["ctrl++", "keydown ++ctrl+shift"], ["alt+Left", "keydown ArrowLeft+alt"], ["?", "keydown ?+shift"]]) {
    await seen();
    await act({ do: "key", keys });
    assert.ok((await seen()).includes(wanted), keys);
  }
  await act({ do: "key", keys: "ctrl+0" }); // Ctrl and + made the page bigger.
  assert.match((await act({ do: "key", keys: "Bogus" })).error, /no key called bogus/);
  assert.match((await act({ do: "key", keys: "a+b" })).error, /isn't one key or one combination/);
});
await report("it scrolls, right-clicks, double-clicks and drags", async () => {
  const spot = { x: at.x + 850, y: at.y + 400 };
  await seen();
  await act({ do: "click", ...spot, button: "right" });
  assert.ok((await seen()).includes("contextmenu 2"));
  await act({ do: "click", ...spot, count: 2 });
  assert.ok((await seen()).includes("dblclick 0"));
  const before = await page.evaluate(() => scrollY);
  await act({ do: "scroll", ...spot, dy: 300 });
  await new Promise((r) => setTimeout(r, 400));
  assert.ok((await page.evaluate(() => scrollY)) > before + 100);
  await act({ do: "drag", ...spot, toX: spot.x + 120, toY: spot.y - 60 });
  assert.deepEqual(await page.evaluate(() => window.dragged), [120, -60]);
  assert.ok((await page.evaluate(() => window.moves)) > 5);
});
await report("it says so when a spot isn't on the screen", async () => {
  assert.match((await act({ do: "click", x: 5000, y: 10 })).error, /isn't on the screen/);
});
await report("it holds back when the person has the mouse", async () => {
  await act({ do: "move", x: 200, y: 700 }, false);
  assert.deepEqual(await act({ do: "click", x: at.x + 300, y: at.y + 150 }), {}, "a move through the app itself is known");
  await new Promise((ok, no) => {
    const x11 = require("x11");
    process.env.XAUTHORITY = auth;
    x11.createClient({ display }, (e, d) => (e ? no(e) : (d.client.WarpPointer(0, d.screen[0].root, 0, 0, 0, 0, 640, 760), d.client.GetInputFocus(() => (d.client.terminate(), ok())))));
  });
  await seen();
  assert.deepEqual(await act({ do: "click", x: at.x + 300, y: at.y + 150 }), { person: true });
  assert.deepEqual(await seen(), [], "nothing was clicked");
  assert.deepEqual(await act({ do: "click", x: at.x + 300, y: at.y + 150 }), {}, "once it's still again it can go on");
});
await report("an AI can't work this app's own window, but the person can", async () => {
  await page.evaluate(() => (document.title = "👀 Bubbles"));
  await new Promise((r) => setTimeout(r, 300));
  await seen();
  for (const action of [{ do: "click", x: at.x + 300, y: at.y + 150 }, { do: "type", text: "yes" }, { do: "key", keys: "Enter" }]) assert.match((await act(action)).ours, /👀 Bubbles/);
  assert.deepEqual(await seen(), []);
  assert.deepEqual(await act({ do: "click", x: at.x + 300, y: at.y + 150 }, false), {});
  assert.ok((await seen()).includes("click 0"));
  // A folder of that name, or a page about it, is not this app.
  await page.evaluate(() => (document.title = "Bubbles"));
  await new Promise((r) => setTimeout(r, 300));
  assert.deepEqual(await act({ do: "click", x: at.x + 300, y: at.y + 150 }), {});
});
await report("a yes given with the mouse isn't taken for the person working, and what was in front comes back", async () => {
  await page.evaluate(() => (document.title = "Trial page"));
  await new Promise((r) => setTimeout(r, 300));
  await ask({ do: "look", most: 640 });
  // This app's window comes to the front, over the page, and the person presses Yes in it.
  const [popup] = await Promise.all([page.waitForEvent("popup"), page.evaluate(() => void window.open("about:blank", "ours", "width=1100,height=600,left=40,top=40"))]);
  await popup.setContent("<title>👀 Bubbles</title><button>Yes</button>");
  await popup.bringToFront();
  await new Promise((r) => setTimeout(r, 700));
  assert.match((await ask({ do: "look", most: 640 })).title, /👀 Bubbles/);
  await act({ do: "move", x: 300, y: 300 }, false);
  const x11 = require("x11");
  await new Promise((ok, no) => x11.createClient({ display }, (e, d) => (e ? no(e) : (d.client.WarpPointer(0, d.screen[0].root, 0, 0, 0, 0, 500, 500), d.client.GetInputFocus(() => (d.client.terminate(), ok()))))));
  await seen();
  await page.evaluate(() => (document.querySelector("textarea").value = ""));
  assert.deepEqual(await act({ do: "click", x: at.x + 300, y: at.y + 150 }, true, true), {}, "clicked in the page underneath");
  assert.ok((await seen()).includes("click 0"));
  await popup.bringToFront();
  await new Promise((r) => setTimeout(r, 500));
  assert.deepEqual(await act({ do: "type", text: "typed underneath" }, true, true), {});
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(await page.evaluate(() => document.querySelector("textarea").value), "typed underneath");
  await popup.close();
});
await report("it opens a program by name", async () => {
  assert.equal((await act({ do: "open", what: "xterm" })).error, undefined);
  let title = "";
  for (let i = 0; i < 40 && !/root|xterm|@/i.test(title); i++) {
    await new Promise((r) => setTimeout(r, 100));
    title = (await ask({ do: "look", most: 640 })).title;
  }
  assert.match(title, /root|xterm|@/i);
  assert.match((await act({ do: "open", what: "No such program" })).error, /no app called/);
});

await browser.close();
helper.stdin.end();
await new Promise((r) => helper.once("exit", r));
await report("it cleans up after itself", async () => {
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(!fs.existsSync(auth));
  assert.ok(!fs.existsSync(`/tmp/.X11-unix/X${display.slice(1)}`));
});
console.log(failures ? `\n${failures} failed.\n` : "\nAll good.\n");
process.exit(failures ? 1 : 0);
