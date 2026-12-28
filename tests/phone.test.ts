// Using the app from a phone: who gets in, and who doesn't. Run with: npm test
import assert from "node:assert/strict";
import { X509Certificate, createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";

const home = fs.mkdtempSync(path.join(os.tmpdir(), "bubbles-phone-"));
process.env.BUBBLES_HOME = home;
process.env.BUBBLES_KEY = "abc123";
const { makeCertificate, stillGood } = await import("../src/server/certificate.ts");
const phone = await import("../src/server/phone.ts");

// What the app itself would be told.
const heard: http.IncomingMessage[] = [];
const app = http.createServer((req, res) => {
  heard.push(req);
  if (req.url === "/api/slow") {
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.write("data: one\n\n");
    setTimeout(() => res.end("data: two\n\n"), 400);
    return;
  }
  let body = "";
  req.on("data", (d) => (body += d));
  req.on("end", () => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ url: req.url, body })));
});
await new Promise<void>((ok) => app.listen(0, "127.0.0.1", () => ok()));
process.env.PORT = String((app.address() as { port: number }).port);
after(() => {
  phone.closePhone();
  app.close();
});

// Any address of this computer but 127.0.0.1, the way a phone would come in.
const outside = phone.addresses()[0]?.address;
const status = () => phone.phoneStatus();
interface Answer {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
  times: number[];
}
const ask = (where: string, o: { method?: string; headers?: Record<string, string>; body?: string } = {}) =>
  new Promise<Answer>((ok, no) => {
    const port = Number(status().places[0]!.url.split(":").at(-1));
    const req = https.request({ host: outside, port, path: where, method: o.method ?? "GET", headers: o.headers, rejectUnauthorized: false }, (res) => {
      let body = "";
      const times: number[] = [];
      res.on("data", (d) => (times.push(Date.now()), (body += d)));
      res.on("end", () => ok({ status: res.statusCode!, headers: res.headers, body, times }));
    });
    req.on("error", no);
    req.end(o.body);
  });

test("the certificate this computer makes for itself holds up", () => {
  const c = makeCertificate("Bubbles", ["my-mac.local", "192.168.1.20"], new Date());
  const read = new X509Certificate(c.cert);
  assert.equal(read.subject, "CN=Bubbles");
  assert.match(read.subjectAltName!, /DNS:my-mac\.local, IP Address:192\.168\.1\.20/);
  assert.equal(read.ca, false);
  assert.ok(read.verify(read.publicKey), "it signed itself");
  assert.equal(read.checkIP("192.168.1.20"), "192.168.1.20");
  const other = { ...c, key: makeCertificate("x", ["y"]).key };
  assert.equal(stillGood(c), true);
  assert.equal(stillGood(c, Date.now() + 729 * 86_400_000), false, "a new one is made before it runs out");
  assert.equal(stillGood(other), false, "a key that isn't its own");
  assert.equal(stillGood(undefined), false);
});

test("it finds the addresses a phone can use", () => {
  const net = (address: string, internal = false) => [{ address, family: "IPv4" as const, internal, netmask: "", mac: "", cidr: null }];
  assert.deepEqual(phone.addresses({ lo: net("127.0.0.1", true), docker0: net("172.17.0.1"), utun4: net("100.101.102.103"), en0: net("192.168.1.20"), "vEthernet (WSL)": net("172.20.0.1"), en5: net("169.254.3.4") }), [
    { address: "192.168.1.20", via: "home" },
    { address: "100.101.102.103", via: "tailscale" },
  ]);
});

test("nothing is open until it's turned on, and no code can be made", () => {
  assert.deepEqual([status().on, status().places], [false, []]);
  assert.throws(() => phone.startPairing(), /Turn this on first/);
});

test("without pairing there's only a page to type the code on", { skip: !outside }, async () => {
  await phone.turnPhone(true);
  assert.equal(status().on, true);
  const page = await ask("/anything");
  assert.equal(page.status, 200);
  assert.match(page.body, /Pair this with Bubbles/);
  // The page's own style and script are allowed by name, and nothing else is.
  for (const part of page.body.matchAll(/<(style|script)>([\s\S]*?)<\/\1>/g)) assert.ok(page.headers["content-security-policy"]!.includes(createHash("sha256").update(part[2]!).digest("base64")));
  assert.doesNotMatch(String(page.headers["content-security-policy"]), /unsafe/);
  assert.equal((await ask("/api/state")).status, 401);
  assert.equal((await ask("/api/threads", { method: "POST", headers: { "x-bubbles": "1" }, body: "{}" })).status, 401);
  assert.equal(heard.length, 0, "none of it reached the app");
  assert.equal((await ask("/", { headers: { host: "evil.example" } })).status, 403, "a name that was pointed here");
});

test("a code can't be guessed at, and this computer can't pair with itself", { skip: !outside }, async () => {
  phone.startPairing();
  const { token, code } = status().pairing!;
  assert.match(code, /^[A-HJ-NP-Z2-9]{4} [A-HJ-NP-Z2-9]{4}$/);
  // These requests come from this very computer, as a model with a terminal here would send them.
  const r = await ask("/pair", { method: "POST", body: JSON.stringify({ code: token }) });
  assert.deepEqual([r.status, r.headers["set-cookie"]], [403, undefined]);
  assert.match(r.body, /This is the computer Bubbles runs on/);
  assert.ok(status().pairing, "and that doesn't use the code up");
  phone.endPairing();
  assert.equal(status().pairing, undefined);
});

/** A device as if it had been paired from another computer. */
function paired(computer = false, screenOnly = false): string {
  const file = path.join(home, ".app", "devices.json");
  const kept = JSON.parse(fs.readFileSync(file, "utf8"));
  const secret = "s".repeat(43);
  const id = `d${kept.devices.length}`;
  kept.devices.push({ id, name: "iPhone", hash: createHash("sha256").update(secret).digest("hex"), addedAt: new Date().toISOString(), computer, ...(screenOnly && { screenOnly }) });
  fs.writeFileSync(file, JSON.stringify(kept));
  return `bubbles_device=${id}.${secret}`;
}

test("a paired phone reaches the app, as the app's own page would", { skip: !outside }, async () => {
  const cookie = paired();
  const own = status().places[0]!.url;
  heard.length = 0;
  const r = await ask("/api/threads?x=1", { method: "POST", headers: { cookie, origin: own, "sec-fetch-site": "same-origin", "x-bubbles": "1", "x-bubbles-gate": "made up d0" }, body: '{"a":1}' });
  assert.deepEqual(JSON.parse(r.body), { url: "/api/threads?x=1", body: '{"a":1}' });
  const { headers } = heard[0]!;
  assert.equal(headers.host, `127.0.0.1:${process.env.PORT}`);
  assert.equal(headers.origin, `http://127.0.0.1:${process.env.PORT}`);
  assert.equal(headers.cookie, "bubbles_key=abc123", "its own key stays at the door");
  const request = new Request("http://127.0.0.1/api/state", { headers: { "x-bubbles-gate": String(headers["x-bubbles-gate"]) } });
  assert.equal(phone.deviceOf(request)?.name, "iPhone");
  assert.equal(phone.deviceOf(new Request("http://127.0.0.1/", { headers: { "x-bubbles-gate": "made up d0" } })), undefined);
  assert.ok(status().devices[0]!.seenAt);

  // Words arrive as they're written.
  const slow = await ask("/api/slow", { headers: { cookie } });
  assert.ok(slow.times.at(-1)! - slow.times[0]! > 250, "not all at once at the end");
});

test("a paired phone can't do what isn't its business", { skip: !outside }, async () => {
  const cookie = paired();
  heard.length = 0;
  const post = (where: string, more: Record<string, string> = {}) => ask(where, { method: "POST", headers: { cookie, "x-bubbles": "1", ...more }, body: "{}" });
  assert.equal((await post("/api/phone")).status, 403, "let in others");
  assert.equal((await post("/api/mcp")).status, 404, "pretend to be a model");
  // The bridge is for apps on the computer itself: not its door, and not its settings.
  for (const where of ["/api/bridge", "/api/bridge/state"]) assert.equal((await post(where)).status, 404, where);
  assert.equal((await ask("/api/bridge/extension", { headers: { cookie } })).status, 404);
  assert.match((await post("/api/computer")).body, /may not see the computer's screen/);
  assert.equal((await ask("/api/computer?live", { headers: { cookie } })).status, 403);
  assert.equal((await post("/api/threads", { origin: "https://evil.example" })).status, 403, "another website");
  assert.equal((await post("/api/threads", { "sec-fetch-site": "cross-site" })).status, 403);
  assert.equal((await ask("/api/state", { headers: { cookie: cookie.replace(/s$/, "t") } })).status, 401, "a key that's almost right");
  assert.equal(heard.length, 0);
  // Until the person allows it.
  phone.allowComputer("d1", true);
  assert.equal((await post("/api/computer")).status, 200);
});

test("a paired computer gets the screen, and nothing else", { skip: !outside }, async () => {
  const cookie = paired(true, true);
  heard.length = 0;
  const post = (where: string) => ask(where, { method: "POST", headers: { cookie, "x-bubbles": "1" }, body: "{}" });
  for (const where of ["/api/threads", "/api/computer", "/api/browser", "/api/mcp", "/api/bridge", "/api/bridge/state"]) assert.equal((await post(where)).status, 404, where);
  for (const where of ["/", "/api/state", "/api/threads", "/api/computer?live"]) assert.equal((await ask(where, { headers: { cookie } })).status, 404, where);
  assert.equal(heard.length, 0);
  assert.equal((await post("/api/computer/remote")).status, 200);
  phone.removeDevice(status().devices.at(-1)!.id);
  assert.equal((await post("/api/computer/remote")).status, 401);
});

test("taking a phone off the list shuts it out at once", { skip: !outside }, async () => {
  const cookie = paired();
  assert.equal((await ask("/api/state", { headers: { cookie } })).status, 200);
  const list = status().devices;
  assert.ok(list.every((d) => !("hash" in d)), "the screen is never given a key");
  phone.removeDevice(list.at(-1)!.id);
  assert.equal((await ask("/api/state", { headers: { cookie } })).status, 401);
  const me = phone.phoneStatus({ ...list[0]!, hash: "" });
  assert.deepEqual([me.devices, me.places, me.pairing], [[], [], undefined], "a phone isn't told about the others");
  await phone.turnPhone(false);
  assert.deepEqual([status().on, status().places], [false, []]);
});

test("between two computers, the code itself never goes over the network", async () => {
  const { addMachine, machineInfo, proofOf } = await import("../src/server/machines.ts");
  const proof = proofOf("WHFK ZX6M", "AA:BB");
  assert.equal(proof, proofOf("whfkzx6m", "AA:BB"), "however it was typed");
  assert.notEqual(proof, proofOf("WHFK ZX6N", "AA:BB"));
  assert.notEqual(proof, proofOf("WHFK ZX6M", "AA:BC"), "with another certificate it's worth nothing");
  await assert.rejects(addMachine(" ", "WHFK ZX6M"), /Write the address/);
  await assert.rejects(addMachine("192.168.1.20", " "), /Write the code/);
  await assert.rejects(addMachine("127.0.0.1:1", "WHFK ZX6M"), /Nothing answered at that address/);
  assert.deepEqual(machineInfo(), []);
});
