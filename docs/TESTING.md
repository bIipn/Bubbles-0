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
