// Search timeouts and the call's time budget (a87cb72). Everything except the
// callBudget* unit checks uses only handle() and the fake host, so it also runs
// against the plugin from before that fix.
import { test, mock, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { hostFault, installFakeEther } from "../helpers/fake-ether.ts";
import type { FakeEther, FakeRequest, Route } from "../helpers/fake-ether.ts";
import { PLUGIN_PATH } from "../helpers/plugin-path.ts";
import { fixtureText, isSearch, movieRequest } from "../helpers/easynews.ts";

const plugin = await import(PLUGIN_PATH);
const T0 = 1_800_000_000_000;
const MARKER = "__ETHER_FAULT__";
// A title whose search finds nothing, so the fallback phrasings are tried.
const NOTHING = movieRequest("Nothing Matches");

let fake: FakeEther;
function setup(route: Route, limits?: Record<string, unknown>): FakeEther {
  fake = installFakeEther({ route, limits });
  fake.reset();
  return fake;
}
beforeEach(() => mock.timers.enable({ apis: ["Date"], now: T0 }));
afterEach(() => mock.timers.reset());

const timeoutFault = () => hostFault("timeout", "host call timed out");
const searches = () => fake.requests.filter(isSearch);
const emptyAnswer = { status: 200, body: fixtureText("empty") };

test("timeouts: the main search timing out answers 504 with a plain message", () => {
  setup(() => {
    throw timeoutFault();
  });
  const res = plugin.handle(movieRequest("Blue Harbor"));
  assert.equal(res.status, 504);
  assert.equal(res.body.error.code, "upstream_unavailable");
  assert.equal(res.body.error.message, "Easynews did not answer in time; try again.");
  assert.ok(!JSON.stringify(res).includes(MARKER), "no raw host fault in the answer");
});

test("timeouts: another host fault is reported with its own message, not the raw marker", () => {
  setup(() => {
    throw hostFault("denied", "the host refused the request");
  });
  const res = plugin.handle(movieRequest("Blue Harbor"));
  assert.equal(res.body.error.message, "the host refused the request");
  assert.ok(!JSON.stringify(res).includes(MARKER), "no raw host fault in the answer");
});

test("timeouts: a fallback search that times out leaves the main search's empty answer", () => {
  setup((req) => {
    if (searches().length === 1) return emptyAnswer; // the main search
    throw timeoutFault();
  });
  const res = plugin.handle(NOTHING);
  assert.ok(searches().length >= 2, "a fallback search was tried (so the test reaches the fallback path)");
  assert.deepEqual(res, { status: 200, body: { streams: [] } });
});

// Each answer moves the mocked clock, as a slow Easynews would.
function slowMain(takesMs: number): Route {
  return () => {
    mock.timers.tick(takesMs);
    return emptyAnswer;
  };
}

test("budget: with too little of the deadline left no follow-up search is sent", () => {
  // Default deadline 15 s, minus the 1.5 s margin: 13.5 s. After 12 s only 1.5 s remain.
  setup(slowMain(12_000));
  const res = plugin.handle(NOTHING);
  assert.deepEqual(res, { status: 200, body: { streams: [] } });
  assert.equal(searches().length, 1, "only the main search was sent");
});

test("budget: a follow-up search gets only the time that is left", () => {
  setup(slowMain(9_000)); // 13.5 s - 9 s = 4.5 s left: enough for a follow-up, but not 6 s
  plugin.handle(NOTHING);
  const reqs = searches();
  assert.ok(reqs.length >= 2, "a follow-up search was sent");
  assert.equal(reqs[0].timeoutMs, 10_000, "the main search gets its 10 s cap");
  for (const r of reqs.slice(1)) assert.ok((r.timeoutMs as number) <= 4_500, `follow-up timeoutMs ${r.timeoutMs} fits the time left`);
});

test("budget: handle() starts the clock again for every call", () => {
  setup(slowMain(9_000));
  plugin.handle(NOTHING);
  fake.requests.length = 0;
  fake.kv.clear(); // no cached search
  mock.timers.tick(60_000); // a minute passes between the calls
  plugin.handle(movieRequest("Another Nothing"));
  assert.equal(searches()[0].timeoutMs, 10_000, "the second call's main search gets the full cap again");
});

test("budget: callBudgetLeftMs and callBudgetTimeoutMs follow the clock", (t) => {
  const b = plugin._internals?.callBudgetLeftMs;
  if (!b) return t.skip("the plugin has no call budget (unfixed)");
  const { callBudgetTimeoutMs } = plugin._internals;
  setup(() => emptyAnswer, { deadline: "20s" });
  plugin.handle({ method: "GET", path: "/ether/nothing" }); // handle() resets the clock
  assert.equal(b(), 18_500);
  assert.equal(callBudgetTimeoutMs(10_000), 10_000);
  mock.timers.tick(12_000);
  assert.equal(b(), 6_500);
  assert.equal(callBudgetTimeoutMs(10_000), 6_500);
  mock.timers.tick(30_000);
  assert.equal(callBudgetTimeoutMs(10_000), 1_000, "never below 1 s");
});

// Ether gives a plugin's /stream/ route 3 s when the manifest is not "stremio".
test("budget: on a 3 s deadline the main search gets 2.55 s, not 1.5 s", () => {
  setup(() => emptyAnswer, { deadline: "3s" });
  plugin.handle(movieRequest("Blue Harbor"));
  assert.equal(searches()[0].timeoutMs, 2_550);
});

test("budget: the margin is 1.5 s from a 10 s deadline up and never under 0.4 s", (t) => {
  const b = plugin._internals?.callBudgetLeftMs;
  if (!b) return t.skip("the plugin has no call budget (unfixed)");
  for (const [deadline, left] of [["10s", 8_500], ["5s", 4_250], ["3s", 2_550], ["2s", 1_600]] as const) {
    setup(() => emptyAnswer, { deadline });
    plugin.handle({ method: "GET", path: "/ether/nothing" });
    assert.equal(b(), left, deadline);
  }
});

test("timeouts: an episode search whose two requests both time out answers 504", () => {
  setup(() => {
    throw timeoutFault();
  });
  const res = plugin.handle({ method: "GET", path: "/stream/series/tt0000001:3:13.json", query: { title: "Blue Harbor", year: "2005" } });
  assert.equal(searches().length, 2, "the plain and the with-year search were sent together");
  assert.equal(res.status, 504);
  assert.equal(res.body.error.message, "Easynews did not answer in time; try again.");
});
