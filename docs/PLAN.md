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

## The keyboard, screen readers and failures: released with 0.9.0

A pull request from another agent (#1, 28 December) made the screen work with the keyboard and a screen reader, and gave failed requests a sentence, a retry and a log. It was merged before its checks had finished. Going over it afterwards found the keyboard starting on "Delete chat" and on "Turn it on", the command list walked out of order, a skip link that forgot which chat was open, and a few more. Those are fixed, `npm run test:keyboard` now holds the screen to all of it on every push, and Check-up's report lists what went wrong when the screen only says "The app ran into a problem". The rules are in ARCHITECTURE.md, under "The screen, with the keyboard or a screen reader".

Left for later:

- Nobody has listened to it with a screen reader. TESTING.md has the two minutes to try.
- On a phone, a measuring strip under the message box that is never seen is wider than the screen. Nothing shows, and nothing a person does moves the page, but it should be boxed in.
- Whether the darker lines and the second ring around the message box while typing stay as they are is a matter of taste, and the owner's to say.

## 5. The bridge: 0.9.0

Asked for on 28 December: a connector, so that a person in one AI app can have it ask the models they have elsewhere, get the answer back there, and still see it all in Bubbles. Free for everyone, with nothing hosted and no cloud of ours to pay for. And a gateway: with several free plans connected, a question moves on when one of them is used up.

What is built (see "The bridge" in [ARCHITECTURE.md](ARCHITECTURE.md)):

- Bubbles is a connector of its own: three tools, `ask`, `answer` and `models`, spoken in the Model Context Protocol, which every large chat app takes.
- On the same computer it needs no internet at all. Another app starts a small program (`helpers/bridge`), which passes its questions on to Bubbles. Claude's desktop app installs it from one file. Claude Code, Codex, Gemini CLI, Grok Build and Copilot CLI take a line, and editors a few lines.
- It is for every app, not for one. Asked for on 28 December, after the first version leaned on Claude: "universal for all the mainstream LLMs that people would use, or all LLMs for that matter". Every app has its own entry in the Bridge panel, and no rule of the bridge names one.
- From the web and from a phone: ChatGPT, Claude, Gemini and Grok there call a connector at a web address, so the bridge has a web door (`webdoor.ts`). The address comes from a free tunnel the person runs themselves (Tailscale, ngrok or Cloudflare), the door reaches the bridge and nothing else, and an app gets in only after a yes in the Bubbles window.
- A question through the bridge gets an answer and nothing else, in a project of its own.
- At a limit, the question goes to the next model in the person's order. Never to another account with the same company.
- Pictures a model makes are kept, shown in the chat, and handed back to the app that asked.

Why this matters for giving Bubbles to other people: with the bridge, a person uses Claude in Claude's own app, on their plan, the ordinary way, and Bubbles only brings the others. Nothing here offers a Claude sign-in or runs on someone's Claude plan from outside.

What other companies say about a tool like this, read on 28 December 2026. It is here so it can be read again before anything is published, not as advice:

| Company | What was found |
| --- | --- |
| OpenAI | Since September 2026, "Sign in with ChatGPT" lets people use their plan in other tools, and its pages have a path for open-source tools built on `codex app-server`, which is what Bubbles runs |
| xAI | Its launch page for Grok Build says ACP is there so that people can build their own bots and apps that direct agents. Bubbles runs it over ACP |
| GitHub | Documents starting Copilot CLI over ACP from another app, and calls it a preview |
| Anthropic | Doesn't allow another app to offer a Claude sign-in or to run on people's Claude plans for them. Through the bridge, Claude is used in Claude's own app |

How each chat app takes a connector of the person's own, read on 28 December 2026 on each company's help pages. All four take a web address and sign in the same way, which is why one door serves them all:

| App | Where a connector is added | What its pages say about who has it |
| --- | --- | --- |
| ChatGPT | chatgpt.com, Plugins, the plus, "Add custom MCP server", then "Create as a plugin" and install it. Earlier in 2026 this was under Settings, Apps, "Developer mode" | On the website only. Its developer page names no plan; its help page names Business, Enterprise and Edu, and other people's write-ups disagree about Plus, Pro and Free. It takes sign-in by OAuth, or none. Tools not marked read-only ask for a yes first. It also offers a "Secure MCP Tunnel" of OpenAI's own for a server with no web address, which hasn't been looked into yet |
| Claude | Customize, Connectors, "Add", "Add custom connector" | Every plan. The free plan takes one. The call comes from Anthropic's servers, also for the desktop app, and only to an address without a port number |
| Gemini | gemini.google.com, Settings, Connected Apps, "Add a custom app" | Personal accounts in the US, 18 and over, with History on. Then on the phone too |
| Grok | grok.com/connectors, New Connector, Custom | Every Grok user, its page says. It sends people with a server on their own computer to a tunnel: ngrok or Cloudflare |
| Le Chat | Intelligence, Connectors, "Add Connector", "Custom MCP Connector" | An administrator adds it. On Free, Pro and Student accounts that is the account's owner |

What was left out on purpose: a door that makes the models look like one company's programming interface, which many tools could use without knowing about connectors. That would turn people's plans into something to be called by any program at any rate, which is the use the companies' terms rule out and act against. A connector is the way in that each of them offers and documents.

Next, in this order:

1. **The owner tries it with real accounts** (TESTING.md, "The bridge"). ChatGPT's pictures above all: that path follows how Codex describes a picture it made, and couldn't be tried without a ChatGPT account.
2. **The owner tries the web door** (TESTING.md, "From ChatGPT, Claude, Gemini or Grok on the web or your phone"). It is built and tried with the connector client the apps are built on, and with a stand-in tunnel. A real tunnel, and each company's own servers calling it, has not been tried by anyone yet. What follows from that try: an app that prefers to identify itself by a page of its own instead of introducing itself, if one of the four turns out to need it; and a dot on the Bridge tab when an app is waiting for a yes. What was first written here, before it was built: Those apps call a connector from their company's servers, so the computer needs a door to the internet. The plan: Bubbles starts a free tunnel the person runs themselves (Cloudflare's quick tunnel needs no account, and gives a new address each time. Tailscale's Funnel is free for one person and keeps its address), and the other app signs in to Bubbles itself, with a yes in the Bubbles window. The same `/api/bridge` answers. It already answers in one piece, not as a stream, because Cloudflare's free tunnel doesn't carry streams. Nothing is hosted by anyone but the person.
3. **A card in the other app's chat** that shows the picture or the answer itself (MCP Apps), where the app can draw one. Today the picture is handed to the model there, and a person opens it from the tool's result.
4. **The same passing on inside Bubbles' own chats.** Today a used-up plan there offers the question to the others with a button.
5. **Which version of a model answers,** and how hard it thinks, as a choice for the app that asks.
6. **Signing the extension,** so Claude's desktop app doesn't warn about it.
7. **ChatGPT's own tunnel.** ChatGPT's page offers a "Secure MCP Tunnel" where it asks for a connector's address, for a server that has none. If a person can set one up for nothing, ChatGPT wouldn't need Tailscale, ngrok or Cloudflare. Read its guide, and say in the panel which of the two is less work.
8. **Keeping the steps right.** Each app's menus are its own and they move. ChatGPT's had moved from "Developer mode" to Plugins before 0.9.0, and 0.9.0 still gave the old path, because it was written from an out-of-date copy of ChatGPT's page. The steps are text in one file (`shared/bridge.ts`), so a correction is a small update. Before a release that touches the bridge, read each company's page itself again, in full, and not a search result's line from it.

## 6. The Prompt hub: built, not released yet

Asked for on 30 December: a prompt hub for the most common prompts, whatever the work is, with options at the top for the kind of work, ready-made prompts, templates to fill in, and a payloads part with a search bar that finds much-starred GitHub repositories and loads them. And, the same morning: payloads for everything, with robots, gaming (Xbox, PlayStation), engineering and trading as easy to find as coding.

What is built, on the branch `try/hub`:

- A **Hub** tab, first in the row, and `/prompts`, `/templates`, `/plays` and `/payloads`.
- Twenty-one themes at the top that sort all four parts: Coding, Design, AI, Data, Automation, Robots, Gaming, Engineering, Trading, Business, Writing, Learning, Science, Media, Maps, Home, Cooking, Health, Career, Security, Systems. Science, Maps, Home, Cooking, Health and Career came with the plays.
- 94 ready prompts and 74 templates, at least four and three in every theme, written for this app and for any model.
- 17 plays, and the owner's own as files in `~/Bubbles/plays`. More about them below.
- 364 payload topics, each looked up on GitHub on 30 December before it was written down. Search inside a topic or across GitHub, most-starred first, a page of twenty at a time.
- Load, Load again, Ask about it and Remove. The models are told what is loaded.

**Plays** were asked for later the same day: a small setup for a run (which models, roles, at once or in turns or swarm, how many rounds, whether all have to agree, whether tests are run), kept as files like the owner's own commands, listed in the Hub, one tap to load. Loading one shows the whole setup before anything is sent, which also answers a review that said a swarm doesn't show what it is about to do.

What decided how plays work:

| Question | Answer | Why |
| --- | --- | --- |
| Can a play run code? | No | It is words and settings. Bubbles never runs a payload, and a play is no way around that |
| Can a play set what the models may do? | No | A file from someone else could then turn on Hands-free. It stays the chat's own setting, and the Hub shows it next to the play |
| Whose tests does "run tests" run? | The project's own, in a helper's copy | The models are asked to. In Ask first the person is asked before anything is run, and in Read only nothing is run. Copies have no payloads in them |
| What if a role is for a model that isn't there? | Someone else takes it | With one or two models, a play still works. The Hub shows who got what |
| Why not call them payloads too? | Payloads are repositories the models read | Two things under one name would make people expect the kind that runs |

What decided how payloads work:

| Question | Answer | Why |
| --- | --- | --- |
| With whose account is GitHub asked? | Nobody's | Nothing may run on an account or a key without the person pressing a button that says so. The price is GitHub's limit for strangers, about ten searches a minute, which a ten-minute memory of each search makes easy to live with |
| Where does a payload go? | Into the project's files, in `payloads/` | Every model's tools can read the project's folder. Anywhere else, some of them couldn't |
| Is anything in it run? | No | It is other people's code. It is written as files that can't be started, and the models are told not to run its scripts unless asked |
| What about its licence? | Shown before loading, kept in its note, and told to the models | Loading something is not permission to use it any way at all |
| What about a repository that is enormous? | Loaded up to 250 MB and 20,000 files, without any file over 2 MB, and marked as not whole | The models read text. A game engine's art isn't what they need |

What it can't do, and the owner should know:

- **It can't tell a good repository from a bad one.** Stars are GitHub's count. What is at the top of a topic is GitHub's answer, not a recommendation, and some topics are led by things a person may not want: emulators' system files under PlayStation, for one. Topics whose top had nothing to do with their name were left out (`windows`, `homebrew`, `servo`).
- **A payload is text a model reads**, and text can be written to mislead a model. The models are told that nothing in a payload is an order, and nothing its owner wrote is put among what Bubbles itself tells them. For the files a model then opens, in Hands-free, that telling is the only fence.
- **From GitHub's own test machines the real GitHub is often "asked too often"**, because they share an address. That check passes with a note when it happens, so it proves less than it looks. It has not been tried from the owner's own connection yet.

Next, in this order:

1. **The owner uses it** (TESTING.md, "The Hub"), and says which prompts read wrong and which topics are missing. The library is one file, so both are quick to change.
2. **Making a play in the app**, by saving the models, way and rounds that are set now. Today it is a file, and "Copy as a file" gives one to start from.
3. **Plays from other people.** A shared play is a stranger's words that the models will follow, so bringing one in has to show all of it first, as other people's words, and start nothing by itself. Nothing of this is built. Until it is, a play someone sends is a file put in the folder by hand.
4. **The owner's own prompts in the Hub.** Own commands already exist as Markdown files in the `commands` folder. A "Save as my own" on a prompt or a filled-in template would put one there, and the Hub would list them first.
5. **Starring a payload** to find it again without loading it, and the owner's own saved searches as topics.
6. **A sign-in for GitHub, as a button**, for people who want more than ten searches a minute or their private repositories. Only behind a button that says what it does.
7. **Loading part of a repository**: one folder of a big one.
8. **Payloads for a swarm's helpers.** In a swarm, the one who puts the result into the project is told about the project's payloads. The helpers, who each work in a copy of the project that leaves payloads out, are not told yet.

What the release note will say, when it is released (a new feature, so the next version is 0.10.0):

> The Hub: ready-made prompts, fill-in templates, plays and payloads, for whatever you are doing. Pick a theme at the top, from Coding, Design and Robots to Trading, Science, Cooking and Career, and all four parts show what there is for it. A prompt goes to the message box with one press. A template has blanks to fill in first. A play sets up a whole run in one tap: who has which role, how they work, how many rounds, and whether your tests are run, all shown before you send. Your own plays are files in `~/Bubbles/plays`. A play is words and settings: nothing in it is run, and it can't change what the models may do. Payloads are the most-starred public repositories on GitHub for each theme's topics, with a search box: Load copies one into the project for the models to read, and they are told it is there. GitHub is asked without any account, nothing in a payload is run, and each one keeps its own licence. `/prompts`, `/templates`, `/plays` and `/payloads` open it from the message box.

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
- **Moving to another account by itself when a limit is reached.** The companies don't allow it. Moving to another model is a different thing, and the bridge does it.
