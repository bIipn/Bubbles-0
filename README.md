# Bubbles

One chat, four models: Claude, ChatGPT, Grok and Gemini. Use one at a time and switch whenever you like, turn several on and have them answer together, or say "swarm it" and they make it together until they all agree it's done. They share one memory, one browser, one Google sign-in and one set of connections.

It runs on your computer, on the plans you already have, and you can use it from your phone.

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

In the desktop app, Accounts has an Install and a Sign in button for each. They open a terminal window and run that company's own command, which is shown next to the button. Run from Node, the same commands are there to copy.

**More than one account.** In Accounts, press "Add another account", give it a name such as Work, and sign in. It doesn't matter how each account was made: Google, X, Apple or email, you pick that on the company's own page. Every account keeps its own sign-in, so switching never signs you out. Pick the one to use there, or type `/account work`. A chat carries on after a switch: the other account is given what was said so far.

Switching is always your own pick. Nothing here moves on to another account by itself when a limit is reached, because the companies don't allow accounts to be used to get round their limits. Use only accounts that are yours.

**No surprise bills.** If a key that bills for every message is on your computer, it is kept away from the tools, so they use your plan. A tool that is itself signed in with such a key isn't used until you press "Use the key, and pay for every message" in Accounts.

## Using it

**One, At once, In turns, Swarm.** These sit to the right of the model names.

- **One:** one model answers. Click another to switch, or press Option (Alt on Windows and Linux) and 1 to 4. The next model reads what it missed.
- **At once:** every model that is on answers the same message, side by side. They can look but not change anything, so four of them can't edit the same file or send the same email four times.
- **In turns:** every model that is on answers one after another, and each reads the answers before its own. The numbers show the order. Here they can do things, within what you allow below.

- **Swarm:** the super chat, described next.

In the last three, clicking a name turns that model on or off.

**When a plan runs out,** the chat says so and offers the question to the others.

**Projects.** Each one has its own chats, files and memory. To work in a folder you already have, open Files and choose "Use another folder".

### Swarm, the super chat

Press Swarm and write what you want, or end any message with "swarm it". Then:

1. **Plan.** One model writes down what has to be true before it's done, and whether the job is better split up.
2. **Make.** Every model that's on makes its own version, or its own part, in a copy of the project. They can't see each other's work yet.
3. **Compare.** Everyone scores all the versions. Names are taken off, the order is different for each judge, and a score a model gives its own work doesn't count.
4. **Combine.** The one that made the best version puts the best of all of them into one result, in your project.
5. **Check.** The others go through the list from step 1. If any of them wants a change, another model makes it, and they check again.

It goes round until everyone agrees it's done. You can watch each of them at work, open what anyone wrote, and stop one or all. After five rounds without agreement it waits for you, and "Keep going" gives it more.

With four models on, a swarm takes at least 13 answers from your plans, and about four more for every extra round. The message box says so before you send. With one model on, it makes a few versions by itself and compares those.

Taking the names off and dropping their own votes keeps the comparison as fair as it can be made. It doesn't make it perfectly neutral: a model may still know its own style when it sees it.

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

A saying works at the start or the end of a message, never in a question, and the box shows what it will do before you send it.

**Your own commands** are Markdown files in `~/Bubbles/commands`. The file's name is the command, and `$ARGUMENTS` in it is what you write after it. Commands and skills you made for Claude Code, in `~/.claude` or in a project's `.claude` folder, are in the list too, and work with all four models.

### What a model may do

This is set under the message box:

| | Files and commands | Browser and connections |
| --- | --- | --- |
| Read only | Looks, changes nothing | Opens and reads |
| Ask first | Asks before each change | Asks before clicking, typing or sending |
| Hands-free | Works in the project's folder. Asks about anything it isn't sure of | Doesn't ask, except for anything a service marks as destructive |

## Memory

All four models read and write the same memory. It is plain Markdown, one fact per line, in a folder you can open. Edit it in the Memory panel or in any editor.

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

One browser for all four, along with the sites it is signed in to. It uses Google Chrome, or Microsoft Edge if Chrome isn't there. When several models want it at once, they take turns. Choose where it runs in Connections:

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

## Where everything is kept

```
~/Bubbles/
  memory/                 what every model knows, in every project
  projects/<project>/
    memory/               what they know in this project only
    chats/                a readable copy of each chat
    files/                where they work, unless you chose another folder
  commands/               your own / commands
  .accounts/              the sign-ins of any extra accounts
  .app/                   settings, sign-ins and the chats themselves
```

Removing the app leaves this folder alone. To start over, close the app and move the folder away.

## Good to know

- **Your sign-ins.** Every model's file tools and commands are blocked from the places where sign-ins and keys are kept. In Hands-free, a script that Claude or Grok writes and runs could still get around that, so keep Hands-free for work you trust.
- **Only the app's own window can use it.** The desktop app makes a new key each time it opens and gives it to its window alone, so no other program or web page on the computer can reach your chats or act as you. The one other way in is a phone or computer you paired yourself.
- **Passwords on pages.** Password, code and card number boxes are blanked out of the page text a model reads. A screenshot shows whatever is on the screen, so don't leave a password on show.
- **Pages can lie.** A web page or file can contain text written to trick a model into doing something you didn't ask for. In Ask first, you see each change before it happens.
- **Folders can too.** Claude Code, Codex and Grok follow settings kept inside a project's folder. Only pick folders you trust.
- **Gemini's free key.** Google may use what you send on it to improve its products. Keep private work off it.
- **What it talks to.** The companies whose models you use, the services you connect, the pages the shared browser opens, and GitHub, where the desktop app looks for a newer version of itself. That look sends nothing about you, and Check-up has the switch for it. The app has no server of its own and sends nothing anywhere else.

## Giving it to other people

Anyone can install it and use it with their own accounts. Nothing of yours goes with it: each person signs in to Claude Code, Codex and Grok Build themselves, and makes their own Google key.

This is the arrangement Anthropic's rules allow for Claude: a person signing in to the real, unmodified Claude Code with their own plan, including when another app runs it. The same page says what an app may not do, and Bubbles is built to stay inside it. It doesn't offer a Claude sign-in of its own, doesn't see or keep anyone's Claude sign-in, doesn't change Claude Code, and leaves every way of signing in that Claude Code has, pay-per-message keys included. Read it before you publish, because whoever publishes an app that runs Claude Code has to accept Anthropic's Commercial Terms, and may not use the Claude or Anthropic names or logos in the product's name or logo: https://code.claude.com/docs/en/legal-and-compliance

OpenAI, xAI and Google have their own terms for Codex, Grok Build and the Gemini API. This file isn't legal advice.

Before telling other people about it, put a real contact address in `desktop/package.json` and `electron-builder.config.cjs`. The one there ends in `.invalid`, which is no address at all. The code has no license yet either, so the Linux packages say `UNLICENSED`, and nobody else is allowed to reuse the source. Pick one when you want that to change.

## If something isn't right

Open **Check-up**, at the bottom of the sidebar. It looks this device over and says what needs fixing. Its report names no person, no computer and no address, so it can be copied into a message, or sent with "Write up a problem", which opens a new issue on GitHub with the report filled in. From Terminal, `bubbles check` prints the same.

| What you see | What to do |
| --- | --- |
| "0.4.1 didn't work here" in the sidebar | The update was taken back and you're on the version before, with nothing lost. Check-up says why, and has "Try it again" |
| An update "needs a fresh install" | The app around the screen changed too. Paste the install line from Check-up. Your chats and sign-ins stay |
| After a fresh install, a model can't see or work your Mac's screen any more | macOS ties its permission to the app as it was installed. Open System Settings, Privacy & Security, and turn Bubbles on again under Screen & System Audio Recording and under Accessibility. Updates from inside the app don't do this |
| A model says "Set up" or "Sign in" | Press it. The app notices when you come back from the terminal window |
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
  hub.ts          memory, browser and connections, offered to all four as one MCP server
  connections.ts  sign-ins and live connections, the browser included
  google.ts       the one Google sign-in
  privacy.ts      blanks out private boxes before a model reads a page
  providers/      one file per model
  checkup.ts      looks a device over, and writes the report
helpers/computer/ a small program of its own that sees the screen and moves the mouse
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
| `npm run test:models` | Runs the built app with the real Claude Code, Codex and Grok Build you have installed, against stand-ins for the companies' servers and for Google. No accounts, no usage. `BUNDLE=1` tests the server the desktop app carries |
| `npm run test:computer` | Tries the part that works the screen, on a separate desktop. For Linux, with Xvfb, a window manager, xterm and Chrome |
| `npm run test:hands` | The same on a Mac or a Windows computer's real screen. It moves the mouse and types, so run it when you aren't using the computer |
| `npm run bundle` | Builds that server into `.next/standalone` |
| `npm run dist` | Packs the desktop app for the system you run it on, into `dist/` |
| `npm run pack:npm` | Makes the `.tgz` that installs the `bubbles` command |
| `npm run pack:server` | Makes `bubbles-server.pack`, the file an installed app fetches as an update |
| `npm run smoke` | Opens the packed app as a person would and checks it comes up. `-- --update --bad` also has it update itself, and take back two updates that don't work |
| `npm run release -- patch` | Writes the next version number everywhere. Pushed to main, GitHub builds and releases it |

To add a model, write a file in `providers/` that takes a `Job` and writes to its `Answer`, then list it in `runs.ts`, `status.ts` and `types.ts`.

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
