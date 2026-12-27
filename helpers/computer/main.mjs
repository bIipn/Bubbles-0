// The hands and eyes for "This computer". The app starts this as a program of its
// own, so nothing that goes wrong here can take the app down with it, and talks to
// it in lines of JSON: one request on each line, one answer on each line.
import readline from "node:readline";
import { startDesktop } from "./desktop.mjs";
import { openIt } from "./open.mjs";
import { toJpeg } from "./picture.mjs";

// The desktop app runs this with a setting that programs opened from here mustn't get.
delete process.env.ELECTRON_RUN_AS_NODE;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const own = process.argv.includes("--own-desktop");

let screen;
let desktop;
let missing = [];
/** Where the pointer was left. If it's somewhere else, the person has moved it. */
let left;
/** The last window in front that wasn't this app's own. Saying yes to a question brings ours to the front, and this one goes back. */
let front;

async function start() {
  if (screen) return;
  if (own) desktop ??= await startDesktop();
  if (process.platform === "linux") {
    if (desktop) process.env.XAUTHORITY = desktop.env.XAUTHORITY;
    const { open } = await import("./linux.mjs");
    screen = await open(desktop?.env.DISPLAY, desktop ? { paint: 0xa9bcb1 } : {});
  } else {
    const native = await import("./native.mjs");
    screen = await native.open();
    missing = (await native.missing()) ?? [];
  }
}

const NAMES = {
  return: "enter", esc: "escape", del: "delete", ins: "insert", pgup: "pageup", pgdn: "pagedown", page_up: "pageup", page_down: "pagedown", prior: "pageup", next: "pagedown",
  arrowup: "up", arrowdown: "down", arrowleft: "left", arrowright: "right", spacebar: "space", " ": "space", back_space: "backspace",
  ctrl: "control", cmd: "meta", command: "meta", super: "meta", win: "meta", windows: "meta", option: "alt", opt: "alt",
};
const MODIFIERS = new Set(["shift", "control", "alt", "meta"]);
const LONG = /^(enter|escape|tab|backspace|delete|insert|home|end|left|up|right|down|pageup|pagedown|space|menu|f([1-9]|1[0-2]))$/;

/** "Ctrl+Shift+T" as the keys to hold and the one to press. */
function readKeys(text) {
  const parts = String(text).trim().replace(/\+\+$/, "+plus").split(/\s*\+\s*/).filter(Boolean).map((k) => (k.length === 1 ? k : k.toLowerCase()));
  const keys = parts.map((k) => (k === "plus" ? "+" : (NAMES[k.toLowerCase()] ?? k)));
  const held = [...new Set(keys.filter((k) => MODIFIERS.has(k)))];
  const rest = keys.filter((k) => !MODIFIERS.has(k));
  if (rest.length > 1 || (!rest.length && !held.length)) throw new Error(`"${text}" isn't one key or one combination, such as ctrl+c.`);
  const key = rest[0];
  if (key !== undefined && key.length > 1 && !LONG.test(key)) throw new Error(`There's no key called ${key}.`);
  // With another key held, a capital means the letter with Shift.
  if (key?.length === 1 && held.length && key !== key.toLowerCase()) return { held: [...new Set([...held, "shift"])], key: key.toLowerCase() };
  return { held, key };
}

/**
 * This app's own window, in its own app or in a browser, known by the eyes in its title. An AI may not
 * click in it: it could say yes to itself. Where Windows can't write the eyes, they come through as question marks.
 */
const OURS = /(👀|😉|\?\?) ?Bubbles/u;

async function remember() {
  const w = await screen.active().catch(() => undefined);
  if (w?.id && w.title && !OURS.test(w.title)) front = w.id;
}

/** `answered` when the person has just said yes to this, or just asked for it, most likely with the mouse. */
async function act(a, byModel, answered) {
  const { width, height } = await screen.size();
  const spot = (x, y) => {
    const [w, h] = a.of ?? [width, height];
    const at = { x: Math.floor(((Number(x) + 0.5) * width) / w), y: Math.floor(((Number(y) + 0.5) * height) / h) };
    if (!(at.x >= 0 && at.y >= 0 && at.x < width && at.y < height)) throw new Error(`${x}, ${y} isn't on the screen. The last picture was ${w} by ${h}.`);
    return at;
  };
  const from = a.x === undefined ? undefined : spot(a.x, a.y);
  const to = a.toX === undefined ? undefined : spot(a.toX, a.toY);

  if (byModel) {
    if (answered) {
      left = await screen.pointer();
      await wait(180);
    }
    const now = await screen.pointer();
    const moved = left && Math.hypot(now.x - left.x, now.y - left.y) > 6;
    left = now;
    if (moved) return { person: true };
    const inTheWay = async () => {
      const titles = await Promise.all([from && screen.titleAt(from.x, from.y), to && screen.titleAt(to.x, to.y), ["type", "key"].includes(a.do) ? screen.front() : ""]);
      return titles.flat().find((t) => t && OURS.test(t));
    };
    let ours = await inTheWay();
    // Right after this app put its window away, a Mac has no other in front yet.
    if (ours) front ??= await screen.next?.(OURS);
    if (ours && front) {
      await screen.activate(front).catch(() => {});
      await wait(300);
      ours = await inTheWay();
    }
    if (ours) return { ours };
  }

  try {
    switch (a.do) {
      case "click":
        if (from) await screen.move(from.x, from.y);
        await screen.click(["left", "right", "middle"].includes(a.button) ? a.button : "left", Math.min(3, Math.max(1, Number(a.count) || 1)));
        break;
      case "move":
        await screen.move(from.x, from.y);
        break;
      case "drag": {
        await screen.move(from.x, from.y);
        await screen.button("left", true);
        await wait(80);
        // In steps, because many programs don't take a jump for a drag.
        const steps = Math.max(8, Math.min(40, Math.round(Math.hypot(to.x - from.x, to.y - from.y) / 12)));
        for (let i = 1; i <= steps; i++) {
          const [x, y] = [Math.round(from.x + ((to.x - from.x) * i) / steps), Math.round(from.y + ((to.y - from.y) * i) / steps)];
          if (screen.drag) await screen.drag(x, y);
          else await screen.move(x, y);
          await wait(12);
        }
        await wait(80);
        await screen.button("left", false);
        break;
      }
      case "scroll":
        if (from) await screen.move(from.x, from.y);
        await screen.scroll(Number(a.dx) || 0, Number(a.dy) || 0);
        break;
      case "type": {
        const text = String(a.text ?? "");
        if (text.length > 5000) throw new Error("That's too much to type. Put it in a file and open that.");
        await screen.type(text);
        break;
      }
      case "erase":
        for (let i = 0; i < Math.min(200, Number(a.count) || 1); i++) await screen.keys([], "backspace");
        break;
      case "key": {
        const { held, key } = readKeys(a.keys);
        await screen.keys(held, key);
        break;
      }
      case "open":
        await openIt(String(a.what ?? "").trim(), desktop?.env ?? process.env);
        break;
      default:
        throw new Error("That isn't something this can do.");
    }
  } finally {
    left = await screen.pointer().catch(() => undefined);
    await remember();
  }
  return {};
}

async function look(most) {
  const shot = await screen.shot(most);
  const picture = shot.jpeg ? shot : toJpeg(shot, most, await screen.pointer());
  await remember();
  return { jpeg: Buffer.from(picture.jpeg).toString("base64"), width: picture.width, height: picture.height, title: await screen.front() };
}

async function handle(r) {
  if (r.do === "hello") {
    await start().catch((e) => {
      if (process.platform === "linux" && !own) throw Object.assign(new Error("This desktop doesn't let apps see or work the screen."), { needs: "own-desktop" });
      throw e;
    });
    return { system: process.platform, screen: await screen.size(), missing };
  }
  await start();
  if (r.do === "look") return look(Math.min(2560, Number(r.most) || 1280));
  if (r.do === "act") return act(r.action ?? {}, r.byModel === true, r.answered === true);
  throw new Error("Unknown request");
}

const say = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
// One thing at a time, in the order it was asked.
let line = Promise.resolve();
readline.createInterface({ input: process.stdin }).on("line", (text) => {
  let r;
  try {
    r = JSON.parse(text);
  } catch {
    return;
  }
  line = line.then(async () => {
    try {
      say({ id: r.id, ...(await handle(r)) });
    } catch (e) {
      say({ id: r.id, error: e?.message ?? String(e), needs: e?.needs });
    }
  });
});

const stop = () => {
  Promise.resolve(screen?.close()).catch(() => {});
  desktop?.stop();
  setTimeout(() => process.exit(0), 50);
};
process.stdin.on("end", stop);
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, stop);
