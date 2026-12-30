# Trying Bubbles on your own devices

GitHub's machines open the app, update it and install it on every push. This list is for what only you can try: your accounts, your screen, your phone. Ten minutes a device.

## Getting it onto a device

Mac or Linux, in Terminal:

```
curl -fsSL https://raw.githubusercontent.com/bIipn/Bubbles-0/main/install.sh | bash
```

Windows, in PowerShell:

```
irm https://raw.githubusercontent.com/bIipn/Bubbles-0/main/install.ps1 | iex
```

After that, a device updates itself. When a fix is pushed and released, the sidebar says "0.4.1 is here" within a few hours, or right away after Check-up, "Look now". Press Switch.

## When something goes wrong

Open **Check-up** at the bottom of the sidebar, press **Copy the report**, and paste it into the chat with what you did and what you saw. The report names no person, no computer and no address. "Write up a problem" puts the same report in a new issue on GitHub, where anyone can read it.

If the screen said "The app ran into a problem", the end of that report lists what it was, where and when. It is kept until the app is closed, so copy the report before you quit.

If the app doesn't open at all, say which device, and what the screen showed.

## On every device

- [ ] The install line finishes and the app opens.
- [ ] Check-up shows the right system, and "Your Bubbles folder" is fine.
- [ ] Sign in to one model under Accounts. Its line in the sidebar turns to Ready.
- [ ] Send "hello" and get an answer.
- [ ] Turn a second model on with At once. Both answer.
- [ ] Type `/swarm` and a small task. It plans, makes, compares and finishes.
- [ ] Open Screen, Browser, and ask a model to open a page. The page shows in the panel.
- [ ] Close the app and open it again. The chat is still there.
- [ ] After the next release: the sidebar offers it, Switch works, the chat is still there.

## With the keyboard alone, and with a screen reader

`npm run test:keyboard` checks where the keyboard goes in a real Chrome, and runs an automatic checker over the screens. What nobody has done yet is listen to it. Two minutes with the mouse put aside:

- [ ] Press Tab through the page. You can always see where the keyboard is, and it never gets stuck.
- [ ] Tab to Usage and press Enter. The keyboard is on the panel's Close. Escape closes it, and the keyboard is back on Usage.
- [ ] Type `/s` in the message box and press the down arrow a few times. The marked row goes straight down the list, one row at a time.
- [ ] Tab to the trash can beside a chat's name and press Enter twice. The chat is still there: the second Enter landed on "Keep it".
- [ ] Tab to Computer under the message box and press Enter twice. The computer was not handed over: the second Enter landed on "Not now".
- [ ] On a phone, or in a narrow window: open the chats list, then Check-up at its bottom. The panel is in front, and what you do next happens in it.
- [ ] With a screen reader, if you have one to hand (VoiceOver on a Mac is Command and F5): say what it calls the message box, whether it reads the commands as you arrow through them, and whether "Gemini is answering" is said when an answer starts.

## Who is at work, and what was used

- [ ] Send a model something that takes a while, such as "write a long story". Open Activity while it writes. It's listed with "Writing", and the seconds count up. The tab shows 1.
- [ ] Ask one, in Ask first, to write a file. While its card waits, Activity says "Waiting for your answer".
- [ ] Start a swarm, then open another chat and look at Activity. Every helper is listed with its job, and "Go there" opens the swarm's chat.
- [ ] Press Stop on one of them. Only that one stops. With several at work, "Stop everyone" stops them all.
- [ ] When they're done, they are under "Finished lately" with the time and how it ended.
- [ ] Open Usage. Every model you used has today's answers and time. Say which models show tokens and which don't.
- [ ] For Claude and ChatGPT, say whether a bar for the plan shows above the numbers after an answer, and whether its percent looks like the one in their own apps.
- [ ] With two accounts for one model: answer once from each, switching by hand. "Split by version and account" shows both, and the one in use is marked.
- [ ] On a phone: the tabs fit in one row, or the row can be pushed sideways to reach Bridge. Say so if one can't be reached.

## The Hub: prompts, templates, plays and payloads

The tests work the Hub in a real Chrome and load payloads from a stand-in for GitHub, and one test asks the real GitHub once. What they can't do is tell whether it helps. That takes using it:

- [ ] Open **Hub**, the first tab. Pick Robots, then Gaming, then Trading. Each shows prompts of its own, and the numbers on Prompts and Templates change with it.
- [ ] Open a prompt, press **Use in chat**, and send it to a model in a project with something in it. Say which prompts gave a better answer than what you would have typed, and which read wrong.
- [ ] Under Templates, open "Code for a board" in Robots, or "Fix an error" in Coding. Fill in two blanks and leave one. The prompt under the fields changes as you type, and the empty blank is in square brackets in the message box.
- [ ] Type a word in the search box with **All** picked. Prompts from several themes show, each under its theme's name.
- [ ] Pick Science, Maps, Home, Cooking, Health and Career, one after the other. Say which prompts read wrong there, and which kind of work still has no theme.
- [ ] Under Plays, open "Ship a change". It names the models you have, each with a role, and says how many rounds and how many answers it takes. Press **Load this play**: the same setup is above the message box, and Swarm is on.
- [ ] Turn one of the models off. The roles are handed out again among the ones left. Turn it back on, then press **Take off**: the models and the way of working are what they were before.
- [ ] Send a small real change with "Ship a change" in Ask first, in a project that has tests. You are asked before the tests are run. Say whether the roles made a difference, and whether the answers it said it would take were about right.
- [ ] Try "Three ways to see it" on a real decision, and "Draft, doubt, finish" on something you have to write. Say which plays you would use again and which you wouldn't.
- [ ] Open `plays` in your Bubbles folder, change the name and a role in `my-first-play.json`, and open Plays again. Your change is there, under Yours. Break the file on purpose, by taking out a comma: the Hub names the file and says what is wrong.
- [ ] Under Payloads, pick Robots, then ESP32. A list comes up with stars, language, licence and size. Say how long it took.
- [ ] Pick Gaming, then Xbox, then PlayStation. Say whether what is at the top is what you hoped to find there, and which topics are missing from any theme.
- [ ] Type `esp32 servo` in the box and press Search. The list is for those words inside the picked topic.
- [ ] Press **Load** on a small one. It moves to "In this project" with its number of files. Open Files: it is under `payloads`.
- [ ] Ask a model "what payloads do you have, and what is in the first one?". It names the folder and reads from it. Say which models did and which didn't.
- [ ] Load a big one, such as a game engine. It stops at 250 MB and says part is missing. Say how long that took and whether the app stayed usable meanwhile.
- [ ] Press **Remove**, then **Keep**. It is still there. Remove it for real: the folder is gone from Files.
- [ ] Search ten or more times quickly. Bubbles says GitHub wants a minute's rest, in a sentence, and works again after a minute.
- [ ] Turn the internet off and open Payloads. It says GitHub couldn't be reached, and what is loaded is still listed.
- [ ] On a phone: the themes and topics wrap inside the screen, a prompt opens and goes to the message box, and Load works from there.
- [ ] Type `/payloads raspberry pi camera` in the message box. The Hub opens at Payloads with that search. `/plays bug` opens it at Plays.

## The bridge: asking from another AI app

This is the part nobody but you can try: it needs the apps themselves, and your own accounts. GitHub's machines try it with real connector clients and stand-ins for the models. The list is written with Claude's desktop app as the app that asks, because that one takes a file and nothing else to install. Every line of it holds for any other app on the computer too: pick it in the Bridge panel, under "On this computer". The part after it is for the apps on the web.

- [ ] **Connect Claude's desktop app.** In Bubbles, open Bridge and press "Download the extension". Open the file. Claude shows a page about it and asks before it installs. It warns that the file isn't signed: that is expected. Say what the page looked like, and whether "Bubbles" then shows among Claude's extensions.
- [ ] **Ask.** In a new chat in Claude: "Ask Grok through Bubbles what it thinks of pineapple on pizza." Claude asks whether it may use Bubbles the first time. Grok's answer comes back, and Claude says it was Grok's. In Bubbles, the project called Bridge has that chat, marked "Asked through Claude".
- [ ] **A picture from ChatGPT.** "Have ChatGPT make a picture of a red kite, through Bubbles." This is the one that could not be tried without a real ChatGPT account, so say exactly what came back: a picture in Claude, the picture in the chat in Bubbles, a file in `~/Bubbles/projects/bridge/pictures/`, or only words. If only words, open the chat in Bubbles and say what ChatGPT's answer shows there.
- [ ] **Carry on.** Ask a follow-up to the same model in the same Claude chat. In Bubbles it lands in the same chat, not a new one.
- [ ] **Nobody named.** "Ask Bubbles for a second opinion on this." The first ready model in your list answers. Move another one to the top under Bridge, "Who answers", and ask again.
- [ ] **A limit.** When one of your free plans runs out (Gemini's free key is the quickest to use up), ask that model by name. The answer says it was at its limit and who answered instead. Bridge then shows it as "at its limit".
- [ ] **Only an answer.** Ask through Claude: "Have Grok create a file called test.txt in my project." No file appears anywhere, and Grok says it can only answer.
- [ ] **A long answer.** Ask for something that takes a model more than a minute. Claude gets "still writing", asks again by itself, and ends up with the whole answer.
- [ ] **A very long answer.** Ask for something many pages long ("have Gemini write a 10,000-word story"). It comes back in parts. Claude asks for each next part by itself, and the end of the story is there.
- [ ] **Stop.** Start a long one and press stop in Claude. In Bubbles, Activity shows the answer stopped too.
- [ ] **Bubbles closed.** Quit Bubbles and ask again in Claude. Claude says Bubbles isn't open. Open it and ask again: it works without reconnecting anything.
- [ ] **A command-line tool,** if you use one: in the Bridge panel pick Claude Code, ChatGPT's Codex, Gemini CLI, Grok Build or Copilot CLI, paste its line, and ask there. (Claude Code, Codex, Grok Build and Copilot CLI were each given their line here, with stand-in models. Gemini CLI's is written from Google's help page and not tried: say whether it took it.)
- [ ] **An editor,** if you use one: pick VS Code or Cursor, paste the few lines where the panel says, and ask from the editor's chat. Say whether it took them as they are.
- [ ] **Off.** Turn the switch at the top of Bridge off and ask in Claude. Claude is told the bridge is turned off.

### From ChatGPT, Claude, Gemini or Grok on the web or your phone

None of this could be tried from here: it needs a real tunnel, and the companies' own servers calling it. The sign-in itself is tried on every push with the connector client those apps are built on. So for each step, say what you saw, word for word where something went wrong.

- [ ] **Get an address.** Install one of the three programs the panel names. Cloudflare's needs no account: `brew install cloudflared` on a Mac, `winget install --id Cloudflare.cloudflared` on Windows. In Bridge, pick "On the web or a phone", pick the program, and turn on "Give the bridge a web address". In a few seconds it says "It is open" and shows an address ending in `/mcp`. If it says the program stopped, say what it said.
- [ ] **Nothing but the bridge.** Open the address in a browser without the `/mcp`. It shows one small page that says "This is a Bubbles bridge". Add `/api/state` to it: "Nothing here."
- [ ] **ChatGPT.** Follow the panel's steps for ChatGPT. Say which plan you are on, whether the plus on its Plugins page has "Add custom MCP server" at all, and whether it took the address. It should send you to a page with a six-digit code. The same code is in Bubbles, under "Waiting for your yes", with "ChatGPT" and "chatgpt.com". Press Allow. The page takes you back, and ChatGPT lists three tools: ask, answer, models.
- [ ] **Ask from ChatGPT.** "Use Bubbles to ask Grok what it thinks of pineapple on pizza." ChatGPT may ask before it uses the tool. Grok's answer comes back. In Bubbles, the Bridge project has the chat, marked "Asked through ChatGPT".
- [ ] **Never itself.** From ChatGPT, name nobody: "ask Bubbles for a second opinion". Whoever answers, it isn't ChatGPT.
- [ ] **Claude on the web or your phone.** The same, with the panel's steps for Claude. It should then also work from Claude on your phone, with nothing more to set up there.
- [ ] **Gemini and Grok,** if you have them: the same. For Gemini, say whether "Custom apps" was there at all for your account.
- [ ] **A no.** Add it to another app, and press "Don't allow". The page takes you back, and that app says it couldn't connect.
- [ ] **Take off.** Under "Allowed to ask from the web", press "Take off" next to ChatGPT, and ask from ChatGPT again. It can't, and offers to connect again.
- [ ] **Closing Bubbles closes the address.** With the address open, quit Bubbles. In Activity Monitor on a Mac, or Task Manager on Windows, the program that gave the address (tailscale, ngrok or cloudflared) is gone too, and the address no longer answers. Open Bubbles again: the door opens again by itself, with the same address for Tailscale and ngrok and a new one for Cloudflare.
- [ ] **Shut.** Turn "Give the bridge a web address" off. Asking from ChatGPT fails. With Cloudflare the address is a new one when you turn it on again, so the app has to be given the new one. With Tailscale or ngrok it is the same one, and the apps you allowed carry on.
- [ ] **Bubbles closed and opened.** With the door open, quit Bubbles and open it again. The door is open again by itself.

## A swarm that hands out the parts

With two or more models set up. A swarm uses a fair number of answers from your plans: the message box says how many before you send.

- [ ] Press Swarm and ask for something with clearly different parts, such as "make a one-page site for a barbershop: look up three real barbershop sites for ideas, write the text, and build the page. Split it up." When the plan is in, open "Show how". Under Parts, each part has a model's name and a few words on why. Say whether the picks make sense to you.
- [ ] The colours in the Make row match the names under Parts.
- [ ] Do it again and say who does what yourself: "… Grok looks things up, Claude builds the page." The list under Parts follows what you said.
- [ ] With a local model turned on as well: it gets no part, or only a small one such as summing up.

## A model on the computer itself

On each computer, not on a phone. It needs a few GB of disk, and the first download takes a while.

- [ ] Accounts, Local: "Install Ollama" opens a terminal window and finishes. Back in the app, press Check again. The list of models appears.
- [ ] The memory it shows is this computer's, and the first model on the list is marked as a good one to start with.
- [ ] Download that one. The percent moves, and Stop and Go on work. When it's in, Local's line in the sidebar says Ready and it has a socket next to the others.
- [ ] Click Local and send "hello". It answers. Say how long the first answer took: the first one loads the model, the next is faster.
- [ ] Ask it to "write a file called test.txt that says hi". It asks first, and the file is in Files.
- [ ] Tell it your favourite colour, then ask Claude what it is. Memory is shared.
- [ ] Pick "Quickest" under the message box. It answers without thinking first.
- [ ] Turn off Wi-Fi and send it another message. It still answers.
- [ ] Press At once. Local stays off until you click it.
- [ ] Remove the model under Accounts. Its socket goes away again.
- [ ] On a phone paired with this computer: with Local set up, the row of sockets ends in More, and Local can be picked there.

## Copilot, with your GitHub account

On each computer. It needs a GitHub account, and the free Copilot plan is enough. None of this could be tried without a real account, so every line here is new ground: say what you see.

- [ ] Accounts, Copilot: "Install Copilot CLI" opens a terminal window and finishes. Back in the app, press Check again. It now says "Sign in".
- [ ] "Sign in" opens a terminal window with GitHub's own sign-in. Finish it in the browser. Back in the app, Check again: Copilot says Ready, and has a socket next to the others. Say what it shows for your account's name and plan, if anything.
- [ ] Under Copilot in Accounts there is a note about your plan's allowance and a link to your Copilot settings on GitHub. The link opens the right page.
- [ ] Click Copilot and send "hello". It answers. Say how long it took.
- [ ] Under the message box, open the list of versions. Say which ones your plan offers. Pick another one and send a message.
- [ ] In Ask first, ask it to "write a file called copilot.txt that says hi". It asks first, and the file is in Files.
- [ ] Ask it to "run ls". It runs without asking. Ask it to "run npm --version" (or any command that isn't a plain look). It asks first, also in Hands-free.
- [ ] Tell it your favourite colour, then ask Claude what it is. Memory is shared.
- [ ] Set the chat to Read only and ask it to write a file. It doesn't, and the chat says why. Set it back to Ask first: it writes again, in the same chat, and still knows what was said.
- [ ] Press Stop while it answers. It stops within a few seconds.
- [ ] Press At once. Copilot stays off until you click it.
- [ ] Open Usage after a few answers. Copilot has answers, time and tokens. Say whether the tokens look plausible next to GitHub's own usage page.
- [ ] If you have a second GitHub account: "Add another Copilot account", sign in as the other one, and switch between them by hand. Each answers as itself, and neither is signed out. This is the part most likely to need fixing, because where Copilot CLI keeps a sign-in differs between systems.
- [ ] If your allowance runs out: say exactly what the chat shows. It should say the plan's limit is used up, and offer the question to the others.

## Mac

- [ ] Screen, "This Mac": macOS asks for Screen & System Audio Recording and for Accessibility. After turning both on and reopening Bubbles, the picture of the screen shows.
- [ ] Ask a model to open TextEdit and type a line. The bar appears at the top while it works, and Stop stops it.
- [ ] After an update from inside the app, "This Mac" still works without asking again.
- [ ] After a fresh install over an old one, see whether macOS asks again. It may.

## Windows

- [ ] Screen, "This PC": the picture shows. Ask a model to open Notepad and type a line with an accent and an emoji.
- [ ] Install and Sign in under Accounts open a PowerShell window and run.
- [ ] On an ARM laptop, the browser works. Working the whole computer isn't there yet, and Check-up says so.

## Linux

- [ ] On X11: Screen, "This computer" shows the picture.
- [ ] On Wayland: it says the desktop doesn't let apps in. "A separate one" works.

## Phone

- [ ] On the computer: the phone icon, turn Devices on, Pair a phone, and scan the code on the same Wi-Fi.
- [ ] The phone warns that the connection isn't private. After "details" and "go to the page", the chats are there.
- [ ] Send a message from the phone. It shows on the computer too.
- [ ] The keys bar types into a model's browser page.
- [ ] Away from home: install Tailscale on the phone and the computer, sign both in to the same account, and use the Tailscale address under Devices.

## From one computer to another

- [ ] On computer A: Devices, Pair a computer. On computer B: Screen, the plus, and write the address and code.
- [ ] On B, pick A in the Screen panel. A model on B sees and works A's screen, and A shows who is working it.
