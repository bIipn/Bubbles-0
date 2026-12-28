// Seeing and working a Linux screen over X11, in plain JavaScript, so it runs on
// any chip. A desktop that uses Wayland keeps apps from doing this to each other.
// There, a separate desktop is started for it instead (see desktop.mjs).
import { createRequire } from "node:module";

const x11 = createRequire(import.meta.url)("x11");

const KEYSYM = {
  enter: 0xff0d, escape: 0xff1b, tab: 0xff09, backspace: 0xff08, delete: 0xffff, insert: 0xff63, home: 0xff50, end: 0xff57,
  left: 0xff51, up: 0xff52, right: 0xff53, down: 0xff54, pageup: 0xff55, pagedown: 0xff56, space: 0x20, menu: 0xff67,
  shift: 0xffe1, control: 0xffe3, alt: 0xffe9, meta: 0xffeb,
  ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`f${i + 1}`, 0xffbe + i])),
};
const BUTTON = { left: 1, middle: 2, right: 3 };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** The keysym for a character. Latin letters have their own, all others are their Unicode number. */
function symbolOf(char) {
  if (char === "\n" || char === "\r") return KEYSYM.enter;
  if (char === "\t") return KEYSYM.tab;
  const code = char.codePointAt(0);
  return (code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff) ? code : 0x01000000 + code;
}

/** `paint` gives the empty desktop a colour, for one that was just made. */
export async function open(name = process.env.DISPLAY, { paint } = {}) {
  if (!name) throw new Error("There's no screen here to work with.");
  const ask = (fn) => new Promise((ok, no) => fn((e, value) => (e ? no(e instanceof Error ? e : new Error(e.message ?? String(e))) : ok(value))));
  const display = await ask((done) => x11.createClient({ display: name }, done));
  const X = display.client;
  X.on("error", () => {});
  const { root } = display.screen[0];
  if (paint !== undefined) {
    X.ChangeWindowAttributes(root, { backgroundPixel: paint });
    X.ClearArea(root, 0, 0, 0, 0, 0);
  }
  const Test = await ask((done) => X.require("xtest", done));
  const atom = Object.fromEntries(await Promise.all(["_NET_ACTIVE_WINDOW", "_NET_CLIENT_LIST_STACKING", "_NET_WM_NAME", "_NET_SUPPORTING_WM_CHECK"].map(async (n) => [n, await ask((done) => X.InternAtom(false, n, done))])));
  const { min_keycode: first, max_keycode: last } = display;

  const property = (window, name, most = 1024) => ask((done) => X.GetProperty(0, window, name, 0, 0, most, done)).then((p) => p.data, () => Buffer.alloc(0));
  const titleOf = async (window) => ((await property(window, atom._NET_WM_NAME)).toString("utf8") || (await property(window, X.atoms.WM_NAME)).toString("latin1")).trim();

  /** Which key gives which character, on the keyboard this computer is set to. */
  const keyboard = () => ask((done) => X.GetKeyboardMapping(first, last - first + 1, done));
  /** People with two layouts have one of them on. Its characters are in the third and fourth column. */
  const column = async (rows) => {
    const { keyMask } = await ask((done) => X.QueryPointer(root, done));
    return ((keyMask >> 13) & 3) === 1 && (rows[0]?.length ?? 0) >= 4 ? 2 : 0;
  };
  const find = (rows, symbol, from) => {
    for (const shift of [0, 1]) {
      const at = rows.findIndex((r) => r[from + shift] === symbol || (from === 2 && !r[2] && r[shift] === symbol));
      if (at !== -1) return { code: first + at, shift: shift === 1 };
    }
    // A key with only a small letter on it gives the capital with Shift.
    return undefined;
  };
  const press = (code, down) => Test.FakeInput(down ? Test.KeyPress : Test.KeyRelease, code, 0, root, 0, 0);
  const codeOf = (rows, symbol) => {
    const at = rows.findIndex((r) => r.includes(symbol));
    return at === -1 ? undefined : first + at;
  };
  const flush = () => ask((done) => X.GetInputFocus(done));

  /** Lends free keys to characters this keyboard doesn't have, for as long as it takes. */
  async function withKeysFor(rows, symbols, fn) {
    const free = rows.map((r, i) => (r.every((s) => !s) ? first + i : 0)).filter(Boolean);
    if (free.length === 0) throw new Error("This keyboard has no free key for those characters.");
    const width = rows[0].length;
    for (let at = 0; at < symbols.length; at += free.length) {
      const lent = symbols.slice(at, at + free.length).map((symbol, i) => ({ symbol, code: free[i] }));
      for (const { symbol, code } of lent) X.ChangeKeyboardMapping(code, width, Array(width).fill(symbol));
      await flush();
      await wait(120); // Programs read the new keys a moment later.
      await fn(new Map(lent.map((l) => [l.symbol, l.code])));
      await wait(120);
      for (const { code } of lent) X.ChangeKeyboardMapping(code, width, Array(width).fill(0));
      await flush();
    }
  }

  return {
    async size() {
      const { width, height } = await ask((done) => X.GetGeometry(root, done));
      return { width, height };
    },
    async shot() {
      const { width, height } = await this.size();
      const { data } = await ask((done) => X.GetImage(2, root, 0, 0, width, height, 0xffffffff, done));
      return { pixels: data, width, height, stride: Math.floor(data.length / height) };
    },
    async pointer() {
      const p = await ask((done) => X.QueryPointer(root, done));
      return { x: p.rootX, y: p.rootY };
    },
    async move(x, y) {
      Test.FakeInput(Test.MotionNotify, 0, 0, root, x, y);
      await flush();
    },
    async button(name, down) {
      Test.FakeInput(down ? Test.ButtonPress : Test.ButtonRelease, BUTTON[name] ?? 1, 0, root, 0, 0);
      await flush();
    },
    async click(name, count) {
      for (let i = 0; i < count; i++) {
        await this.button(name, true);
        await wait(20);
        await this.button(name, false);
        await wait(40);
      }
    },
    /** One notch of a mouse wheel is about 100 pixels. */
    async scroll(dx, dy) {
      const turn = async (code, by) => {
        for (let i = 0; i < Math.min(60, Math.max(1, Math.round(Math.abs(by) / 100))); i++) {
          Test.FakeInput(Test.ButtonPress, code, 0, root, 0, 0);
          Test.FakeInput(Test.ButtonRelease, code, 0, root, 0, 0);
          await flush();
          await wait(12);
        }
      };
      if (dy) await turn(dy < 0 ? 4 : 5, dy);
      if (dx) await turn(dx < 0 ? 6 : 7, dx);
    },
    async keys(modifiers, key) {
      const rows = await keyboard();
      const held = modifiers.map((m) => codeOf(rows, KEYSYM[m]) ?? (m === "meta" ? codeOf(rows, 0xffe7) : undefined)).filter(Boolean);
      const symbol = key === undefined ? undefined : (KEYSYM[key] ?? symbolOf(key));
      const found = symbol === undefined ? undefined : (find(rows, symbol, await column(rows)) ?? (codeOf(rows, symbol) && { code: codeOf(rows, symbol), shift: false }));
      if (symbol !== undefined && !found) throw new Error(`This keyboard has no key for ${key}.`);
      const shift = codeOf(rows, KEYSYM.shift);
      const all = [...held, ...(found?.shift && !modifiers.includes("shift") ? [shift] : []), ...(found ? [found.code] : [])];
      for (const code of all) {
        press(code, true);
        await flush();
        await wait(12);
      }
      for (const code of all.reverse()) press(code, false);
      await flush();
    },
    async type(text) {
      const rows = await keyboard();
      const from = await column(rows);
      const shift = codeOf(rows, KEYSYM.shift);
      const tap = async (code, shifted) => {
        if (shifted) press(shift, true);
        press(code, true);
        press(code, false);
        if (shifted) press(shift, false);
        await flush();
        await wait(6);
      };
      // Runs of ordinary characters are typed as they are, and the rest in between, in order.
      const chars = [...text.replace(/\r\n/g, "\n")].map((c) => ({ symbol: symbolOf(c), key: find(rows, symbolOf(c), from) }));
      const missing = [...new Set(chars.filter((c) => !c.key).map((c) => c.symbol))];
      if (missing.length === 0) {
        for (const { key } of chars) await tap(key.code, key.shift);
        return;
      }
      let at = 0;
      while (at < chars.length) {
        // As much as fits with the keys there are to lend.
        const need = new Set();
        let end = at;
        while (end < chars.length && (chars[end].key || need.has(chars[end].symbol) || need.size < 8)) {
          if (!chars[end].key) need.add(chars[end].symbol);
          end++;
        }
        const run = chars.slice(at, end);
        if (need.size === 0) for (const { key } of run) await tap(key.code, key.shift);
        else {
          await withKeysFor(rows, [...need], async (lent) => {
            for (const { symbol, key } of run) await tap(key ? key.code : lent.get(symbol), key?.shift ?? false);
          });
        }
        at = end;
      }
    },
    /**
     * Waits until a window manager has taken charge of the screen, which it says by leaving this mark on it.
     * A window that shows up before then is never put in front, and what is typed after that goes nowhere.
     */
    async managed(ms = 5000) {
      for (const end = Date.now() + ms; Date.now() < end; await wait(50)) {
        if ((await property(root, atom._NET_SUPPORTING_WM_CHECK)).length >= 4) return true;
      }
      return false;
    },
    async active() {
      const data = await property(root, atom._NET_ACTIVE_WINDOW);
      const id = data.length >= 4 ? data.readUInt32LE(0) : 0;
      return { id, title: id ? await titleOf(id) : "" };
    },
    async front() {
      return (await this.active()).title;
    },
    /** Asks the window manager to bring a window to the front, the way a taskbar does. */
    async activate(id) {
      const event = Buffer.alloc(32);
      event.writeUInt8(33, 0); // a message from one program to another
      event.writeUInt8(32, 1);
      event.writeUInt32LE(id, 4);
      event.writeUInt32LE(atom._NET_ACTIVE_WINDOW, 8);
      event.writeUInt32LE(2, 12);
      X.SendEvent(root, false, 0x180000, event);
      await flush();
    },
    /** The titles at a spot on the screen: of the window there, and of one that floats above all windows. */
    async titleAt(x, y) {
      const covers = async (window) => {
        try {
          const [{ width, height }, { mapState }, at] = await Promise.all([
            ask((done) => X.GetGeometry(window, done)),
            ask((done) => X.GetWindowAttributes(window, done)),
            ask((done) => X.TranslateCoordinates(window, root, 0, 0, done)),
          ]);
          return mapState === 2 && x >= at.destX && y >= at.destY && x < at.destX + width && y < at.destY + height;
        } catch {
          return false; // Closed while we were looking.
        }
      };
      /** From the bottom one to the top one. */
      const titles = async (windows) => {
        const there = await Promise.all(windows.map(covers));
        return Promise.all(windows.filter((_, i) => there[i]).map((w) => titleOf(w).catch(() => "")));
      };
      const list = await property(root, atom._NET_CLIENT_LIST_STACKING);
      const managed = Array.from({ length: list.length >> 2 }, (_, i) => list.readUInt32LE(i * 4));
      // This app's own bar is one of those that float. The window manager keeps no list of them.
      const { children } = await ask((done) => X.QueryTree(root, done));
      const floating = await titles(children.filter((w) => !managed.includes(w)));
      // Frames around windows float too, and have no title.
      return [floating.findLast(Boolean) ?? "", (await titles(managed)).at(-1) ?? ""];
    },
    close: () => X.terminate(),
  };
}
