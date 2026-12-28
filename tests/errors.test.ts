import assert from "node:assert/strict";
import { test } from "node:test";
import { AppError, NetworkError, friendlyStatus, messageOf } from "../src/shared/errors.ts";
import { PersonError } from "../src/server/files.ts";
import { failed } from "../src/server/http.ts";
import { safeHref } from "../src/components/a11y.ts";

test("a status with no sentence of its own still gets one a person can use", () => {
  assert.match(friendlyStatus(403), /isn't allowed/);
  assert.match(friendlyStatus(404), /isn't here/);
  assert.match(friendlyStatus(500), /Try again/);
});

test("the screen shows the error's own words, or a fallback", () => {
  assert.equal(messageOf(new AppError("Give the project a name.")), "Give the project a name.");
  assert.equal(messageOf("nope"), "Something went wrong. Try again.");
  assert.equal(new NetworkError("Lost touch").retryable, true);
});

test("an unexpected server error is logged, and the person isn't shown its insides", async () => {
  const res = failed(new Error("ENOENT: /Users/secret/Bubbles/.app/settings.json"), new Request("http://127.0.0.1:4141/api/state"));
  assert.equal(res.status, 500);
  const body = (await res.json()) as { error: string };
  assert.equal(body.error, "The app ran into a problem. Try again, or open Check-up.");
  assert.doesNotMatch(body.error, /secret|settings/);
});

test("an error written for the person is passed through as it is", async () => {
  const res = failed(new PersonError("Give the project a name.", 400));
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { error: "Give the project a name." });
});

test("a link a model wrote is opened only when it is a web or mail address", () => {
  assert.equal(safeHref("https://example.com/a"), "https://example.com/a");
  assert.equal(safeHref("mailto:hi@example.com"), "mailto:hi@example.com");
  assert.equal(safeHref("javascript:alert(1)"), undefined);
  assert.equal(safeHref("data:text/html,hi"), undefined);
});
