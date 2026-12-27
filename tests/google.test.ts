// One Google sign-in, kept by the app, shared by every model. Run with: npm test
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { startGoogle } from "./fake-google.mjs";

const home = fs.mkdtempSync(path.join(os.tmpdir(), "bubbles-google-"));
process.env.BUBBLES_HOME = home;
const google = await startGoogle();
fs.mkdirSync(path.join(home, ".app"), { recursive: true });
fs.writeFileSync(path.join(home, ".app", "settings.json"), JSON.stringify({ google: google.settings }));
fs.writeFileSync(path.join(home, ".app", "connections.json"), JSON.stringify([{ id: "browser", name: "Browser", kind: "browser", enabled: false }]));

const connections = await import("../src/server/connections.ts");
const { callForModel, listForModel } = await import("../src/server/hub.ts");
const { answer, listen } = await import("../src/server/events.ts");
const store = await import("../src/server/store.ts");
const { fieldsOf, valuesFor } = await import("../src/server/forms.ts");

store.listProjects();
connections.setOrigin("http://127.0.0.1:4141");
const thread = store.createThread("general", { how: "one", choices: [{ provider: "claude", model: "" }], mode: "auto" });
const said = (r: { content?: unknown }) => (r.content as { text: string }[])[0]!.text;
const status = () => connections.listConnections().find((c) => c.id === "google")!;
after(async () => {
  await connections.closeConnections();
  google.close();
});

/** Goes to Google's page and comes back, as the person's browser would. */
async function signIn(page: string): Promise<string> {
  const back = (await fetch(page, { redirect: "manual" })).headers.get("location")!;
  const q = new URL(back).searchParams;
  assert.equal(new URL(back).origin + new URL(back).pathname, "http://127.0.0.1:4141/api/connections/callback");
  return connections.finishSignIn(q.get("state")!, q.get("code")!);
}

test("the key from Google has to look like one", async () => {
  const set = (key: object) => connections.setUpGoogle({ products: ["gmail"], access: "look", ...key });
  await assert.rejects(set({}), /Client ID doesn't look right/);
  await assert.rejects(set({ json: "not a file" }), /isn't the file from Google/);
  await assert.rejects(set({ clientId: google.key.clientId }), /client secret/);
});

test("one sign-in covers everything that's ticked, and every model uses it", async () => {
  const page = await connections.setUpGoogle({ json: JSON.stringify({ installed: { client_id: google.key.clientId, client_secret: google.key.clientSecret } }), products: ["gmail", "calendar"], access: "change" });
  assert.equal(status().state, "needs_signin");
  // Before the sign-in, no model is offered Google's tools, though Google would list them to anyone.
  assert.ok(!(await listForModel({ thread, provider: "claude", seat: "claude" })).some((t) => t.name.startsWith("google_")));

  assert.equal(await signIn(page), "Google");
  const asked = google.state.asked[0]!;
  assert.deepEqual(asked.scope.map((s: string) => s.split("/auth/")[1]), ["gmail.readonly", "gmail.modify", "gmail.compose", "calendar.calendarlist.readonly", "calendar.events.freebusy", "calendar.events.readonly", "calendar.events"]);
  assert.deepEqual([asked.offline, asked.prompt], [true, "consent"]);
  assert.deepEqual([status().state, status().tools, status().granted], ["ready", 4, ["gmail", "calendar"]]);

  const kept = JSON.parse(fs.readFileSync(path.join(home, ".app/sign-ins/google.json"), "utf8"));
  assert.match(kept.refresh, /^refresh-/);
  if (process.platform !== "win32") assert.equal(fs.statSync(path.join(home, ".app/sign-ins/google.json")).mode & 0o777, 0o600);

  for (const provider of ["claude", "chatgpt", "grok", "gemini"] as const) {
    assert.equal(said(await callForModel("google_gmail_search_threads", {}, { thread, provider, seat: provider })), "3 threads in gmailmcp, read with sign-in 1");
  }
  assert.equal(said(await callForModel("google_calendar_search_threads", {}, { thread, provider: "grok", seat: "grok" })), "3 threads in calendarmcp, read with sign-in 1");
  assert.deepEqual(google.state.handedOut, ["authorization_code"]);
  // The sign-in itself never reaches a model.
  assert.ok(!JSON.stringify(await listForModel({ thread, provider: "claude", seat: "claude" })).includes(kept.refresh));
});

test("a stale sign-in is renewed once, however many ask at the same moment", async () => {
  google.state.expire();
  const all = await Promise.all((["claude", "chatgpt", "grok", "gemini"] as const).map((provider) => callForModel("google_gmail_search_threads", {}, { thread, provider, seat: provider })));
  assert.deepEqual(all.map(said), Array(4).fill("3 threads in gmailmcp, read with sign-in 2"));
  assert.deepEqual(google.state.handedOut, ["authorization_code", "refresh_token"]);
});

test("Google's own question shows up in the chat, and the answer goes back", async () => {
  const cards: { title: string; from?: string; fields?: string[] }[] = [];
  let reply: ["allow" | "deny", Record<string, unknown>] = ["allow", { confirm: true, copy: "me", extra: "ignored" }];
  const stop = listen(thread.id, (e) => {
    if (e.type !== "approval") return;
    cards.push({ title: e.approval.title, from: e.approval.from, fields: e.approval.fields?.map((f) => `${f.label}/${f.kind}/${f.required}`) });
    answer(e.approval.id, ...reply);
  });
  assert.equal(said(await callForModel("google_gmail_send_message", {}, { thread, provider: "chatgpt", seat: "chatgpt" })), "sent, copy to me");
  assert.deepEqual(cards, [{ title: "Send this message to 12 people?", from: "Gmail", fields: ["Yes, send it/yes_no/false", "Send a copy to/choice/true"] }]);
  reply = ["deny", {}];
  assert.equal(said(await callForModel("google_gmail_send_message", {}, { thread, provider: "chatgpt", seat: "chatgpt" })), "not sent");

  // Side by side, they only look: sending isn't offered at all.
  const ask = store.createThread("general", { how: "one", choices: [{ provider: "claude", model: "" }], mode: "read" });
  assert.match(said(await callForModel("google_gmail_send_message", {}, { thread: ask, provider: "claude", seat: "claude" })), /Read only/);
  stop();
});

test("a form only takes what it asked for", () => {
  const fields = fieldsOf({ properties: { n: { type: "integer" }, pick: { type: "string", oneOf: [{ const: "a", title: "A" }] }, many: { type: "array", items: { enum: ["x", "y"] } }, note: { type: "string", description: "Why" } }, required: ["n"] });
  assert.deepEqual(fields.map((f) => [f.name, f.kind, f.required]), [["n", "number", true], ["pick", "choice", false], ["many", "choices", false], ["note", "text", false]]);
  assert.deepEqual(valuesFor(fields, { n: "12", pick: "zzz", many: ["x", "nope"], note: "", other: 1 }), { n: 12, many: ["x"] });
});

test("unticking something on Google's page is noticed", async () => {
  google.state.unticked = ["calendar.events.readonly"];
  await signIn(await connections.setUpGoogle({ products: ["gmail", "calendar"], access: "look" }));
  assert.deepEqual(status().granted, ["gmail"]);
  assert.equal(google.state.asked.at(-1)!.scope.length, 4);
  google.state.unticked = [];
});

test("taking the permission back asks for a new sign-in, and nothing else breaks", async () => {
  google.state.takeBack();
  assert.match(said(await callForModel("google_gmail_search_threads", {}, { thread, provider: "claude", seat: "claude" })), /Google needs you to sign in again/);
  assert.equal(status().state, "needs_signin");
  assert.ok(!(await listForModel({ thread, provider: "claude", seat: "claude" })).some((t) => t.name.startsWith("google_")));
  assert.ok((await listForModel({ thread, provider: "claude", seat: "claude" })).some((t) => t.name === "memory_save"));
});

test("removing Google forgets the sign-in", async () => {
  await signIn(await connections.setUpGoogle({ products: ["gmail"], access: "look" }));
  assert.equal(status().state, "ready");
  await connections.removeConnection("google");
  assert.ok(!fs.existsSync(path.join(home, ".app/sign-ins/google.json")));
  assert.equal(google.state.refresh, "");
  assert.equal(connections.listConnections().some((c) => c.id === "google"), false);
});
