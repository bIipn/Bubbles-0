import { randomUUID, scryptSync } from "node:crypto";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import tls from "node:tls";
import type { MachineInfo } from "../shared/types.ts";
import { APP, PersonError, readJson, writeJson } from "./files.ts";

// The person's other computers. Bubbles runs on those too, and lets this one in
// through the same door a phone uses (phone.ts). Then a model here can work the
// screen there: a Mac, a PC or a Linux computer.

export interface Machine extends MachineInfo {
  url: string;
  /** What that computer gave this one to get in with. */
  cookie: string;
  /** The certificate it had when they were paired. Anything else at that address is not it. */
  fingerprint: string;
}

const FILE = path.join(APP, "machines.json");
export const machines = (): Machine[] => readJson<Machine[]>(FILE, []);
const keep = (list: Machine[]) => writeJson(FILE, list, { secret: true });
export const machineInfo = (): MachineInfo[] => machines().map(({ id, name, system }) => ({ id, name, system }));

/**
 * What goes over the network in place of the code itself. It's tied to the certificate this side saw,
 * so someone in between, with a certificate of their own, gets nothing they can use. And because each
 * guess takes a while to work out, they can't find the code from it in the five minutes it lasts.
 */
export const proofOf = (code: string, fingerprint: string): string =>
  scryptSync(code.toUpperCase().replace(/[^A-Z0-9]/g, ""), fingerprint, 32, { N: 32_768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }).toString("base64url");

interface Answer {
  status: number;
  cookie?: string;
  data: Record<string, unknown>;
}

/** Opens the line first and looks at who is there, and only then says anything. */
async function talk(url: string, where: string, data: unknown, o: { cookie?: string; fingerprint?: string; longest?: number; signal?: AbortSignal } = {}): Promise<Answer & { fingerprint: string }> {
  const { hostname, port, host } = new URL(url);
  const socket = await new Promise<tls.TLSSocket>((ok, no) => {
    const s = tls.connect({ host: hostname, port: Number(port), rejectUnauthorized: false, timeout: 6000 });
    s.once("secureConnect", () => (s.setTimeout(0), ok(s)));
    s.once("error", no);
    s.once("timeout", () => s.destroy(new Error("no answer")));
  });
  const { fingerprint256: fingerprint } = socket.getPeerCertificate();
  if (o.fingerprint && fingerprint !== o.fingerprint) {
    socket.destroy();
    throw new PersonError("Something else is answering at that address now. If you set Bubbles up again on that computer, add it here again.");
  }
  // Working out the answer needs the certificate, so the message may be made from it.
  const text = JSON.stringify(typeof data === "function" ? (data as (f: string) => unknown)(fingerprint) : data);
  return new Promise((ok, no) => {
    const req = http.request(
      {
        createConnection: () => socket,
        method: "POST",
        path: where,
        headers: { host, "content-type": "application/json", "content-length": Buffer.byteLength(text), "x-bubbles": "1", connection: "close", ...(o.cookie ? { cookie: o.cookie } : {}) },
        signal: o.signal,
        timeout: o.longest ?? 30_000,
      },
      (res) => {
        const parts: Buffer[] = [];
        res.on("data", (d: Buffer) => parts.push(d));
        res.on("end", () => {
          let answer: Record<string, unknown> = {};
          try {
            answer = JSON.parse(Buffer.concat(parts).toString("utf8"));
          } catch {}
          ok({ status: res.statusCode ?? 0, data: answer, fingerprint, cookie: res.headers["set-cookie"]?.[0]?.split(";")[0] });
        });
        res.on("error", no);
      },
    );
    req.once("timeout", () => req.destroy(new Error("no answer")));
    req.once("error", no);
    req.end(text);
  });
}

const NAME: Record<string, string> = { darwin: "Mac", win32: "PC", linux: "Linux computer" };

export async function addMachine(address: string, code: string, called = ""): Promise<Machine> {
  const typed = address.trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
  const url = URL.parse(`https://${/:\d+$/.test(typed) ? typed : `${typed}:4143`}`);
  if (!typed || !url) throw new PersonError("Write the address that computer shows, such as 192.168.1.20:4143.");
  if (!code.trim()) throw new PersonError("Write the code that computer shows.");
  const origin = `https://${url.host}`;

  let paired: Answer & { fingerprint: string };
  try {
    paired = await talk(origin, "/pair", (fingerprint: string) => ({ proof: proofOf(code, fingerprint), name: os.hostname().replace(/\.local$/, "") }));
  } catch {
    throw new PersonError("Nothing answered at that address. Check that Bubbles is open on the other computer, that Devices is turned on there, and that both are on the same network.");
  }
  if (paired.status !== 200 || !paired.cookie) throw new PersonError(String(paired.data.error ?? "That computer said no."));

  const hello = await talk(origin, "/api/computer/remote", { do: "hello" }, paired);
  if (hello.status !== 200) throw new PersonError(String(hello.data.error ?? "That computer let this one in, but its screen can't be used."));
  const system = String(hello.data.system ?? "");
  const kind = NAME[system] ?? "Other computer";
  const others = machines();
  const given = (called || String(hello.data.name ?? "")).replace(/\s+/g, " ").trim().slice(0, 30) || kind;
  const name = others.some((m) => m.name === given) ? `${given} ${others.length + 1}` : given;
  const machine: Machine = { id: `m-${randomUUID().slice(0, 8)}`, name, system, url: origin, cookie: paired.cookie, fingerprint: paired.fingerprint };
  keep([...others.filter((m) => m.fingerprint !== machine.fingerprint), machine]);
  return machine;
}

export function removeMachine(id: string): void {
  keep(machines().filter((m) => m.id !== id));
}

/** Passes on a request for the screen. What comes back is what the helper on that computer said. */
export async function askMachine(m: Machine, request: object, longest: number): Promise<Record<string, unknown>> {
  try {
    const { status, data } = await talk(m.url, "/api/computer/remote", request, { cookie: m.cookie, fingerprint: m.fingerprint, longest });
    if (status === 401) return { error: `${m.name} doesn't know this computer any more. Add it again under Screen.` };
    return status === 200 ? data : { error: String(data.error ?? `${m.name} answered with an error (${status}).`) };
  } catch (e) {
    return { error: e instanceof PersonError ? e.message : `${m.name} isn't answering. It has to be on and awake, with Bubbles open. If its address has changed, add it again.` };
  }
}
