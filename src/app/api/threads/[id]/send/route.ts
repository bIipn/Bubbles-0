import type { Choice, Hands, How, Mode, PlayRun, ProviderId, SwarmWish, Usual } from "@/shared/types";
import { HANDS, HOWS, PROVIDERS } from "@/shared/types";
import { PersonError } from "@/server/files";
import { body, localOrigin, route } from "@/server/http";
import { deviceOf } from "@/server/phone";
import { playOf } from "@/server/plays";
import { send } from "@/server/runs";

interface Input {
  text: string;
  typed: string;
  own: string;
  again: boolean;
  goOn: boolean;
  how: How;
  choices: (Choice & { modelName?: string })[];
  mode: Mode;
  usual: Usual;
  efforts: Partial<Record<ProviderId, string>>;
  hands: Hands[];
  wish: SwarmWish;
  play: PlayRun;
}

const count = (n: unknown): number | undefined => (Number.isInteger(n) && (n as number) > 0 ? (n as number) : undefined);

const isMode = (m: unknown): m is Mode => m === "read" || m === "ask" || m === "auto";

function usualOf(u: Partial<Usual> | undefined): Usual | undefined {
  if (!u || !isMode(u.mode) || !u.how || !HOWS.includes(u.how) || !Array.isArray(u.choices)) return undefined;
  const choices = u.choices.filter((c) => PROVIDERS.includes(c?.provider)).map((c) => ({ provider: c.provider, model: String(c.model ?? ""), ...(c.effort ? { effort: String(c.effort) } : {}) }));
  return choices.length ? { how: u.how, choices, mode: u.mode } : undefined;
}

export const POST = route(async (req, { id }) => {
  const input = await body<Input>(req);
  const choices = Array.isArray(input.choices) ? input.choices : [];
  const who = new Set(choices.map((c) => c?.provider));
  if (!choices.length || who.size !== choices.length || ![...who].every((p) => PROVIDERS.includes(p))) throw new PersonError("Pick a model first.");
  if (!isMode(input.mode)) throw new PersonError("Pick how much it may do.");
  const { size, most, goal, split, agree, test } = input.wish ?? {};
  send({
    threadId: id!,
    text: input.text,
    typed: typeof input.typed === "string" ? input.typed : undefined,
    own: typeof input.own === "string" ? input.own : undefined,
    again: input.again,
    goOn: input.goOn,
    how: input.how && HOWS.includes(input.how) ? input.how : "one",
    choices: choices.map((c) => ({ provider: c.provider, model: c.model ?? "", effort: c.effort, modelName: c.modelName })),
    mode: input.mode,
    usual: usualOf(input.usual),
    efforts: Object.fromEntries(Object.entries(input.efforts ?? {}).filter(([p, e]) => PROVIDERS.includes(p as ProviderId) && typeof e === "string" && /^[a-z]{1,20}$/.test(e))),
    // A phone that may not see the computer can't hand it to a model either.
    hands: HANDS.filter((h) => input.hands?.includes(h) && (h !== "computer" || deviceOf(req)?.computer !== false)),
    wish: { size: count(size), most: Math.min(count(most) ?? 0, 20) || undefined, goal: typeof goal === "string" ? goal.trim().slice(0, 600) || undefined : undefined, split: split === true, ...(agree === "most" ? { agree } : {}), ...(test === true ? { test } : {}) },
    play: playOf(input.play, who),
    origin: localOrigin(req),
  });
});
