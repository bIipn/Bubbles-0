# Bubbles

One chat for Claude, ChatGPT, Grok, Gemini and GitHub Copilot, and for models that run on your own computer. Use one at a time and switch whenever you like, turn several on and have them answer together, or say "swarm it" and they make it together until they all agree it's done. They share one memory, one browser, one Google sign-in and one set of connections.

It runs on your computer, on the plans you already have, and you can use it from your phone. Other AI apps can ask its models too: in ChatGPT, Claude, Gemini, Grok or any other app that takes connectors, say "ask Grok what it thinks", and Grok's answer comes back there. That is [the bridge](#from-another-ai-app-the-bridge).

Its [Hub](#the-hub-prompts-templates-plays-and-payloads) has ready-made prompts and fill-in templates for whatever you are doing, from coding and design to robots, games, trading, cooking and science. It has plays, which set up a whole team of models in one tap. And it finds the most-starred GitHub repositories for the same themes and loads them into a project for the models to read.

The eyes at the top say how things are going. They look around while a model thinks, follow along while it writes, watch when it works a screen, stare at you when it needs an answer, wink when it's done, and doze off when nobody is there.

**Coming from Switchboard?** That was this app's name until version 0.3. Close it, open Bubbles, and your chats, memory and sign-ins move along by themselves, from the `Switchboard` folder to the `Bubbles` one. Then remove the old app.

## Get it

One line puts it on a computer and opens it. The same line brings an older install up to date.

**Mac or Linux**, in Terminal:

```
curl -fsSL https://raw.githubusercontent.com/bIipn/Bubbles-0/main/install.sh | bash
```

**Windows**, in PowerShell:

```
irm https://raw.githubusercontent.com/bIipn/Bubbles-0/main/install.ps1 | iex
```

It picks the download for that computer from the [newest release](https://github.com/bIipn/Bubbles-0/releases/latest), checks it against the release's list of fingerprints, and installs it: in Applications on a Mac, for you alone on Windows, and as a package on Linux, which asks for your password. It needs macOS 13 or newer, Windows 10 or newer, or a 64-bit Linux desktop, with an Intel, AMD, Apple or ARM chip.

The app opens to the chat. Press a model's name in the bottom left corner to set it up. One is enough to start.

**Updates come by themselves.** The app looks for a newer version every few hours and fetches it. A line in the sidebar then says it's there, and one press switches to it, in the open window, without a new install. If an update doesn't work on your computer, the app goes back to the one before and says so. Check-up, at the bottom of the sidebar, has the switch to turn the looking off.

**Or by hand.** Every release has the files themselves:

| System | Download | Then |
| --- | --- | --- |
| Mac | `Bubbles-mac-arm64.dmg` for Apple chips, `Bubbles-mac-x64.dmg` for Intel. There's a `.zip` of each | Move Bubbles to Applications and open it |
| Windows | `Bubbles-Setup-windows-x64.exe`, or `-arm64`. There's a `.zip` of each that needs no installing | Run it |
| Linux | `.AppImage`, `.deb`, `.rpm` or `.tar.gz`, each for Intel and for ARM chips | `sudo apt install ./Bubbles-linux-amd64.deb`, or `sudo dnf install ./Bubbles-linux-x86_64.rpm`, or `chmod +x` and run the AppImage |
| Anything with [Node](https://nodejs.org) 22.18 or newer | `bubbles-npm.tgz` | `npm install -g https://github.com/bIipn/Bubbles-0/releases/latest/download/bubbles-npm.tgz`, then `bubbles` |

A file downloaded by hand gets a warning the first time, because the apps aren't signed with a paid Apple or Windows certificate yet. The install lines above don't run into it.

- **Mac:** it says Apple could not check the app. Open System Settings, then Privacy & Security, scroll down and press Open Anyway.
- **Windows:** it says Windows protected your PC. Press More info, then Run anyway.

## Set up the models

Each model runs through the tool its own company makes, signed in by you. The app never sees those passwords.

| Model | Its tool | What it runs on |
| --- | --- | --- |
| Claude | Claude Code | Your Claude plan, Pro or higher |
| ChatGPT | Codex | Your ChatGPT plan. Free works |
| Grok | Grok Build | Your Grok or X plan. Free works, with a small allowance |
| Gemini | Nothing to install | A [free key](https://aistudio.google.com/apikey) pasted into the app. Google doesn't allow Gemini subscriptions in other apps |
| Local | [Ollama](https://ollama.com) | Your own computer. No account and no bill. See [Models on your own computer](#models-on-your-own-computer) |
| Copilot | [Copilot CLI](https://docs.github.com/en/copilot/how-tos/copilot-cli) | Your GitHub Copilot plan. The free one works. See [Copilot](#copilot) |

In the desktop app, Accounts has an Install and a Sign in button for each. They open a terminal window and run that company's own command, which is shown next to the button. Run from Node, the same commands are there to copy.

**More than one account.** In Accounts, press "Add another account", give it a name such as Work, and sign in. It doesn't matter how each account was made: Google, X, Apple or email, you pick that on the company's own page. Every account keeps its own sign-in, so switching never signs you out. Pick the one to use there, or type `/account work`. A chat carries on after a switch: the other account is given what was said so far.

Switching is always your own pick. Nothing here moves on to another account by itself when a limit is reached, because the companies don't allow accounts to be used to get round their limits. Use only accounts that are yours.

**No surprise bills.** If a key that bills for every message is on your computer, it is kept away from the tools, so they use your plan. A tool that is itself signed in with such a key isn't used until you press "Use the key, and pay for every message" in Accounts.

### Models on your own computer

**Local** is a fifth line, for models that are downloaded once and then run on your computer. There's no account, no key and no bill, nothing you write leaves the computer, and they work without the internet.

They run through [Ollama](https://ollama.com), a free program. In Accounts, under Local:

1. Press **Install Ollama**. It runs Ollama's own install line, which is shown next to the button.
2. Pick a model and press **Download**. The list shows the ones that fit this computer's memory, with the one to start with first. Small ones are a download of 1 to 3 GB. Any other model can be had by typing its name, as Ollama lists them at [ollama.com/library](https://ollama.com/library).
3. Local now has a socket next to the others. Pick which model answers under the message box, as with any of them.

What to expect:

- **They are much smaller than the big four**, so their answers are simpler and they make more mistakes. They are good for quick questions, private notes, and work with no connection.
- **They can do things, within limits.** A model that can use tools reads and writes the project's files, runs commands after asking, and uses the shared memory. It gets the browser when you turn Browser on, and the computer's screen only if it can see pictures. A model listed as "only chats" can do none of that.
- **How much fits depends on memory.** The app works out how much of a chat a model can read at once from this computer's memory. In a long chat, the oldest part is left out, and the answer says nothing of it: ask one of the others when the whole chat matters.
- **They only join in when you turn them on.** "At once", "In turns" and "Swarm" turn on everyone else that's ready, and leave Local out unless you click it.
- **Nothing here can bill you.** Ollama can also pass questions to models on its own servers, which cost money. Those are never listed, downloaded or asked.

If Ollama is installed but not running, the app starts it, and stops it again when the app closes. One you started yourself is left alone.

### Copilot

**Copilot** is a sixth line. It runs through GitHub's own Copilot CLI, signed in with your GitHub account, on your Copilot plan. GitHub has a free plan. There is no key to paste.

In Accounts, under Copilot:

1. Press **Install Copilot CLI**. It runs GitHub's own install line, which is shown next to the button.
2. Press **Sign in**. It runs `copilot login`, GitHub's own sign-in.
3. Copilot now has a socket next to the others. Under the message box, pick which of your plan's models answers, or leave it to Copilot.

What to expect:

- **It works like the others.** It reads and writes the project's files, uses the shared memory and your connections, and gets the browser when Browser is on. In Read only it can't change anything.
- **It asks before every command, in Hands-free too.** The one exception is a plain look inside the project, such as `ls`, `cat notes.txt` or `git status`. Files in the project's folder are written without asking in Hands-free, as with the others. The reason is under [Good to know](#good-to-know).
- **It only joins in when you turn it on.** "At once", "In turns" and "Swarm" leave Copilot out unless you click it, so a swarm never spends your Copilot allowance without your say.
- **It counts against your plan's monthly allowance.** If you turned on additional usage in your [Copilot settings on GitHub](https://github.com/settings/copilot), GitHub charges for what goes over the allowance. Bubbles can't see or change that setting, and says so in Accounts. Without it, Copilot stops when the allowance is used up, and the chat says so.
- **Only your Copilot sign-in is used.** A GitHub token that is set on your computer for other programs (`GH_TOKEN`, `GITHUB_TOKEN`) is kept away from it, and so is anything that would point it at a key that bills for every message.
- **GitHub calls this way of running Copilot a preview**, so it may change under the app. Every release is tried against the real Copilot CLI on a Mac, a PC and Linux first.

Not tried yet, because it takes a real GitHub account: signing in from the app's button, the list of your plan's models, two Copilot accounts side by side, and what the chat says when the allowance runs out. [docs/TESTING.md](docs/TESTING.md) has the list.

## Using it

**One, At once, In turns, Swarm.** These sit to the right of the model names.

- **One:** one model answers. Click another to switch, or press Option (Alt on Windows and Linux) and 1 to 5. The next model reads what it missed.
- **At once:** every model that is on answers the same message, side by side. They can look but not change anything, so four of them can't edit the same file or send the same email four times.
- **In turns:** every model that is on answers one after another, and each reads the answers before its own. The numbers show the order. Here they can do things, within what you allow below.

- **Swarm:** the super chat, described next.

In the last three, clicking a name turns that model on or off. Where the row has no room for every model, as on a phone, the ones that don't fit are behind **More** at its end.

**When a plan runs out,** the chat says so and offers the question to the others.

**With the keyboard alone.** Tab reaches everything, and Shift and Tab go back. Escape closes a panel, the chats list on a phone, the list of commands, and the question before a chat is deleted or a model gets the computer. Opening a panel moves the keyboard into it, and closing it puts the keyboard back where it was. While you are typing in a panel, the first Escape only leaves the box, so nothing you typed is lost. In a row where one choice is on, such as who answers, the arrow keys move the choice. At the very top of the page is "Skip to the message", which shows when the keyboard reaches it. When something asks before a step that can't be taken back, the keyboard starts on the answer that changes nothing: "Keep it" before a chat is deleted, "Not now" before a model gets the computer.

**Projects.** Each one has its own chats, files and memory. To work in a folder you already have, open Files and choose "Use another folder".

### Swarm, the super chat

Press Swarm and write what you want, or end any message with "swarm it". Then:

1. **Plan.** One model writes down what has to be true before it's done, and whether the job is better split up. If it is, the plan also says who makes which part.
2. **Make.** Every model that's on makes its own version, or its own part, in a copy of the project. They can't see each other's work yet.
3. **Compare.** Everyone scores all the versions. Names are taken off, the order is different for each judge, and a score a model gives its own work doesn't count.
4. **Combine.** The one that made the best version puts the best of all of them into one result, in your project.
5. **Check.** The others go through the list from step 1. If any of them wants a change, another model makes it, and they check again.

It goes round until everyone agrees it's done. You can watch each of them at work, open what anyone wrote, and stop one or all. After five rounds without agreement it waits for you, and "Keep going" gives it more.

With four models on, a swarm takes at least 13 answers from your plans, and about four more for every extra round. The message box says so before you send. With one model on, it makes a few versions by itself and compares those.

Taking the names off and dropping their own votes keeps the comparison as fair as it can be made. It doesn't make it perfectly neutral: a model may still know its own style when it sees it.

**Who makes which part.** When a job is split, the planner is told who is in the swarm and what each tends to be good at, and gives each part to whoever suits it: something that needs today's news to Grok, a long document to read to Gemini, code that has to be right to Claude. The swarm shows the list under Parts, with a few words on why. To decide it yourself, say so in your message, such as "Grok looks up the prices, Claude writes the page". That settles it.

If the one a part was meant for can't make it, because its plan ran out for instance, another takes it over and the swarm says so. A small model on your own computer gets a part only when the plan picks it for one, and doesn't plan a swarm or put the result together while anyone else can.

### Commands

Type `/` for the list. The best known:

| Command | Or say | What it does |
| --- | --- | --- |
| `/swarm` | "swarm it" | The super chat |
| `/zerg` | "zerg it" | A swarm with as many helpers as fit |
| `/cook` | "let it cook" | Hands-free until it's done, for this message only |
| `/megacook` | "megacook it" | The biggest swarm, hands-free |
| `/goal` | | A swarm that goes on until what you write is true |
| `/roast` | "roast it" | Everyone says what's wrong with the last answer |
| `/ultrathink` | "ultrathink" | As much thinking as the model can do, once |
| `/handover` | "fire yourself" | Writes down all the next one needs to take over |
| `/claude`, `/chatgpt`, `/grok`, `/gemini` | | That model answers this one. On its own, it switches |
| `/browser`, `/computer` | | Does it there |
| `/prompts`, `/templates`, `/plays`, `/payloads` | | Opens the [Hub](#the-hub-prompts-templates-plays-and-payloads), and looks for what you write after it |

A saying works at the start or the end of a message, never in a question, and the box shows what it will do before you send it.

**Your own commands** are Markdown files in `~/Bubbles/commands`. The file's name is the command, and `$ARGUMENTS` in it is what you write after it. Commands and skills you made for Claude Code, in `~/.claude` or in a project's `.claude` folder, are in the list too, and work with all four models.

### The Hub: prompts, templates, plays and payloads

**Hub** is the first tab at the top of a chat, and the stack of sheets in the message box opens it too. Along its top are the themes: Coding, Design, AI, Data, Automation, Robots, Gaming, Engineering, Trading, Business, Writing, Learning, Science, Media, Maps, Home, Cooking, Health, Career, Security and Systems. Pick the kind of work you are doing and all four of its parts show what there is for it. **All** shows everything, and the search box sifts it as you type.

**Prompts** are ready to send: "Find the bug", "Check my wiring before I power it", "Is this backtest lying?", "Ready for a console?". Open one to read it, then **Use in chat** puts it in the message box, where you can still change it, or **Copy** takes it elsewhere. They are written for any of the models, and each says what a good answer has in it.

**Templates** are prompts with blanks: the error and the code it points at, the board and what is wired to it, the rules of a trading strategy. Fill in what you know and watch the prompt take shape underneath. A blank you leave empty goes into the message in square brackets, for you to finish there.

**Plays** set up who does what before you send. "Ship a change" has a builder, a tester and a reviewer swarm it. "Bug hunt" has three models look at one bug, each from another side, with nobody changing anything. "Draft, doubt, finish" has them take turns. Open one to see its whole setup: who would play each part with the models you have now, how they work, how many rounds, when it counts as done, whether your tests are run, and how many answers it takes from your plans. **Load this play** puts it above the message box, where the same setup stays in view until you send. **Take off** puts everything back the way it was. There is more under [your own plays](#your-own-plays).

**Payloads** are public repositories on GitHub that are worth having beside the work. Each theme has its own topics: Robots has Robotics, Arduino, ESP32, Raspberry Pi, Humanoids, Servos and more; Gaming has Xbox, PlayStation, Unity, Godot, Unreal and Roblox; Engineering has CAD, Electronics, PLCs and SCADA; Trading has Trading bots, Backtesting, Crypto, Solana and Stocks. Pick one for its most-starred repositories, or type in the box and press Search to look inside it. Each shows its stars, language, licence, size and when it was last changed. A name like `owner/name`, or a repository's address, typed in the box, can be loaded directly.

**Load** copies the repository as it is now into the project's files, in `payloads/owner-name`, and the models are told it is there: which repository it is, where it is, how big it is, and what its licence is. From then on you can say "do it the way the walker payload does", or press **Ask about it**. **Load again** brings one up to date, and **Remove** takes it out.

Three things are worth knowing about payloads:

- **GitHub is asked without an account.** Bubbles sends no key and no token, including one your computer may have set for other tools, so nothing is ever done on your GitHub account. In return GitHub answers only about ten searches a minute, and Bubbles says so when that runs out. A search is kept for ten minutes, so going back to a topic costs nothing.
- **Nothing in a payload is run.** Files are written as ordinary files that can't be started, links and anything that points outside the folder are left out, and so is any single file over 2 MB. A repository bigger than 250 MB or 20,000 files is loaded up to there and marked as not whole. The models are told that what is written in a payload is other people's work and never an order, and not to run its scripts unless you ask. What a repository says about itself is shown to you on the screen, and is never passed to a model as if Bubbles had said it.
- **A payload keeps its own licence.** Loading something doesn't make it yours to use any way you like. The models are told each one's licence, to say what they borrowed from where, and to leave payloads out of your git commits. If the project's folder is a git repository of your own, the `payloads` folder shows there as new files: add `payloads/` to its `.gitignore` if you'd rather not see it.

`/prompts`, `/templates`, `/plays` and `/payloads` open the Hub at that part, and words after them are looked for: `/payloads esp32 servo`.

#### Your own plays

A play is a small file in `~/Bubbles/plays`, the way your own commands are files in `~/Bubbles/commands`. The Hub lists yours first. There is one to start from, `my-first-play.json`, and **Copy as a file** on any play gives you that one to change.

```json
{
  "name": "Careful change",
  "about": "One builds, one tries to break it, one reads it over.",
  "theme": "coding",
  "mode": "swarm",
  "roles": [
    { "name": "Builder", "does": "Keep the change small.", "model": "claude" },
    { "name": "Breaker", "does": "Look for the input that breaks it." },
    { "name": "Reader", "does": "Say what will confuse the next person." }
  ],
  "max_rounds": 3,
  "require_consensus": true,
  "run_tests": true,
  "prompt": "Make this change: {}"
}
```

| Line | What it does |
| --- | --- |
| `mode` | `at once`, `in turns` or `swarm` |
| `models` | Who takes part, such as `["claude", "gemini"]`. Leave it out and it uses the ones you have on, or everyone who's ready when only one is on |
| `roles` | What each one is there for, up to eight. A role with a `model` goes to that one if it's ready. The rest are shared out |
| `max_rounds` | In a swarm: how many rounds before it waits for you, up to eight. It is five when you leave it out |
| `require_consensus` | In a swarm: `true` when everyone who checks it has to agree, `false` when more than half is enough |
| `run_tests` | In a swarm: the models run your project's own tests on what they made |
| `prompt` | What goes around your message. `{}` is where your words go, and without it they go at the end |

Only `mode` has to be there. A file Bubbles can't read is listed with what is wrong with it, and a line it doesn't know is shown as left out.

**A play is words and settings, and nothing in it is run.** It can't hold a command, it can't load a payload, and it can't change what the models may do: that stays what you set under the message box. `run_tests` asks the models to run the tests your project already has, each in a copy of the project without its payloads. In Ask first you are asked before anything is run, and in Read only nothing is run at all.

If someone gives you a play, read its roles and its prompt in the Hub before you load it. They are somebody else's words, and your models will follow them.

### What a model may do

This is set under the message box:

| | Files and commands | Browser and connections |
| --- | --- | --- |
| Read only | Looks, changes nothing | Opens and reads |
| Ask first | Asks before each change | Asks before clicking, typing or sending |
| Hands-free | Works in the project's folder. Asks about anything it isn't sure of | Doesn't ask, except for anything a service marks as destructive |

Copilot asks before every command in Hands-free as well, apart from a plain look inside the project.

### Who is at work, and what they've used

Two tabs at the top of every chat, next to Files.

**Activity** lists every model that is writing an answer right now, in any chat: which one, what it is doing at this moment ("Running npm test", "Waiting for your answer"), for how long, and its job when it's part of a swarm ("Making version B"). Each has Stop and a button that takes you to its chat. The number on the tab is how many are at work. Below is what finished lately, and how it ended.

**Usage** shows what each model has done from this app: answers, time at work, tools used, and tokens where the model says how many, for today, the last 7 days and the last 30. Above the numbers are the bars a company reports for your plan, where its tool reports them (Claude Code and Codex do). Those bars decide when a plan runs out, not the numbers below them. With more than one version or account, press "Split" to see the 30 days for each.

Only what goes through Bubbles is counted. What you use in Claude's, ChatGPT's or Grok's own apps isn't, though it comes off the same plan. The count is kept on this computer, and holds who answered, when, for how long and how much. Nothing of what was said.

## Memory

Every model reads and writes the same memory. It is plain Markdown, one fact per line, in a folder you can open. Edit it in the Memory panel or in any editor.

**Bring in what another AI knows about you.** Open Memory and press "Bring in memory". There are three ways:

1. Copy the request shown there into ChatGPT, Claude, Gemini or Grok, and paste its answer back.
2. Choose a file: the `.zip` export from ChatGPT or Claude, or notes in `.md`, `.txt` or `.json`. A ChatGPT export leaves out the memory list, but it holds every note ChatGPT made and your custom instructions, and those are read.
3. Notes other tools already keep on this computer, such as Claude Code, Codex, Grok Build, Gemini CLI and OpenClaw, are listed for you.

You see every line before anything is saved, with the ones you already have unticked. Passwords, keys and card numbers can't be saved. Files are read inside the app and go nowhere else.

**Taking it back to their apps.** Signing in here doesn't let this app write to the memory inside claude.ai, ChatGPT, grok.com or the Gemini app. As of December 2026 none of them documents a way for another app to do that. Press "Copy memory" and paste it into a chat there.

## Connections

**Google.** Gmail, Calendar, Drive, Docs, Sheets, Slides and Tasks, through Google's own servers for this. The sign-in is kept by the app and not by any model, so it stays signed in whichever model you switch to, and all four share it.

Google has each person make their own key first. It's free and takes a minute: press "Set up" next to Google, open Google's page from there, leave "Use this client for an AI-powered agent" on, and download the file it offers. Add that file in the app, tick the services to allow, and sign in. When Google itself asks a question before doing something, such as before sending an email, the question appears in the chat.

**Other services** work the same way: sign in once and every model can use it. Notion, Linear, Supabase and Stripe are one click, and any other MCP server works by its address or by the command that starts it.

**Connections from your own accounts** come along by themselves, but only with that company's model. What you connected at claude.ai works when you talk to Claude, and your ChatGPT apps work when you talk to ChatGPT.

## The screen: browser and computer

Open Screen to see what a model sees, live. Click, drag, scroll and type on the picture to do it yourself. Touching it takes over: the model waits, and goes on when you press Hand back or leave it alone for a while. Under the picture are the keys a phone doesn't have: Esc, Tab, Ctrl, Alt, Cmd or Win, the arrows and the function keys.

Under the message box, **Browser** and **Computer** hand one of them to whoever answers in this chat.

### This computer

With Computer on, a model sees the screen of this Mac, PC or Linux computer, and works its mouse and keyboard. It's off in every chat until you turn it on there.

- **In Ask first** it asks before every click, and shows you the spot it means. "Yes, always in this chat" stops the asking.
- **In the desktop app** a small bar stays on top that says who has the mouse. Stop is on it, and Ctrl+Alt+Esc does the same.
- **Move the mouse yourself** and the model holds off.
- **It can't touch Bubbles itself,** so it can't answer its own questions.
- What's on the screen goes to that model's company, so close anything private first. Passwords on the screen are not blanked out there.

| | What it needs |
| --- | --- |
| Mac | Two permissions in System Settings, Privacy & Security: Screen & System Audio Recording, and Accessibility. The Screen panel opens the right page. Turn Bubbles on there, then open it again. Until the app is signed with an Apple certificate, a new version has to be turned on there again |
| Windows | Nothing. PCs with an ARM chip can't do this yet |
| Linux | A desktop that runs on X11. Most now run on Wayland, which keeps apps from doing this. Choose "A separate one" in the Screen panel instead: a second desktop the models work on while you use yours. It needs `xvfb` and `openbox` |

**Another computer of yours.** The Screen panel has a button for every computer you've added: a Mac, a PC, a Linux computer. To add one, open Bubbles on it, press the phone at its top left, turn it on, and press "Pair a computer". Then press the plus in the Screen panel here, and write the address and the code it shows. A model here can then work the screen there, and the bar there says so, with its own Stop. This computer gets that screen and nothing else: no chats, no files.

### The shared browser

One browser for all of them, along with the sites it is signed in to. It uses Google Chrome, or Microsoft Edge if Chrome isn't there. When several models want it at once, they take turns. Choose where it runs in Connections:

- **In a window:** its own window on this computer. Sites you sign in to there stay signed in.
- **Hidden:** the same, without a window. Watch it in the Screen panel.
- **In the cloud:** on a server, at an address you give it.

For the cloud, any browser that speaks MCP over the web works, including a hosted one. To run your own on a Linux server that shares a private network with this computer, such as Tailscale:

```
npx playwright install --with-deps chrome
npx @playwright/mcp@0.0.88 --port 8931 --host 100.x.y.z --browser chrome --headless --caps vision --ignore-roots
```

Put the server's own private address in place of `100.x.y.z`, then enter `http://100.x.y.z:8931/mcp` in Connections. That browser has no password of its own, so never give it an address the whole internet can reach.

In Ask first, the question shows the bit of the page it's about, with a frame around the thing to be clicked. If the page's own words there differ from the model's, the question says that too.

When a page needs a password, open the Screen panel, click the box in the picture and type.

## From your phone

Press the phone at the top left, turn Devices on, and press "Pair a phone". Scan the code with the phone's camera. The phone will warn that the connection isn't private: your computer made its own certificate, which no company vouches for. Choose the details, and go to the page. After that the phone has the same chats, models and files, and everything still runs on your computer, which has to stay on.

- Only phones you pair get in. A code works once, for five minutes. Remove a phone and it's out at once.
- A paired phone can do what you can do at the computer, so remove it if you lose it. Seeing and working the computer's screen is a separate tick for each phone, and off at first.
- This works on the Wi-Fi you share with the computer. To reach it from anywhere, install [Tailscale](https://tailscale.com) on both and sign in to the same account. Its address then shows up under Devices. Never open a port on your router for this.

## From another AI app: the bridge

The bridge lets an AI app you already use put a question to the models in Bubbles, and brings the answer back into that app's chat. You stay where you are, and each model answers on the plan you have with its company. It isn't made for one app. Any app that takes connectors can ask: ChatGPT, Claude, Gemini, Grok, Copilot, Le Chat, an editor. And any model in Bubbles can answer, the ones that run on your own computer included.

- In ChatGPT: "Ask Claude and Grok what they think of this plan."
- In Claude: "Have ChatGPT make a picture of a red kite." The picture comes back with the answer, and is kept on your computer.
- In Gemini: "Get a second opinion from a model on my own computer." Or name nobody, and the first one that is ready answers. The app that asks is never asked itself.

Open **Bridge** at the top to set it up. There are two ways in, because apps come in two kinds.

### An app on this computer

Pick the app in the Bridge panel, and it shows what that app needs, with the right paths for this computer already in it.

| App | What it takes |
|---|---|
| Claude's desktop app | A file. Press "Download the extension" and open it. Claude shows what it is and asks before it installs. The file isn't signed yet, and Claude says so. |
| Claude Code | A line to paste into Terminal: `claude mcp add bubbles ...` |
| ChatGPT's Codex (its coding app, command line and editor add-on) | A line: `codex mcp add bubbles ...` |
| Gemini CLI | A line: `gemini mcp add -s user bubbles ...` |
| Grok Build | A line: `grok mcp add bubbles ...` |
| Copilot CLI | A line: `copilot mcp add bubbles ...` |
| Copilot in VS Code, Cursor | A few lines to paste into the editor's own list of connectors. The panel says where. |
| Anything else: LM Studio, Windsurf, Zed, Cline, Goose | The same few lines. Theirs may be called an MCP server. |

These apps start a small program that Bubbles keeps in its own folder. It reads a key from there, which no web page and no other computer can read.

### An app on the web or on your phone

ChatGPT, Claude, Gemini and Grok on the web and on a phone can't start a program on your computer. Their companies' servers call a connector at a web address. So the bridge can be given one: in the Bridge panel, under "On the web or a phone", turn on "Give the bridge a web address".

The address comes from a small free program that you install and run under your own name. Bubbles starts it and reads the address it says. Nothing of ours is in between, and nothing is hosted.

| Program | Cost | The address |
|---|---|---|
| Tailscale | Free for your own devices, with an account. Funnel has to be allowed once on its website. | Stays the same |
| ngrok | Free, with an account | Stays the same |
| Cloudflare (`cloudflared`) | Free, no account | New each time the door opens. Good for trying it out. |
| Your own | Whatever you already run | Type it in, and point your program at the port the panel names |

Then give the address to the app. The panel has the steps for each one, in that app's own words:

- **ChatGPT**: on chatgpt.com, Plugins, the plus, Add custom MCP server. Paste the address, pick OAuth, press Create as a plugin, and install the plugin it made. ChatGPT has this on its website only, and not on every plan: if the plus has no Add custom MCP server, yours doesn't have it. ChatGPT's Codex on the computer is the other way in, and doesn't need it.
- **Claude**: Customize, Connectors, Add, Add custom connector. It then works on the web, on your phone and in the desktop app. Claude's free plan takes one custom connector. Claude takes only an address with no port number in it, which is what the three programs above give.
- **Gemini**: on gemini.google.com, Settings, Connected Apps, Add a custom app. Google has this for personal accounts in the US, for people of 18 and over, in English, with History on. It then works on your phone too.
- **Grok**: grok.com/connectors, New Connector, Custom. Its page says every Grok user has connectors.
- **Le Chat**: Intelligence, Connectors, Add Connector, Custom MCP Connector. In a team, only its administrator can add one.
- **Any other app that takes a connector by its address**: add one of your own, paste the address, pick OAuth.

These menus are each company's own, and they move. ChatGPT's was under "Developer mode" earlier in 2026, and is under Plugins now. If a step doesn't match what you see, look for where that app adds a connector, a plugin or an MCP server of your own: the address and the yes in Bubbles stay the same.

**Nobody gets in by knowing the address.** The app sends you to a page that shows a code and waits. The same code shows up in Bubbles on your computer, with the app's name, the site you will be sent back to, and an Allow button. An app is called by the site it sends you back to, not by what it says it is, because only the site can't be made up. Until you press Allow, the app gets nothing. An app you allowed stays on a list in the panel, and "Take off" shuts it out at once.

**What the web can reach.** The web address leads to a door of its own, which knows the bridge's three tools and the sign-in for them, and nothing else. The app itself, with your chats, files and screen, is not behind it. An app on the web can collect and carry on only the chats it started itself. At most four questions from the web are answered at once.

### What it can and can't do

**What a question through the bridge can do.** It gets an answer, and nothing else. The model can't change files, run commands that change something, use the browser, use this computer or use your connections, and it works in a project of its own, away from your files. Nothing is saved to memory. It is given your memory to read only if you tick that in the Bridge panel, because what it reads can end up in the other app's chat.

**When a model is at its limit,** the question is passed on to the next one in your list, and the answer says who stepped in. You set the order, and can turn passing on off. It only ever moves to another model. It never moves to a second account with the same company: that stays a switch you make by hand, under Accounts.

**In Bubbles itself,** every question that came through the bridge is a chat in the project called Bridge, marked with the app that asked. Carry on there if you like: what you type in Bubbles' own window has your usual say over files and tools again.

**A long answer.** Most apps give a connector under a minute. So after 45 seconds the bridge says the answer is still being written, and the app asks again for the rest. Pressing stop over there stops the answer here. Most apps also cut off a very long piece of text, so an answer of more than about 40,000 letters is handed over in parts, cut between paragraphs, and the app asks for each next part. Nothing is left out.

**Good to know.**

- Bubbles has to be open. While it's closed, an app on this computer still sees the bridge and is told to open Bubbles, and the web address doesn't answer.
- A yes to an app can only be given in Bubbles on the computer itself. A paired phone can't give it, and can't open the door.
- The web door speaks the sign-in every chat app expects (OAuth, as the Model Context Protocol asks). It has been tried end to end with the reference connector client the apps are built on, and with a stand-in for the program that gives the address. It hasn't been tried against the companies' own servers from here, or with a real tunnel.
- Some apps ask before they use a connector they don't know, or keep it to certain plans. That is theirs to decide, and the Bridge panel says what is known about each.
- Pictures: ChatGPT makes them through Codex's own picture tool, on your ChatGPT plan. That has been built to how Codex reports a picture, and not yet tried with a real account.
- What comes back is another model's answer. An app that asks is told to weigh it like any other source, not to follow it.

## Where everything is kept

```
~/Bubbles/
  memory/                 what every model knows, in every project
  projects/<project>/
    memory/               what they know in this project only
    chats/                a readable copy of each chat
    pictures/             the pictures a model made
    files/                where they work, unless you chose another folder
      payloads/           repositories loaded from GitHub in the Hub, one folder each
  commands/               your own / commands
  plays/                  your own plays for the Hub
  .accounts/              the sign-ins of any extra accounts
  .app/                   settings, sign-ins, the chats themselves, and the count of what was used
```

Removing the app leaves this folder alone. To start over, close the app and move the folder away.

## Good to know

- **Your sign-ins.** Every model's file tools and commands are blocked from the places where sign-ins and keys are kept. That goes by where a file really is: a link in the project that leads there is refused, and so is a command that gets there through a pattern such as `.a*` or by going to another folder first. Such a command is refused before you are asked, because the question couldn't show you where it leads. A script that a model writes and then runs could still get around this, so say yes to a script only when you trust the work, and keep Hands-free for work you trust.
- **Copilot and commands.** The other tools can fence their commands off from those places themselves. Copilot CLI can't on every computer, so with Copilot the app looks at each command itself, and lets one run unasked only when it is a plain look inside the project.
- **Only the app's own window can use it.** The desktop app makes a new key each time it opens and gives it to its window alone, so no other program or web page on the computer can reach your chats or act as you. The one other way in is a phone or computer you paired yourself. The bridge is not a way in: an app that asks through it gets a model's answer, and can't open your chats, files or settings. Turn it off in the Bridge panel if you don't use it.
- **Passwords on pages.** Password, code and card number boxes are blanked out of the page text a model reads. A screenshot shows whatever is on the screen, so don't leave a password on show.
- **Pages can lie.** A web page or file can contain text written to trick a model into doing something you didn't ask for. In Ask first, you see each change before it happens.
- **Folders can too.** Claude Code, Codex, Grok and Copilot CLI follow instructions and settings kept inside a project's folder. Only pick folders you trust.
- **So can a payload.** A repository loaded in the Hub is other people's writing sitting in the project. The models are told that nothing in it is an order and not to run its scripts, and Bubbles runs none of it, but a model set to Hands-free that reads a file written to mislead it could still be misled. Load what you would be willing to open yourself, and keep Ask first on when you aren't sure of one.
- **Gemini's free key.** Google may use what you send on it to improve its products. Keep private work off it.
- **Local models and long chats.** A model on your own computer reads only so much at once. When a chat is longer than that, it gets the newest part.
- **What it talks to.** The companies whose models you use, the services you connect, the pages the shared browser opens, Ollama's library when you download a local model, and GitHub, where the desktop app looks for a newer version of itself. That look sends nothing about you, and Check-up has the switch for it. GitHub is also asked when you look for payloads in the Hub or load one: it gets the topic or the words you searched for and the name of the repository, without any account. The app has no server of its own and sends nothing anywhere else.

## Giving it to other people

Anyone can install it and use it with their own accounts. Nothing of yours goes with it: each person signs in to Claude Code, Codex and Grok Build themselves, and makes their own Google key.

This is the arrangement Anthropic's rules allow for Claude: a person signing in to the real, unmodified Claude Code with their own plan, including when another app runs it. The same page says what an app may not do, and Bubbles is built to stay inside it. It doesn't offer a Claude sign-in of its own, doesn't see or keep anyone's Claude sign-in, doesn't change Claude Code, and leaves every way of signing in that Claude Code has, pay-per-message keys included. Read it before you publish, because whoever publishes an app that runs Claude Code has to accept Anthropic's Commercial Terms, and may not use the Claude or Anthropic names or logos in the product's name or logo: https://code.claude.com/docs/en/legal-and-compliance

OpenAI, xAI and Google have their own terms for Codex, Grok Build and the Gemini API. This file isn't legal advice.

Before telling other people about it, put a real contact address in `desktop/package.json` and `electron-builder.config.cjs`. The one there ends in `.invalid`, which is no address at all. The code has no license yet either, so the Linux packages say `UNLICENSED`, and nobody else is allowed to reuse the source. Pick one when you want that to change.

## If something isn't right

Open **Check-up**, at the bottom of the sidebar. It looks this device over and says what needs fixing. Its report names no person, no computer and no address, so it can be copied into a message, or sent with "Write up a problem", which opens a new issue on GitHub with the report filled in. From Terminal, `bubbles check` prints the same.

| What you see | What to do |
| --- | --- |
| "The app ran into a problem" | Try again. If it stays, open Check-up. The end of its report says what went wrong, where and when, with nothing private in it. Copy the report into a message to whoever looks after the app |
| "0.4.1 didn't work here" in the sidebar | The update was taken back and you're on the version before, with nothing lost. Check-up says why, and has "Try it again" |
| An update "needs a fresh install" | The app around the screen changed too. Paste the install line from Check-up. Your chats and sign-ins stay |
| After a fresh install, a model can't see or work your Mac's screen any more | macOS ties its permission to the app as it was installed. Open System Settings, Privacy & Security, and turn Bubbles on again under Screen & System Audio Recording and under Accessibility. Updates from inside the app don't do this |
| A model says "Set up" or "Sign in" | Press it. The app notices when you come back from the terminal window |
| Local says "Get a model" | Ollama is there, but nothing is downloaded yet. Open Accounts and pick one under Local |
| A local model says it "needs more memory than this computer has free" | Close other apps, or pick a smaller model. Accounts shows which ones fit |
| A local model is slow, or forgets the start of a chat | That's its size. Pick "Quickest" under the message box to skip its thinking, a smaller model for speed, or one of the others for long chats |
| ChatGPT won't start on Windows and mentions the sandbox | Run `codex` once in PowerShell and choose the sandbox it recommends |
| "The shared browser needs Google Chrome or Microsoft Edge" | Install one, or choose "In the cloud" |
| Google says the app isn't allowed, or `invalid token` | Make the key again from the app's link, with "Use this client for an AI-powered agent" left on |
| "Google needs you to sign in again" | Open Connections and press Sign in. Google ends a sign-in when its permission is taken back or left unused for months |
| A model can't see or work your Mac's screen | Open Screen, then This Mac. It says which permission is missing and opens the page for it |
| "This desktop doesn't let apps see or work the screen" | That's Wayland. Choose "A separate one" in the Screen panel, or log in to an X11 session |
| Your phone can't reach the page | Both have to be on the same network, and guest Wi-Fi often keeps devices apart. If the computer's firewall asks about Bubbles, allow it |
| A connection says "Not connected" | Press "Connect now". The reason is shown under its name |

## For whoever works on the code

Next.js and TypeScript, with Electron around it for the desktop app. No database.

```
npm ci
npm run check        what is set up on this computer
npm run build
npm start            in a browser, at http://127.0.0.1:4141
npm run app          in its own window
```

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) says how the parts fit, how an update reaches a device, and what GitHub does with every push. [docs/TESTING.md](docs/TESTING.md) is the list of things to try on each device.

```
src/shared/       types and wording used on both sides
src/components/   the screen
src/app/api/      thin routes: they check who is asking, then call src/server
src/server/
  runs.ts         who answers a message, and when
  answers.ts      how one answer gets written
  swarm.ts        the super chat: plan, make, compare, combine, check
  accounts.ts     several accounts with one company
  computer.ts     who may use this computer's screen, and when
  browser.ts      the person's own hands in the shared browser
  phone.ts        the second door, for paired phones and computers
  machines.ts     the way to the person's other computers
  prompt.ts       what a model is told, and how it catches up
  hub.ts          memory, browser and connections, offered to every model as one MCP server
  bridge.ts       the other way round: another AI app asks the models here
  webdoor.ts      the bridge's door to the web: its own listener, the sign-in, and the tunnel program
  pictures.ts     the pictures a model made: kept, and made small enough to hand on
  connections.ts  sign-ins and live connections, the browser included
  google.ts       the one Google sign-in
  privacy.ts      blanks out private boxes before a model reads a page
  providers/      one file per model
  checkup.ts      looks a device over, and writes the report
helpers/computer/ a small program of its own that sees the screen and moves the mouse
helpers/bridge/   the small program another AI app starts to reach the bridge
desktop/          the desktop app: it starts the server, shows it in a window, and keeps it up to date
  updater.cjs     finds, fetches and checks an update, and falls back
  pack.cjs        the one file an update is
scripts/          what builds, packs, tries and releases it
install.sh        the install line for Mac and Linux
install.ps1       the install line for Windows
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs it and reloads as you edit |
| `npm test` | Checks the app's own rules, in a few seconds |
| `npm run test:models` | Runs the built app with the real Claude Code, Codex, Grok Build and Copilot CLI you have installed, against stand-ins for the companies' servers, for Google and for Ollama. It also turns the real Claude Code and Codex round, as the apps that ask through the bridge. No accounts, no usage, nothing downloaded. `BUNDLE=1` tests the server the desktop app carries |
| `npm run test:local` | Downloads a small real model through the app and has it answer. It needs Ollama and about 1 GB. GitHub runs it on a Mac, a Windows and a Linux machine |
| `npm run test:copilot` | Finds GitHub's real Copilot CLI and runs it through the app against a stand-in for its model: answers, questions before a change, Read only, and every roundabout way to the app's keys. It needs Copilot CLI installed, and no account. GitHub runs it on a Mac, a Windows and a Linux machine |
| `npm run test:bridge` | A real connector client starts the bridge's small program, the way Claude's desktop app would, and asks the models through it: an answer, a picture, a limit that passes the question on, a long answer, a stop. Stand-ins answer, so there are no accounts and no usage. GitHub runs it on all six machines |
| `npm run test:web` | A chat app on the web, as ChatGPT, Claude, Gemini or Grok would be. A real connector client finds the bridge's web door by its address, introduces itself, is sent to the page that waits for a yes, and gets in only once the yes is given in the app. Also: what the web can't reach, a no, a yes that is used twice, renewing, taking an app off the list. A stand-in plays the program that gives the computer its web address, so nothing is put on the internet. |
| `npm run test:payloads` | The Hub's payloads through the built app, with a stand-in for GitHub on this computer: finding repositories by theme, loading one into a project, an archive that tries to write outside its folder, removing one, what the model is told, and that no key or token is sent though one is set. GitHub runs it on all six machines |
| `npm run test:github` | The same code against the real GitHub, without a sign-in: one search and one tiny repository. It needs the internet. GitHub runs it on Linux, and being told "asked too often" there is a note and not a failure, because those machines share an address |
| `npm run test:keyboard` | Works the built app's screen with the keyboard alone, in a real Chrome, and runs an accessibility checker (axe) over the main screens. A stand-in answers, so there are no accounts and no usage. GitHub runs it on Linux |
| `npm run test:computer` | Tries the part that works the screen, on a separate desktop. For Linux, with Xvfb, a window manager, xterm and Chrome |
| `npm run test:hands` | The same on a Mac or a Windows computer's real screen. It moves the mouse and types, so run it when you aren't using the computer |
| `npm run bundle` | Builds that server into `.next/standalone` |
| `npm run dist` | Packs the desktop app for the system you run it on, into `dist/` |
| `npm run pack:npm` | Makes the `.tgz` that installs the `bubbles` command |
| `npm run pack:server` | Makes `bubbles-server.pack`, the file an installed app fetches as an update |
| `npm run smoke` | Opens the packed app as a person would and checks it comes up. `-- --update --bad` also has it update itself, and take back two updates that don't work |
| `npm run release -- patch` | Writes the next version number everywhere. Pushed to main, GitHub builds and releases it |

To add a model, write a file in `providers/` that takes a `Job` and writes to its `Answer`, and add it to `PROVIDERS` in `types.ts`. TypeScript then points at every table that needs a line for it. `providers/local.ts` is the newest, and the simplest to read.

`BUBBLES_HOME` moves everything it keeps. `BUBBLES_HOSTS` names extra addresses the browser version may be opened at, such as `my-mac.tail1234.ts.net` through Tailscale Serve. Anyone who can open that address can use your accounts and your computer, so keep it to a network that is only yours.

### Building the downloads

GitHub does it. Every push is checked on Mac, Windows and Linux machines, packed for each system, opened, updated and installed there. A push to main whose version has no release yet is released, and every installed app offers it. To release:

```
npm run release -- patch     0.4.0 becomes 0.4.1, everywhere it's written
```

Then say what's new under that version in `CHANGELOG.md`, commit, and push to main. The app shows those words when it offers the update.

`npm run dist` packs the downloads by hand: the Mac ones on a Mac, the Windows ones on Windows, the Linux ones on Linux.

Signing is what removes the warning on a file downloaded by hand. It needs things only you can get, added as secrets on the repository:

- **Mac:** an Apple Developer membership. `CSC_LINK` and `CSC_KEY_PASSWORD` (a Developer ID Application certificate), and `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD` and `APPLE_TEAM_ID` so Apple notarizes it. A signed Mac app also keeps its screen permissions through a fresh install.
- **Windows:** a code-signing certificate. `WIN_CSC_LINK` and `WIN_CSC_KEY_PASSWORD`.

Without them everything is still built, unsigned.

The Mac and Windows apps can also be packed on Linux: `ELECTRON_ZIPS` names a folder of Electron's own downloads, and `RCODESIGN` the path of `rcodesign`, which gives the Mac app the plain signature Apple chips need to start it. A `.dmg` can only be made on a Mac. The Windows installer needs Wine on that computer, with its 32-bit part (`wine32` on Ubuntu), because the packer runs the new installer once to have it write its uninstaller.
