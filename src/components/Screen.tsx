"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, PointerEvent, ReactNode } from "react";
import type { BrowserView, ComputerView, HandAction, Hands, MachineInfo } from "@/shared/types";
import { PROVIDER_NAME } from "@/shared/types";
import { call, messageOf } from "./client";
import { moveRadio } from "./a11y";
import { logProblem } from "@/shared/errors";
import { Back, Keyboard, Plus, Reload } from "./icons";

// The Screen panel: the shared browser, or the whole computer, live. The models
// work there, and the person can take over at any moment with a mouse, a finger,
// a keyboard, or a phone's keyboard and the keys it doesn't have.

export const COMPUTER_NAME: Record<string, string> = { darwin: "This Mac", win32: "This PC", linux: "This computer" };

type View = Partial<ComputerView> & Partial<BrowserView> & { held: boolean };
const NOTHING: View = { held: false };

/** A fresh picture for as long as the panel is open, and a line of things to do, in order. */
function useScreen(what: Hands, most: number) {
  const path = `/api/${what}`;
  const [view, setView] = useState<View>(NOTHING);
  const [problem, setProblem] = useState("");
  const mark = useRef("");
  const line = useRef<HandAction[]>([]);
  const working = useRef(false);
  const touched = useRef(0);
  const again = useRef(() => {});

  const take = useCallback((v: View) => {
    mark.current = v.mark ?? "";
    // Without a new picture, the last one is still right.
    setView((now) => ({ ...v, picture: v.picture ?? (v.mark ? now.picture : undefined) }));
  }, []);

  useEffect(() => {
    let stopped = false;
    let asking = false;
    let timer: ReturnType<typeof setTimeout>;
    setView(NOTHING);
    mark.current = "";
    const tick = async () => {
      if (asking) return;
      clearTimeout(timer);
      if (!document.hidden && !working.current) {
        asking = true;
        const v = await call<View>("GET", `${path}?live&most=${most}&seen=${mark.current}`).catch((e) => {
          logProblem("screen picture", e, { path });
          return undefined;
        });
        asking = false;
        if (stopped) return;
        if (v && !working.current) take(v);
      }
      // Right after a click, things move. Otherwise a second is soon enough.
      timer = setTimeout(tick, Date.now() - touched.current < 4000 ? 250 : 1000);
    };
    again.current = () => void tick();
    void tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [path, most, take]);

  const act = useCallback(
    async (a: HandAction) => {
      touched.current = Date.now();
      setProblem("");
      const last = line.current.at(-1);
      // What comes in while the last of it is on its way goes along in one piece.
      if (a.do === "type" && last?.do === "type") last.text = `${last.text}${a.text}`;
      else if (a.do === "scroll" && last?.do === "scroll") Object.assign(last, { dx: (last.dx ?? 0) + (a.dx ?? 0), dy: (last.dy ?? 0) + (a.dy ?? 0) });
      else line.current.push({ ...a });
      if (working.current) return;
      working.current = true;
      try {
        for (let next = line.current.shift(); next; next = line.current.shift()) take(await call<View>("POST", `${path}?seen=${mark.current}`, next));
      } catch (e) {
        line.current = [];
        setProblem(messageOf(e));
      }
      working.current = false;
      touched.current = Date.now();
      again.current();
    },
    [path, take],
  );
  /** Doesn't wait in line. */
  const stop = useCallback(() => void call<View>("POST", `${path}?stop`).then(take, (e) => setProblem(messageOf(e))), [path, take]);
  return { view, problem, act, stop };
}

// ── The picture ─────────────────────────────────────────────────────────────

/** Keys that have a name of their own, as the browser calls them and as the app does. */
const NAMED: Record<string, string> = {
  Enter: "enter", Escape: "escape", Tab: "tab", Backspace: "backspace", Delete: "delete", Insert: "insert", Home: "home", End: "end", PageUp: "pageup", PageDown: "pagedown",
  ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right", " ": "space",
};

interface Spot {
  x: number;
  y: number;
}

function Live({ view, act, drag, children, label }: { view: View; act: (a: HandAction) => void; drag: boolean; children?: ReactNode; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const [zoom, setZoom] = useState({ k: 1, x: 0, y: 0 });
  const fingers = useRef(new Map<number, Spot>());
  const hold = useRef<ReturnType<typeof setTimeout>>(undefined);
  const tapped = useRef<{ at: number; spot: Spot; timer: ReturnType<typeof setTimeout> }>(undefined);
  const move = useRef<{ mode: "press" | "pan" | "scroll" | "drag" | "pinch" | "over"; from: Spot; last: Spot; apart: number }>(undefined);
  const touch = useRef(false);

  const { width = 0, height = 0 } = view;
  /** From a place on the glass to a place in the picture. */
  const inPicture = (p: Spot): Spot | undefined => {
    const r = image.current?.getBoundingClientRect();
    if (!r?.width || !width) return undefined;
    const [x, y] = [((p.x - r.left) / r.width) * width, ((p.y - r.top) / r.height) * height];
    return x >= 0 && y >= 0 && x < width && y < height ? { x: Math.round(x), y: Math.round(y) } : undefined;
  };
  const at = (p: Spot) => {
    const s = inPicture(p);
    return s && { ...s, of: [width, height] as [number, number] };
  };
  const fit = (z: typeof zoom) => {
    const b = box.current!.getBoundingClientRect();
    const k = Math.min(8, Math.max(1, z.k));
    const h = image.current ? image.current.offsetHeight : b.height;
    return { k, x: Math.min(0, Math.max(b.width - b.width * k, z.x)), y: Math.min(0, Math.max(Math.min(0, b.height - h * k), z.y)) };
  };
  /** Bigger or smaller, around one spot that stays where it is. */
  const zoomAt = (p: Spot, by: number, dx = 0, dy = 0) => {
    const b = box.current!.getBoundingClientRect();
    setZoom((z) => {
      const k = Math.min(8, Math.max(1, z.k * by));
      const [px, py] = [p.x - b.left, p.y - b.top];
      return fit({ k, x: px - ((px - z.x) * k) / z.k + dx, y: py - ((py - z.y) * k) / z.k + dy });
    });
  };

  const click = (p: Spot) => {
    const spot = at(p);
    if (!spot) return;
    const before = tapped.current;
    if (before && Date.now() - before.at < 320 && Math.hypot(before.spot.x - p.x, before.spot.y - p.y) < 24) {
      clearTimeout(before.timer);
      tapped.current = undefined;
      return act({ do: "click", count: 2, ...spot });
    }
    // A moment's wait tells one click from two.
    tapped.current = { at: Date.now(), spot: p, timer: setTimeout(() => act({ do: "click", ...spot }), 230) };
  };

  const down = (e: PointerEvent<HTMLDivElement>) => {
    touch.current = e.pointerType !== "mouse";
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (!touch.current) box.current?.focus({ preventScroll: true });
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = { x: e.clientX, y: e.clientY };
    fingers.current.set(e.pointerId, p);
    clearTimeout(hold.current);
    if (fingers.current.size === 2) {
      const [a, b] = [...fingers.current.values()] as [Spot, Spot];
      const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      move.current = { mode: "pinch", from: middle, last: middle, apart: Math.hypot(a.x - b.x, a.y - b.y) };
      return;
    }
    move.current = { mode: "press", from: p, last: p, apart: 0 };
    if (touch.current) {
      // Held still: a right-click.
      hold.current = setTimeout(() => {
        const spot = at(p);
        if (move.current?.mode !== "press" || !spot) return;
        move.current.mode = "over";
        navigator.vibrate?.(12);
        act({ do: "click", button: "right", ...spot });
      }, 520);
    }
  };
  const moved = (e: PointerEvent<HTMLDivElement>) => {
    const m = move.current;
    if (!m || !fingers.current.has(e.pointerId)) return;
    const p = { x: e.clientX, y: e.clientY };
    fingers.current.set(e.pointerId, p);
    if (m.mode === "pinch") {
      const [a, b] = [...fingers.current.values()] as [Spot, Spot];
      if (!b) return;
      const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const apart = Math.hypot(a.x - b.x, a.y - b.y);
      zoomAt(middle, apart / (m.apart || apart), middle.x - m.last.x, middle.y - m.last.y);
      Object.assign(m, { last: middle, apart });
      return;
    }
    if (m.mode === "press") {
      if (Math.hypot(p.x - m.from.x, p.y - m.from.y) < (touch.current ? 9 : 5)) return;
      clearTimeout(hold.current);
      m.mode = !touch.current || drag ? "drag" : zoom.k > 1.02 ? "pan" : "scroll";
    }
    const [dx, dy] = [p.x - m.last.x, p.y - m.last.y];
    if (m.mode === "pan") setZoom((z) => fit({ ...z, x: z.x + dx, y: z.y + dy }));
    if (m.mode === "scroll") {
      const spot = at(m.from);
      const r = image.current!.getBoundingClientRect();
      const grow = (width / r.width) * 1.4;
      if (spot) act({ do: "scroll", ...spot, dx: Math.round(-dx * grow), dy: Math.round(-dy * grow) });
    }
    m.last = p;
  };
  const up = (e: PointerEvent<HTMLDivElement>) => {
    clearTimeout(hold.current);
    const m = move.current;
    if (!fingers.current.delete(e.pointerId) || !m) return;
    if (m.mode === "pinch") {
      // The finger that is left does nothing until it's lifted as well.
      if (fingers.current.size) m.mode = "over";
      return;
    }
    if (e.type !== "pointercancel" && m.mode === "press") click(m.from);
    if (e.type !== "pointercancel" && m.mode === "drag") {
      const [from, to] = [at(m.from), at({ x: e.clientX, y: e.clientY })];
      if (from && to) act({ do: "drag", ...from, toX: to.x, toY: to.y });
    }
    if (!fingers.current.size) move.current = undefined;
  };

  const wheel = useRef((_: WheelEvent) => {});
  wheel.current = (e) => {
    e.preventDefault();
    if (e.ctrlKey) return zoomAt({ x: e.clientX, y: e.clientY }, Math.exp(-e.deltaY / 160));
    const spot = at({ x: e.clientX, y: e.clientY });
    const lines = e.deltaMode === 1 ? 32 : 1;
    if (spot) act({ do: "scroll", ...spot, dx: Math.round(e.deltaX * lines), dy: Math.round(e.deltaY * lines) });
  };
  useEffect(() => {
    const el = box.current!;
    // React listens to the wheel in a way that can't keep the page itself from scrolling.
    const listen = (e: WheelEvent) => wheel.current(e);
    el.addEventListener("wheel", listen, { passive: false });
    return () => el.removeEventListener("wheel", listen);
  }, []);

  const key = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing || ["Control", "Shift", "Alt", "Meta", "CapsLock", "Dead"].includes(e.key)) return;
    e.preventDefault();
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) return act({ do: "type", text: e.key });
    const name = NAMED[e.key] ?? (/^F\d+$/.test(e.key) ? e.key.toLowerCase() : e.key.length === 1 ? e.key.toLowerCase() : undefined);
    if (!name) return;
    act({ do: "key", keys: [e.ctrlKey && "ctrl", e.altKey && "alt", e.shiftKey && "shift", e.metaKey && "meta", name === "+" ? "+" : name].filter(Boolean).join("+") });
  };

  return (
    <div
      ref={box}
      className={`glass ${zoom.k > 1.02 ? "zoomed" : ""}`}
      style={{ "--shape": width && height ? `${width} / ${height}` : "16 / 10" } as CSSProperties}
      tabIndex={view.picture ? 0 : -1}
      role="application"
      aria-label={label}
      aria-describedby="screen-help"
      onPointerDown={view.picture ? down : undefined}
      onPointerMove={moved}
      onPointerUp={up}
      onPointerCancel={up}
      onContextMenu={(e) => {
        e.preventDefault();
        const spot = at({ x: e.clientX, y: e.clientY });
        // On a phone, holding a finger down has already done it.
        if (!touch.current && spot) act({ do: "click", button: "right", ...spot });
      }}
      onKeyDown={view.picture ? key : undefined}
    >
      {view.picture ? <img ref={image} src={view.picture} alt={label} draggable={false} style={{ transform: `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.k})` }} /> : children}
    </div>
  );
}

// ── The keyboard ────────────────────────────────────────────────────────────

/** Stands at the start of the field, so that a phone's backspace is noticed when nothing has been typed. */
const GUARD = "\u200b";

interface Key {
  name: string;
  keys: string;
  title?: string;
}
const MORE: Key[] = [
  { name: "Home", keys: "home" },
  { name: "End", keys: "end" },
  { name: "PgUp", keys: "pageup" },
  { name: "PgDn", keys: "pagedown" },
  { name: "Ins", keys: "insert" },
  ...Array.from({ length: 12 }, (_, i) => ({ name: `F${i + 1}`, keys: `f${i + 1}` })),
];
const KEYS: Key[] = [
  { name: "Esc", keys: "escape" },
  { name: "Tab", keys: "tab" },
  { name: "←", keys: "left", title: "Left" },
  { name: "↑", keys: "up", title: "Up" },
  { name: "↓", keys: "down", title: "Down" },
  { name: "→", keys: "right", title: "Right" },
  { name: "Enter", keys: "enter" },
  { name: "⌫", keys: "backspace", title: "Backspace" },
  { name: "Del", keys: "delete" },
];
const HELD: Record<string, Key[]> = {
  darwin: [
    { name: "⌘", keys: "cmd", title: "Command" },
    { name: "⌥", keys: "alt", title: "Option" },
    { name: "⌃", keys: "ctrl", title: "Control" },
    { name: "⇧", keys: "shift", title: "Shift" },
  ],
  win32: [
    { name: "Ctrl", keys: "ctrl" },
    { name: "Alt", keys: "alt" },
    { name: "Shift", keys: "shift" },
    { name: "Win", keys: "win", title: "Windows key" },
  ],
};
HELD.linux = [...HELD.win32!.slice(0, 3), { name: "Super", keys: "win" }];

function Keys({ act, system, drag, onDrag }: { act: (a: HandAction) => void; system: string; drag: boolean; onDrag: (on: boolean) => void }) {
  const [held, setHeld] = useState<string[]>([]);
  const [more, setMore] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [empty, setEmpty] = useState(true);
  const field = useRef<HTMLInputElement>(null);
  const was = useRef(GUARD);

  const reset = () => {
    was.current = GUARD;
    if (field.current) field.current.value = GUARD;
    setEmpty(true);
  };
  useEffect(reset, []);

  /** A key, together with whatever is held down. That lets go of them again. */
  const press = (keys: string) => {
    act({ do: "key", keys: [...held, keys].join("+") });
    setHeld([]);
    reset();
  };
  /** Works out what changed in the field, which also covers a phone correcting a word. */
  const read = () => {
    const el = field.current!;
    const [before, now] = [[...was.current], [...el.value]];
    let same = 0;
    while (same < before.length && before[same] === now[same]) same++;
    const typed = now.slice(same).filter((c) => c !== GUARD).join("");
    // The guard itself only counts when it was all there was.
    const gone = before.slice(same).filter((c) => c !== GUARD || before.length === 1).length;
    if (held.length && typed.length === 1) return press(typed.toLowerCase());
    if (gone) act({ do: "erase", count: gone });
    if (typed) act({ do: "type", text: typed });
    was.current = el.value;
    if (!el.value) reset();
    else setEmpty(!now.some((c) => c !== GUARD));
  };

  return (
    <div className="keys">
      <form
        className="address"
        onSubmit={(e) => {
          e.preventDefault();
          press("enter");
        }}
      >
        <span className="typing" data-hint={empty ? (held.length ? "Now the other key" : "Type here, it goes to the screen") : undefined}>
        <input
          ref={field}
          className={`field ${hidden ? "masked" : ""}`}
          type="text"
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="enter"
          aria-label="Type on the screen"
          onFocus={(e) => {
            const el = e.currentTarget;
            // Past the guard, so the first backspace takes it.
            requestAnimationFrame(() => el.setSelectionRange(el.value.length, el.value.length));
          }}
          onInput={read}
          onBlur={reset}
          onKeyDown={(e) => {
            // These have nothing to do in the field, so they go to the screen.
            const name = NAMED[e.key];
            if (e.nativeEvent.isComposing || !name || ["enter", "backspace", "space"].includes(name)) return;
            e.preventDefault();
            press(name);
          }}
        />
        </span>
        <button type="button" className="button" aria-pressed={hidden} title="Hide what you type here, for a password" onClick={() => setHidden(!hidden)}>
          {hidden ? "Show" : "Hide"}
        </button>
      </form>
      {/* Pressing a key must not close the phone's keyboard, so the field keeps the focus. */}
      <div className="keybar" onPointerDown={(e) => e.target instanceof Element && e.target.closest("button") && e.preventDefault()}>
        <button type="button" className="key wide" title="Open the keyboard" aria-label="Keyboard" onClick={() => field.current?.focus()}>
          <Keyboard />
        </button>
        {(HELD[system] ?? HELD.linux!).map((k) => (
          <button key={k.keys} type="button" className="key" title={`${k.title ?? k.name}, for the next key`} aria-label={k.title ?? k.name} aria-pressed={held.includes(k.keys)} onClick={() => setHeld((h) => (h.includes(k.keys) ? h.filter((x) => x !== k.keys) : [...h, k.keys]))}>
            {k.name}
          </button>
        ))}
        {KEYS.map((k) => (
          <button key={k.keys} type="button" className="key" aria-label={k.title ?? k.name} onClick={() => press(k.keys)}>
            {k.name}
          </button>
        ))}
        <button type="button" className="key" aria-pressed={drag} title="With this on, moving a finger over the picture drags" onClick={() => onDrag(!drag)}>
          Drag
        </button>
        <button type="button" className="key" aria-expanded={more} onClick={() => setMore(!more)}>
          More
        </button>
        {more &&
          MORE.map((k) => (
            <button key={k.keys} type="button" className="key" onClick={() => press(k.keys)}>
              {k.name}
            </button>
          ))}
      </div>
    </div>
  );
}

// ── Another computer ────────────────────────────────────────────────────────

function AddComputer({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const [address, setAddress] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  return (
    <form
      className="sheet stack"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setProblem("");
        try {
          await call("POST", "/api/computer/machines", { address, code, name });
          onDone();
        } catch (error) {
          setProblem(messageOf(error));
        }
        setBusy(false);
      }}
    >
      <h4>Add another computer of yours</h4>
      <ol className="steps">
        <li>Open Bubbles on that computer. It can be a Mac, a PC or a Linux computer.</li>
        <li>Press the phone at its top left, turn Devices on, and press Pair a computer.</li>
        <li>Write what it shows here.</li>
      </ol>
      <input className="field" autoCapitalize="off" autoComplete="off" spellCheck={false} aria-label="Its address" placeholder="Address, such as 192.168.1.20:4143" value={address} onChange={(e) => setAddress(e.target.value)} />
      <input className="field" autoCapitalize="characters" autoComplete="off" spellCheck={false} aria-label="Its code" placeholder="Code" value={code} onChange={(e) => setCode(e.target.value)} />
      <input className="field" autoComplete="off" aria-label="What to call it" placeholder="What to call it, such as Office PC" maxLength={30} value={name} onChange={(e) => setName(e.target.value)} />
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      <div className="row">
        <button className="button small main" disabled={busy || !address.trim() || !code.trim()}>
          {busy ? "Adding" : "Add it"}
        </button>
        <button type="button" className="button small" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

// ── The panel ───────────────────────────────────────────────────────────────

interface Props {
  what: Hands;
  onWhat: (w: Hands) => void;
  /** The computer the app runs on. */
  system: string;
  /** The person's other computers, and the one that is picked. Empty is this one. */
  machines: MachineInfo[];
  machine: string;
  onMachines: () => Promise<void>;
  /** What the models may work with in the chat that's open. */
  hands: Hands[];
  onHand: (h: Hands, on: boolean) => void;
  onConnections: () => void;
  /** Looked at from a paired phone. */
  onDevice?: boolean;
  /** Set when this phone may not see the computer. */
  noComputer?: boolean;
}

const wide = () => Math.min(2200, Math.max(1000, Math.round((innerWidth > 800 ? 900 : innerWidth * 2) * Math.min(2, devicePixelRatio || 1))));

export function Screen(p: Props) {
  const { what } = p;
  const [most] = useState(wide);
  const { view, problem, act, stop } = useScreen(what, most);
  const [address, setAddress] = useState<string>();
  const [toOpen, setToOpen] = useState("");
  const [drag, setDrag] = useState(false);
  const [adding, setAdding] = useState(false);
  const [trouble, setTrouble] = useState("");
  const other = p.machines.find((m) => m.id === p.machine);
  const system = other && what === "computer" ? other.system : p.system;
  const name = other?.name ?? COMPUTER_NAME[p.system] ?? "This computer";
  const isOn = p.hands.includes(what);
  const at = view.by && PROVIDER_NAME[view.by.provider];

  const pick = async (machine: string) => {
    setTrouble("");
    setAdding(false);
    try {
      if (machine !== p.machine) {
        await call("POST", "/api/computer?seen=none", { do: "machine", what: machine });
        await p.onMachines();
      }
      p.onWhat("computer");
    } catch (e) {
      setTrouble(messageOf(e));
    }
  };

  return (
    <>
      <div className="row">
        <div className="choices screens" role="radiogroup" aria-label="Which screen" onKeyDown={moveRadio}>
          <button type="button" role="radio" aria-checked={what === "browser"} tabIndex={what === "browser" ? 0 : -1} onClick={() => p.onWhat("browser")}>
            Browser
          </button>
          {[{ id: "", name: COMPUTER_NAME[p.system] ?? "This computer" }, ...p.machines].map((m) => (
            <button key={m.id} type="button" role="radio" aria-checked={what === "computer" && p.machine === m.id} tabIndex={what === "computer" && p.machine === m.id ? 0 : -1} disabled={p.noComputer} onClick={() => pick(m.id)}>
              {m.name}
            </button>
          ))}
        </div>
        {!p.onDevice && (
          <button type="button" className="button square" aria-label="Add another computer" title="Add another computer of yours" aria-expanded={adding} onClick={() => setAdding(!adding)}>
            <Plus />
          </button>
        )}
      </div>
      {trouble && (
        <p className="problem" role="alert">
          {trouble}
        </p>
      )}
      {adding && (
        <AddComputer
          onCancel={() => setAdding(false)}
          onDone={async () => {
            setAdding(false);
            await p.onMachines();
            p.onWhat("computer");
          }}
        />
      )}

      <label className="hand-over">
        <input type="checkbox" className="switch" checked={isOn} onChange={(e) => p.onHand(what, e.target.checked)} />
        <span>
          <b>{what === "browser" ? "Do it in the browser" : `Let them work ${name.replace(/^This /, "this ")}`}</b>
          {what === "browser"
            ? " In this chat, whoever answers does things here on websites, where you can watch."
            : ` In this chat, whoever answers sees ${system === "linux" && view.place === "own" ? "a desktop of its own" : "the whole screen"} and has the mouse and keyboard. What's on it goes to that model's company.`}
        </span>
      </label>

      {what === "browser" && (
        <form
          className="address"
          onSubmit={(e) => {
            e.preventDefault();
            void act({ do: "go", what: address ?? view.url ?? "" }).then(() => setAddress(undefined));
            (document.activeElement as HTMLElement | null)?.blur();
          }}
        >
          <button type="button" className="button square" aria-label="Back" title="Back" disabled={!view.open} onClick={() => act({ do: "back" })}>
            <Back />
          </button>
          <input
            className="field"
            inputMode="url"
            autoCapitalize="off"
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="go"
            aria-label="Web address or search"
            placeholder="Address or search"
            value={address ?? view.url ?? ""}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => setAddress(e.target.value)}
            onBlur={() => address === "" && setAddress(undefined)}
          />
          {address === undefined && view.open ? (
            <button type="button" className="button square" aria-label="Load it again" title="Load it again" onClick={() => act({ do: "reload" })}>
              <Reload />
            </button>
          ) : (
            <button className="button main" disabled={!(address ?? view.url)}>
              Go
            </button>
          )}
        </form>
      )}

      {what === "computer" && view.picture && (
        <form
          className="address"
          onSubmit={(e) => {
            e.preventDefault();
            void act({ do: "open", what: toOpen });
            setToOpen("");
          }}
        >
          <input className="field" autoCapitalize="off" autoComplete="off" spellCheck={false} enterKeyHint="go" aria-label="Open an app, a file or a web address" placeholder="Open an app, a file or an address" value={toOpen} onChange={(e) => setToOpen(e.target.value)} />
          <button className="button main" disabled={!toOpen.trim()}>
            Open
          </button>
        </form>
      )}

      <div className="viewer">
        {at && (
          <div className="at-it" data-model={view.by?.provider} role="status">
            {view.held ? (
              <>
                <span>You have it. {at} waits.</span>
                <button className="button small" onClick={() => act({ do: "handBack" })}>
                  Hand back
                </button>
              </>
            ) : (
              <>
                <span className="socket in" />
                <span>{at} is working here. Touch it to take over.</span>
                <button className="button small" onClick={stop}>
                  Stop
                </button>
              </>
            )}
          </div>
        )}
        <Live view={view} act={act} drag={drag} label={what === "browser" ? `The browser${view.title ? `, showing ${view.title}` : ""}. Click to click there, type to type there.` : `${name}'s screen. Click to click there, type to type there.`}>
          <p className="quiet">
            {view.problem ??
              (what === "browser"
                ? "The browser isn't open yet. Type an address above, or ask any model to look something up."
                : view.system
                  ? "Getting a picture of the screen."
                  : "One moment.")}
          </p>
        </Live>
      </div>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}

      {what === "computer" && Boolean(view.missing?.length) && (
        <div className="sheet stack">
          <h4>macOS wants your permission first{other && `, on ${other.name}`}</h4>
          {view.missing!.map((m) => (
            <div key={m} className="row">
              <span className="push-text">{m === "screen" ? "To see the screen" : "To use the mouse and keyboard"}</span>
              <button className="button small" onClick={() => act({ do: "settings", what: m })}>
                Open System Settings
              </button>
            </div>
          ))}
          <p className="quiet">Turn Bubbles on in the list there. macOS may ask you to open Bubbles again after that.</p>
          <button className="button small" style={{ justifySelf: "start" }} onClick={() => act({ do: "check" })}>
            Check again
          </button>
        </div>
      )}
      {what === "computer" && view.needs === "own-desktop" && view.place === "screen" && (
        <button className="button" style={{ justifySelf: "start" }} onClick={() => act({ do: "place", place: "own" })}>
          Use a separate desktop instead
        </button>
      )}

      {view.picture && <Keys act={act} system={system} drag={drag} onDrag={setDrag} />}

      {what === "computer" && !other && system === "linux" && (
        <div className="group">
          <h3>Which desktop</h3>
          <div className="choices" role="radiogroup" aria-label="Which desktop" onKeyDown={moveRadio}>
            {(["screen", "own"] as const).map((w) => (
              <button key={w} type="button" role="radio" aria-checked={(view.place ?? "screen") === w} tabIndex={(view.place ?? "screen") === w ? 0 : -1} onClick={() => act({ do: "place", place: w })}>
                {w === "screen" ? "Yours" : "A separate one"}
              </button>
            ))}
          </div>
          <p className="quiet">On a separate one, the models can work while you use the computer yourself.</p>
        </div>
      )}

      <p className="quiet" id="screen-help">
        {view.picture && "Click, drag and scroll on the picture. On a phone, hold for a right-click and pinch to zoom. "}
        {what === "browser" ? (
          <>
            Boxes for passwords, codes and card numbers are blanked out before a model reads a page. Every model here shares this browser. Choose
            where it runs in{" "}
            <button className="plain in-text" onClick={p.onConnections}>
              Connections
            </button>
            .
          </>
        ) : (
          "Passwords on the screen aren't blanked out here, so sign in to things in the browser when you can. The models can't touch Bubbles itself."
        )}
      </p>
      {what === "computer" && other && !p.onDevice && (
        <button
          className="plain"
          style={{ justifySelf: "start", marginLeft: -6 }}
          onClick={async () => {
            await call("DELETE", "/api/computer/machines", { id: other.id }).catch((e) => setTrouble(messageOf(e)));
            await p.onMachines();
          }}
        >
          Take {other.name} off the list
        </button>
      )}
    </>
  );
}
