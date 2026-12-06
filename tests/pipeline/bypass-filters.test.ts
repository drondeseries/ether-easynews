// The admin page's "show unfiltered hits" option must keep returning every
// hit Easynews sent: wrong title, small, short, junk and passworded included.
import { test } from "node:test";
import assert from "node:assert/strict";
import { installFakeEther } from "../helpers/fake-ether.ts";
import { PLUGIN_PATH } from "../helpers/plugin-path.ts";
import { isSearch, searchText } from "../helpers/easynews.ts";

const plugin = await import(PLUGIN_PATH);

let n = 0;
const row = (fn: string, over: Record<string, unknown> = {}) => ({
  hash: "h" + (++n), id: "i" + n, fn, extension: ".mkv", size: 3e9, runtime: 6000, type: "VIDEO",
  timestamp: 1700000000 + n, sig: "s" + n, subject: "x", poster: "p", ...over,
});
const rows = [
  row("Blue.Harbor.2015.1080p.BluRay"),
  row("Completely.Other.Film.2015.1080p.BluRay"), // title does not match
  row("Blue.Harbor.2015.720p.WEB", { size: 50e6 }), // under minSizeMb
  row("Blue.Harbor.2015.1080p.WEB", { runtime: 60 }), // under minDurationSec
  row("Blue.Harbor.2015.CAM.x264"), // junk
  row("Blue.Harbor.2015.1080p.HDTV", { passwd: true }), // passworded
];
const payload = JSON.stringify({ downURL: "https://dl.example/dl", dlFarm: "f", dlPort: "443", sid: "SID", data: rows });

function testSearch(bypassFilters: boolean, settings: any = {}) {
  const fake = installFakeEther({ settings, route: (r) => (isSearch(r) ? { status: 200, body: payload } : undefined) });
  plugin.handle({ method: "POST", path: "/ether/action/testSearch", body: { query: "Blue Harbor 2015", bypassFilters } });
  return JSON.parse(fake.kv.get("last_test_search") as string);
}

test("bypass test-search returns every hit, including titles that do not match the request", () => {
  const saved = testSearch(true, { allowPassworded: false });
  assert.equal(saved.rawCount, 6);
  assert.equal(saved.matchedCount, 6);
  assert.ok(saved.rows.some((r: any) => r.release.includes("Completely.Other.Film")), "the off-title hit is returned");
});

test("without bypass the same fixture is filtered", () => {
  const saved = testSearch(false, { allowPassworded: false });
  assert.equal(saved.rawCount, 6);
  assert.equal(saved.matchedCount, 1);
});

test("the overview does not list active filters after an unfiltered search", () => {
  const fake = installFakeEther({ settings: {}, route: (r) => (isSearch(r) ? { status: 200, body: payload } : undefined) });
  plugin.handle({ method: "POST", path: "/ether/action/testSearch", body: { query: "Blue Harbor 2015", bypassFilters: true } });
  const bypassed = plugin.handle({ method: "GET", path: "/ether/view/overview" }).body.data.activeFilters;
  assert.ok(!/TRaSH|Min /.test(bypassed), bypassed);
  assert.match(bypassed, /bypassed/i);
  plugin.handle({ method: "POST", path: "/ether/action/testSearch", body: { query: "Blue Harbor 2015", bypassFilters: false } });
  const filtered = plugin.handle({ method: "GET", path: "/ether/view/overview" }).body.data.activeFilters;
  assert.match(filtered, /^Active filters: /);
  void fake;
});

test("bypass runs the zero-result fallback like the filtered search does", () => {
  const empty = JSON.stringify({ downURL: "https://dl.example/dl", dlFarm: "f", dlPort: "443", sid: "SID", data: [] });
  // Only the phrasing without the year finds anything.
  const route = (r: any) => (isSearch(r) ? { status: 200, body: searchText(r).includes("2015") ? empty : payload } : undefined);
  const run = (bypassFilters: boolean) => {
    const fake = installFakeEther({ settings: { allowPassworded: false }, route });
    plugin.handle({ method: "POST", path: "/ether/action/testSearch", body: { query: "Blue Harbor 2015", bypassFilters } });
    return JSON.parse(fake.kv.get("last_test_search") as string);
  };
  const filtered = run(false);
  const bypassed = run(true);
  assert.equal(filtered.usedFallback, true);
  assert.equal(bypassed.usedFallback, true);
  assert.equal(filtered.matchedCount, 1);
  assert.equal(bypassed.rawCount, filtered.rawCount);
  assert.equal(bypassed.matchedCount, 6, "every hit of the fallback query, unfiltered");
});
