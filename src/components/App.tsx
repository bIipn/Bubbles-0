"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { OwnCommand, Reading } from "@/shared/commands";
import { deepest } from "@/shared/commands";
import type { Play } from "@/shared/plays";
import { cast, fewest, poolFor, runOf, wishOf } from "@/shared/plays";
import type { AppState, Choice, Hands, How, Mode, Project, ProviderId, ProviderStatus, Thread, UpdateState } from "@/shared/types";
import { BY_HAND, PROVIDERS } from "@/shared/types";
import { Accounts } from "./Accounts";
import { ActivityPanel } from "./ActivityPanel";
import { Chat } from "./Chat";
import { Checkup } from "./Checkup";
import { CommandList, crewFor } from "./Commands";
import { Composer } from "./Composer";
import { Connections } from "./Connections";
import { Bridge } from "./Bridge";
import { Devices } from "./Devices";
import { Eyes } from "./Eyes";
import type { Moment, Mood } from "./Eyes";
import { Files } from "./Files";
import type { HubAsk } from "./PromptHub";
import { PromptHub } from "./PromptHub";
import { Memory } from "./Memory";
import { COMPUTER_NAME, Screen } from "./Screen";
import { Sidebar } from "./Sidebar";
import { Usage } from "./Usage";
import { call, desktop, lostTouch, messageOf, remembered, upload } from "./client";
import { focusables, trapTab } from "./a11y";
import { logProblem } from "@/shared/errors";
import { Bigger, Close, Menu, Trash } from "./icons";
import type { Talk } from "./useThread";
import { useThread } from "./useThread";

type Panel = "hub" | "memory" | "screen" | "connections" | "files" | "activity" | "usage" | "bridge" | "accounts" | "phone" | "commands" | "checkup";
const PANEL_NAME: Record<Panel, string> = {
  hub: "Hub",
  memory: "Memory",
  screen: "Screen",
  connections: "Connections",
  files: "Files",
  activity: "Activity",
  usage: "Usage",
  bridge: "Bridge",
  accounts: "Accounts",
  phone: "Devices",
  commands: "Commands",
  checkup: "Check-up",
};
const TABS: Panel[] = ["hub", "memory", "screen", "connections", "files", "activity", "usage", "bridge"];

/** Which version of each model, and how hard it should think. */
export type Picks = Partial<Record<ProviderId, { model: string; effort?: string }>>;

/** What the eyes make of it all. */
function moodOf(talk: Talk, elsewhere: boolean): Mood {
  if (talk.approvals.length) return "asking";
  const busy = talk.messages.filter((m) => m.status === "running");
  const latest = busy.map((m) => m.parts.at(-1));
  if (latest.some((p) => p?.type === "tool" && (p.source === "browser" || p.source === "computer"))) return "watching";
  if (latest.some((p) => p?.type === "text")) return "writing";
  return talk.running || elsewhere ? "thinking" : "idle";
}

const NO_CHATS: AppState = { system: "", version: "", projects: [], threads: [], running: [], working: 0, root: "", machines: [], machine: "" };

export function App() {
  const [state, setState] = useState<AppState>(NO_CHATS);
  const [accounts, setAccounts] = useState<ProviderStatus[]>([]);
  const [checking, setChecking] = useState(false);
  const [threadId, setThreadId] = useState<string>();
  const [newIn, setNewIn] = useState("general");
  const [how, setHow] = useState<How>("one");
  const [on, setOn] = useState<ProviderId[]>(["claude"]);
  const [picks, setPicks] = useState<Picks>({});
  const [mode, setMode] = useState<Mode>("ask");
  const [panel, setPanel] = useState<Panel>();
  const [side, setSide] = useState(false);
  const [problem, setProblem] = useState("");
  const [memoryChanged, setMemoryChanged] = useState(0);
  const [filesChanged, setFilesChanged] = useState(0);
  const [opening, setOpening] = useState<"start" | "set up">();
  const [bringing, setBringing] = useState(false);
  const [hands, setHands] = useState<Hands[]>([]);
  const [screen, setScreen] = useState<Hands>("browser");
  const [big, setBig] = useState(false);
  const [own, setOwn] = useState<OwnCommand[]>([]);
  const [given, setGiven] = useState<{ text: string }>();
  /** What a /prompts or /payloads command asked the Hub to show. */
  const [hubAsk, setHubAsk] = useState<HubAsk>();
  /** The play that is loaded, and what was picked before it. It stays until it's taken off, or another chat is opened. */
  const [play, setPlay] = useState<{ play: Play; before: { how: How; on: ProviderId[] } }>();
  const [moment, setMoment] = useState<Moment>();
  const [update, setUpdate] = useState<UpdateState>();

  const happened = useCallback((what: Moment["what"]) => setMoment({ what, at: Date.now() }), []);
  const complain = useCallback(
    (e: unknown) => {
      logProblem("screen", e);
      setProblem(messageOf(e));
      happened("worried");
    },
    [happened],
  );
  const refresh = useCallback(() => call<AppState>("GET", "/api/state").then(setState, complain), [complain]);
  const checkAccounts = useCallback(
    async (fresh: boolean) => {
      setChecking(true);
      try {
        const list = await call<ProviderStatus[]>("GET", `/api/accounts${fresh ? "?fresh" : ""}`);
        const ready = list.filter((a) => a.state === "ready");
        setAccounts(list);
        setOpening(ready.length ? "start" : "set up");
        remembered.set("ready", ready.length > 0);
        // Before anything has been picked, plug into one that works.
        if (ready.length && !remembered.get("on", null)) setOn((now) => (ready.some((a) => a.id === now[0]) ? now : [ready[0]!.id]));
      } catch (e) {
        complain(e);
      }
      setChecking(false);
    },
    [complain],
  );

  /** The chat whose switches are on the screen. When the connection comes back in the same chat, they stay as they are. */
  const shown = useRef<string>(undefined);
  const talk = useThread(threadId, (e) => {
    if (e.type === "snapshot") setProblem((p) => (p === lostTouch() ? "" : p));
    if (e.type === "snapshot" && shown.current !== e.thread.id) {
      shown.current = e.thread.id;
      // A command may have picked something else for one message. The switches stay where the person left them.
      const { choices, how: way, mode: may } = e.thread.usual ?? e.thread;
      // A new chat that was just started with a play still has it.
      if (!play) {
        setHow(way);
        setOn(choices.map((c) => c.provider));
      }
      setPicks((now) => ({ ...now, ...Object.fromEntries(choices.map((c) => [c.provider, { model: c.model, effort: c.effort }])) }));
      setMode(may);
      setHands(e.thread.hands ?? []);
    }
    if (e.type === "memory") setMemoryChanged((n) => n + 1);
    if (e.type === "part" && e.part.type === "tool" && e.part.status === "done" && e.part.source !== "browser") setFilesChanged((n) => n + 1);
    if (e.type === "title" || e.type === "message") void refresh();
    if (e.type === "finished") {
      void refresh();
      if (e.message.status === "failed") happened("worried");
      if (e.running) return;
      void checkAccounts(false);
      if (e.message.status === "done") over("done");
    }
    if (e.type === "swarm" && !e.running) {
      void refresh();
      void checkAccounts(false);
      over(e.swarm.state === "done" ? "proud" : "worried");
    }
  });
  /** Everyone is finished. With the window out of sight, its title winks. */
  const over = (what: Moment["what"]) => {
    happened(what);
    if (document.hidden && what !== "worried") document.title = document.title.replace("👀", "😉");
  };
  useEffect(() => {
    const back = () => !document.hidden && (document.title = document.title.replace("😉", "👀"));
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, []);

  // First load: the last chat that was open, and the last choices made.
  useEffect(() => {
    setPicks(remembered.get<Picks>("models", {}));
    setHow(remembered.get<How>("how", "one"));
    setOn(remembered.get<ProviderId[] | null>("on", null) ?? ["claude"]);
    setMode(remembered.get<Mode>("mode", "ask"));
    const look = remembered.get<string>("look", "");
    if (look) document.documentElement.dataset.look = look;
    const fromAddress = location.hash.match(/^#(t[0-9a-f]+)$/)?.[1];
    if (remembered.get("ready", false)) setOpening("start");
    void refresh();
    void checkAccounts(false);
    if (fromAddress) setThreadId(fromAddress);
    happened("hello");
  }, [refresh, checkAccounts, happened]);

  // The desktop app keeps this page up to date. Asking also tells it the page came up, which it waits
  // for after an update: a version whose page never says so is taken back.
  useEffect(() => {
    const app = desktop()?.updates;
    if (!app) return;
    void app.state().then(setUpdate, (e) => logProblem("updates", e));
    return app.onChange(setUpdate);
  }, []);

  // Back from Terminal, where someone may have just signed in.
  const waiting = accounts.some((a) => a.state !== "ready");
  useEffect(() => {
    if (!waiting) return;
    const again = () => void checkAccounts(false);
    window.addEventListener("focus", again);
    return () => window.removeEventListener("focus", again);
  }, [waiting, checkAccounts]);

  // Something may have changed from the phone, or in another window.
  useEffect(() => {
    const look = () => {
      if (document.hidden) return;
      const same = (next: AppState) => (now: AppState) => (JSON.stringify(now) === JSON.stringify(next) ? now : next);
      call<AppState>("GET", "/api/state").then(
        (next) => {
          setState(same(next));
          // It answers again.
          setProblem((p) => (p === lostTouch() ? "" : p));
        },
        (e) => logProblem("refresh state", e),
      );
    };
    const t = setInterval(look, 7000);
    document.addEventListener("visibilitychange", look);
    window.addEventListener("focus", look);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("focus", look);
    };
  }, []);

  // Another chat may be working in the background. Notice when it's done.
  useEffect(() => {
    if (state.running.length === 0) return;
    const t = setInterval(refresh, 4000);
    return () => clearInterval(t);
  }, [state.running.length, refresh]);

  const known = threadId ? state.threads.find((t) => t.id === threadId) : undefined;
  const projectId = talk.thread?.projectId ?? known?.projectId ?? newIn;
  const project: Project = useMemo(
    () => state.projects.find((p) => p.id === projectId) ?? state.projects[0] ?? { id: "general", name: "General", createdAt: "" },
    [state.projects, projectId],
  );

  // The person's own commands, for the / menu. They're files, so they may have changed while the window was away.
  useEffect(() => {
    const load = () =>
      void call<OwnCommand[]>("GET", `/api/commands?project=${encodeURIComponent(project.id)}`).then(setOwn, (e) => {
        logProblem("commands", e);
        setOwn([]);
      });
    load();
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, [project.id]);

  /** Back to the models and the way of answering from before the play. */
  const takeOff = () => {
    if (!play) return;
    setHow(play.before.how);
    setOn(play.before.on);
    setPlay(undefined);
  };
  const open = (id: string | undefined, keepPlay = false) => {
    if (id !== threadId && !keepPlay) takeOff();
    if (id !== threadId) shown.current = undefined;
    setThreadId(id);
    if (!id) setHands([]);
    setSide(false);
    setProblem("");
    history.replaceState(null, "", id ? `#${id}` : location.pathname);
  };
  const startNew = (inProject: string) => {
    setNewIn(inProject);
    open(undefined);
  };

  const isReady = (id: ProviderId) => accounts.some((a) => a.id === id && a.state === "ready");
  const turnOn = (nextHow: How, ids: ProviderId[]) => {
    setHow(nextHow);
    setOn(ids);
    remembered.set("how", nextHow);
    remembered.set("on", ids);
  };
  /** Moves between one model, everyone at once, and everyone in turn. */
  const pickHow = (h: How) => {
    // Another way of answering is another setup, so the play comes off.
    if (play && h === how) return;
    setPlay(undefined);
    if (h === "one") return turnOn(h, on.slice(0, 1));
    const ready = PROVIDERS.filter(isReady);
    if (ready.length < (h === "swarm" ? 1 : 2)) {
      setPanel("accounts");
      return setProblem(`Set up ${ready.length ? "one more model" : "two models"} to have them answer together.`);
    }
    // Coming from one model, turn on every one that's ready. It goes first. A local model only joins when it's turned on by hand.
    const still = on.filter((id) => ready.includes(id));
    const others = ready.filter((id) => !still.includes(id) && !BY_HAND.includes(id));
    turnOn(h, how === "one" ? [...still, ...others] : still.length ? still : others.length ? others : ready);
  };
  /** One at a time, a click switches to that model. Otherwise it turns the model on or off. */
  const pickModel = (id: ProviderId) => {
    if (play) {
      if (!isReady(id) && !on.includes(id)) return setPanel("accounts");
      const next = on.includes(id) ? on.filter((x) => x !== id) : [...on, id];
      // Its roles are dealt out again over whoever is on now.
      return next.length < fewest(play.play) ? undefined : setOn(cast(play.play, next, true).crew);
    }
    if (how === "one") return turnOn(how, [id]);
    if (on.includes(id)) return on.length > 1 ? turnOn(how, on.filter((x) => x !== id)) : undefined;
    return isReady(id) ? turnOn(how, [...on, id]) : setPanel("accounts");
  };
  /** Who a play would work with, if it were loaded now. */
  const castFor = (p: Play) => (play?.play.id === p.id ? cast(p, on, true) : cast(p, poolFor(p, play?.before.on ?? on, PROVIDERS.filter(isReady))));
  /** Sets the switches the way the play says. Nothing is sent, and how much they may do stays as it was. */
  const loadPlay = (p: Play) => {
    const { crew } = castFor(p);
    if (crew.length < fewest(p)) {
      setPanel("accounts");
      return setProblem(`Set up ${crew.length ? "one more model" : "two models"} to use this play.`);
    }
    setProblem("");
    setPlay({ play: p, before: play?.before ?? { how, on } });
    setHow(p.how);
    setOn(crew);
    if (innerWidth <= 1180) setPanel(undefined);
    else document.getElementById("message")?.focus();
  };
  const pickVersion = (c: Choice) => {
    const next = { ...picks, [c.provider]: { model: c.model, effort: c.effort } };
    setPicks(next);
    remembered.set("models", next);
  };
  const pickMode = (m: Mode) => {
    setMode(m);
    remembered.set("mode", m);
    if (threadId) call("PATCH", `/api/threads/${threadId}`, { mode: m }).catch(complain);
  };

  const choiceOf = (provider: ProviderId): Choice & { modelName?: string } => {
    const picked = { provider, model: "", ...picks[provider] };
    const models = accounts.find((a) => a.id === provider)?.models ?? [];
    // A version that was picked once may be gone by now, such as a local model that was removed. Then its usual one answers.
    const c = models.length === 0 || models.some((x) => x.id === picked.model) ? picked : { provider, model: "" };
    const m = models.find((x) => x.id === c.model) ?? models.find((x) => x.isDefault) ?? models[0];
    return { ...c, modelName: m?.name.replace(/^Default, /, "") };
  };

  const showScreen = (which: Hands) => {
    setScreen(which);
    setPanel("screen");
  };
  /** Hands the browser or the whole computer to whoever answers in this chat, or takes it back. */
  const hand = (what: Hands, give: boolean, show = true) => {
    setHands((now) => (give ? [...now.filter((h) => h !== what), what] : now.filter((h) => h !== what)));
    // Beside the chat it can be watched right away. On a small screen it would be in the way.
    if (give && show && innerWidth > 1180) showScreen(what);
  };

  /** Commands that aren't messages. True when that's what it was. */
  const carryOut = async (r: Reading): Promise<boolean> => {
    const c = r.command;
    if (c?.on && !r.text) {
      if (!isReady(c.on)) setPanel("accounts");
      turnOn("one", [c.on]);
      return true;
    }
    if (!c?.act || (c.hands && r.text)) return false;
    switch (c.act) {
      case "new":
        startNew(project.id);
        break;
      case "stop":
        if (threadId) stop();
        break;
      case "prompts":
      case "templates":
      case "plays":
      case "payloads": {
        const part = c.act;
        setHubAsk((a) => ({ part, text: r.text, n: (a?.n ?? 0) + 1 }));
        setPanel("hub");
        break;
      }
      case "browser":
      case "computer":
        // The computer is only handed over with its switch, which says what that means.
        if (c.act === "browser") hand("browser", true, false);
        showScreen(c.act);
        break;
      case "account": {
        const name = r.text.toLowerCase();
        const found = name ? accounts.flatMap((a) => (a.accounts ?? []).filter((x) => x.name.toLowerCase() === name).map((x) => ({ provider: a.id, id: x.id }))) : [];
        if (found.length === 1) setAccounts(await call<ProviderStatus[]>("PUT", `/api/accounts/${found[0]!.provider}`, { use: found[0]!.id }));
        else if (name && !found.length) throw new Error(`None of your accounts is called ${r.text}.`);
        if (found.length !== 1) setPanel("accounts");
        break;
      }
      default:
        setPanel(c.act);
    }
    return true;
  };

  const send = async (typed: string, files: File[], r: Reading): Promise<boolean> => {
    setProblem("");
    const c = r.command;
    try {
      if (await carryOut(r)) return true;
      const ready = PROVIDERS.filter(isReady);
      // What a command picks is for this message. The switches stay as they are.
      // One that says itself how to answer, or who, leaves the play out of it.
      const withPlay = play && !c?.how && !c?.on ? play.play : undefined;
      const usually = play?.before ?? { how, on };
      const way = c?.how ?? how;
      const parts = withPlay && cast(withPlay, on.filter(isReady), true);
      const who = parts ? parts.crew : c?.on ? [c.on] : c?.how ? crewFor(on, ready) : how === "one" ? on : on.filter(isReady);
      if (c?.on && !isReady(c.on)) {
        setPanel("accounts");
        throw new Error("Set that model up first.");
      }
      if ((way === "once" || way === "turns") && who.length < 2) {
        setPanel("accounts");
        throw new Error("Set up one more model for that.");
      }
      const may = c?.mode ?? mode;
      const usual = { how: usually.how, choices: usually.on.map(choiceOf), mode };
      const changed = way !== usually.how || may !== mode || who.join() !== usually.on.join();
      const choices = who.map(choiceOf);
      const efforts = c?.deepest
        ? Object.fromEntries(choices.flatMap((x) => {
            const models = accounts.find((a) => a.id === x.provider)?.models ?? [];
            const most = deepest((models.find((m) => m.id === x.model) ?? models.find((m) => m.isDefault) ?? models[0])?.efforts);
            return most ? [[x.provider, most]] : [];
          }))
        : undefined;
      if (c?.hands === "computer" && !hands.includes("computer") && !remembered.get("computer-ok", false)) {
        showScreen("computer");
        throw new Error("Turn on the switch in the Screen panel first, so you've seen what it hands over.");
      }
      const given = c?.hands ? [...new Set([...hands, c.hands])] : hands;
      if (c?.hands) hand(c.hands, true);

      const paths = files.length ? await upload(project.id, files) : [];
      const added = paths.length ? `Files I added to the project: ${paths.join(", ")}` : "";
      const whole = (text: string) => [text.trim(), added].filter(Boolean).join("\n\n");
      const id = threadId ?? (await call<Thread>("POST", "/api/threads", { projectId: project.id, how: usual.how, choices: usual.choices, mode })).id;
      await call("POST", `/api/threads/${id}/send`, {
        text: whole(r.text),
        typed: c || r.own ? whole(typed) : undefined,
        own: r.own,
        how: way,
        choices,
        mode: may,
        usual: changed ? usual : undefined,
        efforts,
        hands: given,
        play: withPlay && parts ? runOf(withPlay, parts) : undefined,
        wish: withPlay ? wishOf(withPlay) : c?.name === "goal" ? { ...c.wish, goal: typed.replace(/^\/\S+\s*/, "") } : c?.wish,
      });
      if (!threadId) open(id, true);
      setHands(given);
      if (paths.length) setFilesChanged((n) => n + 1);
      return true;
    } catch (e) {
      complain(e);
      return false;
    }
  };
  const askAgain = (provider: ProviderId) => {
    if (how === "one") turnOn(how, [provider]);
    setProblem("");
    call("POST", `/api/threads/${threadId}/send`, { again: true, how, choices: [choiceOf(provider)], mode, hands }).catch(complain);
  };
  const goOn = () => {
    setProblem("");
    const crew = crewFor(on, PROVIDERS.filter(isReady));
    call("POST", `/api/threads/${threadId}/send`, { goOn: true, how, choices: crew.map(choiceOf), mode, hands }).catch(complain);
  };
  const stop = (answer?: string) => void call("POST", `/api/threads/${threadId}/stop`, { answer }).catch(complain);

  const toggle = (p: Panel) => {
    setBringing(false);
    setPanel((now) => (now === p ? undefined : p));
  };
  const title = talk.thread?.title ?? known?.title ?? "New chat";
  const mood = moodOf(talk, state.running.some((id) => id !== threadId));
  const eyes = <Eyes mood={mood} moment={moment} models={on} />;
  const noComputer = state.device ? !state.device.computer : false;
  const [narrow, setNarrow] = useState(false);
  const [overlay, setOverlay] = useState(false);
  const drawer = useRef<HTMLElement>(null);
  const opener = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const small = matchMedia("(max-width: 800px)");
    const tight = matchMedia("(max-width: 1180px)");
    const sync = () => {
      setNarrow(small.matches);
      setOverlay(tight.matches);
    };
    sync();
    small.addEventListener("change", sync);
    tight.addEventListener("change", sync);
    return () => {
      small.removeEventListener("change", sync);
      tight.removeEventListener("change", sync);
    };
  }, []);

  useEffect(() => {
    if (!side && !panel) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (document.querySelector('[role="alertdialog"]')) return;
        const target = e.target;
        const typing = target instanceof HTMLElement && target.matches("textarea, select, [contenteditable='true'], input:not([type='checkbox'], [type='radio'], [type='file'], [type='button'], [type='submit'])");
        if (panel) {
          // Typing a message: the panel beside it is left alone.
          if (typing && !drawer.current?.contains(target)) return;
          // Typing in the panel: the first Escape only leaves the box, so what was typed isn't thrown away along with the panel. The next one closes it.
          if (typing) return void drawer.current?.querySelector<HTMLElement>('button[aria-label="Close"]')?.focus();
          setPanel(undefined);
        } else if (side) setSide(false);
        return;
      }
      const root = panel && overlay ? drawer.current : side && narrow ? document.querySelector<HTMLElement>(".side.open") : null;
      if (root) trapTab(e, root);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [side, panel, overlay, narrow]);

  // A panel takes the keyboard when it opens, and gives it back to whatever opened it when it closes.
  useEffect(() => {
    if (!panel) {
      const back = opener.current;
      opener.current = null;
      // What opened it may be out of reach by now: on a phone the chats list is tucked away again. Then the button for the list is the nearest thing.
      if (back?.isConnected && !back.closest("[inert]")) back.focus();
      else if (back) document.querySelector<HTMLElement>(".opener")?.focus();
      return;
    }
    // One panel can open another. What opened the first one is still where the keyboard goes back to.
    const now = document.activeElement;
    if (now instanceof HTMLElement && now !== document.body && !drawer.current?.contains(now)) opener.current = now;
    const close = drawer.current?.querySelector<HTMLElement>('button[aria-label="Close"]');
    (close ?? focusables(drawer.current ?? document.body)[0])?.focus();
  }, [panel]);

  const chatsButton = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!narrow) return;
    if (!side) {
      // When the list closed because a panel opened from it, the panel has the keyboard. It isn't taken away again.
      if (!drawer.current) chatsButton.current?.focus();
      return;
    }
    chatsButton.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.querySelector<HTMLElement>(".side.open .close-side, .side.open .button.new")?.focus();
  }, [side, narrow]);

  return (
    <div className={`frame ${panel ? "with-drawer" : ""} ${panel === "screen" && big ? "big" : ""}`}>
      <a
        className="skip"
        href="#message"
        onClick={(e) => {
          // The address says which chat is open, so it is left alone. Only the keyboard moves.
          e.preventDefault();
          document.getElementById("message")?.focus();
        }}
      >
        Skip to the message
      </a>
      {/* Said once, for every link in an answer to point at. */}
      <span id="opens-in-new-tab" hidden>
        Opens in a new tab
      </span>
      <Sidebar
        narrow={narrow}
        eyes={eyes}
        state={state}
        accounts={accounts}
        threadId={threadId}
        projectId={project.id}
        open={side}
        onNew={startNew}
        onOpen={open}
        onAddProject={async (name) => {
          try {
            const made = await call<Project>("POST", "/api/projects", { name });
            await refresh();
            startNew(made.id);
            return true;
          } catch (e) {
            complain(e);
            return false;
          }
        }}
        onAccounts={() => {
          setPanel("accounts");
          setSide(false);
        }}
        onPhone={
          state.device
            ? undefined
            : () => {
                setPanel("phone");
                setSide(false);
              }
        }
        update={update}
        onCheckup={() => {
          setPanel("checkup");
          setSide(false);
        }}
        onClose={() => setSide(false)}
        onLook={() => {
          const root = document.documentElement;
          const isDark = root.dataset.look ? root.dataset.look === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
          root.dataset.look = isDark ? "light" : "dark";
          remembered.set("look", root.dataset.look);
        }}
      />

      <main className="stage" id="chat" onPointerDown={() => side && setSide(false)}>
        <header className="top">
          <button className="plain only-narrow opener" aria-label="Chats" onClick={() => setSide(true)}>
            <Menu />
            {eyes}
          </button>
          <Title
            title={title}
            fixed={!threadId}
            onRename={(name) => call("PATCH", `/api/threads/${threadId}`, { title: name }).then(refresh, complain)}
            onDelete={async () => {
              try {
                await call("DELETE", `/api/threads/${threadId}`);
                open(undefined);
                await refresh();
              } catch (e) {
                complain(e);
              }
            }}
          />
          <div className="tabs">
            {TABS.map((p) => (
              <button key={p} className="tab" aria-pressed={panel === p} aria-expanded={panel === p} aria-controls="panel" onClick={() => toggle(p)}>
                {PANEL_NAME[p]}
                {/* How many answers are being written, in every chat together. */}
                {p === "activity" && state.working > 0 && (
                  <i className="count" aria-label={`${state.working} at work`}>
                    {state.working}
                  </i>
                )}
              </button>
            ))}
          </div>
        </header>

        <Chat
          talk={talk}
          how={how}
          on={on}
          accounts={accounts}
          opening={opening}
          onAskAgain={askAgain}
          onStop={stop}
          onGoOn={goOn}
          face={eyes}
          onSetUp={() => setPanel("accounts")}
          onBring={() => {
            setBringing(true);
            setPanel("memory");
          }}
          onProblem={complain}
        />

        {(problem || talk.lost) && (
          <p className="problem" role="alert" style={{ width: "100%", maxWidth: 780, margin: "0 auto", padding: "8px 20px 0" }}>
            {problem || lostTouch()}
          </p>
        )}
        <Composer
          accounts={accounts}
          how={how}
          on={on}
          picks={picks}
          mode={mode}
          running={talk.running}
          plugged={talk.messages.length > 0}
          draftKey={threadId ?? "new"}
          given={given}
          own={own}
          hands={hands}
          computer={state.machines.find((m) => m.id === state.machine)?.name ?? COMPUTER_NAME[state.system] ?? "This computer"}
          noComputer={noComputer}
          onHand={hand}
          onHow={pickHow}
          onModel={pickModel}
          onVersion={pickVersion}
          onMode={pickMode}
          onSend={send}
          onStop={() => stop()}
          onSetUp={() => setPanel("accounts")}
          onHub={() => toggle("hub")}
          hubOpen={panel === "hub"}
          play={play?.play}
          onTakeOff={takeOff}
        />
      </main>

      {panel && (
        // Beside the chat it is something on the side of the page. On a narrow window it covers the chat,
        // and then it is a dialog. An aside may not be called a dialog, and a section may be either, so it is a section that says which.
        <section
          ref={drawer}
          className="drawer"
          id="panel"
          aria-labelledby="panel-title"
          role={overlay ? "dialog" : "complementary"}
          aria-modal={overlay ? true : undefined}
        >
          {/* Only a row with the panel's name in it. Left as it was, a screen reader takes it for the top of the whole page whenever the panel is a dialog. */}
          <header role="none">
            <h2 id="panel-title">{PANEL_NAME[panel]}</h2>
            {panel === "screen" && (
              <button className="plain icon bigger" aria-label="Bigger" aria-pressed={big} title={big ? "Smaller" : "Bigger"} onClick={() => setBig(!big)}>
                <Bigger />
              </button>
            )}
            <button className="plain icon" aria-label="Close" onClick={() => setPanel(undefined)}>
              <Close />
            </button>
          </header>
          <div className="drawer-body">
            {panel === "memory" && <Memory project={project} changed={memoryChanged} bringing={bringing} onBring={setBringing} />}
            {panel === "screen" && (
              <Screen
                key={`${screen} ${screen === "computer" ? state.machine : ""}`}
                what={screen}
                onWhat={setScreen}
                system={state.system}
                machines={state.machines}
                machine={state.machine}
                onMachines={refresh}
                hands={hands}
                onHand={(h, give) => hand(h, give, false)}
                onConnections={() => setPanel("connections")}
                onDevice={Boolean(state.device)}
                noComputer={noComputer}
              />
            )}
            {panel === "phone" && <Devices />}
            {panel === "usage" && <Usage accounts={accounts} />}
            {panel === "bridge" && <Bridge system={state.system} onDevice={Boolean(state.device)} />}
            {panel === "activity" && (
              <ActivityPanel
                threadId={threadId}
                onOpen={(id) => {
                  open(id);
                  if (innerWidth <= 1180) setPanel(undefined);
                }}
                onProblem={complain}
              />
            )}
            {panel === "checkup" && <Checkup update={update} version={state.version} system={state.system} onDevice={Boolean(state.device)} onUpdate={setUpdate} />}
            {panel === "commands" && (
              <CommandList
                own={own}
                onUse={(text) => {
                  setGiven({ text });
                  if (innerWidth <= 1180) setPanel(undefined);
                }}
              />
            )}
            {panel === "hub" && (
              <PromptHub
                key={`${project.id} ${project.folder ?? ""}`}
                project={project}
                ask={hubAsk}
                mode={mode}
                loaded={play?.play.id}
                castFor={castFor}
                onPlay={loadPlay}
                onTakeOff={takeOff}
                onFiles={() => setFilesChanged((n) => n + 1)}
                onUse={(text) => {
                  setGiven({ text });
                  if (innerWidth <= 1180) setPanel(undefined);
                }}
              />
            )}
            {panel === "connections" && <Connections accounts={accounts} onProblem={complain} />}
            {panel === "files" && <Files key={`${project.id} ${project.folder ?? ""}`} project={project} changed={filesChanged} onProject={refresh} />}
            {panel === "accounts" && (
              <Accounts accounts={accounts} checking={checking} onCheck={() => checkAccounts(true)} onLocal={() => checkAccounts(false)} onAccounts={setAccounts} />
            )}
          </div>
        </section>
      )}
    </div>
  );
}

function Title(p: { title: string; fixed: boolean; onRename: (name: string) => void; onDelete: () => void }) {
  const [draft, setDraft] = useState<string>();
  const [sure, setSure] = useState(false);
  const trash = useRef<HTMLButtonElement>(null);
  const kept = useRef(false);
  useEffect(() => {
    setDraft(undefined);
    setSure(false);
  }, [p.title, p.fixed]);
  // After "Keep it", the keyboard goes back to the button that asked.
  useEffect(() => {
    if (sure || !kept.current) return;
    kept.current = false;
    trash.current?.focus();
  }, [sure]);

  const save = () => {
    if (draft?.trim() && draft.trim() !== p.title) p.onRename(draft.trim());
    setDraft(undefined);
  };
  if (draft !== undefined) {
    return (
      <input
        className="field title-field"
        autoFocus
        aria-label="Chat name"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter") save();
          if (e.key === "Escape") {
            e.stopPropagation();
            setDraft(undefined);
          }
        }}
      />
    );
  }
  return (
    <>
      <h1 className="title">
        <button className="title-button" disabled={p.fixed} aria-label={p.fixed ? p.title : `Rename ${p.title}`} title={p.fixed ? undefined : "Rename"} onClick={() => setDraft(p.title)}>
          {p.title}
        </button>
      </h1>
      {!p.fixed &&
        (sure ? (
          <span
            className="row"
            role="group"
            aria-label="Delete this chat?"
            onKeyDown={(e) => {
              // Escape is "no" here, as it is for every other question.
              if (e.key !== "Escape") return;
              e.stopPropagation();
              kept.current = true;
              setSure(false);
            }}
          >
            <button className="button small main" onClick={p.onDelete}>
              Delete chat
            </button>
            {/* A deleted chat can't be brought back. The keyboard starts on the answer that keeps it, so pressing Enter twice deletes nothing. */}
            <button
              className="button small"
              autoFocus
              onClick={() => {
                kept.current = true;
                setSure(false);
              }}
            >
              Keep it
            </button>
          </span>
        ) : (
          <button ref={trash} className="plain icon" aria-label="Delete this chat" title="Delete this chat" onClick={() => setSure(true)}>
            <Trash />
          </button>
        ))}
    </>
  );
}
