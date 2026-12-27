"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { OwnCommand, Reading } from "@/shared/commands";
import { readMessage } from "@/shared/commands";
import type { Choice, Hands, How, Mode, ProviderId, ProviderStatus } from "@/shared/types";
import { PROVIDERS, PROVIDER_NAME } from "@/shared/types";
import { nameList } from "@/shared/words";
import type { Picks } from "./App";
import { CommandMenu, matching, whatHappens } from "./Commands";
import type { Entry } from "./Commands";
import { remembered } from "./client";
import { Chevron, Clip, Close, Globe, Screen, Slash, Up } from "./icons";

const WAYS: { id: How; name: string; about: string }[] = [
  { id: "one", name: "One", about: "One model answers. Click another to switch." },
  { id: "once", name: "At once", about: "Every model that's on answers side by side. They only look, so they can't get in each other's way." },
  { id: "turns", name: "In turns", about: "Every model that's on answers one after another, and builds on the last." },
  { id: "swarm", name: "Swarm", about: "The super chat: everyone who's on makes it, they compare without knowing whose is whose, combine the best, check it, and go round until they all agree it's done." },
];

const MODES: { id: Mode; name: string; about: string }[] = [
  { id: "read", name: "Read only", about: "Looks and advises. Changes nothing." },
  { id: "ask", name: "Ask first", about: "Asks before it changes a file, runs a command or uses a connection." },
  { id: "auto", name: "Hands-free", about: "Works in the project's folder, the browser and connections without asking." },
];

/** max and ultra spend a plan quickly, so they are named for what they are. */
const EFFORT: Record<string, string> = {
  minimal: "Quickest",
  low: "Quick",
  medium: "Balanced",
  high: "Thorough",
  xhigh: "Very thorough",
  max: "Most thorough",
  ultra: "Most thorough, with helpers",
  persistent: "Keeps going",
};

interface Props {
  accounts: ProviderStatus[];
  how: How;
  /** The models that are on, in the order they answer. */
  on: ProviderId[];
  picks: Picks;
  mode: Mode;
  running: boolean;
  plugged: boolean;
  draftKey: string;
  /** Text to put in the box, such as a command picked from the list. */
  given?: { text: string };
  own: OwnCommand[];
  hands: Hands[];
  /** The one that is picked in the Screen panel, by name. */
  computer: string;
  /** This phone may not hand over the computer. */
  noComputer?: boolean;
  onHand: (h: Hands, on: boolean) => void;
  onHow: (h: How) => void;
  onModel: (p: ProviderId) => void;
  onVersion: (c: Choice) => void;
  onMode: (m: Mode) => void;
  onSend: (typed: string, files: File[], reading: Reading) => Promise<boolean>;
  onStop: () => void;
  onSetUp: () => void;
}

function placeholder(how: How, on: ProviderId[], setUp: boolean): string {
  const names = on.map((id) => PROVIDER_NAME[id]);
  if (!setUp) return `${names[0]} isn't set up yet`;
  if (how === "swarm") return on.length === 1 ? `What should ${names[0]} make?` : `What should ${on.length === PROVIDERS.length ? "all four" : nameList(names)} make together?`;
  if (on.length === 1) return `Message ${names[0]}`;
  // The numbers on the sockets say the rest.
  if (how === "turns") return `Message ${names[0]}, then ${names.length > 2 ? "the others" : names[1]}`;
  return on.length === PROVIDERS.length ? "Message all four" : `Message ${nameList(names)}`;
}

export function Composer(p: Props) {
  const { accounts, how, on, mode, running } = p;
  const [text, setText] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [over, setOver] = useState(false);
  const [sending, setSending] = useState(false);
  /** A saying the person meant as plain words after all. */
  const [plain, setPlain] = useState("");
  const [shut, setShut] = useState(false);
  const [at, setAt] = useState(0);
  const box = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);

  const first = on[0] ?? "claude";
  const known = accounts.length > 0;
  const isReady = (id: ProviderId) => !known || accounts.some((a) => a.id === id && a.state === "ready");
  const needsSetUp = !on.some(isReady);
  const read = readMessage(text, p.own.map((o) => o.name));
  const reading: Reading = read.said && read.said.toLowerCase() === plain ? { text: text.trim() } : read;
  /** Something the app does itself, which can be done at any time. */
  const isAct = Boolean(reading.command?.act && !(reading.command.hands && reading.text)) || Boolean(reading.command?.on && !reading.text);
  const canSend = isAct || ((text.trim() || files.length > 0) && !reading.short && !running && !sending && !needsSetUp);

  // While only the command itself is being typed, show what there is.
  const menu = !shut && /^\/[\w:-]*$/.test(text) ? matching(text, p.own) : [];
  const picked = Math.min(at, menu.length - 1);

  // On a phone, the keyboard only opens when it's asked for.
  useEffect(() => {
    if (matchMedia("(pointer: fine)").matches) box.current?.focus();
  }, [p.draftKey]);
  useEffect(() => {
    if (!p.given) return;
    write(p.given.text);
    box.current?.focus();
  }, [p.given]);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [text]);

  function write(next: string) {
    setText(next);
    setShut(false);
    setAt(0);
    if (!next) setPlain("");
  }
  const pick = (e: Entry) => {
    // These need nothing written after them, so they happen right away.
    if (e.command?.act && !e.takes) {
      write("");
      return void p.onSend(`/${e.name}`, [], readMessage(`/${e.name}`));
    }
    write(`/${e.name} `);
    box.current?.focus();
  };
  const send = async () => {
    if (!canSend) return;
    setSending(true);
    const kept = { text, files };
    write("");
    setFiles([]);
    const ok = await p.onSend(kept.text, kept.files, reading);
    if (!ok) {
      setText(kept.text);
      setFiles(kept.files);
    }
    setSending(false);
    if (matchMedia("(pointer: fine)").matches) box.current?.focus();
  };

  return (
    <div className="desk" data-model={first}>
      <Jacks {...p} />
      <form
        className={`box ${over ? "drop" : ""}`}
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          setFiles((f) => [...f, ...e.dataTransfer.files]);
        }}
      >
        {files.length > 0 && (
          <div className="attached">
            {files.map((f, i) => (
              <button key={i} type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles(files.filter((_, n) => n !== i))}>
                {f.name} <Close />
              </button>
            ))}
          </div>
        )}
        {menu.length > 0 && <CommandMenu list={menu} at={picked} onAt={setAt} onPick={pick} />}
        {(reading.command || reading.own) && (
          <p className="will" role="status">
            <span>
              <b>/{reading.command?.name ?? reading.own}</b> {whatHappens(reading, on, PROVIDERS.filter((id) => known && isReady(id)))}
            </span>
            {reading.said && (
              <button type="button" className="plain" onClick={() => setPlain(reading.said!.toLowerCase())}>
                I just meant the words
              </button>
            )}
          </p>
        )}
        <label className="hidden-label" htmlFor="message">
          Message
        </label>
        <textarea
          id="message"
          ref={box}
          rows={1}
          value={text}
          placeholder={placeholder(how, on, !needsSetUp)}
          aria-controls={menu.length ? "commands" : undefined}
          aria-activedescendant={menu.length ? `command-${picked}` : undefined}
          onChange={(e) => write(e.target.value)}
          onKeyDown={(e) => {
            if (menu.length && !e.nativeEvent.isComposing) {
              const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
              if (by) setAt((picked + by + menu.length) % menu.length);
              else if (e.key === "Escape") setShut(true);
              // With its whole name written, Enter uses it as it is. Tab leaves room to write something after it.
              else if (e.key === "Enter" && text.slice(1).toLowerCase() === menu[picked]!.name.toLowerCase() && !reading.short) void send();
              else if (e.key === "Enter" || e.key === "Tab") pick(menu[picked]!);
              if (by || ["Escape", "Enter", "Tab"].includes(e.key)) return e.preventDefault();
            }
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send();
            }
          }}
          onPaste={(e) => {
            if (e.clipboardData.files.length === 0) return;
            e.preventDefault();
            setFiles((f) => [...f, ...e.clipboardData.files]);
          }}
        />
        <footer>
          <button type="button" className="plain icon" aria-label="Add files" title="Add files" onClick={() => picker.current?.click()}>
            <Clip />
          </button>
          <button
            type="button"
            className="plain icon"
            aria-label="Commands"
            title="Everything you can type"
            onClick={() => {
              write("/");
              box.current?.focus();
            }}
          >
            <Slash />
          </button>
          <input
            ref={picker}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              setFiles((f) => [...f, ...(e.target.files ?? [])]);
              e.target.value = "";
            }}
          />
          {on.length === 1 ? <Version id={first} {...p} /> : <Versions {...p} />}
          {how === "once" && on.length > 1 ? (
            <span className="fixed" title="So four models can't change the same file, or send the same email four times. In turns, they can do things.">
              Read only
            </span>
          ) : (
            <span className="pick" title={MODES.find((m) => m.id === mode)!.about}>
              <select aria-label="What it may do" value={mode} onChange={(e) => p.onMode(e.target.value as Mode)}>
                {MODES.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
              <Chevron />
            </span>
          )}
          <HandSwitches {...p} />
          {running && !isAct ? (
            <button type="button" className="button" onClick={p.onStop}>
              Stop
            </button>
          ) : needsSetUp && !isAct ? (
            <button type="button" className="button main" onClick={p.onSetUp}>
              Set up {PROVIDER_NAME[first]}
            </button>
          ) : (
            <button className="button cord send" aria-label="Send" disabled={!canSend}>
              <span>Send</span>
              <Up />
            </button>
          )}
        </footer>
      </form>
    </div>
  );
}

/** Whether whoever answers works in the browser, or on the whole computer. */
function HandSwitches({ hands, computer, how, on, noComputer, onHand }: Props) {
  const [asking, setAsking] = useState(false);
  // "This Mac" in the middle of a sentence is "this Mac". Another one goes by its own name.
  const name = computer.replace(/^This /, "this ");
  const isOn = (h: Hands) => hands.includes(h);
  const side = how === "once" && on.length > 1;
  return (
    <span className="hands">
      <button type="button" className="hand" aria-label="Browser" aria-pressed={isOn("browser")} title="Do it in the shared browser, where you can watch and take over" onClick={() => onHand("browser", !isOn("browser"))}>
        <Globe />
        <span>Browser</span>
      </button>
      {!noComputer && (
        <button
          type="button"
          className="hand"
          aria-label="Computer"
          aria-pressed={isOn("computer")}
          title={side ? "Side by side, nobody gets the mouse. One at a time, in turns and in a swarm, they do." : `See the screen of ${name}, and work its mouse and keyboard`}
          onClick={() => (isOn("computer") ? onHand("computer", false) : remembered.get("computer-ok", false) ? onHand("computer", true) : setAsking(true))}
        >
          <Screen />
          <span>Computer</span>
        </button>
      )}
      {asking && (
        <div className="popup consent" role="alertdialog" aria-label={`Let them work ${name}?`}>
          <b>Let them work {name}?</b>
          <p>
            In this chat, whoever answers sees the whole screen and has the mouse and keyboard. What&apos;s on the screen goes to that model&apos;s
            company, so close anything private first.
          </p>
          <p>You can take over at any moment. In Ask first, it asks before it clicks or types.</p>
          <div className="row">
            <button
              type="button"
              className="button small main"
              onClick={() => {
                remembered.set("computer-ok", true);
                setAsking(false);
                onHand("computer", true);
              }}
            >
              Turn it on
            </button>
            <button type="button" className="button small" onClick={() => setAsking(false)}>
              Not now
            </button>
          </div>
        </div>
      )}
    </span>
  );
}

/** Which version of one model to use, and how hard it thinks. */
function Version({ id, accounts, picks, onVersion }: Props & { id: ProviderId }) {
  const models = accounts.find((a) => a.id === id)?.models ?? [];
  const picked = picks[id];
  const model = models.find((m) => m.id === picked?.model) ?? models.find((m) => m.isDefault) ?? models[0];
  const efforts = model?.efforts ?? [];
  if (!model) return null;
  return (
    <>
      <span className="pick" title={model.note}>
        <select aria-label={`${PROVIDER_NAME[id]} model`} value={model.id} onChange={(e) => onVersion({ provider: id, model: e.target.value })}>
          {models.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name.replace(/^Default, (.*)/, "$1, the default")}
              {m.note && /free plan/i.test(m.note) ? " (not free)" : ""}
            </option>
          ))}
        </select>
        <Chevron />
      </span>
      {efforts.length > 0 && (
        <span className="pick effort" title="How hard it thinks before it answers">
          <select
            aria-label={`${PROVIDER_NAME[id]} effort`}
            value={picked?.effort ?? ""}
            onChange={(e) => onVersion({ provider: id, model: model.id, effort: e.target.value || undefined })}
          >
            <option value="">Usual effort</option>
            {efforts.map((e) => (
              <option key={e} value={e}>
                {EFFORT[e] ?? e}
              </option>
            ))}
          </select>
          <Chevron />
        </span>
      )}
    </>
  );
}

/** The same choices for every model that is on, tucked behind one button. */
function Versions(p: Props) {
  const [open, setOpen] = useState(false);
  const area = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !area.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", away);
    return () => {
      window.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", away);
    };
  }, [open]);
  return (
    <span className="pick" ref={area}>
      <button type="button" className="versions" aria-expanded={open} onClick={() => setOpen(!open)}>
        {p.on.length} models
      </button>
      <Chevron />
      {open && (
        <div className="popup" role="group" aria-label="Models">
          {p.on.map((id) => (
            <div key={id} className="row" data-model={id}>
              <b>{PROVIDER_NAME[id]}</b>
              <Version id={id} {...p} />
            </div>
          ))}
        </div>
      )}
    </span>
  );
}

interface Cord {
  key: string;
  id: ProviderId;
  d: string;
}

/** The row of sockets, and the cords that run down from the chat into them. */
function Jacks({ accounts, how, on, running, plugged, onHow, onModel }: Props) {
  const area = useRef<HTMLDivElement>(null);
  const [cords, setCords] = useState<Cord[]>([]);
  const isOne = how === "one";
  const key = on.join();

  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    const draw = () => {
      const a = el.getBoundingClientRect();
      const left = Number.parseFloat(getComputedStyle(el).getPropertyValue("--cord-x"));
      const spot = (id: ProviderId) => {
        const s = el.querySelector(`[data-jack="${id}"] .socket`)!.getBoundingClientRect();
        return { x: s.left - a.left + s.width / 2, y: s.top - a.top + s.height / 2 };
      };
      /** Down from the chat, along at its own height, and into the socket. */
      const down = (id: ProviderId, from: number, level: number) => {
        const { x, y } = spot(id);
        return `M ${from} 0 C ${from} ${level * 1.25}, ${from + 4} ${level}, ${from + 16} ${level} L ${x - 14} ${level} C ${x - 2} ${level}, ${x} ${level * 1.125}, ${x} ${y}`;
      };
      const row = PROVIDERS.filter((id) => on.includes(id));
      if ((how === "once" || how === "swarm") && row.length > 1) {
        // Fanned out so that no cord ever crosses another.
        const pitch = Math.min(6.5, 20 / (row.length - 1));
        return setCords(row.map((id, i) => ({ key: id, id, d: down(id, left - (row.length * 5 - 2) / 2 + i * 5 + 1.5, 30 - i * pitch) })));
      }
      const first = on[0]!;
      const chain = [{ key: "first", id: first, d: down(first, left, Math.min(27, spot(first).y * 0.56)) }];
      // In turns, each socket is patched through to the next one.
      if (how === "turns") {
        for (let i = 1; i < on.length; i++) {
          const [from, to] = [spot(on[i - 1]!), spot(on[i]!)];
          const lift = from.y - 34 - Math.min(10, Math.abs(to.x - from.x) / 40);
          chain.push({ key: on[i]!, id: on[i]!, d: `M ${from.x} ${from.y} C ${from.x} ${lift}, ${to.x} ${lift}, ${to.x} ${to.y}` });
        }
      }
      setCords(chain);
    };
    draw();
    const watch = new ResizeObserver(draw);
    watch.observe(el);
    void document.fonts?.ready.then(draw);
    return () => watch.disconnect();
  }, [how, key, accounts]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const n = e.code.match(/^Digit([1-4])$/)?.[1];
      if (!e.altKey || !n || running) return;
      e.preventDefault();
      onModel(PROVIDERS[Number(n) - 1]!);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onModel, running]);

  return (
    <div className="patch" ref={area}>
      <svg aria-hidden="true">
        {cords
          .filter((c) => plugged || c.key !== "first")
          .map((c) => (
            <path
              key={c.key}
              className={(how === "once" || how === "swarm") && cords.length > 1 ? "strand" : undefined}
              data-model={c.id}
              style={{ d: `path("${c.d}")` } as React.CSSProperties}
              d={c.d}
            />
          ))}
      </svg>
      <div className="jacks" role={isOne ? "radiogroup" : "group"} aria-label={isOne ? "Who answers next" : "Who is on"}>
        {PROVIDERS.map((id, i) => {
          const state = accounts.find((a) => a.id === id)?.state;
          const isOn = on.includes(id);
          const isOff = Boolean(state && state !== "ready");
          return (
            <button
              key={id}
              type="button"
              className="jack"
              data-jack={id}
              data-model={id}
              role={isOne ? "radio" : "checkbox"}
              aria-checked={isOn}
              disabled={running && !isOn}
              title={isOff ? "Not set up yet" : `Option or Alt + ${i + 1}`}
              onClick={() => !running && onModel(id)}
            >
              <span className={`socket ${isOn ? "in" : ""} ${isOff ? "off" : ""}`}>
                {how === "turns" && isOn && on.length > 1 && <i>{on.indexOf(id) + 1}</i>}
              </span>
              {PROVIDER_NAME[id]}
            </button>
          );
        })}
      </div>
      <div className="ways" role="radiogroup" aria-label="How they answer">
        {WAYS.map((w) => (
          <button key={w.id} type="button" role="radio" aria-checked={how === w.id} title={w.about} disabled={running} onClick={() => onHow(w.id)}>
            {w.name}
          </button>
        ))}
      </div>
    </div>
  );
}
