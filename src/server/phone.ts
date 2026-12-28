import { X509Certificate, createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import http from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import type { Socket } from "node:net";
import type { PhoneStatus } from "../shared/types.ts";
import { makeCertificate, stillGood } from "./certificate.ts";
import type { Certificate } from "./certificate.ts";
import { APP, PersonError, newId, once, readJson, writeJson } from "./files.ts";
import { proofOf } from "./machines.ts";
import { pairPage } from "./pairpage.ts";
import { SYSTEM } from "./system.ts";

// Using Bubbles from a phone, or from another computer. The app itself only listens on this one. When
// the person turns this on, a second door opens for their own devices: encrypted,
// and shut to everything that hasn't been paired with a code from this screen.
// What comes through it is handed on to the app as it is.

interface Device {
  id: string;
  name: string;
  /** Only a fingerprint of its key is kept. */
  hash: string;
  addedAt: string;
  seenAt?: string;
  /** It may see this computer's screen, and work it. */
  computer: boolean;
  /** Bubbles on another computer. It came for the screen, so that's all it gets: no chats, no files. */
  screenOnly?: boolean;
}
interface Kept {
  on: boolean;
  port: number;
  certificate?: Certificate;
  devices: Device[];
}

const FILE = path.join(APP, "devices.json");
const kept = (): Kept => ({ on: false, port: 4143, devices: [], ...readJson<Partial<Kept>>(FILE, {}) });
const keep = (patch: Partial<Kept>) => writeJson(FILE, { ...kept(), ...patch }, { secret: true });

interface State {
  server?: https.Server;
  /** Connections by device, so taking one off the list hangs up on it at once. */
  open: Map<string, Set<Socket>>;
  pairing?: { token: string; code: string; until: number; tries: number; for: "phone" | "computer" };
  problem?: string;
  seen: Map<string, number>;
}
const s = once("phone", (): State => ({ open: new Map(), seen: new Map() }));
/** Tells the app that a request came through this door. Nothing outside can know it. */
const gate = once("phone-gate", () => randomBytes(32).toString("hex"));

const hashOf = (secret: string) => createHash("sha256").update(secret).digest("hex");
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

// ── Where this computer can be found ────────────────────────────────────────

const NOT_REAL = /^(docker|br-|veth|vmnet|vboxnet|virbr|cni|flannel|podman|lxc|utun\d+$)/i;

interface Place {
  address: string;
  via: "home" | "tailscale";
}

/** The addresses a phone can use, the likeliest first. */
export function addresses(all = os.networkInterfaces()): Place[] {
  const found = Object.entries(all).flatMap(([name, list]) =>
    (list ?? []).flatMap((a): (Place & { place: number })[] => {
      if (a.family !== "IPv4" || a.internal || a.address.startsWith("169.254.")) return [];
      const [x, y] = a.address.split(".").map(Number) as [number, number];
      // Tailscale gives every computer an address in this range.
      if (x === 100 && y >= 64 && y < 128) return [{ address: a.address, via: "tailscale", place: 5 }];
      if (NOT_REAL.test(name) || /vEthernet|VirtualBox|VMware|WSL/i.test(name)) return [];
      const home = x === 192 && y === 168 ? 0 : x === 10 ? 1 : x === 172 && y >= 16 && y < 32 ? 2 : 3;
      return [{ address: a.address, via: "home", place: home }];
    }),
  );
  return found.sort((a, b) => a.place - b.place).map(({ address, via }) => ({ address, via }));
}

const ownNames = () => {
  const host = os.hostname().toLowerCase();
  return [...new Set([host, host.replace(/\.local$/, ""), `${host.replace(/\.local$/, "")}.local`])];
};

/** A page somewhere else could give this computer's address a name of its own. Only names we know get in. */
function knownName(host: string | undefined): boolean {
  const name = (host ?? "").toLowerCase().replace(/:\d+$/, "");
  return addresses().some((a) => a.address === name) || ownNames().includes(name) || name.endsWith(".ts.net");
}

// ── Pairing ─────────────────────────────────────────────────────────────────

/** Without letters and numbers that look alike. */
const LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const FIVE_MINUTES = 5 * 60_000;

export function startPairing(what: "phone" | "computer" = "phone"): void {
  if (!s.server) throw new PersonError("Turn this on first.");
  const code = Array.from({ length: 8 }, () => LETTERS[randomInt(LETTERS.length)]).join("");
  s.pairing = { token: randomBytes(24).toString("base64url"), code, until: Date.now() + FIVE_MINUTES, tries: 0, for: what };
}
/** Also when a model starts to work the screen, because the code is on it. */
export function endPairing(): void {
  s.pairing = undefined;
}

const KIND: [RegExp, string][] = [[/iPhone/, "iPhone"], [/iPad/, "iPad"], [/Android.*Mobile/, "Android phone"], [/Android/, "Android tablet"], [/Macintosh/, "Mac"], [/Windows/, "Windows computer"], [/CrOS/, "Chromebook"], [/Linux/, "Linux computer"]];

interface Given {
  /** What a person typed, or the longer one from the picture. */
  code?: unknown;
  /** From Bubbles on another computer. See machines.ts. */
  proof?: unknown;
  name?: unknown;
}

/** Trades the code for a key of the device's own. */
function pair(given: Given, agent: string): { cookie: string } | { error: string } {
  const p = s.pairing;
  if (!p || Date.now() > p.until) {
    s.pairing = undefined;
    return { error: "That code has run out. Make a new one in Bubbles on your computer." };
  }
  const code = String(given.code ?? "");
  const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const right =
    typeof given.proof === "string"
      ? same(hashOf(given.proof), hashOf(proofOf(p.code, new X509Certificate(kept().certificate!.cert).fingerprint256)))
      : same(hashOf(code), hashOf(p.token)) || same(hashOf(clean), hashOf(p.code));
  if (!right) {
    // A code this short is only safe as long as it can't be guessed at.
    if (++p.tries >= 5) s.pairing = undefined;
    return { error: s.pairing ? "That isn't the code." : "That was one try too many. Make a new code in Bubbles on your computer." };
  }
  // The two kinds are let in to different things, so each has a code of its own.
  if ((typeof given.proof === "string") !== (p.for === "computer")) return { error: p.for === "computer" ? "That code is for Bubbles on another computer. Press Pair a phone to get one for this." : "That code is for a phone. Press Pair a computer there to get the right one." };
  s.pairing = undefined;
  const secret = randomBytes(32).toString("base64url");
  const kind = (typeof given.proof === "string" && String(given.name ?? "").replace(/[^\p{L}\p{N} ._-]/gu, "").trim().slice(0, 30)) || (KIND.find(([re]) => re.test(agent))?.[1] ?? "Device");
  const { devices } = kept();
  const count = devices.filter((d) => d.name.startsWith(kind)).length;
  const device: Device = { id: newId("d"), name: count ? `${kind} ${count + 1}` : kind, hash: hashOf(secret), addedAt: new Date().toISOString(), ...(p.for === "computer" ? { computer: true, screenOnly: true } : { computer: false }) };
  keep({ devices: [...devices, device] });
  return { cookie: `bubbles_device=${device.id}.${secret}; Path=/; Max-Age=34560000; HttpOnly; Secure; SameSite=Strict` };
}

function deviceFor(cookies: string | undefined): Device | undefined {
  const [, id, secret] = (cookies ?? "").match(/(?:^|;\s*)bubbles_device=([\w-]+)\.([\w-]+)/) ?? [];
  if (!id || !secret) return undefined;
  const device = kept().devices.find((d) => d.id === id);
  return device && same(device.hash, hashOf(secret)) ? device : undefined;
}

/** The device a request to the app came from, or nothing when it came from this computer itself. */
export function deviceOf(req: Request): Device | undefined {
  const [secret, id] = (req.headers.get("x-bubbles-gate") ?? "").split(" ");
  if (!secret || !id || !same(secret, gate)) return undefined;
  return kept().devices.find((d) => d.id === id);
}

// ── The door ────────────────────────────────────────────────────────────────

/** Headers that are about one connection, and not about what's in it. */
const NOT_PASSED = new Set(["host", "cookie", "origin", "referer", "connection", "keep-alive", "proxy-connection", "te", "trailer", "transfer-encoding", "upgrade", "forwarded", "x-bubbles-gate", "x-forwarded-for", "x-forwarded-proto", "x-forwarded-host"]);

function handle(req: IncomingMessage, res: ServerResponse): void {
  const say = (status: number, error: string) => res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify({ error }));
  const { method = "GET", url = "/", headers } = req;
  const where = url.split("?")[0]!;
  if (!knownName(headers.host)) return void say(403, "This address isn't allowed.");
  const own = `https://${headers.host}`;
  const changes = method !== "GET" && method !== "HEAD";
  if ((headers.origin && headers.origin !== own) || (changes && headers["sec-fetch-site"] && headers["sec-fetch-site"] !== "same-origin")) return void say(403, "Only Bubbles's own page can do that.");

  const device = deviceFor(headers.cookie);
  if (where === "/pair" && method === "POST") return void takeCode(req, res);
  if (!device) {
    if (where.startsWith("/api/") || changes) return void say(401, "This device isn't paired any more. Load the page again to pair it.");
    const page = pairPage();
    return void res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": page.policy, "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" }).end(page.html);
  }

  // The tools hub and the bridge are for programs on this computer. Neither is reached through this door, key or no key.
  if (/^\/api\/(mcp|bridge)\b/.test(where) || (device.screenOnly && where !== "/api/computer/remote")) return void say(404, "That isn't for this device.");
  if (/^\/api\/phone\b/.test(where) && changes) return void say(403, "That can only be changed on the computer itself.");
  if (/^\/api\/computer\b/.test(where) && !device.computer) return void say(403, "This device may not see the computer's screen. Allow it under Devices in Bubbles on that computer.");
  seenNow(device);
  const socket = req.socket;
  if (!s.open.has(device.id)) s.open.set(device.id, new Set());
  const mine = s.open.get(device.id)!;
  if (!mine.has(socket)) {
    mine.add(socket);
    socket.once("close", () => mine.delete(socket));
  }

  const port = Number(process.env.PORT ?? 4141);
  const local = `127.0.0.1:${port}`;
  const passed: http.OutgoingHttpHeaders = { host: local, "x-bubbles-gate": `${gate} ${device.id}` };
  for (const [name, value] of Object.entries(headers)) if (!NOT_PASSED.has(name) && value !== undefined) passed[name] = value;
  if (headers.origin) passed.origin = `http://${local}`;
  // The desktop app's server only answers its own window. This door is part of the app, so it has the key.
  if (process.env.BUBBLES_KEY) passed.cookie = `bubbles_key=${process.env.BUBBLES_KEY}`;

  // A new connection each time. One that is kept can be closed just as it's used again.
  const inside = http.request({ host: "127.0.0.1", port, method, path: url, headers: passed, agent: false }, (answer) => {
    const back = { ...answer.headers };
    delete back.connection;
    delete back["keep-alive"];
    res.writeHead(answer.statusCode ?? 502, back);
    // Words have to come through as they are written, not when there are enough of them.
    res.flushHeaders();
    answer.pipe(res);
  });
  inside.on("error", () => (res.headersSent ? res.destroy() : say(502, "Bubbles isn't answering on the computer.")));
  res.on("close", () => inside.destroy());
  req.pipe(inside);
}

function takeCode(req: IncomingMessage, res: ServerResponse): void {
  const from = (req.socket.remoteAddress ?? "").replace(/^::ffff:/, "");
  let text = "";
  req.setEncoding("utf8");
  req.on("data", (d: string) => {
    text += d;
    if (text.length > 500) req.destroy();
  });
  req.on("end", () => {
    // A model that can run commands here could otherwise pair itself, and then say yes to its own questions.
    const here = from === "::1" || from.startsWith("127.") || addresses().some((a) => a.address === from);
    let given: Given = {};
    try {
      given = (JSON.parse(text) as Given | null) ?? {};
    } catch {}
    const result = here ? { error: "This is the computer Bubbles runs on. Open this page on your phone." } : pair(given, req.headers["user-agent"] ?? "");
    const ok = "cookie" in result;
    res.writeHead(ok ? 200 : 403, { "content-type": "application/json", "cache-control": "no-store", ...(ok ? { "set-cookie": result.cookie } : {}) }).end(JSON.stringify(ok ? { ok } : result));
  });
}

/** Written down now and then, not with every request. */
function seenNow(device: Device): void {
  const now = Date.now();
  if (now - (s.seen.get(device.id) ?? 0) < 60_000) return;
  s.seen.set(device.id, now);
  keep({ devices: kept().devices.map((d) => (d.id === device.id ? { ...d, seenAt: new Date(now).toISOString() } : d)) });
}

// ── On and off ──────────────────────────────────────────────────────────────

async function open(): Promise<void> {
  if (s.server) return;
  let { certificate, port } = kept();
  if (!stillGood(certificate)) {
    certificate = makeCertificate("Bubbles", [...ownNames(), "localhost", ...addresses().map((a) => a.address)]);
    keep({ certificate });
  }
  const server = https.createServer({ cert: certificate.cert, key: certificate.key, minVersion: "TLSv1.2" }, handle);
  server.on("clientError", (_e, socket) => socket.destroy());
  const listen = (p: number) =>
    new Promise<void>((ok, no) => {
      server.once("error", no);
      server.listen(p, "0.0.0.0", () => (server.off("error", no), ok()));
    });
  for (const last = port + 10; ; port++) {
    try {
      await listen(port);
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EADDRINUSE" || port >= last) throw e;
    }
  }
  server.on("error", (e) => console.error("[phone]", e));
  s.server = server;
  keep({ port });
}

function shut(): void {
  s.server?.close();
  s.server?.closeAllConnections();
  s.server = undefined;
  s.pairing = undefined;
}
export const closePhone = shut;

/** When the app starts. */
export async function startPhone(): Promise<void> {
  if (!kept().on) return;
  await open().catch((e: Error) => (s.problem = `It couldn't be opened: ${e.message}`));
}

export async function turnPhone(on: boolean): Promise<void> {
  s.problem = undefined;
  if (on) {
    try {
      await open();
    } catch (e) {
      throw new PersonError(`This couldn't be turned on: ${(e as Error).message}`);
    }
  } else shut();
  keep({ on });
}

export function allowComputer(id: string, computer: boolean): void {
  keep({ devices: kept().devices.map((d) => (d.id === id ? { ...d, computer } : d)) });
}

export function removeDevice(id: string): void {
  keep({ devices: kept().devices.filter((d) => d.id !== id) });
  for (const socket of s.open.get(id) ?? []) socket.destroy();
  s.open.delete(id);
}

export function phoneStatus(me?: Device): PhoneStatus {
  // A phone only hears about itself.
  if (me) return { on: true, system: SYSTEM, places: [], devices: [], me: { id: me.id, name: me.name, computer: me.computer } };
  const { on, port, devices } = kept();
  const p = s.pairing && Date.now() < s.pairing.until ? s.pairing : undefined;
  const places = s.server ? addresses().map((a) => ({ via: a.via, url: `https://${a.address}:${port}` })) : [];
  return {
    on: on && Boolean(s.server),
    system: SYSTEM,
    problem: s.problem,
    places,
    devices: devices.map(({ hash: _, ...d }) => ({ ...d, connected: Boolean(s.open.get(d.id)?.size) })),
    pairing: p && { code: `${p.code.slice(0, 4)} ${p.code.slice(4)}`, token: p.token, until: new Date(p.until).toISOString(), for: p.for },
  };
}
