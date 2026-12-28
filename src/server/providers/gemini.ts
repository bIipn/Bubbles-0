import { ApiError, GoogleGenAI } from "@google/genai";
import type { Content, FunctionDeclaration, Part } from "@google/genai";
import type { Message, ModelInfo, ProviderStatus } from "../../shared/types.ts";
import { PROVIDER_NAME } from "../../shared/types.ts";
import { geminiKey } from "../accounts.ts";
import type { Job } from "../answers.ts";
import { describe } from "../describe.ts";
import { LimitError, PersonError, once } from "../files.ts";
import { keepPicture } from "../pictures.ts";
import { callForModel, listForModel } from "../hub.ts";
import { LOCAL_TOOLS, useLocalTool } from "../localtools.ts";
import { getSettings, plainText } from "../store.ts";

// Google doesn't let a Gemini subscription be used inside other apps, so Gemini
// runs on a free key from Google AI Studio. It keeps nothing between messages,
// so it is given the whole chat every time.

function client(account: string): GoogleGenAI {
  const apiKey = geminiKey(account);
  if (!apiKey) throw new PersonError("Gemini needs a free key from Google AI Studio. Add it in Accounts.");
  const baseUrl = getSettings().tools?.gemini?.env?.GEMINI_BASE_URL;
  return new GoogleGenAI({ apiKey, ...(baseUrl ? { httpOptions: { baseUrl } } : {}) });
}

const MOST_STEPS = 60;

export async function gemini(job: Job): Promise<void> {
  const ai = client(job.account);
  const { out, thread, mode, folder, signal, seat } = job;
  out.session = "whole-chat"; // It reads everything each time.

  const shared = await listForModel({ thread, provider: "gemini", seat });
  const local = LOCAL_TOOLS.filter((t) => mode !== "read" || !t.changes);
  const functionDeclarations: FunctionDeclaration[] = [
    ...local.map(({ name, description, parametersJsonSchema }) => ({ name, description, parametersJsonSchema })),
    ...shared.map((t) => ({ name: t.name, description: t.description?.slice(0, 4000), parametersJsonSchema: t.inputSchema })),
  ];

  const contents: Content[] = [...pastTurns(job.history), { role: "user", parts: [{ text: job.question }] }];
  const model = job.choice.model || (await defaultModel(ai, job.account));

  for (let step = 0; step < MOST_STEPS; step++) {
    const said: Part[] = [];
    let count: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number } | undefined;
    try {
      const stream = await ai.models.generateContentStream({
        model,
        contents,
        config: {
          systemInstruction: job.instructions,
          tools: [{ functionDeclarations }],
          thinkingConfig: { includeThoughts: true },
          abortSignal: signal,
        },
      });
      for await (const chunk of stream) {
        const blocked = chunk.promptFeedback?.blockReason;
        if (blocked) throw new PersonError("Gemini declined to answer that.");
        // Each piece carries the count so far. The last one has it all.
        count = chunk.usageMetadata ?? count;
        for (const part of chunk.candidates?.[0]?.content?.parts ?? []) {
          said.push(part); // Kept whole: Gemini needs its own signatures back.
          if (part.text) part.thought ? out.thinking(part.text) : out.text(part.text);
          // A version of Gemini that can draw hands the picture over inside its answer.
          const made = part.inlineData;
          if (made?.data && /^image\//.test(made.mimeType ?? "")) {
            try {
              out.picture(keepPicture(thread, { data: Buffer.from(made.data, "base64") }));
            } catch (e) {
              out.note(e instanceof PersonError ? e.message : "Gemini made a picture that couldn't be kept.");
            }
          }
        }
      }
    } catch (e) {
      if (signal.aborted) return;
      throw inWords(e);
    }
    out.used(count?.promptTokenCount, (count?.candidatesTokenCount ?? 0) + (count?.thoughtsTokenCount ?? 0));
    if (signal.aborted) return;

    const calls = said.filter((p) => p.functionCall);
    if (calls.length === 0) return;
    contents.push({ role: "model", parts: said });

    const results: Part[] = [];
    for (const { functionCall } of calls) {
      const name = functionCall!.name ?? "";
      const args = functionCall!.args ?? {};
      const id = `${out.message.id}-${step}-${results.length}`;
      out.tool({ id, status: "running", ...describe(name, args, folder) });

      let output = "";
      let failed = false;
      const pictures: { inlineData: { mimeType: string; data: string } }[] = [];
      if (LOCAL_TOOLS.some((t) => t.name === name)) {
        try {
          output = await useLocalTool(name, args, { thread, provider: "gemini", mode, folder, own: job.own, look: job.look, answer: out.message.id, signal });
        } catch (e) {
          output = (e as Error).message;
          failed = true;
        }
      } else {
        const result = await callForModel(name, args, { thread, provider: "gemini", seat, signal });
        failed = result.isError === true;
        for (const c of result.content ?? []) {
          if (c.type === "text") output += (output ? "\n" : "") + c.text;
          if (c.type === "image") pictures.push({ inlineData: { mimeType: c.mimeType, data: c.data } });
        }
      }
      if (signal.aborted) return;
      out.tool({ id, output, status: failed ? (/person said no|read only/i.test(output) ? "denied" : "failed") : "done" });
      results.push({
        functionResponse: {
          id: functionCall!.id,
          name,
          response: failed ? { error: output } : { output: output || "Done." },
          ...(pictures.length ? { parts: pictures } : {}),
        },
      });
    }
    contents.push({ role: "user", parts: results });
    out.gap();
  }
  out.note(`Gemini stopped after ${MOST_STEPS} steps. Tell it to keep going if it isn't done.`);
}

/** The chat as Gemini expects it: two voices, taking turns. */
function pastTurns(history: Message[]): Content[] {
  const out: Content[] = [];
  for (const m of history) {
    let text = plainText(m);
    if (!text) continue;
    if (m.role === "assistant" && m.provider !== "gemini") text = `[Written by ${PROVIDER_NAME[m.provider!]}]\n${text}`;
    const role = m.role === "user" ? "user" : "model";
    const last = out.at(-1);
    if (last?.role === role) last.parts!.push({ text });
    else out.push({ role, parts: [{ text }] });
  }
  if (out[0]?.role === "model") out.unshift({ role: "user", parts: [{ text: "(start of the chat)" }] });
  return out;
}

/** What went wrong, in words that lead somewhere. */
function inWords(e: unknown): PersonError {
  if (e instanceof PersonError) return e;
  if (e instanceof ApiError) {
    if (e.status === 429) return new LimitError("You've used up Gemini's free limit for now. Free limits come back within a day, some within a minute.");
    if (e.status === 401 || e.status === 403 || /api key not valid/i.test(e.message)) {
      return new PersonError("Google didn't accept the Gemini key. Check it in Accounts.");
    }
    if (e.status === 404) return new PersonError("Your Gemini key can't use that model. Pick another one.");
    if (e.status >= 500) return new PersonError("Gemini is overloaded right now. Try again in a moment, or ask another model.");
  }
  return new PersonError(`Gemini couldn't answer: ${(e as Error).message}`);
}

// ── Is it ready, and what can it run ────────────────────────────────────────

const cache = once("gemini-models", () => new Map<string, ModelInfo[]>());

/** The families Google listed as free in December 2026. */
const FREE = /(flash|hydrogen|helium)/i;
/** Text models only: no speech, picture, video or research versions. */
const NOT_CHAT = /(embedding|image|tts|audio|live|vision|robotics|computer-use|deep-research|aqa|gemma|learnlm|veo|imagen|lyria)/i;

async function models(ai: GoogleGenAI, account: string): Promise<ModelInfo[]> {
  const key = geminiKey(account) ?? "";
  const known = cache.get(key);
  if (known?.length) return known;
  const list: ModelInfo[] = [];
  for await (const m of await ai.models.list({ config: { pageSize: 200 } })) {
    const id = m.name?.replace(/^models\//, "") ?? "";
    if (!id.startsWith("gemini") || NOT_CHAT.test(id) || !m.supportedActions?.includes("generateContent")) continue;
    list.push({ id, name: m.displayName ?? id, note: FREE.test(id) ? undefined : "Not on the free plan" });
  }
  // The newest Flash is the best one that is free.
  const version = (id: string) => Number(id.match(/gemini-(\d+(?:\.\d+)?)/)?.[1] ?? 0);
  const best = list
    .filter((m) => /flash/i.test(m.id) && !/lite|preview|exp/i.test(m.id))
    .sort((a, b) => version(b.id) - version(a.id))[0];
  if (best) best.isDefault = true;
  list.sort((a, b) => Number(b.isDefault ?? 0) - Number(a.isDefault ?? 0) || version(b.id) - version(a.id));
  cache.set(key, list);
  return list;
}

async function defaultModel(ai: GoogleGenAI, account: string): Promise<string> {
  const list = await models(ai, account).catch((e) => {
    throw inWords(e);
  });
  const best = list.find((m) => m.isDefault) ?? list[0];
  if (!best) throw new PersonError("That Gemini key has no chat models on it.");
  return best.id;
}

export async function geminiStatus(account: string): Promise<ProviderStatus> {
  if (!geminiKey(account)) {
    return {
      id: "gemini",
      state: "needs_key",
      models: [],
      help: "Google doesn't allow Gemini subscriptions inside other apps, so this one uses a free key. Google may use what you send on a free key to improve its products, so keep private work off it.",
      link: { label: "Get a free key", url: "https://aistudio.google.com/apikey" },
    };
  }
  try {
    return { id: "gemini", state: "ready", plan: "Free key", models: await models(client(account), account) };
  } catch (e) {
    return { id: "gemini", state: "error", models: [], help: inWords(e).message };
  }
}
