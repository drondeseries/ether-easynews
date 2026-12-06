// Bad Easynews credentials show up in health and on the overview tile, and
// Test / Run search show plain text on a timeout (S8: N1, N4).
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { hostFault, installFakeEther } from "../helpers/fake-ether.ts";
import type { FakeEther, Route } from "../helpers/fake-ether.ts";
import { PLUGIN_PATH } from "../helpers/plugin-path.ts";
import { fixtureText, isSearch, movieRequest } from "../helpers/easynews.ts";

const plugin = await import(PLUGIN_PATH);
const MARKER = "__ETHER_FAULT__";
const REJECTED = "Easynews refused the login (HTTP 401 or 403). Check the username and password, and that the account is active.";

let fake: FakeEther;
let mode: "401" | "403" | "500" | "timeout" | "ok";
const route: Route = (req) => {
  if (mode === "timeout") throw hostFault("timeout", "host call timed out after 8s");
  if (mode === "401") return { status: 401, body: "" };
  if (mode === "403") return { status: 403, body: "" };
  if (mode === "500") return { status: 500, body: "" };
  return isSearch(req) ? { status: 200, body: fixtureText("empty") } : { status: 200, body: "{}" };
};
beforeEach(() => {
  fake = installFakeEther({ route });
  fake.reset();
  mode = "ok";
});

const health = () => plugin.handle({ method: "GET", path: "/ether/health" }).body;
const tile = () =>
  JSON.stringify(plugin.handle({ method: "GET", path: "/ether/view/overview" }).body.spec).includes("status_auth_failed");
// A different title each time so the search cache never answers.
let n = 0;
// A series request with the show's year sends two queries (fan-out through fetchMany).
const twoQueryRequest = (title: string) => ({ method: "GET", path: "/stream/series/tt0000002:2:3.json", query: { title, year: "2019" } });
const press = () => plugin.handle(movieRequest("Blue Harbor " + ++n));

test("auth: a 401 on a search makes health attention with a plain message", () => {
  assert.equal(health().status, "ok");
  mode = "401";
  press();
  assert.deepEqual(health(), { status: "attention", reason: REJECTED });
  assert.ok(tile(), "overview tile says the login was rejected");
});

test("auth: a 403 is treated the same", () => {
  mode = "403";
  press();
  assert.equal(health().status, "attention");
});

test("auth: the next good search clears it", () => {
  mode = "401";
  press();
  mode = "ok";
  press();
  assert.deepEqual(health(), { status: "ok", reason: "" });
  assert.ok(!tile());
});

test("auth: a 5xx or a timeout is not reported as bad credentials", () => {
  for (const m of ["500", "timeout"] as const) {
    mode = m;
    press();
    assert.equal(health().status, "ok", m);
    assert.ok(!tile(), m);
  }
});

test("auth: a 5xx after a rejection leaves the rejection in place", () => {
  mode = "401";
  press();
  mode = "500";
  press();
  assert.equal(health().status, "attention");
});

test("auth: changing the username forgets the old rejection", () => {
  mode = "401";
  press();
  fake.settings.username = "someone-else";
  plugin.handle({ method: "POST", path: "/ether/configure", body: { username: "someone-else" } });
  assert.equal(health().status, "ok");
});

test("auth: the stored flag holds nothing derived from the login", () => {
  const realNow = Date.now;
  Date.now = () => 1700000000000;
  try {
    const stored = (password: string, user: string) => {
      fake = installFakeEther({ route, password, settings: { username: user } });
      mode = "401";
      press();
      return JSON.stringify([...fake.kv.entries()].filter(([k]) => String(k).includes("auth_failed")));
    };
    const one = stored("test-password", "tester");
    assert.ok(one.includes("auth_failed"), "the flag is stored");
    assert.ok(!one.includes("tester") && !one.includes("test-password"));
    assert.equal(stored("another-password", "tester"), one, "same value for another password");
    assert.equal(stored("test-password", "someone-else"), one, "same value for another username");
  } finally {
    Date.now = realNow;
  }
});

test("auth: a password-only change clears it", () => {
  mode = "401";
  press();
  assert.equal(health().status, "attention");
  (globalThis as any).ether.secret.get = () => "new-password";
  plugin.handle({ method: "POST", path: "/ether/configure", body: { username: "tester" } });
  assert.equal(health().status, "ok");
});

test("auth: saving settings that fail validation keeps it", () => {
  mode = "401";
  press();
  plugin.handle({ method: "POST", path: "/ether/configure", body: { minSizeMb: -1 } });
  assert.equal(health().status, "attention");
});

test("auth: a 401 on the multi-query path sets it, a 2xx clears it", () => {
  for (const m of ["401", "403"] as const) {
    fake = installFakeEther({ route });
    mode = m;
    plugin.handle(twoQueryRequest("Pine Valley " + ++n));
    assert.ok(fake.requests.length >= 2, "expected a fan-out");
    assert.deepEqual(health(), { status: "attention", reason: REJECTED }, m);
    mode = "ok";
    plugin.handle(twoQueryRequest("Pine Valley " + ++n));
    assert.equal(health().status, "ok");
  }
});

test("auth: empty settings on a fresh install say not configured, never refused", () => {
  fake = installFakeEther({ route, password: "", settings: { username: "" } });
  const h = health();
  assert.equal(h.status, "attention");
  assert.ok(!h.reason.includes("refused"));
  assert.ok(!tile());
});

test("auth: a 5xx in Test does not set it", () => {
  mode = "500";
  plugin.handle({ method: "POST", path: "/ether/test" });
  assert.equal(health().status, "ok");
});

test("auth: a rejected Test sets it, a good Test clears it", () => {
  mode = "401";
  const r = plugin.handle({ method: "POST", path: "/ether/test" }).body;
  assert.equal(r.message, REJECTED);
  assert.equal(health().status, "attention");
  mode = "ok";
  plugin.handle({ method: "POST", path: "/ether/test" });
  assert.equal(health().status, "ok");
});

test("timeout: Test shows a plain message, not the host fault", () => {
  mode = "timeout";
  const body = plugin.handle({ method: "POST", path: "/ether/test" }).body;
  assert.equal(body.ok, false);
  assert.equal(body.message, "Easynews did not answer in time; try again.");
  assert.ok(!JSON.stringify(body).includes(MARKER));
});

test("timeout: Run search shows a plain toast and a plain saved summary", () => {
  mode = "timeout";
  const res = plugin.handle({
    method: "POST",
    path: "/ether/action/testSearch",
    body: { values: { query: "Blue Harbor 2015" } },
  });
  assert.equal(res.body.toast, "Easynews did not answer in time; try again.");
  const view = JSON.stringify(plugin.handle({ method: "GET", path: "/ether/view/overview" }).body);
  assert.ok(!view.includes(MARKER));
  assert.ok(!JSON.stringify([...fake.kv.entries()]).includes(MARKER));
});
