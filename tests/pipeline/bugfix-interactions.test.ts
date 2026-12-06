// Interactions between the search cache (sc6:), episode
// spellings and stream-link storage.
import { test, mock, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { installFakeEther } from "../helpers/fake-ether.ts";
import type { FakeEther } from "../helpers/fake-ether.ts";
import { PLUGIN_PATH } from "../helpers/plugin-path.ts";
import { isSearch } from "../helpers/easynews.ts";

const plugin = await import(PLUGIN_PATH);
const T0 = 1_800_000_000_000;
let n = 0;
const row = (fn: string) => ({ hash: "h" + (++n), id: "i" + n, fn, extension: ".mkv", size: 3e9, runtime: 6000, type: "VIDEO", timestamp: 1700000000 + n, sig: "s" + n, subject: "x", poster: "p" });
const body = (names: string[]) =>
  JSON.stringify({ downURL: "https://dl.example/dl", dlFarm: "f", dlPort: "443", sid: "SID", data: names.map(row) });

let fake: FakeEther;
beforeEach(() => mock.timers.enable({ apis: ["Date"], now: T0 }));
afterEach(() => mock.timers.reset());

test("no source or test refers to the old sc5: cache prefix", () => {
  assert.ok(!readFileSync(PLUGIN_PATH, "utf8").includes("sc5:"));
});

test("a cached repeat search still stores stream links that open", () => {
  fake = installFakeEther({ route: (r) => isSearch(r) ? { status: 200, body: body(["Blue.Harbor.2015.1080p.WEB.x264"]) } : undefined });
  fake.reset();
  const req = { method: "GET", path: "/stream/movie/tt1.json", query: { title: "Blue Harbor", year: "2015" } };
  const a = plugin.handle(req);
  assert.equal(a.status, 200);
  const searches = fake.requests.filter((r) => isSearch(r)).length;
  assert.ok(Array.from(fake.kv.keys()).some((k) => k.startsWith("sc6:")), "cache entry written under sc6:");
  mock.timers.tick(1000);
  const b = plugin.handle(req);
  assert.equal(b.status, 200);
  assert.equal(fake.requests.filter((r) => isSearch(r)).length, searches, "second press came from the cache");
  assert.ok(b.body.streams.length > 0);
  assert.ok(Array.from(fake.kv.keys()).some((k) => k.startsWith("b:")), "links stored");
  const o = plugin.handle({ method: "GET", path: `/ether/open/${b.body.streams[0].ether.id}` });
  assert.equal(o.status, 200, "cached press's link opens");
});
