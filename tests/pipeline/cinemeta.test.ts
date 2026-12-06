// Cinemeta lookups for IMDb-only requests: a failure costs one timeout, then
// is remembered (2 minutes for a definite not-found, 30 seconds after a fault); a stored success is never replaced.
import { test, mock, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { hostFault, installFakeEther } from "../helpers/fake-ether.ts";
import type { FakeRequest } from "../helpers/fake-ether.ts";
import { PLUGIN_PATH } from "../helpers/plugin-path.ts";
import { isSearch } from "../helpers/easynews.ts";

const plugin = await import(PLUGIN_PATH);
const T0 = 1_800_000_000_000;
beforeEach(() => mock.timers.enable({ apis: ["Date"], now: T0 }));
afterEach(() => mock.timers.reset());

let n = 0;
const row = (fn: string) => ({ hash: "h" + ++n, id: "i" + n, fn, extension: ".mkv", size: 3e9, runtime: 6000, type: "VIDEO", timestamp: 1700000000 + n, sig: "s" + n, subject: "x", poster: "p" });
const searchBody = JSON.stringify({ downURL: "https://dl.example/dl", dlFarm: "f", dlPort: "443", sid: "SID", numPages: 1, data: [row("Blue.Harbor.2015.1080p.WEB.x264")] });
const isCinemeta = (r: FakeRequest) => r.url.includes("cinemeta");
const press = (id = "tt9") => plugin.handle({ method: "GET", path: `/stream/movie/${id}.json`, query: {} });
const meta = (name: string) => ({ status: 200, body: JSON.stringify({ meta: { name, releaseInfo: "2015" } }) });

function setup(cinemeta: (r: FakeRequest) => any) {
  return installFakeEther({
    route: (r) => (isSearch(r) ? { status: 200, body: searchBody } : isCinemeta(r) ? cinemeta(r) : undefined),
  });
}
const calls = (f: ReturnType<typeof setup>) => f.requests.filter(isCinemeta);

test("cinemeta: a timeout on the first type makes one request", () => {
  const f = setup(() => {
    throw hostFault("timeout", "host call timed out");
  });
  press();
  assert.equal(calls(f).length, 1);
  assert.equal(calls(f)[0].timeoutMs, 3000);
});

test("cinemeta: a second press within 20 seconds of a fault makes no Cinemeta request", () => {
  const f = setup(() => {
    throw hostFault("timeout", "host call timed out");
  });
  press();
  mock.timers.setTime(T0 + 20_000);
  press();
  assert.equal(calls(f).length, 1);
});

test("cinemeta: after a fault it asks again once the short miss has expired", () => {
  const f = setup(() => {
    throw hostFault("timeout", "host call timed out");
  });
  press();
  mock.timers.setTime(T0 + 121_000);
  press();
  assert.equal(calls(f).length, 2);
});

test("cinemeta: a miss for one id does not hide another id", () => {
  const f = setup(() => {
    throw hostFault("timeout", "host call timed out");
  });
  press("tt9");
  press("tt10");
  assert.equal(calls(f).length, 2);
});

test("cinemeta: a recovered Cinemeta is used once the miss has expired, and the title is cached", () => {
  let up = false;
  const f = setup(() => {
    if (!up) throw hostFault("timeout", "host call timed out");
    return meta("Blue Harbor");
  });
  assert.equal(press().body.streams?.length ?? 0, 0);
  up = true;
  mock.timers.setTime(T0 + 121_000);
  assert.ok(press().body.streams.length > 0);
  const before = calls(f).length;
  press();
  assert.equal(calls(f).length, before, "success is cached");
});

test("cinemeta: a cached success is still used and a miss never replaces it", () => {
  const f = setup(() => {
    throw new Error("must not be asked");
  });
  f.kv.set("imdb:tt9", JSON.stringify({ title: "Blue Harbor", year: 2015, ts: T0 }));
  assert.ok(press().body.streams.length > 0);
  assert.equal(calls(f).length, 0);
  assert.equal(JSON.parse(f.kv.get("imdb:tt9")!).title, "Blue Harbor");
  assert.ok(![...f.kv.keys()].some((k) => k.includes("miss")), "no miss written");
});

test("cinemeta: 404 for the first type still resolves from the second", () => {
  const f = setup((r) => (r.url.includes("/meta/movie/") ? { status: 404, body: "{}" } : meta("Blue Harbor")));
  assert.ok(press().body.streams.length > 0);
  assert.equal(calls(f).length, 2);
});

test("cinemeta: a 200 without a name tries the other type, then is remembered as a miss", () => {
  const f = setup(() => ({ status: 200, body: JSON.stringify({ meta: {} }) }));
  press();
  assert.equal(calls(f).length, 2);
  press();
  assert.equal(calls(f).length, 2);
});

test("cinemeta: the miss cache stays bounded", () => {
  const f = setup(() => {
    throw hostFault("timeout", "host call timed out");
  });
  for (let i = 0; i < 400; i++) press("tt" + (1000 + i));
  const misses = [...f.kv.keys()].filter((k) => k.includes("miss"));
  assert.ok(misses.length <= 300, `kept ${misses.length}`);
  mock.timers.setTime(T0 + 130_000);
  press("tt5000");
  assert.ok([...f.kv.keys()].filter((k) => k.includes("miss")).length <= 2, "expired misses are dropped first");
});

test("cinemeta: a garbage 200 for one type still tries the other type", () => {
  const f = setup((r) => (r.url.includes("/meta/movie/") ? { status: 200, body: "<html>oops" } : meta("Blue Harbor")));
  assert.ok(press().body.streams.length > 0);
  assert.equal(calls(f).length, 2);
});

test("cinemeta: an empty 200 for one type still tries the other type", () => {
  const f = setup((r) => (r.url.includes("/meta/movie/") ? { status: 200, body: "" } : meta("Blue Harbor")));
  assert.ok(press().body.streams.length > 0);
  assert.equal(calls(f).length, 2);
});

test("cinemeta: a fault on the first type still stops after one request", () => {
  const f = setup(() => {
    throw hostFault("network", "connection refused");
  });
  press();
  assert.equal(calls(f).length, 1);
});

test("cinemeta: a miss after a fault is remembered for 30 seconds only", () => {
  const f = setup(() => {
    throw hostFault("timeout", "host call timed out");
  });
  press();
  mock.timers.setTime(T0 + 20_000);
  press();
  assert.equal(calls(f).length, 1, "a burst of presses pays one timeout");
  mock.timers.setTime(T0 + 31_000);
  press();
  assert.equal(calls(f).length, 2, "asks again after the short lifetime");
});

test("cinemeta: a definitive not-found for both types is remembered for 2 minutes", () => {
  const f = setup(() => ({ status: 404, body: "{}" }));
  press();
  assert.equal(calls(f).length, 2);
  mock.timers.setTime(T0 + 100_000);
  press();
  assert.equal(calls(f).length, 2, "still remembered");
  mock.timers.setTime(T0 + 121_000);
  press();
  assert.equal(calls(f).length, 4, "asked again after 2 minutes");
});
