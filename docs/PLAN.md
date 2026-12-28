# What comes next

What was asked for on 27 December 2026, in the order it is being built: more models than the four, models that are downloaded and run on the computer the way Ollama's are, more models a person can simply sign in to, work split between them or given to certain ones at certain times, a view of what each model has used, and a view of what every agent is working on. Each part goes out as an update of its own, so a device gets them one at a time. This file is kept up to date as parts land.

## 1. Local models: done in 0.5.0

A fifth line, Local, for models that run on the computer through Ollama. Download and remove them inside the app. See "Local" in [ARCHITECTURE.md](ARCHITECTURE.md).

Left for later, once it has been used on real computers:

- A small model sometimes writes a tool call out as text instead of using the tool. The app could recognise that and act on it.
- Pictures the person attaches aren't passed to a local model that can see yet.
- LM Studio and other programs that run local models speak nearly the same language as Ollama and could be a second way in.

## 2. More models you sign in to, with no keys

Other companies' own agent tools, each with its own sign-in on its own page, run the way Grok Build is: over the Agent Client Protocol (ACP). Candidates, to be checked one by one before any is added:

| Tool | Starts with | To check |
| --- | --- | --- |
| GitHub Copilot CLI | `copilot --acp --stdio` | Plans it runs on (there is a free one), whether another app may run it |
| Qwen Code | `qwen --acp` | Its free allowance, sign-in |
| Mistral Vibe | `vibe-acp` | The same |
| OpenCode, Kiro, Kimi, Cursor, others | `opencode acp`, `kiro-cli acp`, … | The same |

The rule for each: it is only added if its own terms let another app run it on the person's sign-in, and it never bills a key by itself. Gemini's command-line tool is out: Google ended its account sign-in in June 2026 and doesn't allow other software to use it, so Gemini stays on the free key.

Needs: the ACP part of `providers/grok.ts` made into a shared client, and a short list of agents (`providers/agents.ts`). The row of sockets already copes with any number of models.

## 3. A Usage panel

What each model has used, in one place:

- for the plans: how much of each limit is used and when it resets, as the companies report it (already shown under Accounts)
- for every model: answers given, time spent, tools used, and tokens where the model reports them (local models and Gemini do)
- today, this week, this month

Needs: a small record written when an answer ends (`answers.ts`), kept as one file per month under `.app/usage/`.

## 4. An Activity panel

Everything that is working right now, in any chat: which model, which chat, the step it is on, for how long, with Stop for each. Below that, what finished lately. Swarms show their helpers.

Needs: `runs.ts` and `swarm.ts` already know who is at work (`rounds`, `going`). This is a route and a panel over that, plus one event when the list changes.

## 5. Swarms that pick who does what

Today every model in a swarm does the same job, or the parts are dealt out in order. Next: the plan says what each part needs (careful reasoning, a lot of reading, the browser, speed), and each part goes to the model that suits it. A small local model gets the parts it can handle, such as summing up or checking a list, and none it can't.

Needs: a line per model about what it is good at (`src/shared/strengths.ts`), used by the planner's prompt and by `swarm.ts` when it deals out parts. The person can still say who does what.

## Not planned

- **Every model through a pay-per-message key** (OpenRouter and the like). It goes against the one rule this app has: nothing bills by itself. If it is ever added, it sits behind the same button as the other pay-per-use keys.
- **Moving to another account by itself when a limit is reached.** The companies don't allow it.
