// Bubbles as an app with its own window. It starts the same server that
// "npm start" does, on this computer only, and shows it. Nothing else changes.
const { app, BrowserWindow, Menu, desktopCapturer, dialog, globalShortcut, ipcMain, nativeTheme, screen, session, shell, systemPreferences, utilityProcess } = require("electron");
const { execFile, spawn } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");

const MAC = process.platform === "darwin";
const WINDOWS = process.platform === "win32";

/** The server, built by "npm run bundle". Packed, it sits beside the app. */
const SERVER = app.isPackaged ? path.join(process.resourcesPath, "server") : path.join(__dirname, "..", ".next", "standalone");

/** Made new each time the app opens. Only this app's window is given it. */
const KEY = crypto.randomBytes(32).toString("hex");

let win;
let server;
let origin = "";
let quitting = false;

// Opening the app a second time brings the first window forward.
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => show());
  app.whenReady().then(start).catch(fail);
}

function fail(e) {
  dialog.showErrorBox("Bubbles couldn't start", String(e?.message ?? e));
  app.exit(1);
}

// ── Starting the server ─────────────────────────────────────────────────────

/** 4141 if it's free, so sign-ins set up earlier keep working. If not, the next free one. */
async function freePort(first = 4141) {
  const free = (port) =>
    new Promise((resolve) => {
      const probe = net.createServer();
      probe.once("error", () => resolve(false));
      probe.listen(port, "127.0.0.1", () => probe.close(() => resolve(true)));
    });
  for (let port = first; port < first + 20; port++) if (await free(port)) return port;
  throw new Error("Ports 4141 to 4160 are all in use. Close the other program that's using them.");
}

/**
 * An app opened from the Dock or a launcher doesn't get the PATH a terminal
 * has, so it wouldn't find tools like claude or node. Ask the person's shell.
 */
function terminalPath() {
  if (WINDOWS) return Promise.resolve(process.env.PATH ?? "");
  return new Promise((resolve) => {
    const shellPath = process.env.SHELL || (MAC ? "/bin/zsh" : "/bin/bash");
    const mark = "__bubbles_path__";
    execFile(shellPath, ["-ilc", `printf '%s' "${mark}$PATH${mark}"`], { timeout: 6000, env: { ...process.env, TERM: "dumb" } }, (_error, stdout) => {
      const found = String(stdout ?? "").split(mark)[1];
      const all = [...(found ? found.split(":") : []), ...(process.env.PATH ?? "").split(":")].filter(Boolean);
      resolve([...new Set(all)].join(":"));
    });
  });
}

async function start() {
  if (!fs.existsSync(path.join(SERVER, "server.js"))) throw new Error('The app hasn\'t been built yet. Run "npm run bundle" first.');
  // Off a Mac, checking spelling would mean fetching a dictionary from Google. This app fetches nothing of its own.
  if (!MAC) {
    session.defaultSession.setSpellCheckerEnabled(false);
    session.defaultSession.setSpellCheckerLanguages([]);
  }
  const [port, PATH] = await Promise.all([freePort(), terminalPath()]);
  origin = `http://127.0.0.1:${port}`;

  let lastWords = "";
  server = utilityProcess.fork(path.join(SERVER, "server.js"), [], {
    cwd: SERVER,
    serviceName: "Bubbles",
    stdio: "pipe",
    env: {
      ...process.env,
      PATH,
      NODE_ENV: "production",
      PORT: String(port),
      HOSTNAME: "127.0.0.1",
      BUBBLES_KEY: KEY,
      // The helpers for the browser and the screen are Node scripts. This app can stand in for Node.
      // On a Mac its inner helper does, as with Electron's own child processes, so no second icon shows up in the Dock.
      BUBBLES_NODE: (MAC && process.helperExecPath) || process.execPath,
    },
  });
  const keep = (d) => (lastWords = (lastWords + d).slice(-2000));
  server.stdout?.on("data", keep);
  server.stderr?.on("data", keep);
  // It says so when a model starts to work this computer's own screen, and when it's done.
  server.on("message", (m) => {
    if (m?.type === "computer") atTheMouse(m);
    if (m?.type === "permission") askMac(m.what);
  });
  server.once("exit", (code) => {
    server = undefined;
    if (quitting) return;
    dialog.showErrorBox("Bubbles stopped", lastWords.trim().split("\n").slice(-6).join("\n") || `It ended with code ${code}.`);
    app.exit(1);
  });

  await answering(60_000);
  await session.defaultSession.cookies.set({ url: origin, name: "bubbles_key", value: KEY, httpOnly: true, sameSite: "strict" });
  // A web page gets none of this: no camera, no location, no notifications.
  session.defaultSession.setPermissionRequestHandler((_contents, permission, allow) => allow(permission === "clipboard-sanitized-write"));
  Menu.setApplicationMenu(menu());
  show();
  app.on("activate", () => show());
}

async function answering(ms) {
  for (const until = Date.now() + ms; Date.now() < until; await new Promise((r) => setTimeout(r, 120))) {
    if (!server) throw new Error("It closed while starting.");
    const ok = await fetch(origin, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false);
    if (ok) return;
  }
  throw new Error("It took too long to start.");
}

// ── The window ──────────────────────────────────────────────────────────────

const isOurs = (url) => url.startsWith(`${origin}/`) || url === origin;
const openOutside = (url) => /^https?:\/\//i.test(url) && !isOurs(url) && void shell.openExternal(url);

function show() {
  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) win.restore();
    win.show();
    return win.focus();
  }
  if (!origin) return;
  win = new BrowserWindow({
    width: 1320,
    height: 880,
    minWidth: 400,
    minHeight: 560,
    show: false,
    title: "👀 Bubbles",
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#17221d" : "#d3ddd6",
    icon: MAC || WINDOWS ? undefined : path.join(__dirname, "icon.png"),
    ...(MAC ? { titleBarStyle: "hiddenInset", trafficLightPosition: { x: 16, y: 20 } } : {}),
    // Spelling is checked on a Mac, which has its own dictionary. Elsewhere the dictionary would be fetched from Google.
    webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: MAC },
  });
  win.once("ready-to-show", () => win.show());
  // Links, and pages to sign in on, open in the person's own browser.
  win.webContents.setWindowOpenHandler(({ url }) => (openOutside(url), { action: "deny" }));
  win.webContents.on("will-navigate", (event, url) => {
    if (isOurs(url)) return;
    event.preventDefault();
    openOutside(url);
  });
  win.webContents.on("context-menu", (_event, p) => {
    const items = [
      ...p.dictionarySuggestions.map((word) => ({ label: word, click: () => win.webContents.replaceMisspelling(word) })),
      ...(p.dictionarySuggestions.length ? [{ type: "separator" }] : []),
      ...(p.isEditable ? [{ role: "cut", enabled: p.editFlags.canCut }] : []),
      ...(p.isEditable || p.selectionText ? [{ role: "copy", enabled: p.editFlags.canCopy }] : []),
      ...(p.isEditable ? [{ role: "paste", enabled: p.editFlags.canPaste }, { type: "separator" }, { role: "selectAll" }] : []),
      ...(p.linkURL && !isOurs(p.linkURL) ? [{ label: "Open link in browser", click: () => openOutside(p.linkURL) }] : []),
    ];
    if (items.length) Menu.buildFromTemplate(items).popup({ window: win });
  });
  win.on("closed", () => {
    win = undefined;
    // The bar is a window too, and shouldn't keep the app open by itself.
    if (!MAC && bar && !bar.isDestroyed()) bar.destroy();
  });
  void win.loadURL(origin);
}

function menu() {
  const folder = process.env.BUBBLES_HOME || path.join(os.homedir(), "Bubbles");
  return Menu.buildFromTemplate([
    ...(MAC ? [{ role: "appMenu" }] : []),
    { role: "fileMenu" },
    { role: "editMenu" },
    { label: "View", submenu: [{ role: "reload" }, { type: "separator" }, { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }, { type: "separator" }, { role: "togglefullscreen" }, { role: "toggleDevTools" }] },
    { role: "windowMenu" },
    { role: "help", submenu: [{ label: "Open the Bubbles folder", click: () => void shell.openPath(folder) }] },
  ]);
}

/** Puts Bubbles on the list in System Settings, where the person can turn it on. A Mac doesn't list what never asked. */
function askMac(what) {
  if (!MAC) return;
  if (what === "accessibility") systemPreferences.isTrustedAccessibilityClient(true);
  else void desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 1, height: 1 } }).catch(() => {});
}

// ── While a model has the mouse ─────────────────────────────────────────────

let bar;
/** Where the bar is. It moves to the other end when it covers what a model has to click. */
let atBottom = false;
/** The window was put away for this, so it comes back when it's over. */
let putAway = false;
const SIZE = { width: 560, height: 76 };

function placeBar() {
  const { x, y, width, height } = screen.getPrimaryDisplay().workArea;
  bar.setBounds({ ...SIZE, x: Math.round(x + (width - SIZE.width) / 2), y: atBottom ? y + height - SIZE.height - 14 : y + 14 });
}

/** `by` is who has it, and nothing when nobody does any more. */
function atTheMouse({ by, dodge }) {
  if (!by) {
    globalShortcut.unregister("Control+Alt+Escape");
    if (bar && !bar.isDestroyed()) bar.hide();
    if (putAway && win && !win.isDestroyed()) win.showInactive();
    putAway = false;
    return;
  }
  if (dodge) atBottom = !atBottom;
  if (!bar || bar.isDestroyed()) {
    bar = new BrowserWindow({
      ...SIZE,
      show: false,
      frame: false,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      // Pressing a button on it must not take the keyboard away from the app the model is typing in.
      // On a Mac that takes a panel, and a first click there only counts if the window says so.
      focusable: false,
      ...(MAC ? { type: "panel", acceptFirstMouse: true } : {}),
      alwaysOnTop: true,
      title: "👀 Bubbles bar",
      backgroundColor: nativeTheme.shouldUseDarkColors ? "#1e2b25" : "#f4f7f4",
      webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
    });
    bar.setAlwaysOnTop(true, "screen-saver");
    // Without the last one, a Mac would take the app out of the Dock.
    if (!WINDOWS) bar.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    // The model doesn't get to see it either.
    bar.setContentProtection(true);
    bar.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    bar.webContents.on("will-navigate", (event) => event.preventDefault());
    void bar.loadURL(`${origin}/bar`);
  }
  placeBar();
  if (bar.isVisible()) return;
  atBottom = false;
  placeBar();
  bar.showInactive();
  globalShortcut.register("Control+Alt+Escape", () => {
    void fetch(`${origin}/api/computer?stop`, { method: "POST", headers: { cookie: `bubbles_key=${KEY}`, "x-bubbles": "1" } }).catch(() => {});
  });
  // The app's own window would only be in the way. Opened again from the bar, it stays.
  if (win && !win.isDestroyed() && win.isVisible() && !win.isMinimized()) {
    putAway = true;
    win.hide();
  }
}

ipcMain.on("open-window", (event) => {
  if (!bar || event.sender !== bar.webContents) return;
  putAway = false;
  show();
});

// ── What the window may ask this side to do ─────────────────────────────────

const fromOurWindow = (event) => Boolean(win && event.sender === win.webContents && isOurs(event.senderFrame?.url ?? ""));

ipcMain.on("open-page", (event, url) => fromOurWindow(event) && typeof url === "string" && openOutside(url));

ipcMain.handle("pick-folder", async (event) => {
  if (!fromOurWindow(event)) return undefined;
  const picked = await dialog.showOpenDialog(win, { title: "Choose the project's folder", properties: ["openDirectory", "createDirectory"] });
  return picked.canceled ? undefined : picked.filePaths[0];
});

/**
 * Runs one of the companies' own install or sign-in commands in a terminal
 * window. The window only says which one, by name. The command itself comes
 * from the server's list, so a page can never have its own text run.
 */
ipcMain.handle("run-in-terminal", async (event, id) => {
  if (!fromOurWindow(event) || typeof id !== "string") return "That can't be run from here.";
  const list = await fetch(`${origin}/api/accounts/commands`, { headers: { cookie: `bubbles_key=${KEY}` } }).then((r) => r.json(), () => ({}));
  const command = Object.hasOwn(list, id) ? list[id] : undefined;
  if (typeof command !== "string") return "That can't be run from here.";
  try {
    await inTerminal(command);
    return undefined;
  } catch {
    return "No terminal could be opened. Copy the command and run it yourself.";
  }
});

function inTerminal(command) {
  const launch = (program, args, options = {}) =>
    new Promise((resolve, reject) => {
      const child = spawn(program, args, { detached: true, stdio: "ignore", ...options });
      child.once("error", reject);
      child.once("spawn", () => (child.unref(), resolve()));
    });
  const done = "Done. You can close this window and go back to Bubbles.";

  if (WINDOWS) {
    // A new PowerShell window that stays open, so what happened can be read.
    const script = `${command}; Write-Host ''; Write-Host '${done}'`;
    return launch("cmd.exe", ["/d", "/c", "start", "Bubbles", "powershell.exe", "-NoExit", "-ExecutionPolicy", "Bypass", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")], { windowsHide: false });
  }
  // A small script file, because every terminal takes a different way of being handed a command.
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "bubbles-")), MAC ? "Bubbles.command" : "bubbles.sh");
  fs.writeFileSync(file, `#!/bin/bash -l\n${command}\necho\necho "${done}"\n${MAC ? "" : 'read -r -p "Press Enter to close." _\n'}`, { mode: 0o700 });
  if (MAC) return launch("open", [file]);
  const terminals = [
    ["x-terminal-emulator", "-e", file],
    ["gnome-terminal", "--", file],
    ["kgx", "-e", file],
    ["ptyxis", "--", file],
    ["konsole", "-e", file],
    ["xfce4-terminal", "-e", file],
    ["kitty", file],
    ["alacritty", "-e", file],
    ["wezterm", "start", "--", file],
    ["foot", file],
    ["xterm", "-e", file],
  ];
  const dirs = (process.env.PATH ?? "").split(":");
  const found = terminals.find(([name]) => dirs.some((d) => fs.existsSync(path.join(d, name))));
  if (!found) return Promise.reject(new Error("no terminal"));
  return launch(found[0], found.slice(1));
}

// ── Closing ─────────────────────────────────────────────────────────────────

// On a Mac, an app stays open without its window until it's quit.
app.on("window-all-closed", () => !MAC && app.quit());
app.on("will-quit", () => globalShortcut.unregisterAll());

/** Lets the server stop every answer and close the tools it started, then goes. */
app.on("before-quit", (event) => {
  if (quitting || !server) return;
  event.preventDefault();
  quitting = true;
  const gone = new Promise((resolve) => server.once("exit", resolve));
  server.postMessage("close");
  void Promise.race([gone, new Promise((r) => setTimeout(r, 5000))]).then(() => {
    server?.kill();
    app.quit();
  });
});
