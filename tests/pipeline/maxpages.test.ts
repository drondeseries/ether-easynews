// One request per query, the search cache key (page size) and cached row count.
import { test, mock, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { installFakeEther } from "../helpers/fake-ether.ts";
import type { FakeEther, Route } from "../helpers/fake-ether.ts";
import { PLUGIN_PATH } from "../helpers/plugin-path.ts";
import { isSearch } from "../helpers/easynews.ts";

const plugin = await import(PLUGIN_PATH);
const T0 = 1_800_000_000_000;

let n = 0;
const row = (fn: string) => ({ hash: "h" + (++n), id: "i" + n, fn, extension: ".mkv", size: 3e9, runtime: 6000, type: "VIDEO", timestamp: 1700000000 + n, sig: "s" + n, subject: "x", poster: "p" });
const body = (names: string[], extra: Record<string, unknown> = {}) =>
  JSON.stringify({ downURL: "https://dl.example/dl", dlFarm: "f", dlPort: "443", sid: "SID", numPages: 1, data: names.map(row), ...extra });
const mv = (title: string, year: string) => ({ method: "GET", path: "/stream/movie/tt1.json", query: { title, year } });
const pageOf = (url: string) => Number(new URL(url).searchParams.get("pno") || "1");

let fake: FakeEther;
beforeEach(() => mock.timers.enable({ apis: ["Date"], now: T0 }));
afterEach(() => mock.timers.reset());

// Hard guard: the endless loop reads the cache forever without a request, and a
// synchronous loop cannot be timed out, so cap kv reads; a regression throws fast.
const MAX_KV_READS = 200;
function guarded<T>(f: () => T): T {
  const kv = (globalThis as any).ether.kv;
  const get = kv.get;
  let reads = 0;
  kv.get = (k: string) => {
    if (++reads > MAX_KV_READS) throw new Error("endless loop: more than " + MAX_KV_READS + " kv reads");
    return get(k);
  };
  try {
    const out = f();
    // handle() may swallow the guard's throw, so check the count as well.
    assert.ok(reads <= MAX_KV_READS, "endless loop: more than " + MAX_KV_READS + " kv reads");
    return out;
  } finally { kv.get = get; }
}

function setup(numPages: number, route?: Route) {
  fake = installFakeEther({
    settings: {},
    route: route || ((r) => isSearch(r) ? { status: 200, body: body(["Blue.Harbor.2015.1080p.WEB.x264"], { numPages }) } : undefined),
  });
  fake.reset();
}
const searches = () => fake.requests.filter((r) => isSearch(r)).length;

test("one request per query, stored under an unchanged cache key", () => {
  setup(3);
  guarded(() => plugin.handle(mv("Blue Harbor", "2015")));
  const pages = fake.requests.filter((r) => isSearch(r)).map((r) => pageOf(r.url));
  assert.deepEqual(pages, [1]);
  // Pinned before the page-count setting was removed: entries cached by earlier builds stay valid.
  assert.deepEqual(Array.from(fake.kv.keys()).filter((k) => k.startsWith("sc6:")), ["sc6:1b86a181"]);
});

test("search URL at default settings", () => {
  setup(1);
  guarded(() => plugin.handle(mv("Blue Harbor", "2015")));
  const urls = fake.requests.filter((r) => isSearch(r)).map((r) => r.url);
  assert.deepEqual(urls, [
    "https://members.easynews.com/3.0/api/search?fly=2&sb=1&pno=1&pby=250&u=1&chxu=1&chxgx=1&st=basic&gps=Blue%20Harbor%202015&vv=1&safeO=0&s1=relevance&s1d=-&s2=dsize&s2d=-&fty%5B%5D=VIDEO",
  ]);
});

test("cache key differs by page size: a 25-row test search does not satisfy a later 250-row search", () => {
  setup(1, (r) => isSearch(r) ? { status: 200, body: body(["Blue.Harbor.2015.1080p.WEB.x264"]) } : r.url.includes("/2.0/") ? { status: 200, body: "{}" } : undefined);
  fake.settings.username = fake.settings.username || "u";
  assert.equal(plugin.handle({ method: "GET", path: "/ether/test" }).status, 200);
  const afterTest = searches();
  assert.ok(afterTest >= 1, "the test search ran");
  const keysAfterTest = Array.from(fake.kv.keys()).filter((k) => k.startsWith("sc")).length;
  assert.ok(keysAfterTest >= 1);
  // Same query, other page size (testSearch asks for 250 rows).
  plugin.handle({ method: "POST", path: "/ether/action/testSearch", body: { query: "The Matrix 1999" } });
  const sizes = fake.requests.filter((r) => isSearch(r)).map((r) => new URL(r.url).searchParams.get("pby"));
  assert.ok(sizes.includes("25") && sizes.includes("250"), `page sizes seen: ${sizes}`);
  // Cached entries of different sizes must be distinct keys.
  const keys = Array.from(fake.kv.keys()).filter((k) => k.startsWith("sc"));
  assert.equal(keys.length, 2 * keysAfterTest, "one cache entry per page size");
});

test("cached 200-row search keeps row 180", () => {
  const names = Array.from({ length: 200 }, (_, i) => i === 180 ? "Blue.Harbor.2015.1080p.WEB.x264" : `Other.Thing${i}.2015.1080p`);
  setup(1, (r) => isSearch(r) ? { status: 200, body: body(names) } : undefined);
  const a = plugin.handle(mv("Blue Harbor", "2015")).body.streams?.length;
  assert.ok(a > 0, "first press finds row 180");
  const before = searches();
  const b = plugin.handle(mv("Blue Harbor", "2015")).body.streams?.length;
  assert.equal(searches(), before, "second press is served from the cache");
  assert.equal(b, a);
});
