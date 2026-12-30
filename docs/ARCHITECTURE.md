# How Bubbles is put together

This is for whoever works on the code: how the parts fit, how a change gets from a push to every device, and what is checked on the way.

## The picture

```mermaid
flowchart TB
  subgraph gh["GitHub: bIipn/Bubbles-0"]
    push["A push"] --> build["Build workflow<br/>checked, packed, opened and installed<br/>on Mac, Windows and Linux machines"]
    build -- "main, and a version<br/>with no release yet" --> release["A release<br/>the downloads, latest.json,<br/>bubbles-server.pack"]
  end

  subgraph device["Each computer"]
    app["The desktop app (desktop/)<br/>window, updates, Mac permissions"]
    server["The server (src/)<br/>screen, chats, memory, tools"]
    tools["Claude Code, Codex, Grok Build, Gemini"]
    ollama["Ollama, with the models<br/>that live on this computer"]
    hands["Screen helper (helpers/computer)"]
    app --> server
    server --> tools
    server --> ollama
    server --> hands
  end

  release -- "install line, once" --> app
  release -- "update, about 13 MB" --> app
  phone["A phone, or another computer of yours"] -- "paired, over your own network" --> server
  other["Another AI app on this computer<br/>Claude, Codex, Gemini CLI, Grok Build, Copilot, an editor"] -- "starts helpers/bridge,<br/>which carries a key" --> server
  web["A chat app on the web or a phone<br/>ChatGPT, Claude, Gemini, Grok"] -- "a tunnel the owner runs,<br/>to the bridge's web door only" --> server
```

## Two halves

**The server** is everything a person sees and uses: the screen, the chats, memory, the models, the shared browser, the hub of tools. It is a Next.js app in `src/`, built by `npm run bundle` into `.next/standalone`. That folder is plain JavaScript plus the few native files that move a mouse, and it is the same for every system. `scripts/bundle.mjs` refuses a build that baked one system in.

**The desktop app** is the window around it, in `desktop/`. It starts the server on this computer only, gives its window a key no other program has, asks macOS for permissions, shows the bar while a model has the mouse, and keeps the server up to date. It is deliberately small, because it is the one part an update can't replace.

The same server also runs without the desktop app: `bubbles` from Terminal (`bin/bubbles.mjs`) starts it and opens it in a browser.

### What the two halves agree on

A server only runs in a desktop app that keeps these promises. Change one, and older installs can't take that server as an update: release with `npm run release -- patch --app`, which raises `bubbles.needsApp` in `package.json`.

| | |
| --- | --- |
| The app sets | `PORT`, `HOSTNAME`, `BUBBLES_KEY` (the window's key), `BUBBLES_NODE` (what runs the helpers), `BUBBLES_SHELL` (its version), `PATH` as a terminal has it |
| The server sends | `{ type: "computer", by, dodge }` when a model takes or leaves the mouse, `{ type: "permission", what }` when macOS has to be asked |
| The app sends | `"close"`, and waits for the server to finish |
| The page may call | `window.bubbles` from `desktop/preload.cjs`: `openPage`, `runInTerminal`, `pickFolder`, `openWindow`, and `updates` |
| The page must call | `window.bubbles.updates.state()` when it has come up. After an update, the app waits for that and takes back a version whose page never says so |

## Updates

A new version is nearly always only a new server. So that is all an installed app fetches.

1. Every few hours, and when "Look now" is pressed, the app reads `latest.json` from the newest release: the version, the oldest desktop app that can run it, and the size and SHA-256 of `bubbles-server.pack`.
2. If it's newer and this app can run it, the app downloads the pack. A file of another size, with another fingerprint, with another version inside, or with a path that reaches outside its folder is thrown away.
3. The pack is unpacked beside the others, in the app's own folder, never inside the app:

   | System | Where updates are kept |
   | --- | --- |
   | Mac | `~/Library/Application Support/Bubbles/updates/<version>/` |
   | Windows | `%APPDATA%\Bubbles\updates\<version>\` |
   | Linux | `~/.config/Bubbles/updates/<version>/` |

4. "Switch" closes the running server and starts the new one in the same window. Opened later, the app starts the newest server it has that fits.
5. If the new server doesn't start, or starts and its page never comes up, the app sets it aside, starts the one before, and says so. That version isn't fetched again. "Try it again" in Check-up lifts that.
6. If the release needs a newer desktop app, nothing is fetched. Check-up shows the install line instead.

Why not replace the whole app: an update of this size takes seconds, needs no password, and is the same file everywhere. On a Mac it also leaves the app itself untouched, so macOS keeps the screen permissions it gave. A fresh install replaces the app, and macOS may then ask again.

`desktop/updater.cjs` does all of this and knows nothing about Electron, so `tests/updater.test.ts` runs every case without a window. `desktop/pack.cjs` is the file format. `desktop/main.cjs` starts servers and swaps them.

What the feed is trusted for: it comes from this repository's releases over HTTPS, and the pack must match the fingerprint in it. Nothing is signed with a key of its own. Whoever can publish a release here can update every install, so guard the account, and turn on two-factor sign-in.

## The models

Each line in the app is one entry in `PROVIDERS` (`src/shared/types.ts`) and one file in `src/server/providers/`. A provider is two functions: one says whether it is ready and which models it has (`…Status`), the other takes a `Job` and writes an `Answer`. Everything around them is shared: who answers when (`runs.ts`), swarms (`swarm.ts`), the hub of tools (`hub.ts`), memory.

| Line | How it is reached | What it keeps between messages |
| --- | --- | --- |
| Claude | Claude Code, through its SDK | Its own copy of the chat. It is told only what it missed |
| ChatGPT | Codex, as `codex app-server` | The same |
| Grok | Grok Build, as `grok agent … stdio` | The same |
| Gemini | Google's API, with the person's free key | Nothing. It is given the whole chat each time |
| Local | Ollama's address on this computer, `127.0.0.1:11434` | Nothing. It is given as much of the chat as it can read |
| Copilot | GitHub's Copilot CLI, as `copilot --acp --stdio` | Its own copy of the chat. It is told only what it missed |

Claude, ChatGPT, Grok and Copilot bring their own tools for files and commands. Gemini and Local are bare models, so `localtools.ts` gives them theirs, and the hub's tools are handed to them directly.

### Local

`providers/local.ts` talks to Ollama over plain HTTP. What is particular to it:

- **Finding and starting.** It looks for Ollama's address first (`OLLAMA_HOST` is honoured). If nothing answers and the program is installed, it starts `ollama serve` and stops it again when the app closes. One the person had running is never stopped.
- **Nothing that bills.** Ollama can pass a question on to models on its own servers. A model with `remote_host` or `remote_model`, or a name ending in `cloud`, is never listed, downloaded or asked, and `ollama.com` is refused as an address.
- **What fits.** `src/shared/localmodels.ts` has the short list of models worth downloading, and two rules: whether a model of some size runs on a computer with some memory (`fit`), and how much it may read at once (`contextFor`). Ollama's own default is small, so the app always says how much (`num_ctx`).
- **Room.** A small model can't be sent everything. `fitChat` keeps the instructions, the new message and as much of the chat as fits, newest first, and shortens the memory when even that is too much. `toolsFor` gives it its file tools and the memory first, the browser only when Browser is on, the screen only if it can see pictures, and connections while there is room. What was left out is named in its instructions, so it can say who else to ask.
- **What it can do** comes from Ollama (`capabilities` in `/api/show`): tools, thinking, vision. One that turns out not to take tools, or thinking, is asked again without, and that is remembered.
- **Downloads** run in the server, not in the page, so closing the panel doesn't stop one. `/api/local` says how far each is.

`BY_HAND` in `types.ts` lists the lines that only join At once, In turns and a swarm when the person turns them on: Local and Copilot.

### Copilot

`providers/copilot.ts` runs GitHub's Copilot CLI over the Agent Client Protocol, the way GitHub documents for apps that start it themselves. GitHub calls that a preview. What is particular to it, each seen with the real tool:

- **Whose plan.** It answers from the account that was signed in with `copilot login`. `copilotEnv` keeps away what would make it answer as someone else or bill a key: `GH_TOKEN` and `GITHUB_TOKEN`, which other programs use for GitHub itself, every `COPILOT_PROVIDER_…` setting, `COPILOT_OFFLINE` and `COPILOT_ALLOW_ALL`. It is pointed at an empty list of model providers, so only GitHub's own models answer. What the person puts under `tools.copilot.env` in this app's own settings is kept, which is how someone points it at a model server of their own, and how the tests point it at a stand-in.
- **Additional usage** is a switch on GitHub's side that this app can't see. A ready Copilot says so in Accounts, with a link to it.
- **Two copies for each account.** What a chat may do is partly fixed when the tool starts. One copy only looks, and is started with writing and commands denied. The other works. A chat that changes between Read only and the rest is closed in one and loaded in the other.
- **Every yes is this app's.** Its permissions are set to ask about every step, whatever the person's own setting for Copilot is, and `question()` answers by this app's rules. Copilot has a reviewer of its own for working hands-free. With it, a command that only reads runs without anyone seeing it first, also one that reads a key, so it isn't used. "Always allow" is never picked, because that would save a rule in the person's own Copilot settings.
- **What a step is called proves nothing.** Copilot shows a command by the command's own text, which is the model's. So one of this app's own tools is recognised by three things together: Copilot marks the step as a connection's tool, its name is `bubbles-` and a tool's name, and the hub gave that very tool to that very answer (`wasOffered` in `hub.ts`).
- **Commands.** Copilot's rules for files don't reach its commands, and its fence for commands doesn't work on every computer. So `reach.ts` decides: see below.
- **Instructions** go after the message, in a block of their own, and again whenever they change. After, because Copilot names its copy of a chat by how the first message starts.
- **Tokens.** Copilot gives a running total for the chat since that copy opened it. What one answer used is how far it moved.
- **A request that fails** arrives as an ordinary answer that says "Error: …". `explain()` turns that into a used-up plan, a missing sign-in, or the words themselves.

### Commands, and the places they must not reach

Every model's file tools are kept out of the places where sign-ins and keys are kept (`privatePlaces` in `providers/common.ts`), by rules each tool is started with. A command is harder: it can get there through a link in the project, through a pattern such as `.a*`, or by going to another folder first, and a question that shows `cat link.json` can't show where the link goes.

`reach.ts` looks at a command's words and says one of three things. It reads nothing but folder listings and where links lead.

| | Means | What happens |
| --- | --- | --- |
| private | It names a place where sign-ins are kept, by whatever path leads there | Refused, and nobody is asked |
| inside | Every word is understood, it is one of a short list of programs that only look, and everything it names is in the project | With Copilot, it runs without a question when Copilot also says it only looks |
| unsure | Anything else | The person is asked, as before |

It is narrow on purpose: a command it doesn't fully understand is never "inside". It follows `cd` both as a shell does, by the path as written, and as the system does when a file is opened, by where a link really is. When the two part ways, it stops taking anything for granted.

Where each model's commands pass through it (`reachOfCommand`):

| Model | Where | Why there |
| --- | --- | --- |
| Claude | A hook that runs before every tool use | Claude Code runs a command that only looks without asking anyone |
| ChatGPT | When Codex asks to run a command | Codex's own fence already keeps commands out. This covers a command it asks to run outside the fence |
| Grok | When Grok Build asks | Its own rules catch most. A `cd` first got past them |
| Gemini, Local | In the app's own command tool | They have no tool of their own |
| Copilot | When Copilot asks, which is before every command | See above |

What it can't see: a script a model writes and then runs, and a program that gives something away without a file being named. That is why only a short list of programs counts as a look, and why the README says to keep Hands-free for work you trust.

`editKey` in `events.ts`, which decides whether an edit is "in the project" for "Yes, always" and for Hands-free, goes by where the file really is too.

### Who makes which part

A swarm (`swarm.ts`) goes plan, make, compare, combine, check, and round again until everyone is happy. When the plan splits the job into parts, it also says who makes each one:

- `src/shared/strengths.ts` has one rough line per model about what it tends to be good at. `planJob` in `swarmprompts.ts` gives the planner those lines for everyone in the swarm, and asks for `"who"` and a `"why"` of a few words with every part. With one model on, there is nobody to choose between, and the planner isn't asked.
- `readPlan` in `shared/swarm.ts` keeps a `who` only when it names someone who is in this swarm. A name the planner made up picks nobody.
- `makePart` in `swarm.ts` tries the models in the order `makersFor` gives: whoever the plan picked, then the others, starting at a different one for each part so the work is spread. When someone else ends up making a part, the swarm says so in a note.
- What the person says in their message wins. That is an instruction to the planner, not a rule in code.
- `SMALL` lists the models for small jobs, which is Local. They get a part only when the plan picks them, and `leadsFirst` puts them last for planning and for putting the result together.

Only the planner is told who is in the swarm. Whoever compares or checks still isn't told who made what.

### What was used, and who is at work

`answers.ts` runs every answer, a plain one or a helper's in a swarm, so that is where one line is written when an answer ends (`noteUsage` in `usage.ts`). A line has the model, the account, the version by the name the screen shows, the chat's id, how long it took, how it ended, how many tools it used, its job if it was part of a swarm, and tokens read and written where the model says. Nothing of what was said. One file per month, `.app/usage/2026-12.jsonl`, a line of JSON each. An answer that never reached its model, because it wasn't signed in, writes no line.

Where the tokens come from:

| Model | From |
| --- | --- |
| Claude | `usage` on the `result` message. Read is input plus what was written to and read from its cache |
| ChatGPT | `thread/tokenUsage/updated`, the `last` numbers |
| Grok | `_meta.usage` on the result of `session/prompt` |
| Gemini | `usageMetadata` on the last piece of each reply |
| Local | `prompt_eval_count` and `eval_count` when Ollama says `done` |
| Copilot | `usage` on the result of `session/prompt`, less what it was after the answer before |

An answer that uses tools asks its model several times, and `Answer.used()` adds those up.

`activity.ts` reads both panels from that:

- `usageReport()`, behind `/api/usage`: for each model, today, the last 7 days and the last 30, the 30 days by version and by account, and the plan's bars as the model's tool last reported them (`limits` in `providers/common.ts`). It looks nothing up, because the panel asks every ten seconds: a month's lines are kept in memory until the file changes, and whether a model is ready comes from what the page already knows. Seconds are added up exactly and rounded once (`whole`).
- `atWork()`: every answer with `status: "running"` in a chat that has a round going, with what its last part says it is doing (`asNow` in `shared/words.ts` turns "Ran npm test" into "Running npm test"), whether a card of it is waiting for the person, and its job in a swarm. `AppState.working` is its length, which is the number on the Activity tab.
- `finishedLately()`: the last twelve lines of the last day, with how each ended. Both together are `/api/activity`.

A helper that is waiting in line for its turn (`inLine` in `swarm.ts`) has no message yet, so it isn't listed.

## The bridge

The hub (`hub.ts`) gives the models here their tools. The bridge is the other way round: another AI app asks the models here. A person in ChatGPT, Claude, Gemini, Grok or any other app that takes connectors says "ask Grok", Grok answers on the person's own plan, and the answer goes back into that app. No app is the bridge's own: `shared/bridge.ts` holds the list of apps and what each one takes (`LOCAL_WAYS`, `lineFor()`, `WEB_APPS`), and the panel is drawn from it, so another app is one more entry. `bridge.ts` is the bridge on the server's side, and `webdoor.ts` its door to the web.

```mermaid
flowchart LR
  app["An app on this computer:<br/>Claude, Codex, Gemini CLI, Grok Build,<br/>Copilot, an editor"] -- "one line of JSON in,<br/>one out" --> program["helpers/bridge/main.mjs<br/>started by that app"]
  program -- "POST /api/bridge<br/>with the key from .app/bridge.json" --> bridge["bridge.ts<br/>ask, answer, models"]
  webapp["An app on the web or a phone:<br/>ChatGPT, Claude, Gemini, Grok"] -- "its company's servers call<br/>a web address" --> tunnel["a tunnel the owner runs:<br/>Tailscale, ngrok, Cloudflare"]
  tunnel -- "to one port of this computer" --> door["webdoor.ts<br/>its own listener: sign-in,<br/>and the three tools"]
  door -- "answerBridge(), in the same process" --> bridge
  bridge -- "send(), as for any message" --> runs["runs.ts, answers.ts"]
  runs --> models["the model that was asked,<br/>or the next one at a limit"]
```

- **It speaks the Model Context Protocol,** as the hub does, with the same SDK. One short-lived server per request, answered in one piece (`enableJsonResponse`), so nothing stays open in between and a tunnel that can't carry a stream can carry it later.
- **The small program** (`helpers/bridge/main.mjs`) is what another app starts. It has no dependencies and keeps nothing: it reads where Bubbles listens and the key from `.app/bridge.json` for every message, passes the message on, and writes the answer back. While Bubbles is closed it still answers "hello" and lists the tools from `tools.json` beside it, and answers a question with "open Bubbles". It tells Bubbles who is asking (`x-bubbles-from`), because each request stands alone and the app only says its name in its first.
- **One list of tools.** `helpers/bridge/tools.json` is read by the program and by `bridge.ts`. There is no second copy to keep in step.
- **Where the program is.** `startBridge()`, run when the app starts, copies it to `.app/bridge/` and writes the address into `.app/bridge.json`. That place doesn't move with an update, so the line a person pasted into another tool keeps working. It is also inside the folder no model may open or change, which matters: this program runs inside other apps.
- **The key** is made once and kept, with the rights of a file only this user may read. `/api/bridge` takes nothing without it, nothing from a page (a browser says where a request comes from, and any that does is refused), and nothing from another computer. The key opens the bridge and nothing else: `/api/bridge/state`, which the panel uses, takes the window's key like every other route.
- **The extension** for Claude's desktop app (`bridgeExtension()`, behind `/api/bridge/extension`) is a zip with the program, the tools and `manifest.json` from `helpers/bridge`, with the version filled in. `zip.ts` writes it by hand. Claude runs it with its own Node.

What a question through the bridge may do is decided in one place, by one mark. `send()` puts `via` on the message, with the asking app's name. Everything else follows from that message, not from the chat, so what the person types in the app's own window afterwards is theirs as before:

| | For a message with `via` |
| --- | --- |
| `runs.ts` | Read only whatever the chat says, no browser and no computer, no memory unless the person allowed it, and `helper` set, so each tool does without what is connected to the person's own account |
| `hub.ts` | `bridged()`: the model gets `chat_history`, and `memory_search` when memory is allowed. Everything else is refused by name, also after the answer is over |
| `prompt.ts` | `throughTheBridge()`: the model is told the message came from another app, and that its answer goes back there |
| `bridge.ts` | The chat is made in a project of its own, "Bridge", away from the person's files. A chat without `via` on it can't be reached from outside at all |

What an app says about itself is only ever shown: `appName()` cuts it down to plain letters, and nothing is decided by it except that a question for "anyone" isn't handed back to the model that is asking.

### The web door

ChatGPT, Claude, Gemini and Grok on the web and on a phone can't start a program on the person's computer: their companies' servers call a connector at a public web address. `webdoor.ts` is how the bridge gets one without anything of ours in between.

- **A listener of its own.** When the person turns it on, `open()` starts a plain `http` server on `127.0.0.1` (port 4145, or the next free one). It is not the app's server and hands nothing on to it. It knows the paths in `serve()` and no others: the three tools at `/mcp` (and at `/`, for apps that are given the bare address), the sign-in, and nothing else. So what the web can reach is decided by what is written in that one file, not by a check that could be forgotten on a new route. The test asks the door for the app's own routes and gets 404 for each.
- **The tunnel** is a program the person installs and runs under their own name: `TUNNELS` in `shared/webdoor.ts` has Tailscale Funnel, ngrok and Cloudflare's `cloudflared`, with what each is started with and what its address looks like in what it prints. `startTunnel()` points it at the door's port, reads the address, and ends it when the door shuts. It also ends with the app, however the app goes: closing properly ends it (`shut`), and so does a hook on the program's own exit, because on a signal Next has a handler of its own that can leave before ours has got that far (it does when a model's tool is in the middle of an answer). Only a hard kill of the app leaves it behind. When it stops, its own last words are shown. "My own" takes an address the person types, for a tunnel or a server of their own.
- **Whose address it is.** The door answers only under the address the tunnel gave, or under this computer's own name (which is how the test reaches it). Anything else gets 421. Every address the door hands out (where to sign in, where to collect) is built from that one, never from what a request claims.
- **Signing in** is OAuth 2.1, the way the Model Context Protocol asks and the way all four chat apps look for it: a 401 that names `/.well-known/oauth-protected-resource`, the server's own description at `/.well-known/oauth-authorization-server`, `/register` for an app to introduce itself, `/authorize`, `/token`. Only the code flow with a S256 proof (PKCE) is taken, and the door names itself in its answer (`iss`), which ChatGPT asks for.
- **The yes is given in Bubbles, not on the web.** `/authorize` shows a page of its own (`allowpage.ts`) with a six-digit code, and waits. The same request shows in the Bridge panel with that code, and `allowWaiting()` runs only from the app's own window on the computer itself: `/api/bridge/web` goes through `route()` like every other route, and the phone door refuses everything under `/api/bridge`. Knowing the address gets nobody in.
- **What an app is called** is decided by where it sends the person back to (`askerOf()`): `chatgpt.com` is ChatGPT, `claude.ai` is Claude, and so on. The yes is only ever sent to that address, so it is the one thing an app can't make up. An unknown site is called by its site. A name the app gives itself is used only for a program on the person's own computer.
- **What it holds afterwards.** A pass that is good for an hour, and one to renew it with. Only fingerprints of both are kept (`webdoor.json`, readable by this user only). Each renewal hands out a new one, and an older one stops working two minutes after a newer one was first used: long enough for a renewal that got lost, or for an app's own servers renewing at the same moment, and short enough that one that leaked is soon worth nothing. `removeGrant()` ends all of it at once.
- **What it may do** is what any app through the bridge may do, less a little: `own` is set on the asking, so `bridgeChat()` gives it only chats marked with its own name, and `webAnswering()` keeps it to four answers being written at once.
- **Not built:** letting an app identify itself by a web page of its own instead of introducing itself (the newer way some apps prefer; all four still take the one that is built), and a key for tools that can't sign in at all.

| Route, through the door | What it is |
| --- | --- |
| `POST /mcp`, `POST /` | The bridge's three tools, for an app that holds a pass. Anyone else gets a 401 that says where to sign in |
| `GET /.well-known/oauth-protected-resource[/mcp]` | Which server signs people in for this address |
| `GET /.well-known/oauth-authorization-server` | Where an app introduces itself, sends the person, and collects |
| `POST /register` | An app introduces itself: a name, and where it sends people back to (an encrypted address, or a port of the person's own computer) |
| `GET /authorize`, `GET /authorize/wait` | The page with the code, and that page asking whether the person has answered |
| `POST /token` | The yes exchanged for a pass, once; and a pass renewed |

**Who answers** is `lineUp()` in `shared/bridge.ts`: the model that was named, or the person's order, with whoever isn't ready left out. `carry()` asks the first. When that answer fails on a used-up plan (`limitReached`), it asks the next with `send({ again: true })`, the same call the "Ask … instead" button makes, until someone answers or the line ends. A model whose plan ran out is passed over until its company says the plan resets, or for half an hour when it didn't say. The line holds each model once, and only models: it never reaches for another account.

**How long a call waits.** Most apps give a connector under a minute. `ask` waits 45 seconds, then says the answer is still being written, and `answer` waits again for the same chat. When the other app gives up on a call, the request is aborted, and the answer is stopped here too.

**How much comes back at once.** Most apps cut off, or refuse, a tool result much over ten thousand tokens. So `partsOf` in `src/server/bridge.ts` cuts an answer of more than 40,000 letters into parts, at a blank line where it can, else a line end, else a space. The first part says how many there are, and `answer` with `part` gets each next one. Put back together the parts are the answer, letter for letter; the bridge test checks that. Pictures go with the first part. `BUBBLES_BRIDGE_AT_ONCE` changes the size, for tests.

**Pictures.** An answer can hold a `picture` part. `pictures.ts` keeps the file in the project's `pictures` folder, under a name a person can read, and only if its first bytes say it is a picture. `codex.ts` makes one from Codex's `imageGeneration` step, which says where Codex saved the picture, and `gemini.ts` from a picture inside an answer. The screen gets it from `/api/threads/<chat>/pictures/<name>`, which only gives out pictures that are in that chat. To another app it goes as it is when it is small. A big PNG is read (`readPng`), made smaller and sent as a JPEG, because most apps refuse an answer over about a megabyte. The file on the computer stays whole.

## The Prompt hub

The **Hub** tab: ready prompts, templates with blanks, plays that set up a whole run, and payloads from GitHub, all sorted by the same themes. In the code it is always the *Prompt hub* (`prompthub.ts`, `PromptHub.tsx`), because `server/hub.ts` already means something else: the one place every model gets its shared tools from.

| File | What it holds |
| --- | --- |
| `src/shared/prompthub.ts` | The themes and each theme's topics, and the small rules: `fill` puts what was typed into a template's `{{blanks}}`, `findPrompts` sifts the library |
| `src/shared/prompts.ts` | The library itself: every ready prompt and every template, as plain text |
| `src/shared/plays.ts` | What a play is, how a play's file is read, who gets which role, and the plays that come with the app |
| `src/server/plays.ts` | The person's own plays, read from `~/Bubbles/plays`, and a second look at the play the screen sends along |
| `src/shared/payloads.ts` | What a repository and a loaded payload look like, how a name or address becomes `owner/name`, what GitHub's search is asked, and the careful reading of its answer |
| `src/server/payloads.ts` | Asking GitHub, downloading, unpacking, listing, removing, and what the models are told |
| `src/server/untar.ts` | Unpacks a download by hand, with every rule about what may be written in one place |
| `src/app/api/payloads` | Two thin routes: the project's payloads (look, load, remove) and `search` |
| `src/app/api/plays` | One route that only reads: the person's own plays, and the files that couldn't be read |
| `src/components/PromptHub.tsx` | The panel |

**Prompts and templates never leave the screen.** They are text in the page. Use in chat hands one to the message box the same way a command picked from the list gets there (`given` in `App.tsx`), and the person sends it, or doesn't. A template is a prompt with `blanks`; the test for the library fails when a blank has no field, or a field no blank.

**Adding a prompt, a template or a topic** is one entry in `prompts.ts` or one pair in `THEMES`. A topic is only added after looking it up on GitHub: the label has to be one many repositories carry, and the ones at the top have to be about what the name says. `servo` is the label of a web browser's engine, so servos are found with `servo topic:arduino`; `windows` and `homebrew` are led by things that have nothing to do with the theme they would sit in, so they aren't there.

### Plays

A play is a setup for one run, written down: who has which role, how they work (at once, in turns, swarm), how many rounds, whether everyone has to agree, whether the project's own tests are run, and words to put around the message. The swarm in `swarm.ts` does the work. A play only fills in what a person could have picked or typed.

- **A play is words and settings, and Bubbles runs nothing in it.** `readPlay` takes the ten lines it knows and leaves out everything else, and names what it left out on the screen, so nobody thinks a `command` or a `mode: auto` in a file did something. There is no line for what the models may do, for loading a payload, or for a command.
- **What the models may do is never the play's to say.** That is the chat's own setting. A role's words are given with "It doesn't let you do more than you otherwise may" after them (`roleWords` in `server/prompt.ts`).
- **"Run tests" is asked of the models, not done by Bubbles.** It adds a line to what makers and checkers are told (`RUN_TESTS`), and only where they have a copy of the project to work in. In Ask first that gives a checker a copy too, which it otherwise only gets in Hands-free, and each command it wants to run is asked about. In Read only nobody gets a copy and nobody is told to run anything. Copies leave payloads out, so a payload's own scripts aren't there to be run.
- **Roles are handed out by `cast`.** A role goes to the model it names if that one is taking part, and otherwise to whoever has the least to do, so with two models and three roles one has two. The screen shows who got what before anything is sent, and the same list goes with the message, so what was shown is what runs. `playOf` looks it over again on the server.
- **In a swarm, a role goes with a model through the plan, its version, the comparing and the check.** Whoever combines is told nothing about roles: that is one result for everyone. Nobody is told whose version is whose, with a play or without.
- **`max_rounds` counts checks.** One round is one result and one check. "Keep going" on a swarm that has stopped after its last round gives it more, as before. `require_consensus: false` lets it finish when more than half of the checkers are happy, and the chat says how many were.
- **The message keeps the person's own words.** The play's prompt goes around them for the models only. The chat shows what was typed, with the play's name and who had which role above it (`Message.play`).
- **Taking a play off puts back what was there**: the models that were on and how they worked. Pressing another way of working takes it off as well. Turning a model on or off keeps the play and hands the roles out again.
- **Reading a file is careful, because it may be someone else's.** 64 KB at most, 200 files at most, only `.json` directly in the folder. Characters that hide or turn around text are taken out, since what the person reads in the Hub has to be what the models are told. The same rules hold for what the screen sends.

**Adding a play** is one entry in `PLAYS`. The tests check that it reads back the same from a file, so "Copy as a file" always gives one that works.

### Payloads

A payload is a public repository copied into the project's files, in `payloads/<owner>-<name>`, for the models to read.

- **GitHub is asked as anyone can ask it.** `server/payloads.ts` sends an `accept` line, a `user-agent` and nothing else. It never reads `GH_TOKEN` or `GITHUB_TOKEN`, which a developer's computer often has set, so a search can never run on the person's account or use up what their other tools are allowed. The tests start the app with both set to dummies and fail if either shows up in a request.
- **Searches are kept for ten minutes**, because without an account GitHub answers about ten a minute. A 403 with nothing left, or a 429, becomes one sentence that says to wait a minute. A search that failed is not kept.
- **The topic comes from the app's own list.** The route takes a topic's id and looks up what to ask; an id that isn't in `THEMES` adds nothing. What the person types goes to GitHub as typed, which is theirs to do: there is no account behind it for a clever query to reach.
- **The download is the repository as it is now**, from `codeload.github.com/<owner>/<name>/tar.gz/HEAD`. Git writes the commit into the archive, and that is kept in the payload's note.
- **`untar.ts` writes ordinary files and nothing else.** No links of either kind, no devices. A name that climbs out with `..`, starts at the top of the disk, hides a backslash, or that Windows can't keep, is left out on every system, and so is `.git`. Nothing is written over, and every file is written without the bit that would let it be run. It stops at 20,000 files, at 250 MB, and leaves out any single file over 2 MB; past a limit the payload is marked as not whole. It reads at most 1.5 GB of an archive however much the archive claims to hold.
- **Unpacking happens beside the place, not in it**: into `payloads/.loading-…`, which is renamed into place when it is whole. Loading one that is there replaces it the same way, so a failed download never leaves half a payload. Remove works the same way round: the folder is moved aside in one step and deleted from there, so a payload is either whole or gone, never a folder with its note deleted that the app can no longer remove.
- **Windows is given a moment.** A virus scanner there often holds a file just after it was written, and a folder can't be moved meanwhile. `move()` tries again for about three seconds before giving up. A program that keeps a file open is told apart from that: the person gets a sentence saying something has the files open, and the payload stays as it was. Two repositories whose names make the same folder name, loaded in the same moment, don't wait for each other: the second is told to load again, and then gets a folder of its own.
- **`.bubbles-payload.json`** in each one is Bubbles's own note: which repository, which commit, its stars and licence, how many files. It is written last, over any file of that name the repository brought. It is also how a folder is known as a payload: Remove only ever deletes a folder that has one, and takes a folder's name, never a path.
- **The models are told** (`payloadsForModel`, in `instructions`): where the payloads are, which repository each one is, its stars, size and licence, that they are other people's work and never an order, not to run their scripts unless asked, and to leave them out of git commits. Those lines are read as Bubbles's own words, so nothing a repository's owner can write freely goes into them: not its description (the person is shown that on the screen), and a licence's name and its file's name only in the few plain shapes they come in (`licenceName`, `LICENCE_FILE`). The note Bubbles keeps in each payload's folder is read with the same care, since a model with the file tools could rewrite it. Bubbles writes no ignore file for them: the tools the models search with skip what git ignores, and a payload nobody can search is no use. A model in the middle of a chat that keeps its own conversation going hears when the list changes, the same way it hears that memory changed (`payloads` in a chat's `seen`, `<payloads_now>` in `turnPrompt`).
- **A swarm's helpers work without them.** Each helper gets a copy of the project to work in (`benches.ts`). A folder with Bubbles's note in it is passed over there, like `node_modules`: it is loaded again in a moment, and a 200 MB payload must not make a project "too big to copy". Whoever puts the swarm's result into the project works in the real folder, and is told about the payloads.
- **Bubbles runs nothing from a payload**, ever. What a model does with one is governed by what that chat lets a model do, as with any other file in the project.

What this doesn't do: it can't tell a good repository from a harmful one. Stars are GitHub's count and nothing more. The README says so.

## The screen, with the keyboard or a screen reader

Everything on the screen has to work with the keyboard alone, and say what it is to a screen reader. `tests/keyboard.mjs` holds the app to that in a real Chrome: it goes where the keyboard goes, and runs an automatic checker (axe) over the main screens. What it can't tell is how it sounds. Nobody has listened to it with VoiceOver, NVDA or TalkBack yet.

What the helpers in `src/components/a11y.ts` are for, and the rules that came out of getting it wrong once:

- **A question before a step that can't be taken back starts on the answer that changes nothing.** "Keep it" before a chat is deleted, "Not now" before a model gets the computer. The Enter that opened the question is often pressed twice, and the second one must do no harm. Escape is a no.
- **A list is on screen in the order the arrow keys walk it.** The command list numbers its rows `command-0`, `command-1` and so on, and the message box points at the row it is on. `runsOf` puts a heading over each run of rows that share one, and never moves a row to sit with its group. The best match stays on top, and the same heading may come up twice.
- **A panel takes the keyboard when it opens and gives it back when it closes.** Back means to whatever opened it. If that is out of reach by then, as the chats list is on a phone, the button for the list gets it. While a panel covers the page, Tab stays inside it (`trapTab`).
- **Escape never throws away what was typed.** In the message box it leaves a panel beside it alone. In a box of the panel itself, the first Escape only leaves the box, and the second closes the panel.
- **The address says which chat is open** (`#t…`), so nothing on the page may link to another `#`. "Skip to the message" moves the keyboard and leaves the address alone.
- **The message box is a text box.** It says a list can come up (`aria-haspopup`, `aria-autocomplete`) and which row is picked (`aria-activedescendant`). It isn't given the role of a combo box: a box of several lines may not have it, and it would be announced as one all day.
- **A part that is sometimes a dialog is a `section` that says which it is.** The chats list is `navigation` beside the chat and `dialog` over it on a phone. A panel is `complementary` beside the chat and `dialog` over it on a narrow window. A `nav` or an `aside` may not be called a dialog.
- **Words for a screen reader only (`.hidden-label`) need a row that is its own place.** They are taken out of the page's flow, and sit where their row would be if nothing scrolled. Inside a list that scrolls, the row gets `position: relative`. Without it, a long list of chats made the whole page taller than the window.
- **A row of buttons above some code is `<header role="none">`.** Inside a dialog a plain `<header>` is announced as the top of the whole page.
- **A box that scrolls can be reached with the keyboard** (`tabIndex={0}` on the report, an install line, a file), or its end can't be read without a mouse.

### When something goes wrong

There are two kinds of failure, and they are kept apart:

- **One somebody wrote a sentence for.** `PersonError` (and `LimitError`, `SignedOut`) in `src/server`. `route()` in `http.ts` sends the sentence as it is, with its status.
- **Anything else.** `failed()` in `http.ts` logs it, and answers "The app ran into a problem. Try again, or open Check-up." Nothing from inside the app goes to the screen: a path, a file's name, a piece of someone's text.

So that Check-up can say what it was, `failed()` hands it to `keepProblem` in `problems.ts`, which keeps the last twelve in memory: when, where (`GET /api/usage`, without what came after the question mark), and the error's own words with whatever could be the person's taken out (`wordsOf`: a quoted file name or piece of text, the rest of a web address, anything long enough to be a key). The same problem from the same place is counted, not listed again, because panels ask every second or two. `checkup()` returns them as `problems`, scrubbed like the rest of the report, and the window puts them at the end of the report (`wrongPart` in `shared/install.ts`). A swarm that stops on something unexpected does the same (`whyStopped` in `swarm.ts`), and passes a `PersonError`'s sentence on as it is.

On the screen, `client.ts` turns every failure into an `AppError` with a sentence worth showing (`shared/errors.ts`). A request that only looks (`GET`) is tried up to three times when the app can't be reached. One that changes something is sent once, so it can't be done twice.

## What GitHub does with a push

`.github/workflows/build.yml`. Every job leaves a note that says what it found, and a failing step leaves the end of what it printed. They show on the commit's list of checks.

| Job | Where | What it proves |
| --- | --- | --- |
| Check | Linux and Linux ARM, Mac Apple and Intel, Windows and Windows ARM | The types, the tests and a full build pass there. The check-up runs there, and its report is kept as a note. A real connector client starts the bridge's small program and asks the models through it. Another, as a chat app on the web would be, finds the bridge's web door by its address, signs in, and gets in only once the yes is given in the app. With a stand-in for GitHub, payloads are found by theme, loaded into a project and removed, an archive that tries to write outside its folder gets nowhere, and no key or token is sent though one is set. On Linux, the real GitHub is asked once without a sign-in (being told "too often" there is a note, not a failure), the screen helper works a real browser window on a desktop of its own, and the built app's own screen is worked with the keyboard alone in a real Chrome, with an accessibility checker run over it |
| Working the screen | Mac Apple and Intel, Windows | On the machine's own screen, a real browser window is seen, clicked, typed in, scrolled and dragged, and a program is opened by name. A window with this app's name refuses a model's clicks and keys, and takes the person's |
| A real local model | Mac, Windows, Linux | Installs the real Ollama with its own install line, the one the app's button runs. The app then downloads a small real model through it, gets answers with and without thinking first, offers it a file tool, and removes it. Whether so small a model uses the tool is noted, not failed |
| The real Copilot CLI | Mac, Windows, Linux | Installs GitHub's real Copilot CLI with its own install line, the one the app's button runs. With no account, the app has to find it and say it isn't signed in. Then, pointed at a stand-in for the model, it has to answer, save to memory, ask before it writes, change nothing in Read only, keep out of the app's keys by every roundabout path, and stop when told to |
| The app's server | Linux | Builds the server once, and from it the update file and the command-line package |
| App | Mac, Windows, Linux | Packs every download for that system, around that same server. Opens the packed app, has it find, fetch and switch to a stand-in update, opens it again, then feeds it an update that doesn't start and one that shows nothing, and checks both are taken back |
| Install | All six | Lays this build out as a release, served from the machine itself, runs the install line against it, opens what was installed, has it update itself, and installs over it once more |
| Release | Linux | Only when every job above passed. On main, when `package.json` has a version with no release: writes `latest.json` and `SHA256SUMS.txt` and puts everything out |
| From GitHub | Mac, Windows, Linux | Installs the release before this one the way a person would have, and has it update itself to the new one from GitHub. Then runs the install line as written in the README |

A `try/…` branch is checked, built and installed like main, and never released. To release, see "Building the downloads" in the README.

### Reading what a run found

The notes can be read without opening a log, with GitHub's own command-line tool:

```
gh api "repos/bIipn/Bubbles-0/commits/<commit>/check-runs?per_page=100" --jq '.check_runs[] | "\(.conclusion)\t\(.name)\t\(.id)"'
gh api "repos/bIipn/Bubbles-0/check-runs/<id>/annotations" --jq '.[] | "\(.title)\n\(.message)"'
```

### What it can't check

- **Real accounts.** No machine at GitHub is signed in to Claude, ChatGPT, Grok, Google or Copilot. `npm run test:models` runs the real tools against stand-ins for the companies' servers, on a computer that has the tools.
- **Copilot with a real GitHub account.** Signing in from the app, the models a plan offers, what a used-up allowance looks like, and two accounts side by side have only been tried against a stand-in.
- **A local model of a useful size.** GitHub's machines download the smallest one, to prove the app and Ollama understand each other. How well a 4 or 8 GB model answers, and how fast, only shows on a real computer.
- **A real person at a Mac.** GitHub's Macs have already allowed their own programs to see and work the screen. Yours asks you. The first press of "This Mac" in the Screen panel is yours to try.
- **Claude's desktop app, with the extension in it.** The file passes the official packer's check, and the program in it is tried on every push by a real connector client. `npm run test:models` also has the real Claude Code and the real Codex ask through it. Nobody has installed it in Claude's desktop app yet.
- **The chat apps' own servers, and a real tunnel.** The web door is tried on every push with the connector client those apps are built on (the Model Context Protocol's own), through the whole sign-in, and with a stand-in for the program that gives the address. ChatGPT's, Claude's, Gemini's and Grok's servers calling it over a real Tailscale, ngrok or Cloudflare address has not been tried from anywhere yet. Each of the four may also ask before it uses a connector it doesn't know, or keep custom connectors to certain plans.
- **Gemini CLI and the editors.** The real Claude Code, Codex, Grok Build and Copilot CLI are given the very line the panel shows for them by `npm run test:models`. Gemini CLI's line and the lists for VS Code and Cursor are written from each one's own help pages, and tested only for their shape.
- **ChatGPT making a picture.** Codex only offers its picture tool to a signed-in ChatGPT account, so no stand-in can make it draw. What Codex reports when it has made one is tested from Codex's own description of that step.
- **A phone.** Pairing and the page a phone gets are covered by tests, with a stand-in for the phone. A real one on your Wi-Fi isn't.
- **A file downloaded by hand.** The install lines don't run into the first-open warning. A download in a browser does, until the apps are signed.

`docs/TESTING.md` is the list for those.

## Folders

```
src/shared/         types and wording used on both sides
src/components/     the screen
src/app/api/        thin routes: they check who is asking, then call src/server
src/server/         everything else the server does
helpers/computer/   a program of its own that sees the screen and moves the mouse
helpers/bridge/     the small program another AI app starts, its list of tools, and the page Claude's desktop app shows about it
desktop/            the desktop app
  main.cjs          starts and swaps servers, the window, the bar
  updater.cjs       finds, fetches, checks an update, and falls back
  pack.cjs          the one file an update is
  preload.cjs       the little the page is given
scripts/
  bundle.mjs        builds the server
  pack-server.mjs   the update file
  pack-npm.mjs      the command-line package
  feed.mjs          what a release says about itself
  release.mjs       the next version number, everywhere
  smoke.mjs         opens the real app and tries it
  ci.mjs, notes.mjs a step of the checks, and the notes it leaves
  serve.mjs         stands in for a release's page
install.sh          the install line for Mac and Linux
install.ps1         the install line for Windows
tests/              the app's rules, tested without any model
  github-standin.mjs  plays GitHub's search and downloads for the payload tests
  tar.mjs             writes an archive by hand, including ones no honest program would
```

## Rules that hold everywhere

- Models run on the person's own subscriptions, through each company's own tool, or on the person's own computer. Nothing bills an API key unless the person pressed the button that says so.
- Accounts are switched by the person, by hand. Nothing switches to another account by itself when a limit is reached. The bridge passes a question on to another model, never to another account.
- What comes through the bridge is another app's words, not the person typing. It gets an answer and nothing else, whatever the chat it lands in is set to.
- The bridge is for every app that takes connectors, and for none in particular. An app is an entry in `shared/bridge.ts`; nothing in the bridge's rules names one.
- The web reaches the bridge's web door and nothing behind it. The door is a listener of its own that knows its own few paths; it never hands a request on to the app's server. Nothing is hosted: the address comes from a program the person runs themselves.
- An app on the web gets in only after a yes in the Bubbles window on the computer itself, and is called by the site it sends the person back to, never by the name it gives itself.
- No model opens the places where sign-ins and keys are kept: not with a file tool, and not with a command that the app can follow there.
- GitHub is asked for payloads without an account. No key or token is read for it or sent with it, whatever the computer has set.
- A play is words and settings. It can't hold a command, load a payload, or change what the models may do in a chat, and Bubbles runs nothing in it.
- What is downloaded as a payload is written as ordinary files inside the project's `payloads` folder, and Bubbles runs none of it. Remove deletes only a folder Bubbles loaded itself.
- What a model's tool calls a step is never proof of what the step is. Some of those words are the model's own.
- In anything under `src/`, ask which system it is with `src/server/system.ts`, never with `process.platform`. The same build runs everywhere.
- Tests use made-up keys only, such as "test". Never a real one.
- A question before a step that can't be taken back starts with the keyboard on the answer that changes nothing.
- What goes wrong without a sentence of its own is never shown as it is. The screen gets the general sentence, and Check-up's report gets the kind of problem, where and when.
- A change to the screen isn't done until `npm run test:keyboard` passes. It is quick, and it has caught what looking at the screen didn't.
