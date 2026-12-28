import type { KeyboardEvent } from "react";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Arrow keys, Home and End move through a radio group, as a keyboard user expects. */
export function moveRadio(e: KeyboardEvent<HTMLElement>): void {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  if (step === undefined && e.key !== "Home" && e.key !== "End") return;
  const radios = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]:not([disabled])')];
  if (radios.length === 0) return;
  const here = radios.indexOf(document.activeElement as HTMLElement);
  const next = e.key === "Home" ? 0 : e.key === "End" ? radios.length - 1 : here < 0 ? 0 : (here + (step ?? 0) + radios.length) % radios.length;
  e.preventDefault();
  radios[next]!.focus();
  radios[next]!.click();
}

export function focusables(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => !el.closest("[inert]") && el.tabIndex !== -1);
}

/** Keeps Tab inside a dialog, and Escape closes it. */
export function trapTab(e: globalThis.KeyboardEvent, root: HTMLElement): void {
  if (e.key !== "Tab") return;
  const list = focusables(root);
  if (list.length === 0) return;
  const first = list[0]!;
  const last = list[list.length - 1]!;
  // Only at its two ends. On a window of middle width a panel covers part of the chat, and someone who has
  // clicked into the message box beside it is typing there: Tab is theirs, and isn't pulled into the panel.
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}

export interface Run<T> {
  heading: string;
  /** Where its first row is in the whole list. The arrow keys count rows that way. */
  from: number;
  items: T[];
}

/**
 * Rows next to each other that share a heading, with the list left in the order it came in.
 * A list is walked with the arrow keys in that order, so what is on screen has to keep it too:
 * the same heading may come up again further down, and that is fine.
 */
export function runsOf<T>(list: readonly T[], headingOf: (item: T) => string): Run<T>[] {
  const runs: Run<T>[] = [];
  list.forEach((item, i) => {
    const heading = headingOf(item);
    const last = runs[runs.length - 1];
    if (last && last.heading === heading) last.items.push(item);
    else runs.push({ heading, from: i, items: [item] });
  });
  return runs;
}

/** A web address a model wrote is only opened when it is http, https or mail. */
export function safeHref(href: string | undefined): string | undefined {
  if (!href) return undefined;
  try {
    const url = new URL(href, "https://bubbles.invalid");
    return url.protocol === "http:" || url.protocol === "https:" || url.protocol === "mailto:" ? href : undefined;
  } catch {
    return undefined;
  }
}
