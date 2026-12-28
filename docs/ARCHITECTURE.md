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
    hands["Screen helper (helpers/computer)"]
    app --> server
    server --> tools
    server --> hands
  end

  release -- "install line, once" --> app
  release -- "update, about 13 MB" --> app
  phone["A phone, or another computer of yours"] -- "paired, over your own network" --> server
```

## Two halves

**The server** is everything a person sees and uses: the screen, the chats, memory, the four models, the shared browser, the hub of tools. It is a Next.js app in `src/`, built by `npm run bundle` into `.next/standalone`. That folder is plain JavaScript plus the few native files that move a mouse, and it is the same for every system. `scripts/bundle.mjs` refuses a build that baked one system in.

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

## What GitHub does with a push

`.github/workflows/build.yml`. Every job leaves a note that says what it found, and a failing step leaves the end of what it printed. They show on the commit's list of checks.

| Job | Where | What it proves |
| --- | --- | --- |
| Check | Linux and Linux ARM, Mac Apple and Intel, Windows and Windows ARM | The types, the tests and a full build pass there. The check-up runs there, and its report is kept as a note. On Linux, the screen helper works a real browser window on a desktop of its own |
| Working the screen | Mac Apple and Intel, Windows | On the machine's own screen, a real browser window is seen, clicked, typed in, scrolled and dragged, and a program is opened by name. A window with this app's name refuses a model's clicks and keys, and takes the person's |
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

- **Real accounts.** No machine at GitHub is signed in to Claude, ChatGPT, Grok or Google. `npm run test:models` runs the real tools against stand-ins for the companies' servers, on a computer that has the tools.
- **A real person at a Mac.** GitHub's Macs have already allowed their own programs to see and work the screen. Yours asks you. The first press of "This Mac" in the Screen panel is yours to try.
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
```

## Rules that hold everywhere

- Models run on the person's own subscriptions, through each company's own tool. Nothing bills an API key unless the person pressed the button that says so.
- Accounts are switched by the person, by hand. Nothing switches to another account by itself when a limit is reached.
- In anything under `src/`, ask which system it is with `src/server/system.ts`, never with `process.platform`. The same build runs everywhere.
- Tests use made-up keys only, such as "test". Never a real one.
