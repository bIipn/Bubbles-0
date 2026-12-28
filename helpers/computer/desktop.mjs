// A desktop of its own for the AI, on Linux: a screen that isn't shown anywhere,
// with a window manager on it. The person's own screen stays theirs, and it also
// works on a computer without one, or with Wayland, which doesn't let apps in.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dirs = (process.env.PATH ?? "").split(":");
export const onPath = (name) => dirs.map((d) => path.join(d, name)).find((f) => fs.existsSync(f));
const MANAGERS = ["openbox", "xfwm4", "marco", "metacity", "icewm", "fluxbox", "blackbox", "jwm", "twm"];

/** Only programs that are given this file get to see the screen. */
function key(file) {
  const cookie = randomBytes(16);
  const part = (b) => Buffer.concat([Buffer.from([b.length >> 8, b.length & 255]), b]);
  // 0xffff: for any address this screen is reached at.
  fs.writeFileSync(file, Buffer.concat([Buffer.from([0xff, 0xff]), part(Buffer.alloc(0)), part(Buffer.alloc(0)), part(Buffer.from("MIT-MAGIC-COOKIE-1")), part(cookie)]), { mode: 0o600 });
}

export async function startDesktop({ width = 1280, height = 800 } = {}) {
  const xvfb = onPath("Xvfb");
  if (!xvfb) throw Object.assign(new Error("A desktop of its own needs two small programs, Xvfb and Openbox."), { needs: "xvfb" });
  let n = 90;
  while (fs.existsSync(`/tmp/.X11-unix/X${n}`) || fs.existsSync(`/tmp/.X${n}-lock`)) n++;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bubbles-desktop-"));
  const auth = path.join(dir, "key");
  key(auth);
  const env = { ...process.env, DISPLAY: `:${n}`, XAUTHORITY: auth };
  delete env.WAYLAND_DISPLAY; // Or programs would open on the person's own screen after all.
  const children = [spawn(xvfb, [env.DISPLAY, "-screen", "0", `${width}x${height}x24`, "-auth", auth, "-nolisten", "tcp"], { stdio: "ignore" })];
  const gone = new Promise((_, no) => {
    children[0].once("error", no);
    children[0].once("exit", () => no(new Error("The separate desktop didn't start.")));
  });
  gone.catch(() => {});
  const ready = (async () => {
    for (let i = 0; i < 100 && !fs.existsSync(`/tmp/.X11-unix/X${n}`); i++) await new Promise((r) => setTimeout(r, 50));
  })();
  await Promise.race([ready, gone]);
  const manager = MANAGERS.map(onPath).find(Boolean);
  if (manager) children.push(spawn(manager, [], { env, stdio: "ignore" }).on("error", () => {}));
  return {
    env,
    /** Whether a window manager was started. It takes a moment to be ready: the helper waits for it (managed in linux.mjs). */
    managed: Boolean(manager),
    stop() {
      for (const c of children.reverse()) c.kill();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}
