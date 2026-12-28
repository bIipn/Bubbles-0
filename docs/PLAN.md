# What comes next

What was asked for on 27 December 2026, in the order it is being built: more models than the four, models that are downloaded and run on the computer the way Ollama's are, more models a person can simply sign in to, work split between them or given to certain ones at certain times, a view of what each model has used, and a view of what every agent is working on. Each part goes out as an update of its own, so a device gets them one at a time. This file is kept up to date as parts land.

## 1. Local models: done in 0.5.0

A fifth line, Local, for models that run on the computer through Ollama. Download and remove them inside the app. See "Local" in [ARCHITECTURE.md](ARCHITECTURE.md).

Left for later, once it has been used on real computers:

- A small model sometimes writes a tool call out as text instead of using the tool. The app could recognise that and act on it.
- Pictures the person attaches aren't passed to a local model that can see yet.
- LM Studio and other programs that run local models speak nearly the same language as Ollama and could be a second way in.

## 2. Usage and Activity: done in 0.6.0

Two tabs. Usage: what each model has done from this app, today, in 7 days and in 30, with the plan's bars above and a split by version and account. Activity: every answer being written in any chat, what it is doing, its job in a swarm, Stop for each, and what finished lately. See "What was used, and who is at work" in [ARCHITECTURE.md](ARCHITECTURE.md).

These two came before the sign-in models below, which were second in the first plan, because they could be finished and checked here, while each sign-in model has terms to read first.

Left for later:

- Helpers of a swarm that are waiting for their turn aren't listed, only the ones at work.
- The count is by this computer. A second computer of the same person counts its own.
- Grok Build and Gemini report no plan limit, so they have no bars.

## 3. More models you sign in to, with no keys: Copilot done in 0.7.0

GitHub Copilot is the sixth line. It runs through GitHub's own Copilot CLI over the Agent Client Protocol (ACP), signed in by the person, on their Copilot plan, the free one included. See "Copilot" in [ARCHITECTURE.md](ARCHITECTURE.md).

What adding it taught, for the next one:

- A tool's rules for files may not reach its commands. Copilot's don't, so the app now looks at every command itself (`reach.ts`), for every model.
- A tool may show a step by words the model wrote. Copilot shows a command by its text, so what a step is called is never taken as proof of what it is.
- A tool's own way of working hands-free may run things nobody sees. Copilot's does, so it isn't used.

Each of those was found by trying the real tool against a stand-in, before any account was involved. The next tool gets the same three questions first.

Left for later, for Copilot:

- Everything that takes a real GitHub account: [TESTING.md](TESTING.md) has the list. Two accounts side by side is the likeliest to need work.
- The bars for the plan. Copilot CLI shows its allowance with a command of its own, not over ACP.
- One card where there are now two, when a command reads a file outside the project: Copilot asks about the file, then about the command.
- Its command fence (`--sandbox`), where a computer supports it, as a second line behind the app's own check.

Other candidates, to be checked one by one before any is added:

| Tool | Starts with | To check |
| --- | --- | --- |
| Qwen Code | `qwen --acp` | Its free allowance, sign-in |
| Mistral Vibe | `vibe-acp` | The same |
| OpenCode, Kiro, Kimi, Cursor, others | `opencode acp`, `kiro-cli acp`, … | The same |

The rule for each: it is only added if its own terms let another app run it on the person's sign-in, and it never bills a key by itself. Gemini's command-line tool is out: Google ended its account sign-in in June 2026 and doesn't allow other software to use it, so Gemini stays on the free key.

Needs: what `providers/grok.ts` and `providers/copilot.ts` share made into one ACP client, and a short list of agents (`providers/agents.ts`). The row of sockets already copes with any number of models.

## 4. Swarms that pick who does what: done in 0.8.0

When a job is split, the planner is told who is in the swarm and what each tends to be good at (`src/shared/strengths.ts`), and its plan says who makes each part and why. `swarm.ts` hands each part to that one first, and to another when it can't. What the person says in their message settles it. A small model on the computer gets a part only when the plan picks it, and neither plans nor puts the result together while anyone else can. See "Who makes which part" in [ARCHITECTURE.md](ARCHITECTURE.md).

Left for later:

- The lines about what each model is good at are fixed, and rough. A place in the app to change them, and to add one per version of a model, would let a person tune it to their own plans.
- The planner goes by those lines and by the job. It doesn't know yet how much of each plan is left, or how fast each model has been lately, which Usage could tell it.
- Outside a swarm, a message goes to whoever is picked. A way to have the app pick the model for an ordinary message ("Auto") isn't built. It was left out on purpose until it's clear that's wanted: picking well costs an extra question to a model each time.

## The keyboard, screen readers and failures: 0.8.1

A pull request from another agent (#1, 28 December) made the screen work with the keyboard and a screen reader, and gave failed requests a sentence, a retry and a log. It was merged before its checks had finished. Going over it afterwards found the keyboard starting on "Delete chat" and on "Turn it on", the command list walked out of order, a skip link that forgot which chat was open, and a few more. Those are fixed, `npm run test:keyboard` now holds the screen to all of it on every push, and Check-up's report lists what went wrong when the screen only says "The app ran into a problem". The rules are in ARCHITECTURE.md, under "The screen, with the keyboard or a screen reader".

Left for later:

- Nobody has listened to it with a screen reader. TESTING.md has the two minutes to try.
- On a phone, a measuring strip under the message box that is never seen is wider than the screen. Nothing shows, and nothing a person does moves the page, but it should be boxed in.
- Whether the darker lines and the second ring around the message box while typing stay as they are is a matter of taste, and the owner's to say.

## What was asked for on 27 December, and where it stands

| Asked for | Where |
| --- | --- |
| More models than the four | Local in 0.5.0, Copilot in 0.7.0. Others are listed under 3 |
| Models that are downloaded and run on the computer | 0.5.0 |
| Models to simply sign in to | Copilot in 0.7.0 |
| What each model has used | Usage, in 0.6.0 |
| What every agent is working on | Activity, in 0.6.0 |
| Splitting work between them, and certain models for certain things | 0.8.0 |

## Not planned

- **Every model through a pay-per-message key** (OpenRouter and the like). It goes against the one rule this app has: nothing bills by itself. If it is ever added, it sits behind the same button as the other pay-per-use keys.
- **Moving to another account by itself when a limit is reached.** The companies don't allow it.
