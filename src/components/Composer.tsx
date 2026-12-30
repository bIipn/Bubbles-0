"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { OwnCommand, Reading } from "@/shared/commands";
import { readMessage } from "@/shared/commands";
import type { Play } from "@/shared/plays";
import { cast, factsOf, rolesOf } from "@/shared/plays";
import type { Choice, Hands, How, Mode, ProviderId, ProviderStatus } from "@/shared/types";
import { BY_HAND, PROVIDERS, PROVIDER_NAME } from "@/shared/types";
import { nameList } from "@/shared/words";
import type { Picks } from "./App";
import { CommandMenu, matching, whatHappens } from "./Commands";
import type { Entry } from "./Commands";
import { remembered } from "./client";
import { moveRadio } from "./a11y";
import { Chevron, Clip, Close, Globe, Layers, Screen, Slash, Up } from "./icons";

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
  /** Opens the Hub, where the ready prompts are, or closes it. */
  onHub: () => void;
  hubOpen: boolean;
  /** The play that is loaded, if any. */
  play?: Play;
  onTakeOff: () => void;
}

const COUNT = ["", "", "both", "all three", "all four", "all five", "all six", "all seven", "all eight", "all nine"];

function placeholder(how: How, on: ProviderId[], setUp: boolean): string {
  const names = on.map((id) => PROVIDER_NAME[id]);
  if (!setUp) return `${names[0]} isn't set up yet`;
  // Past three, a list of names no longer fits in the box.
  const everyone = on.length > 3 ? (COUNT[on.length] ?? `all ${on.length}`) : nameList(names);
  if (how === "swarm") return on.length === 1 ? `What should ${names[0]} make?` : `What should ${everyone} make together?`;
  if (on.length === 1) return `Message ${names[0]}`;
  // The numbers on the sockets say the rest.
  if (how === "turns") return `Message ${names[0]}, then ${names.length > 2 ? "the others" : names[1]}`;
  return `Message ${everyone}`;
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
        {p.play && !reading.command?.how && !reading.command?.on && <PlayStrip play={p.play} on={on} mode={mode} running={running} onTakeOff={p.onTakeOff} />}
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
          // It stays a text box of several lines, which is what it is. These say that a list of
          // commands can come up, and which row the arrow keys are on. (A text box like this
          // one may not be given the role of a combo box.)
          aria-autocomplete="list"
          aria-haspopup="listbox"
          aria-controls={menu.length ? "commands" : undefined}
          aria-activedescendant={menu.length ? `command-${picked}` : undefined}
          onChange={(e) => write(e.target.value)}
          onKeyDown={(e) => {
            if (menu.length && !e.nativeEvent.isComposing) {
              const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
              if (by) setAt((picked + by + menu.length) % menu.length);
              else if (e.key === "Escape") {
                e.stopPropagation();
                setShut(true);
              }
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
            aria-expanded={menu.length > 0}
            aria-controls={menu.length ? "commands" : undefined}
            title="Everything you can type"
            onClick={() => {
              write("/");
              box.current?.focus();
            }}
          >
            <Slash />
          </button>
          <button type="button" className="plain icon hub-button" aria-label="Prompts, plays and payloads" aria-expanded={p.hubOpen} aria-controls={p.hubOpen ? "panel" : undefined} title="Prompts, plays and payloads" onClick={p.onHub}>
            <Layers />
          </button>
          <input
            ref={picker}
            id="add-files"
            className="hidden-label"
            type="file"
            multiple
            tabIndex={-1}
            aria-label="Files to add"
            onChange={(e) => {
              setFiles((f) => [...f, ...(e.target.files ?? [])]);
              e.target.value = "";
            }}
          />
          {on.length === 1 ? <Version id={first} {...p} /> : <Versions {...p} />}
          {how === "once" && on.length > 1 ? (
            <span className="fixed" title="So several models can't change the same file, or send the same email more than once. In turns, they can do things.">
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

/** What sending will set going, while a play is loaded: who does what, and how far it can go. */
function PlayStrip({ play, on, mode, running, onTakeOff }: { play: Play; on: ProviderId[]; mode: Mode; running: boolean; onTakeOff: () => void }) {
  const { crew, roles } = cast(play, on, true);
  return (
    <div className="play-strip" role="status" aria-label="The play that is loaded">
      <div className="play-top">
        <b>{play.name}</b>
        <span>{factsOf(play, crew.length, mode).join(" · ")}</span>
        <button type="button" className="plain" disabled={running} onClick={onTakeOff}>
          Take off
        </button>
      </div>
      <ul className="play-cast">
        {crew.map((id) => (
          <li key={id} data-model={id}>
            <span className="socket in" />
            <b>{PROVIDER_NAME[id]}</b> {rolesOf(roles, id).map((r) => r.name).join(", ")}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Whether whoever answers works in the browser, or on the whole computer. */
function HandSwitches({ hands, computer, how, on, noComputer, onHand }: Props) {
  const [asking, setAsking] = useState(false);
  const dialog = useRef<HTMLDivElement>(null);
  const computerButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!asking) return;
    // The keyboard starts on the answer that changes nothing. Enter was just pressed to get here,
    // and a second Enter must not be what hands over the computer.
    dialog.current?.querySelector<HTMLElement>("[data-safe]")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setAsking(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      computerButton.current?.focus();
    };
  }, [asking]);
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
          ref={computerButton}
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
        <div ref={dialog} className="popup consent" role="alertdialog" aria-modal="true" aria-labelledby="computer-ask">
          <b id="computer-ask">Let them work {name}?</b>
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
            <button type="button" className="button small" data-safe onClick={() => setAsking(false)}>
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
  const more = useRef<HTMLSpanElement>(null);
  const [cords, setCords] = useState<Cord[]>([]);
  /** Which sockets there is room for. The rest are kept behind one more socket. */
  const [room, setRoom] = useState<ProviderId[]>();
  const [open, setOpen] = useState(false);
  const isOne = how === "one";
  const key = on.join();

  const stateOf = (id: ProviderId) => accounts.find((a) => a.id === id)?.state;
  // Claude, ChatGPT, Grok and Gemini always have a socket. The rest get one once they're set up, or on:
  // until then they are in the list at the side and under Accounts.
  const inRow = PROVIDERS.filter((id) => !BY_HAND.includes(id) || on.includes(id) || stateOf(id) === "ready");
  const rowKey = inRow.join();
  const shown = room ? inRow.filter((id) => room.includes(id)) : inRow;
  const tucked = inRow.filter((id) => !shown.includes(id));
  const hasMore = tucked.length > 0;
  const shownKey = shown.join();

  // How many sockets fit. A phone has room for about four, and there can be more models than that.
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    const measure = () => {
      const row = el.querySelector<HTMLElement>(".jacks:not(.ruler)");
      const ways = el.querySelector<HTMLElement>(".ways");
      if (!row || !ways) return;
      const width = (name: string) => el.querySelector<HTMLElement>(`.ruler [data-rule="${name}"]`)?.getBoundingClientRect().width ?? 0;
      const gap = Number.parseFloat(getComputedStyle(row).columnGap) || 0;
      // On a wide screen the switch sits on the same line, to the right.
      const beside = ways.getBoundingClientRect().top < row.getBoundingClientRect().bottom - 4;
      const space = row.getBoundingClientRect().width - (beside ? ways.getBoundingClientRect().width + 14 : 0);
      const need = (ids: ProviderId[], withMore: boolean) => ids.reduce((n, id) => n + width(id), 0) + gap * Math.max(0, ids.length - 1) + (withMore ? width("more") + gap : 0);
      let ids = inRow;
      if (need(inRow, false) > space) {
        // Whoever is on stays in sight. The others take what room is left, in their usual order.
        ids = inRow.filter((id) => on.includes(id));
        while (ids.length > 1 && need(ids, true) > space) ids = ids.slice(0, -1);
        for (const id of inRow) if (!ids.includes(id) && need([...ids, id], true) <= space) ids = [...ids, id];
      }
      setRoom((now) => (now?.join() === ids.join() ? now : ids));
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    void document.fonts?.ready.then(measure);
    return () => watch.disconnect();
  }, [rowKey, key]);

  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    const draw = () => {
      const a = el.getBoundingClientRect();
      const left = Number.parseFloat(getComputedStyle(el).getPropertyValue("--cord-x"));
      // A model without a socket of its own is plugged in where the rest are kept.
      const spot = (id: ProviderId) => {
        const s = (el.querySelector(`[data-jack="${id}"] .socket`) ?? el.querySelector('[data-jack="more"] .socket'))?.getBoundingClientRect();
        return s ? { x: s.left - a.left + s.width / 2, y: s.top - a.top + s.height / 2 } : { x: left, y: 60 };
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
  }, [how, key, accounts, shownKey]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const id = PROVIDERS[Number(e.code.match(/^Digit([1-9])$/)?.[1]) - 1];
      if (!e.altKey || !id || running) return;
      e.preventDefault();
      onModel(id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onModel, running]);

  // The list of the rest closes when something else is touched.
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !more.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", away);
    return () => {
      window.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", away);
    };
  }, [open]);
  useEffect(() => {
    if (!hasMore) setOpen(false);
  }, [hasMore]);

  const tuckedOn = tucked.filter((id) => on.includes(id));
  const focusJack = shown.find((id) => on.includes(id)) ?? shown[0];
  const jack = (id: ProviderId, tuckedAway = false) => {
    const state = stateOf(id);
    const isOn = on.includes(id);
    const isOff = Boolean(state && state !== "ready");
    return (
      <button
        key={id}
        type="button"
        className="jack"
        data-jack={tuckedAway ? undefined : id}
        data-model={id}
        role={isOne ? "radio" : "checkbox"}
        aria-checked={isOn}
        tabIndex={isOne ? (tuckedAway ? (isOn ? 0 : -1) : id === focusJack ? 0 : -1) : undefined}
        disabled={running && !isOn}
        title={isOff ? "Not set up yet" : `Option or Alt + ${PROVIDERS.indexOf(id) + 1}`}
        onClick={() => {
          if (running) return;
          onModel(id);
          if (tuckedAway && isOne) setOpen(false);
        }}
      >
        <span className={`socket ${isOn ? "in" : ""} ${isOff ? "off" : ""}`}>{how === "turns" && isOn && on.length > 1 && <i>{on.indexOf(id) + 1}</i>}</span>
        {PROVIDER_NAME[id]}
      </button>
    );
  };

  return (
    <div className={`patch ${inRow.length > 4 ? "tall" : ""}`} ref={area}>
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
      {/* Never seen: every socket at its full size, to tell how many of them fit. */}
      <div className="jacks ruler" aria-hidden="true">
        {PROVIDERS.map((id) => (
          <span key={id} className="jack" data-rule={id}>
            <span className="socket" />
            {PROVIDER_NAME[id]}
          </span>
        ))}
        <span className="jack" data-rule="more">
          <span className="socket" />
          More
        </span>
      </div>
      <div className="jacks" role={isOne ? "radiogroup" : "group"} aria-label={isOne ? "Who answers next" : "Who is on"} onKeyDown={isOne ? moveRadio : undefined}>
        {shown.map((id) => jack(id))}
        {hasMore && (
          <span className="more" ref={more}>
            <button type="button" className="jack" data-jack="more" aria-expanded={open} aria-label={tuckedOn.length ? `More models. ${nameList(tuckedOn.map((id) => PROVIDER_NAME[id]))} ${tuckedOn.length > 1 ? "are" : "is"} on.` : "More models"} title="More models" onClick={() => setOpen(!open)}>
              <span className={`socket rest ${tuckedOn.length ? "in" : ""}`}>
                <i>{tuckedOn.length || "+"}</i>
              </span>
              More
            </button>
            {open && (
              <div className="popup rest-list" role="group" aria-label="More models">
                {tucked.map((id) => jack(id, true))}
              </div>
            )}
          </span>
        )}
      </div>
      <div className="ways" role="radiogroup" aria-label="How they answer" onKeyDown={moveRadio}>
        {WAYS.map((w) => (
          <button key={w.id} type="button" role="radio" aria-checked={how === w.id} tabIndex={how === w.id ? 0 : -1} title={w.about} disabled={running} onClick={() => onHow(w.id)}>
            {w.name}
          </button>
        ))}
      </div>
    </div>
  );
}
