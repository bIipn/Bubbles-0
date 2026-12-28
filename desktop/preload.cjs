// The little the app's page is given beyond what any web page has.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("bubbles", {
  platform: process.platform,
  /** Opens a web page in the person's own browser. */
  openPage: (url) => ipcRenderer.send("open-page", String(url)),
  /** Runs one of the listed install or sign-in commands, by name, in a terminal window. */
  runInTerminal: (id) => ipcRenderer.invoke("run-in-terminal", String(id)),
  /** Shows the system's own folder chooser. */
  pickFolder: () => ipcRenderer.invoke("pick-folder"),
  /** From the bar: brings the app's window back. */
  openWindow: () => ipcRenderer.send("open-window"),
  /** Updates. Asking for the state also tells the app that this page came up. */
  updates: {
    state: () => ipcRenderer.invoke("updates:state"),
    check: () => ipcRenderer.invoke("updates:check"),
    get: () => ipcRenderer.invoke("updates:get"),
    use: () => ipcRenderer.invoke("updates:use"),
    auto: (on) => ipcRenderer.invoke("updates:auto", on === true),
    retry: () => ipcRenderer.invoke("updates:retry"),
    dismiss: () => ipcRenderer.invoke("updates:dismiss"),
    onChange: (fn) => {
      const listen = (_event, state) => fn(state);
      ipcRenderer.on("updates:changed", listen);
      return () => ipcRenderer.removeListener("updates:changed", listen);
    },
  },
});

window.addEventListener("DOMContentLoaded", () => document.documentElement.classList.add("desktop", `on-${process.platform}`));
