// Only the app's own screen may talk to it. Run with: npm test
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

process.env.BUBBLES_HOME = fs.mkdtempSync(path.join(os.tmpdir(), "bubbles-guard-"));
process.env.BUBBLES_HOSTS = "my-mac.tail1234.ts.net";
const { guard, knownHost, localOrigin } = await import("../src/server/http.ts");

const ask = (headers: Record<string, string>, method = "POST") => () =>
  guard(new Request("http://127.0.0.1:4141/api/state", { method, headers: { host: "127.0.0.1:4141", ...headers } }));

test("the app's own page is let in", () => {
  assert.doesNotThrow(ask({ "x-bubbles": "1", origin: "http://127.0.0.1:4141", "sec-fetch-site": "same-origin" }));
  assert.doesNotThrow(ask({ "sec-fetch-site": "none" }, "GET"));
});

test("other websites are kept out", () => {
  assert.throws(ask({ "x-bubbles": "1", origin: "https://evil.example" }), /own page/);
  assert.throws(ask({ "x-bubbles": "1", "sec-fetch-site": "cross-site" }), /own page/);
  assert.throws(ask({ "sec-fetch-site": "cross-site" }, "GET"), /own page/);
  assert.throws(ask({}), /own page/, "a plain form post, without our header");
  assert.throws(ask({ "x-bubbles": "1", host: "evil.example" }), /isn't allowed/, "a name pointed at this computer");
});

test("as a desktop app, only its own window has the key", () => {
  process.env.BUBBLES_KEY = "ab12";
  const page = { "x-bubbles": "1", origin: "http://127.0.0.1:4141", "sec-fetch-site": "same-origin" };
  assert.throws(ask(page), /Bubbles window/);
  assert.throws(ask({ ...page, cookie: "bubbles_key=ab13" }), /Bubbles window/);
  assert.throws(ask({ ...page, cookie: "bubbles_key=ab1" }), /Bubbles window/);
  assert.doesNotThrow(ask({ ...page, cookie: "other=1; bubbles_key=ab12" }));
  delete process.env.BUBBLES_KEY;
});

test("extra addresses have to be named", () => {
  assert.equal(knownHost("localhost:4141"), true);
  assert.equal(knownHost("my-mac.tail1234.ts.net"), true);
  assert.equal(knownHost("other.tail1234.ts.net"), false);
  assert.equal(knownHost("localhost.evil.example"), false);
  const away = new Request("https://my-mac.tail1234.ts.net/api", { headers: { host: "my-mac.tail1234.ts.net" } });
  assert.equal(localOrigin(away), "http://127.0.0.1:4141");
});
