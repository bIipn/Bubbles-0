import assert from "node:assert/strict";
import { test } from "node:test";
import { NetworkError } from "../src/shared/errors.ts";

(globalThis as { location?: { hostname: string } }).location = { hostname: "127.0.0.1" };

const { call, upload } = await import("../src/components/client.ts");

test("a look that fails once is tried again", async () => {
  let n = 0;
  const real = globalThis.fetch;
  globalThis.fetch = (async () => {
    n++;
    if (n === 1) throw new TypeError("fetch failed");
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  try {
    assert.deepEqual(await call("GET", "/api/state"), { ok: true });
    assert.equal(n, 2);
  } finally {
    globalThis.fetch = real;
  }
});

test("a change that can't reach the app is not sent twice", async () => {
  let n = 0;
  const real = globalThis.fetch;
  globalThis.fetch = (async () => {
    n++;
    throw new TypeError("fetch failed");
  }) as typeof fetch;
  try {
    await assert.rejects(call("POST", "/api/threads", { projectId: "general" }), (e: unknown) => e instanceof NetworkError);
    assert.equal(n, 1);
  } finally {
    globalThis.fetch = real;
  }
});

test("a server sentence is what the screen shows", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ error: "Give the project a name." }), { status: 400 })) as typeof fetch;
  try {
    await assert.rejects(call("POST", "/api/projects", {}), /Give the project a name/);
  } finally {
    globalThis.fetch = real;
  }
});

test("adding files that can't reach the app says so", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = (async () => {
    throw new TypeError("fetch failed");
  }) as typeof fetch;
  try {
    await assert.rejects(upload("general", []), (e: unknown) => e instanceof NetworkError);
  } finally {
    globalThis.fetch = real;
  }
});
