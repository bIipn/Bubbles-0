import { closeComputer } from "./computer.ts";
import { closeConnections } from "./connections.ts";
import { closePhone } from "./phone.ts";
import { closePrograms } from "./providers/common.ts";
import { stopOllama } from "./providers/local.ts";
import { stopEverything } from "./runs.ts";
import { closeWeb } from "./webdoor.ts";

/**
 * Left to itself, Next waits for every open page and tool to hang up before it
 * closes, and they wait for it. So close them first, and then don't wait long.
 */
export function closeProperly(): void {
  const close = async () => {
    const late = new Promise((r) => setTimeout(r, 2500));
    await Promise.race([stopEverything(), late]);
    closePrograms();
    stopOllama();
    closeComputer();
    closePhone();
    closeWeb();
    await Promise.race([closeConnections(), late]);
    process.exit(0);
  };
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.once(signal, () => void close());
  // The desktop app asks in words, because Windows has no signals to send.
  const asked = (m: unknown) => (m === "close" || (m as { data?: unknown })?.data === "close") && void close();
  process.on("message", asked);
  (process as unknown as { parentPort?: { on: (event: "message", fn: (m: unknown) => void) => void } }).parentPort?.on("message", asked);
}
