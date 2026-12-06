// Interactions between the search cache (sc6:), multi-page search, episode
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
const body = (names: string[], numPages: number) =>
  JSON.stringify({ downURL: "https://dl.example/dl", dlFarm: "f", dlPort: "443", sid: "SID", numPages, data: names.map(row) });
const pageOf = (url: string) => Number(new URL(url).searchParams.get("pno") || "1");

let fake: FakeEther;
beforeEach(() => mock.timers.enable({ apis: ["Date"], now: T0 }));
afterEach(() => mock.timers.reset());

test("no source or test refers to the old sc5: cache prefix", () => {
  assert.ok(!readFileSync(PLUGIN_PATH, "utf8").includes("sc5:"));
});

test("a cached repeat search still stores stream links that open", () => {
  fake = installFakeEther({ settings: { maxPages: 1 }, route: (r) => isSearch(r) ? { status: 200, body: body(["Blue.Harbor.2015.1080p.WEB.x264"], 1) } : undefined });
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

test("an episode in a new S2 form through maxPages 2 finds the match and does not loop", () => {
  fake = installFakeEther({ settings: { maxPages: 2 }, route: (r) => isSearch(r) ? { status: 200, body: body(["Pine.Valley.S01E01-E02.1080p.WEB.x264", "Pine.Valley.1x03.720p.HDTV.x264"], 3) } : undefined });
  fake.reset();
  const kv = (globalThis as any).ether.kv;
  const get = kv.get; let reads = 0;
  kv.get = (k: string) => { if (++reads > 200) throw new Error("endless loop"); return get(k); };
  try {
    const req = (e: number) => ({ method: "GET", path: `/stream/series/tt1:1:${e}.json`, query: { title: "Pine Valley" } });
    const a = plugin.handle(req(2));
    assert.equal(a.status, 200);
    assert.ok(a.body.streams.some((s: any) => /S01E01-E02/.test(s.ether.releaseName)), "E02 matched in S01E01-E02");
    const pages = fake.requests.filter((r) => isSearch(r)).map((r) => pageOf(r.url));
    assert.ok(pages.includes(2), "page 2 fetched: " + pages);
    assert.ok(Math.max(...pages) <= 2, "no more than maxPages: " + pages);
    const c = plugin.handle(req(3));
    assert.ok(c.body.streams.some((s: any) => /1x03/.test(s.ether.releaseName)), "1x03 matched from the cache");
  } finally { kv.get = get; }
  assert.ok(reads <= 200);
});
