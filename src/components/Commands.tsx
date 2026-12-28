"use client";

import { useEffect, useRef } from "react";
import type { Command, OwnCommand, Reading } from "@/shared/commands";
import { COMMANDS, runsFor } from "@/shared/commands";
import type { ProviderId } from "@/shared/types";
import { BY_HAND, PROVIDER_NAME } from "@/shared/types";
import { nameList } from "@/shared/words";
import { runsOf } from "./a11y";

export interface Entry {
  name: string;
  about: string;
  takes?: string;
  group: string;
  says?: string[];
  command?: Command;
}

/** What fits what has been typed so far, the best first. */
export function matching(typed: string, own: OwnCommand[]): Entry[] {
  const q = typed.slice(1).toLowerCase();
  const all: Entry[] = [...COMMANDS.map((c) => ({ ...c, command: c })), ...own.map((o) => ({ name: o.name, about: o.about, takes: o.takes, group: o.from }))];
  if (!q) return all;
  const place = (e: Entry) => (e.name.toLowerCase().startsWith(q) ? 0 : e.name.toLowerCase().includes(q) ? 1 : e.says?.some((s) => s.replaceAll(" ", "").includes(q)) ? 2 : 9);
  return all.filter((e) => place(e) < 9).sort((a, b) => place(a) - place(b));
}

export function CommandMenu({ list, at, onAt, onPick }: { list: Entry[]; at: number; onAt: (n: number) => void; onPick: (e: Entry) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [at]);
  return (
    <div className="menu" ref={box} role="listbox" id="commands" aria-label="Commands">
      {/* The rows are on screen in the order the arrow keys walk them, best match first. So a heading can come up twice. */}
      {runsOf(list, (e) => e.group).map((run) => (
        <div key={run.from} role="group" aria-label={run.heading}>
          {/* The group already carries its name. A list may only hold rows, so the heading is for the eye. */}
          <h4 aria-hidden="true">{run.heading}</h4>
          {run.items.map((e, k) => {
            const i = run.from + k;
            return (
              <button
                key={e.name}
                type="button"
                role="option"
                id={`command-${i}`}
                aria-selected={i === at}
                tabIndex={-1}
                // The text box keeps the focus, so a phone's keyboard stays open.
                onPointerDown={(ev) => ev.preventDefault()}
                onPointerMove={() => i !== at && onAt(i)}
                onClick={() => onPick(e)}
              >
                <b>/{e.name}</b>
                <span>{e.about}</span>
                {e.says && <em>&ldquo;{e.says[0]}&rdquo;</em>}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** The models a command that needs several works with: the ones that are on, or everyone who's ready. */
export function crewFor(on: ProviderId[], ready: ProviderId[]): ProviderId[] {
  const still = on.filter((id) => ready.includes(id));
  // "Everyone" doesn't take in a model that only joins by hand, such as one that runs on this computer. Unless there is nobody else.
  const others = ready.filter((id) => !still.includes(id) && !BY_HAND.includes(id));
  return still.length > 1 ? still : still.length + others.length ? [...still, ...others] : ready;
}

/** What sending this will do, in a sentence. */
export function whatHappens(r: Reading, on: ProviderId[], ready: ProviderId[]): string {
  if (r.own) return "Your own command.";
  const c = r.command;
  if (!c) return "";
  if (r.short) return `Write ${c.takes} after it.`;
  const crew = crewFor(on, ready).map((id) => PROVIDER_NAME[id]);
  const names = nameList(crew);
  if (c.how === "swarm") {
    const least = runsFor(crew.length, c.wish);
    const who = crew.length > 1 ? `${names} make it, compare, combine and check, until they all agree.` : `${names} makes it more than once, compares, combines and checks.`;
    return `${c.mode === "auto" ? "Hands-free. " : ""}${who} That takes at least ${least} answers from your plan${crew.length > 1 ? "s" : ""}.`;
  }
  if (c.how === "once") return c.name === "roast" ? `${names} say what's wrong with it.` : `${names} answer side by side.`;
  if (c.how === "turns") return `${names} answer in turns.`;
  if (c.on) return r.text ? `${PROVIDER_NAME[c.on]} answers this one.` : `Switches to ${PROVIDER_NAME[c.on]}.`;
  if (c.mode === "auto") return "Hands-free, for this message only. It won't stop to ask.";
  if (c.mode === "read") return "Only a plan. Nothing gets changed.";
  return c.about;
}

/** Everything that can be typed, on one page. */
export function CommandList({ own, onUse }: { own: OwnCommand[]; onUse: (text: string) => void }) {
  const all = matching("/", own);
  const groups = [...new Set(all.map((e) => e.group))];
  return (
    <>
      <p className="quiet">
        Type <kbd>/</kbd> in a message for these. The ones with a saying also work when a message starts or ends with it, such as{" "}
        <q>fix the login page, swarm it</q>. A question never sets one off.
      </p>
      {groups.map((g) => (
        <div key={g} className="group">
          <h3>{g}</h3>
          <div className="listing commands">
            {all
              .filter((e) => e.group === g)
              .map((e) => (
                <button key={e.name} onClick={() => onUse(`/${e.name} `)}>
                  <span>
                    <b>/{e.name}</b> {e.takes && <small>{e.takes}</small>}
                    <br />
                    {e.about}
                    {e.says && <small className="says">Or say {e.says.slice(0, 3).map((s) => `“${s}”`).join(", ")}</small>}
                  </span>
                </button>
              ))}
          </div>
        </div>
      ))}
      <div className="group">
        <h3>Make your own</h3>
        <p className="quiet">
          Put a Markdown file in the <code>commands</code> folder of your Bubbles folder. Its name is the command, and <code>$ARGUMENTS</code> in it
          is what you write after it. Commands and skills you made for Claude Code show up here too, and work with every model.
        </p>
      </div>
    </>
  );
}
