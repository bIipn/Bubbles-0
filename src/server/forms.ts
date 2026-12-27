import type { FormField, FormValues } from "../shared/types.ts";

// Some services ask the person something before they go ahead, such as "Send
// this to 12 people?". The question arrives as a schema, and is shown in the
// chat as a small form.

type Schema = Record<string, any>;

const options = (s: Schema): FormField["options"] =>
  (s.oneOf ?? s.anyOf)?.map((o: Schema) => ({ value: String(o.const), label: String(o.title ?? o.const) })) ??
  s.enum?.map((v: unknown, i: number) => ({ value: String(v), label: String(s.enumNames?.[i] ?? v) }));

export function fieldsOf(schema: Schema | undefined): FormField[] {
  const required = new Set<string>(schema?.required ?? []);
  return Object.entries((schema?.properties ?? {}) as Record<string, Schema>).map(([name, s]) => {
    const list = s.type === "array" ? options(s.items ?? {}) : options(s);
    return {
      name,
      label: String(s.title ?? name.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").replace(/^./, (c) => c.toUpperCase())),
      about: s.description ? String(s.description) : undefined,
      kind: s.type === "array" ? "choices" : list ? "choice" : s.type === "boolean" ? "yes_no" : s.type === "number" || s.type === "integer" ? "number" : "text",
      options: list,
      required: required.has(name) && s.type !== "boolean",
      start: s.default,
    };
  });
}

/** Only what was asked for, in the form it was asked for. */
export function valuesFor(fields: FormField[], given: Record<string, unknown>): FormValues {
  const out: FormValues = {};
  for (const f of fields) {
    const v = given[f.name];
    const known = (x: unknown) => f.options?.some((o) => o.value === x);
    if (f.kind === "yes_no") out[f.name] = v === true;
    else if (f.kind === "choices") out[f.name] = (Array.isArray(v) ? v : []).filter(known).map(String);
    else if (v === undefined || v === null || v === "") continue;
    else if (f.kind === "number") {
      if (Number.isFinite(Number(v))) out[f.name] = Number(v);
    } else if (f.kind === "choice") {
      if (known(v)) out[f.name] = String(v);
    } else out[f.name] = String(v).slice(0, 10_000);
  }
  return out;
}

/** The person's yes or no, in the words the services use. */
export type Reply = { action: "accept"; content: FormValues } | { action: "decline" };
