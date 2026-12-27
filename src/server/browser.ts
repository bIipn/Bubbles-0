import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { BrowserView, HandAction, ProviderId, ScreenPicture, SpotPicture, Thread } from "../shared/types.ts";
import { browserBusy, browserUsed, callTool, listConnections } from "./connections.ts";
import { PersonError, once } from "./files.ts";
import { markOf, sizeOfJpeg } from "./picture.ts";

// The shared browser, as the person sees and works it: a live picture of the page
// the models are on, and a mouse and keyboard to take over with, such as to sign in.

interface UsedBy {
  thread: Thread;
  provider: ProviderId;
  answer: string;
}
interface State {
  view?: { url?: string; title?: string } & ScreenPicture;
  /** Whose answer is working it now. */
  by?: UsedBy;
  /** When the person last did something in it. Until they hand it back, or leave it alone for a while. */
  held?: number;
}
const s = once("browser-hands", (): State => ({}));

const HOLD = 25_000;
function isHeld(): boolean {
  if (s.held && Date.now() - s.held > HOLD) s.held = undefined;
  return s.held !== undefined;
}

const words = (r: CallToolResult) => (r.content ?? []).map((c) => (c.type === "text" ? c.text : "")).join("\n");

function shown(o: { seen?: string; problem?: string; busy?: boolean } = {}): BrowserView {
  const v = o.problem ? undefined : s.view;
  const mark = v && markOf(v.picture);
  return {
    open: true,
    busy: o.busy ?? false,
    title: v?.title,
    url: v?.url,
    width: v?.width,
    height: v?.height,
    problem: o.problem,
    mark,
    // The same picture isn't sent twice.
    picture: mark === o.seen ? undefined : v?.picture,
    by: s.by && { threadId: s.by.thread.id, provider: s.by.provider },
    held: isHeld(),
  };
}

export async function look(seen?: string): Promise<BrowserView> {
  // Looking must never be what opens a browser window.
  if (!browserUsed()) return { open: false, busy: false, held: false };
  if (browserBusy() && s.view) return shown({ seen, busy: true });
  try {
    const tabs = words(await callTool("browser", "browser_tabs", { action: "list" }));
    const current = tabs.match(/\(current\)\s*\[([^\]]*)\]\(([^)]*)\)/);
    const shot = await callTool("browser", "browser_take_screenshot", { type: "jpeg", scale: "css" });
    const image = shot.content?.find((c) => c.type === "image");
    if (image?.type !== "image") return shown({ problem: tidy(words(shot)) || "This browser can't show a picture here. The models can still use it." });
    const size = sizeOfJpeg(Buffer.from(image.data, "base64"));
    s.view = { title: current?.[1], url: current?.[2], picture: `data:${image.mimeType};base64,${image.data}`, ...size };
    return shown({ seen });
  } catch (e) {
    return shown({ problem: tidy((e as Error).message) });
  }
}

/**
 * What a model is about to click or type in: a picture of the spot, and what the page itself says there.
 * The model gives the thing a name of its own, and a page can trick it into the wrong one.
 */
export async function spotOnPage(args: Record<string, unknown>): Promise<{ screen?: SpotPicture; says?: string } | undefined> {
  const { target, element } = args;
  if (typeof target !== "string" || !target || isHeld() || !browserUsed()) return undefined;
  const where = JSON.stringify(/^(f\d+)?e\d+$/.test(target) ? `aria-ref=${target}` : target);
  const code = `async (page) => {
    const it = page.locator(${where}).first();
    await it.scrollIntoViewIfNeeded({ timeout: 1500 });
    const box = await it.boundingBox({ timeout: 1500 });
    const words = await it.evaluate((e) => (e.innerText || e.getAttribute("aria-label") || e.getAttribute("title") || e.getAttribute("placeholder") || "").trim().slice(0, 200));
    return { box, words };
  }`;
  try {
    const found = words(await callTool("browser", "browser_run_code_unsafe", { code }));
    const { box, words: real } = JSON.parse(found.match(/^### Result\n(.*)$/m)![1]!) as { box?: { x: number; y: number; width: number; height: number }; words?: string };
    await look();
    const text = (real ?? "").replace(/\s+/g, " ").trim();
    const known = String(element ?? "").toLowerCase();
    return {
      screen: box && s.view ? { of: "browser", picture: s.view.picture, width: s.view.width, height: s.view.height, x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2), size: { width: Math.round(box.width), height: Math.round(box.height) } } : undefined,
      says: text && !known.includes(text.toLowerCase()) ? `On the page it says: ${text.length > 120 ? `${text.slice(0, 119)}…` : text}` : undefined,
    };
  } catch {
    return undefined; // The question works without it.
  }
}

// ── The person's own hands ──────────────────────────────────────────────────

/** Key names as the panel sends them, and as the browser knows them. */
const KEYS: Record<string, string> = {
  ctrl: "Control", control: "Control", alt: "Alt", shift: "Shift", cmd: "Meta", win: "Meta", meta: "Meta",
  enter: "Enter", escape: "Escape", tab: "Tab", space: "Space", backspace: "Backspace", delete: "Delete", insert: "Insert",
  up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight", home: "Home", end: "End", pageup: "PageUp", pagedown: "PageDown",
  ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`f${i + 1}`, `F${i + 1}`])),
};
function keysFor(text: string): string {
  const parts = text.trim().replace(/\+\+$/, "+plus").split("+").filter(Boolean);
  const keys = parts.map((k) => (k === "plus" ? "+" : k.length === 1 ? k : KEYS[k.toLowerCase()]));
  if (!keys.length || keys.some((k) => !k)) throw new PersonError("That key can't be sent.");
  return keys.join("+");
}

/** None of what the person does here is shown to a model. A model that is using the browser waits until they're done. */
export async function act(a: Partial<HandAction>, seen?: string): Promise<BrowserView> {
  if (a.do === "handBack") {
    s.held = undefined;
    return look(seen);
  }
  if (!listConnections().find((c) => c.id === "browser")?.enabled) {
    throw new PersonError("The browser is turned off. Turn it on in Connections.");
  }
  const run = async (name: string, args: Record<string, unknown>) => {
    const r = await callTool("browser", name, args);
    if (r.isError) throw new PersonError(tidy(words(r)) || "The browser couldn't do that.");
  };
  /** Everything that goes in is a number or a quoted text, so nothing in it can run. */
  const inPage = (code: string) => run("browser_run_code_unsafe", { code: `async (page) => { ${code} }` });
  const n = (value: unknown) => {
    const x = Math.round(Number(value));
    if (!Number.isFinite(x)) throw new PersonError("That isn't a place on the page.");
    return x;
  };
  s.held = Date.now();
  switch (a.do) {
    case "go": {
      const typed = String(a.what ?? "").trim();
      if (!typed) throw new PersonError("Type a web address.");
      const local = /^(localhost|127\.|\[::1\])/.test(typed);
      // Words with a space in them, or no dot, aren't an address. Then it's a search.
      const isAddress = /^[a-z]+:\/\//i.test(typed) || local || /^[^\s/]+\.[^\s]{2,}$/.test(typed);
      const url = !isAddress ? `https://www.google.com/search?q=${encodeURIComponent(typed)}` : /^[a-z]+:\/\//i.test(typed) ? typed : `${local ? "http" : "https"}://${typed}`;
      if (!/^https?:$/.test(URL.parse(url)?.protocol ?? "")) throw new PersonError("That isn't a web address.");
      await run("browser_navigate", { url });
      break;
    }
    case "back":
      await run("browser_navigate_back", {});
      break;
    case "forward":
      await inPage("await page.goForward();");
      break;
    case "reload":
      await inPage("await page.reload();");
      break;
    case "click": {
      const button = ["left", "right", "middle"].includes(a.button ?? "") ? a.button : "left";
      await inPage(`await page.mouse.click(${n(a.x)}, ${n(a.y)}, { button: "${button}", clickCount: ${Math.min(3, Math.max(1, n(a.count ?? 1)))} });`);
      break;
    }
    case "drag":
      await inPage(`await page.mouse.move(${n(a.x)}, ${n(a.y)}); await page.mouse.down(); await page.mouse.move(${n(a.toX)}, ${n(a.toY)}, { steps: 14 }); await page.mouse.up();`);
      break;
    case "scroll":
      await inPage(`${a.x === undefined ? "" : `await page.mouse.move(${n(a.x)}, ${n(a.y)}); `}await page.mouse.wheel(${n(a.dx ?? 0)}, ${n(a.dy ?? 0)});`);
      break;
    case "key":
      await inPage(`await page.keyboard.press(${JSON.stringify(keysFor(String(a.keys ?? "")))});`);
      break;
    case "erase":
      await inPage(`for (let i = 0; i < ${Math.min(200, Math.max(1, n(a.count ?? 1)))}; i++) await page.keyboard.press("Backspace");`);
      break;
    case "type": {
      const text = String(a.text ?? "");
      if (text.length > 5000) throw new PersonError("That's too much to type at once.");
      await inPage(`await page.keyboard.type(${JSON.stringify(text)});`);
      break;
    }
    default:
      throw new PersonError("The browser doesn't know how to do that.");
  }
  return look(seen);
}

// ── Taking turns with a model ───────────────────────────────────────────────

/** A model is about to do something in it. Waits while the person has it, and says whether it had to. */
export async function browserFree(by: UsedBy, signal?: AbortSignal): Promise<boolean> {
  s.by = by;
  let waited = false;
  for (const until = Date.now() + 10 * 60_000; isHeld() && Date.now() < until && !signal?.aborted; ) {
    waited = true;
    await new Promise((r) => setTimeout(r, 300));
  }
  return waited;
}
/** For when the person sends a message: whoever answers can go ahead. */
export function handBackBrowser(): void {
  s.held = undefined;
}
export function doneWithBrowser(answer: string): void {
  if (s.by?.answer === answer) s.by = undefined;
}
export const usingBrowser = (): UsedBy | undefined => s.by;

function tidy(message: string): string {
  if (/distribution 'chrome' is not found|executable doesn't exist/i.test(message)) {
    return "The shared browser needs Google Chrome or Microsoft Edge, and neither is installed. Install one, then try again.";
  }
  return message.replace(/### (Result|Error)\n?/g, "").split("\n").filter(Boolean).slice(0, 3).join(" ").slice(0, 300);
}
