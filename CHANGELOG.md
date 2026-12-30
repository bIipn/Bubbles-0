# What changed

What's written under a version's heading is what the app shows when it offers
that version, and what its page on GitHub says. Plain sentences, newest first.

## 0.10.0

The Hub: ready-made prompts, fill-in templates, plays and payloads, for whatever you are doing. It is the first tab at the top of a chat. Pick a theme, from Coding, Design and Robots to Trading, Science, Cooking and Career, and all four parts show what there is for it. The search box sifts it as you type.

A prompt goes to the message box with one press, where you can still change it. A template has blanks to fill in first, and you watch the prompt take shape underneath.

A play sets up a whole run in one tap: who has which role, how they work (at once, in turns or swarm), how many rounds, whether they all have to agree, and whether your project's tests are run. You see all of it, with the models you have and the least number of answers it takes from your plans, before you send. There are 17 to start from, such as "Ship a change", "Bug hunt" and "Three ways to see it". Your own are small files in the plays folder of your Bubbles folder, and "Copy as a file" gives you one to change.

A play is words and settings. Nothing in it is run, and it can't change what the models may do. When a play asks for tests, the models run the ones your project already has, in a copy of it. In Ask first you are asked before anything is run, and in Read only nothing is.

Payloads are public GitHub repositories, the most-starred first, for each theme's topics or for what you search. Load copies one into the project for the models to read, and they are told it is there. GitHub is asked without any account, nothing in a payload is run, and each one keeps its own licence.

`/prompts`, `/templates`, `/plays` and `/payloads` open the Hub from the message box, and look for what you write after them.

The Bridge panel gives the steps for ChatGPT, Claude and Le Chat as those apps have them today. ChatGPT adds a connector of your own under Plugins now, and not on every plan.

Fixed: the program that gives the bridge its web address could stay behind when the app was told to stop while a model was in the middle of an answer. It always ends with the app now.

## 0.9.0

The bridge: other AI apps can ask the models in Bubbles. In ChatGPT, Claude, Gemini, Grok or any other app that takes connectors, say "ask Grok what it thinks", or "have ChatGPT make a picture of a red kite", and the answer comes back into that chat. Each model answers on the plan you already have with its company. The bridge isn't made for one app: open Bridge at the top and pick yours.

On this computer, every app has its own way in, ready to copy: a file for Claude's desktop app, a line for Claude Code, ChatGPT's Codex, Gemini CLI, Grok Build and Copilot CLI, and a few lines for VS Code, Cursor and other editors.

On the web and on your phone, ChatGPT, Claude, Gemini and Grok reach a connector at a web address. The bridge can be given one, through a small free program you run yourself (Tailscale, ngrok or Cloudflare). Nothing is hosted by anyone else. The address leads to the bridge and to nothing else on your computer, and an app gets in only after you press Allow in Bubbles, next to a code you can compare. An app you allowed can be taken off the list again.

A question through the bridge gets an answer and nothing else. The model can't change files, use the browser, use this computer or use your connections, and nothing is saved to memory. It reads your memory only if you tick that.

When a model is at its limit, the question is passed on to the next one in your list, and the answer says who stepped in. You set the order in the Bridge panel. It only ever moves to another model, never to a second account with the same company. The app that asks is never asked itself.

Every question that came through the bridge is also a chat in Bubbles, in the project called Bridge, marked with the app that asked.

Pictures a model makes now show in the chat, and are kept in the project's pictures folder. Through the bridge they go back to the app that asked.

A very long answer comes back in parts, so the app that asked gets all of it and nothing is cut off.

On a phone, the page could slide a little to the side, past the edge of the screen. It stays put now.

Bubbles has to be open for an app to get an answer.

Also in this version, from the work on keyboards and screen readers since 0.8.0:

The whole app can be used with the keyboard alone, and says what it is to a screen reader. Tab reaches everything. Escape closes a panel, the chats list on a phone, the list of commands, and the question before a chat is deleted or a model gets the computer. Opening a panel moves the keyboard into it, and closing it puts the keyboard back where it was. The arrow keys move through a row where one choice is on, such as who answers. A chat's name is the page's heading, and "Skip to the message" at the top of the page goes straight to the message box.

When something asks before a step that can't be taken back, the keyboard starts on the answer that changes nothing: "Keep it" before a chat is deleted, "Not now" before a model gets the computer. Pressing Enter twice does neither.

Lines and the edges of boxes and buttons are darker, so they can be seen, and the message box has an edge all the time.

When something fails, the screen says so in a sentence. A lost connection is tried again by itself. What goes wrong inside the app is no longer shown as it is: the screen says "The app ran into a problem", and Check-up says what it was. The end of its report lists what went wrong since the app started, where and when, with nothing private in it.

A link a model wrote opens only when it is a web or mail address. Any other is shown as plain words.

Fixed, on Linux: a program opened on the separate desktop in the first moment after that desktop started could be left without the keyboard, so what a model typed went nowhere until it clicked. The desktop is ready before anything is opened on it now.

## 0.8.0

A swarm now picks who makes which part. When a job is split up, the planner is told who is in the swarm and what each tends to be good at, and gives every part to the one that suits it. The swarm shows who got what under Parts, with a few words on why.

Say it yourself and that settles it: "Grok looks up the prices, Claude writes the page."

If the one a part was meant for can't make it, another takes it over, and the swarm says so. A small model on your own computer gets a part only when the plan picks it for one, and no longer plans a swarm or puts the result together while anyone else can.

Fixed: when Copilot signed its version in a swarm, the others could read its name while comparing. It is taken off now, as it is for every other model.

## 0.7.0

Copilot: a sixth line. It runs through GitHub's own Copilot CLI, on your GitHub Copilot plan, the free one included. There is no key to paste: open Accounts, press Install Copilot CLI, then Sign in.

It answers in a chat like the others. It reads and writes the project's files, and uses the shared memory, your connections and the browser. It asks before every command, in Hands-free too, apart from a plain look inside the project such as ls or git status. It only joins At once, In turns and a swarm when you turn it on yourself. Option or Alt and 6 switches to it.

Answers count against your Copilot plan's monthly allowance. If you turned on additional usage in your GitHub settings, GitHub charges for what goes over it. Bubbles can't see that setting, so Accounts says so and links to it. GitHub calls this way of running Copilot a preview, so it may change.

Safer, for every model: a command that gets to the place where your sign-ins and keys are kept by a roundabout path is now refused before you are asked. That covers a link in the project that leads there, a pattern such as .a*, and going to another folder first. Testing found the gap. Through a link put in a project on purpose, Claude could read Bubbles' saved keys without asking. And Claude and Grok ran a command that reaches them by a pattern, or from another folder, after a yes to the question.

"Yes, always" for edits no longer covers a file in the project that is a link to somewhere outside it.

## 0.6.0

Two new tabs at the top of every chat: Activity and Usage.

Activity shows every model that is writing an answer right now, in any chat: what it is doing at this moment, for how long, and its job when it's part of a swarm. Stop any of them from there, or all of them, or go to its chat. One that is waiting for your yes says so. The number on the tab is how many are at work. Below is what finished lately.

Usage shows what each model has done from this app: answers, time at work, tools used, and tokens where the model says how many, for today, the last 7 days and the last 30. The bars a company reports for your plan are above the numbers. With more than one version or account, it splits the numbers by each. Counting starts with this version, and only what goes through Bubbles is counted.

On a phone, all six tabs now fit side by side.

## 0.5.0

Local: a fifth line, for AI models that run on your own computer. No account, no key and no bill, nothing you write leaves the computer, and they work without the internet.

Open Accounts and look under Local. One press installs Ollama, the free program that runs them. Then pick a model from the list and press Download: the list shows the ones that fit this computer's memory, with the one to start with first. Any other model can be had by its name. Remove one again there too.

A local model answers in a chat like the others. It reads and writes the project's files, asks before it runs a command, and uses the shared memory. It gets the browser when you turn Browser on. They are much smaller than Claude, ChatGPT, Grok and Gemini, so expect simpler answers, and in a long chat they only read the newest part.

Local only joins At once, In turns and a swarm when you turn it on yourself. Models on Ollama's own servers bill for what they use, so they are never listed, downloaded or asked.

On a phone, where the row of sockets has no room for five, the ones that don't fit are behind More at its end. Option or Alt and 5 switches to Local.

## 0.4.1

On Windows, a letter typed twice in a row now arrives twice. A model typing "Hello" into a program used to leave "Helo" behind. A real PC caught it.

## 0.4.0

Bubbles now keeps itself up to date. When there's a newer version it says so in the sidebar, and one press switches to it in the open window. An update that doesn't work on your computer is taken back by itself.

Check-up, at the bottom of the sidebar, looks this device over: your folder, each model, the browser, the screen and your other devices. It writes a report with nothing private in it, to pass on when something doesn't work.

One line installs it on a Mac, a PC or a Linux computer.

Found by trying it on real Mac and Windows machines, and fixed: on a Mac, a model could click in Bubbles' own window, because the Dock's see-through window was taken for the one under the click. A sign-in file is now recognised as private by every path that leads to it, also behind a link or under a short Windows name. Typing on a Mac waits for a busy program to take the keys in.

## 0.3.0

Several accounts for each AI. Super chat and swarms. Sayings and slash commands. Browser and computer control, on this computer or another of yours. Use from a phone. The Bubbles name and the eyes.
