"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { CSSProperties } from "react";
import type { ProviderId } from "@/shared/types";

// The face of the app: a pair of bubbles that look around. Their colour is the
// model that's on, and what they do says how things are going.

export type Mood = "idle" | "thinking" | "writing" | "watching" | "asking";
/** Something that just happened. It plays once, and then the mood goes on. */
export type Moment = { what: "done" | "proud" | "worried" | "hello"; at: number };

/** open, half shut, shut, shut and smiling, or slanted */
type Lid = "open" | "half" | "shut" | "smile" | "sad";
interface Face {
  left: Lid;
  right: Lid;
  /** Where it looks: from -4 to 4 each way. */
  x: number;
  y: number;
  pupils?: "small" | "big";
  asleep?: boolean;
  /** How long it stays like this. */
  ms: number;
}

const face = (x: number, y: number, ms: number, more: Partial<Face> = {}): Face => ({ left: "open", right: "open", x, y, ms, ...more });
const both = (lid: Lid) => ({ left: lid, right: lid });
const between = (from: number, to: number) => from + Math.random() * (to - from);
const one = <T,>(...list: T[]): T => list[Math.floor(Math.random() * list.length)]!;

function* blink(x = 0, y = 0): Generator<Face> {
  yield face(x, y, 110, both("shut"));
  // Now and then twice, as people do.
  if (Math.random() < 0.2) {
    yield face(x, y, 130);
    yield face(x, y, 100, both("shut"));
  }
}
function* wink(): Generator<Face> {
  const side = one("left", "right");
  yield face(0, 0, 180);
  yield face(0, 0, 420, { [side]: "smile", [side === "left" ? "right" : "left"]: "half" });
  yield face(0, 0, 600);
}

/** Awake, then drowsy, then asleep: nothing has moved here for a while. */
const DROWSY = 50_000;
const ASLEEP = 75_000;

function* idle(quiet: () => number): Generator<Face> {
  for (;;) {
    if (quiet() > ASLEEP) yield face(0, 1, 1500, { ...both("shut"), asleep: true });
    else if (quiet() > DROWSY) {
      yield face(0, 2, between(1600, 2600), both("half"));
      yield face(0, 2, 420, both("shut"));
      yield face(0, 2, 700, { left: "half", right: "shut" });
    } else {
      yield face(0, 0, between(1400, 3200));
      yield* blink();
      if (Math.random() < 0.12) yield* wink();
      else if (Math.random() < 0.55) {
        const [x, y] = one([-3.4, 0], [3.4, 0], [2.6, -2.4], [-2.6, -2.4], [0, 2.6], [-2.8, 2]);
        yield face(x, y, between(500, 1100));
      }
    }
  }
}
function* thinking(): Generator<Face> {
  for (;;) {
    yield face(-2.8, -3, between(500, 900));
    yield face(0, -3.6, between(300, 600));
    yield face(2.8, -3, between(500, 900));
    if (Math.random() < 0.45) yield* blink(2.8, -3);
    if (Math.random() < 0.3) yield face(3.6, 0, 500, both("half"));
  }
}
/** Along the line, and back to the start of the next one. */
function* writing(): Generator<Face> {
  for (let line = 0; ; line++) {
    for (const x of [-3.4, -1.6, 0.2, 2, 3.4]) yield face(x, 1.8, between(130, 260));
    if (line % 3 === 2) yield* blink(3.4, 1.8);
  }
}
function* watching(): Generator<Face> {
  for (;;) {
    yield face(3.6, between(-1.2, 1.6), between(500, 1200), { pupils: "big" });
    if (Math.random() < 0.35) yield* blink(3.6, 0);
    yield face(between(2, 3.8), between(-2, 2.4), between(300, 800), { pupils: "big" });
  }
}
/** Looking right at you. It needs something. */
function* asking(): Generator<Face> {
  for (;;) {
    yield face(0, 0, 1500, { pupils: "big" });
    yield* blink();
    yield face(0, 0, 260, { pupils: "big", left: "half" });
  }
}
const MOODS: Record<Mood, (quiet: () => number) => Generator<Face>> = { idle, thinking, writing, watching, asking };

function* playing(what: Moment["what"]): Generator<Face> {
  if (what === "hello") {
    yield face(0, 0, 90, both("shut"));
    yield face(0, -1, 500, { pupils: "small" });
    yield* blink();
  }
  if (what === "done") {
    yield face(0, 0, 260);
    yield face(0, 0, 620, { left: "open", right: "smile" });
    yield face(0, 0, 500);
  }
  if (what === "proud") {
    yield face(0, 0, 1500, both("smile"));
    yield face(0, 0, 200);
    yield face(0, 0, 700, both("smile"));
    yield* wink();
  }
  if (what === "worried") {
    for (const x of [-3, 3, -3, 3, 0]) yield face(x, 1, 620, { ...both("sad"), pupils: "small" });
  }
}

/** For someone who has asked their computer for less motion: one face for each mood, and no blinking. */
const STILL: Record<Mood, Face> = {
  idle: face(0, 0, 0),
  thinking: face(2.8, -3, 0),
  writing: face(-1.6, 1.8, 0),
  watching: face(3.6, 0, 0, { pupils: "big" }),
  asking: face(0, 0, 0, { pupils: "big" }),
};

const WORDS: Record<Mood, string> = {
  idle: "",
  thinking: "Thinking",
  writing: "Writing",
  watching: "Working on a screen",
  asking: "Waiting for your answer",
};

interface Props {
  mood?: Mood;
  moment?: Moment;
  /** The models that are on. The first two colour the eyes. */
  models: readonly ProviderId[];
}

export function Eyes({ mood = "idle", moment, models }: Props) {
  const id = useId();
  const svg = useRef<SVGSVGElement>(null);
  const [now, setNow] = useState<Face>(STILL.idle);
  const [again, setAgain] = useState(0);
  const last = useRef(0);
  const asleep = useRef(false);
  asleep.current = now.asleep === true;
  const woken = useRef(false);

  useEffect(() => {
    if (!last.current) last.current = Date.now();
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return setNow(STILL[mood]);
    const script = (function* () {
      if (moment && Date.now() - moment.at < 700) yield* playing(moment.what);
      else if (woken.current) yield* playing("hello");
      woken.current = false;
      yield* MOODS[mood](() => Date.now() - last.current);
    })();
    let timer: ReturnType<typeof setTimeout>;
    const step = () => {
      // Nobody is looking, so there's no use in moving.
      if (document.hidden) return void (timer = setTimeout(step, 1000));
      const next = script.next().value as Face;
      setNow(next);
      timer = setTimeout(step, next.ms);
    };
    step();
    return () => clearTimeout(timer);
  }, [mood, moment, again]);

  // Anything the person does here wakes it, and it looks where the mouse goes.
  useEffect(() => {
    const awake = () => {
      last.current = Date.now();
      if (!asleep.current) return;
      woken.current = true;
      setAgain((n) => n + 1);
    };
    let frame = 0;
    const follow = (e: PointerEvent) => {
      awake();
      if (mood !== "idle" || e.pointerType !== "mouse" || frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const box = svg.current?.getBoundingClientRect();
        if (!box?.width) return;
        const [dx, dy] = [e.clientX - box.left - box.width / 2, e.clientY - box.top - box.height / 2];
        const far = Math.hypot(dx, dy);
        const reach = Math.min(3.8, far / 30);
        setNow((f) => (f.left === "open" && f.right === "open" ? { ...f, x: (dx / (far || 1)) * reach, y: (dy / (far || 1)) * reach } : f));
      });
    };
    addEventListener("pointermove", follow, { passive: true });
    addEventListener("pointerdown", awake, { passive: true });
    addEventListener("keydown", awake);
    return () => {
      removeEventListener("pointermove", follow);
      removeEventListener("pointerdown", awake);
      removeEventListener("keydown", awake);
      cancelAnimationFrame(frame);
    };
  }, [mood]);

  /** One is bigger than the other, like two bubbles that have stuck together. */
  const eye = (side: "left" | "right", [x, y, scale]: [number, number, number], model: ProviderId | undefined) => (
    <g className={`eye ${side}`} data-model={model} data-lid={now[side]} transform={`translate(${x} ${y}) scale(${scale})`} style={{ "--k": scale } as CSSProperties}>
      <clipPath id={`${id}${side}`}>
        <circle r="11.3" />
      </clipPath>
      <circle className="ball" r="11.3" />
      <g clipPath={`url(#${id}${side})`}>
        <g className="gaze" style={{ transform: `translate(${now.x + (side === "left" ? 0.7 : -0.7)}px, ${now.y}px)` }}>
          <circle className="iris" r="7.1" />
          <circle className="pupil" r="4.7" />
          <circle className="spark" cx="2.1" cy="-2.4" r="2" />
          <circle className="spark" cx="-1.9" cy="2.2" r="0.9" />
        </g>
        <path className="lid" d="M-18 -30H18V12Q0 17-18 12Z" />
        <path className="crease" d="M-6 1.6Q0 7.4 6 1.6" />
        <path className="crease up" d="M-6.4 1.6Q0-7 6.4 1.6" />
      </g>
      <path className="shine" d="M-7.9-3.3A8.6 8.6 0 0 1-3.3-7.9" />
      <circle className="rim" r="11.3" />
    </g>
  );

  return (
    <svg ref={svg} className={`eyes ${now.asleep ? "asleep" : ""} ${now.pupils ?? ""}`} viewBox="0 0 50 32" role="img" aria-label={WORDS[mood] || (now.asleep ? "Asleep" : "Bubbles")}>
      {eye("left", [13.6, 18, 1.08], models[0])}
      {eye("right", [35.4, 15.6, 0.86], models[1] ?? models[0])}
      <g className="breath">
        <circle cx="41" cy="6" r="1.7" />
        <circle cx="45" cy="5" r="2.4" />
        <circle cx="40" cy="4" r="1.2" />
      </g>
    </svg>
  );
}
