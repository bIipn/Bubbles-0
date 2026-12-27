import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

// Reading a page for a model also brings back what is typed in its boxes,
// passwords and card numbers included. This takes those out before a model, and
// the company that runs it, gets to see them.

const HIDDEN = "(hidden by Bubbles)";

/** Names that give a private box away, for pages that don't mark it as one. */
const PRIVATE = /pass(word|code|phrase)|\bpin\b|\botp\b|one.?time.?(code|password)|(security|verification) code|\bcv[vc]2?\b|card.?number|\bssn\b|secret/i;

/** `- textbox "Password" [ref=e4]: hunter2`, or with the value on a line below. */
const BOX = /^(\s*)(?:- )?(?:textbox|searchbox|spinbutton|combobox)\b(.*?)\[ref=(\w+)\]([^:\n]*):(.*)$/;

type RunCode = (code: string) => Promise<CallToolResult>;

const IS_PRIVATE = `(el, words) => {
    const has = (n) => (el.getAttribute && el.getAttribute(n)) || "";
    return el.type === "password" || /password|one-time-code|^cc-(number|csc|exp)/.test(has("autocomplete")) ||
      new RegExp(words, "i").test([has("name"), has("id"), has("aria-label"), has("placeholder")].join(" "));
  }`;

/** Runs in the browser, next to the page. Says which boxes are private, and what is in them. */
const question = (refs: string[]) => `async (page) => {
  const words = ${JSON.stringify(PRIVATE.source)};
  const refs = [];
  await Promise.all(${JSON.stringify(refs)}.map(async (ref) => {
    // A box that has gone, or won't answer, is treated as private.
    const yes = await page.locator("aria-ref=" + ref).evaluate(${IS_PRIVATE}, words, { timeout: 1500 }).catch(() => true);
    if (yes) refs.push(ref);
  }));
  const values = [];
  for (const frame of page.frames()) {
    values.push(...await frame.locator("input")
      .evaluateAll((all, words) => all.filter((el) => (${IS_PRIVATE})(el, words)).map((el) => el.value), words)
      .catch(() => []));
  }
  return { refs, values };
}`;

/** Changes `result`, what a browser tool just gave back, in place. */
export async function hidePrivateBoxes(tool: string, result: CallToolResult, runCode?: RunCode): Promise<void> {
  const texts = (result.content ?? []).filter((c) => c.type === "text");
  const filled = texts.flatMap((t) => t.text.split("\n").flatMap((l) => l.match(BOX)?.[3] ?? []));
  // Code run on a page can bring back anything on it, so what comes back is checked too.
  if (filled.length === 0 && !/evaluate|console/.test(tool)) return;

  let refs = new Set<string>();
  let values: string[] = [];
  if (runCode) {
    try {
      const said = await runCode(question([...new Set(filled)]));
      const text = said.content?.find((c) => c.type === "text")?.text ?? "";
      const answer = JSON.parse(text.match(/### Result\n(.+)/)?.[1] ?? "") as { refs: string[]; values: string[] };
      refs = new Set(answer.refs);
      values = answer.values;
    } catch {
      refs = new Set(filled); // It couldn't tell, so hide what is in every box.
    }
  }
  for (const t of texts) t.text = blank(t.text, refs, values);
}

/** The part that needs no browser, so it can be tested on its own. */
export function blank(text: string, refs: Set<string>, values: string[]): string {
  const out: string[] = [];
  let inside: number | undefined; // How far in the private box we're under is.
  for (const line of text.split("\n")) {
    const indent = line.length - line.trimStart().length;
    if (inside !== undefined && line.trim() && indent <= inside) inside = undefined;
    if (inside !== undefined) {
      out.push(line.replace(/^(\s*- text:).*$/, `$1 ${HIDDEN}`));
      continue;
    }
    const m = line.match(BOX);
    if (!m || !(refs.has(m[3]!) || PRIVATE.test(m[2]!))) {
      out.push(line);
      continue;
    }
    if (m[5]!.trim()) out.push(`${line.slice(0, line.length - m[5]!.length)} ${HIDDEN}`);
    else {
      inside = indent;
      out.push(line);
    }
  }
  let clean = out.join("\n");
  for (const v of values) if (v.length >= 4) clean = clean.replaceAll(v, HIDDEN);
  return clean;
}
