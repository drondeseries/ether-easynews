// End-to-end tests through handle() with the fake host and invented fixtures.
import { test, mock, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { installFakeEther } from "../helpers/fake-ether.ts";
import type { FakeEther, FakeEtherOptions } from "../helpers/fake-ether.ts";
import { PLUGIN_PATH } from "../helpers/plugin-path.ts";
import { fixtureText, isSearch, json, releaseNames, searchRoute } from "../helpers/easynews.ts";

const plugin = await import(PLUGIN_PATH);
const T0 = 1_800_000_000_000;
const TTL_MS = 5 * 60 * 1000;

const movieRoute = searchRoute([{ when: () => true, fixture: "movie-search" }]);
const movieReq = {
  method: "GET",
  path: "/stream/movie/tt0000001.json",
  query: { title: "Blue Harbor", year: "2015" },
};

let fake: FakeEther;
function setup(opts: FakeEtherOptions = {}): FakeEther {
  fake = installFakeEther({ route: movieRoute, ...opts });
  fake.reset();
  return fake;
}

beforeEach(() => mock.timers.enable({ apis: ["Date"], now: T0 }));
afterEach(() => mock.timers.reset());

test("movie search keeps the matching rows and drops wrong title, wrong year, too small and CAM", () => {
  setup();
  const res = plugin.handle(movieReq);
  assert.equal(res.status, 200);
  assert.deepEqual(releaseNames(res), [
    "Blue.Harbor.2015.1080p.WEB-DL.x264.mkv",
    "Blue.Harbor.2015.2160p.BluRay.x265.mkv",
  ]);
  // Default sort is by size, largest first.
  assert.equal(res.body.streams[0].ether.releaseName, "Blue.Harbor.2015.2160p.BluRay.x265.mkv");
  assert.equal(res.body.streams[0].ether.lazy, true);
  assert.ok(res.body.streams[0].ether.size > 0);
});

test("a series request for a season pack is answered empty without calling Easynews", () => {
  setup();
  const res = plugin.handle({
    method: "GET",
    path: "/stream/series/tt0000002:2.json",
    query: { title: "Pine Valley", year: "2019" },
  });
  assert.deepEqual(res, { status: 200, body: { streams: [] } });
  assert.equal(fake.requests.length, 0);
});

test("a series episode request with pack=1 is a season pack: answered empty without calling Easynews", () => {
  setup();
  for (const pack of ["1", "true"]) {
    const res = plugin.handle({
      method: "GET",
      path: "/stream/series/tt0000002:2:3.json",
      query: { title: "Pine Valley", year: "2019", pack },
    });
    assert.deepEqual(res, { status: 200, body: { streams: [] } });
  }
  assert.equal(fake.requests.length, 0);
});

test("the search cache answers a repeat within 5 minutes and expires after the TTL", () => {
  setup();
  plugin.handle(movieReq);
  assert.equal(fake.requests.length, 1);

  mock.timers.tick(TTL_MS - 1000);
  const again = plugin.handle(movieReq);
  assert.equal(fake.requests.length, 1, "within the TTL no request is made");
  assert.equal(again.body.streams.length, 2);

  mock.timers.tick(2000);
  plugin.handle(movieReq);
  assert.equal(fake.requests.length, 2, "after the TTL the search runs again");
});

test("open: a stream id resolves to a members.easynews.com URL with an auth header", () => {
  setup();
  const search = plugin.handle(movieReq);
  const first = search.body.streams[0];
  const open = plugin.handle({ method: "GET", path: `/ether/open/${first.ether.id}` });
  assert.equal(open.status, 200);
  const url = new URL(open.body.url);
  assert.equal(url.protocol, "https:");
  assert.equal(url.hostname, "members.easynews.com");
  assert.ok(url.searchParams.get("sid"), "download link carries the session id");
  assert.ok(url.searchParams.get("sig"), "download link carries the signature");
  assert.match(open.body.headers.Authorization, /^Basic [A-Za-z0-9+/=]+$/);
  assert.equal(
    Buffer.from(open.body.headers.Authorization.slice(6), "base64").toString(),
    "tester:test-password",
  );
});

test("open: unknown or malformed ids answer 404", () => {
  setup();
  plugin.handle(movieReq);
  for (const id of ["nosuchbatch_0", "nounderscore", "_0"]) {
    const res = plugin.handle({ method: "GET", path: `/ether/open/${id}` });
    assert.equal(res.status, 404, id);
    assert.equal(res.body.error.code, "not_found", id);
  }
  const batch = plugin.handle(movieReq).body.streams[0].ether.id.split("_")[0];
  assert.equal(plugin.handle({ method: "GET", path: `/ether/open/${batch}_99` }).status, 404);
});

const SECRETS = ["test-password", "tester", Buffer.from("tester:test-password").toString("base64")];
function assertClean(res: any) {
  const text = JSON.stringify(res);
  for (const s of SECRETS) assert.ok(!text.includes(s), `response leaks ${s}`);
}

test("failures: Easynews 401 gives a clean auth error", () => {
  setup({ route: (req) => (isSearch(req) ? json(401, { error: "denied" }) : undefined) });
  const res = plugin.handle(movieReq);
  assert.equal(res.status, 502);
  assert.equal(res.body.error.code, "auth");
  assertClean(res);
});

test("failures: Easynews 500 gives upstream_unavailable", () => {
  setup({ route: (req) => (isSearch(req) ? { status: 500, body: "boom" } : undefined) });
  const res = plugin.handle(movieReq);
  assert.equal(res.status, 502);
  assert.equal(res.body.error.code, "upstream_unavailable");
  assertClean(res);
});

test("failures: a fetch that throws a timeout gives upstream_unavailable", () => {
  setup({
    route: () => {
      throw new Error("request timed out");
    },
  });
  const res = plugin.handle(movieReq);
  // 504 since a87cb72 (a search timeout answers 504, it used to be 502).
  assert.equal(res.status, 504);
  assert.equal(res.body.error.code, "upstream_unavailable");
  assertClean(res);
});

test("failures: Easynews 429 gives rate_limited with a retry hint", () => {
  setup({ route: (req) => (isSearch(req) ? { status: 429, body: "" } : undefined) });
  const res = plugin.handle(movieReq);
  assert.equal(res.status, 429);
  assert.equal(res.body.error.code, "rate_limited");
  assert.equal(res.body.error.retryAfterSeconds, 30);
});

test("failures: an HTML page instead of JSON is reported as an auth problem", () => {
  setup({ route: (req) => (isSearch(req) ? { status: 200, body: "<html>login</html>" } : undefined) });
  const res = plugin.handle(movieReq);
  assert.equal(res.body.error.code, "auth");
  assertClean(res);
});

test("health and test report not configured without a username or password", () => {
  for (const opts of [{ settings: { username: "" } }, { password: "" }]) {
    setup(opts);
    const health = plugin.handle({ method: "GET", path: "/ether/health" });
    assert.equal(health.status, 200);
    assert.equal(health.body.status, "attention");
    const test = plugin.handle({ method: "GET", path: "/ether/test" });
    assert.equal(test.body.ok, false);
    assert.match(test.body.message, /username and password/);
    assert.equal(fake.requests.length, 0);
  }
  setup();
  assert.equal(plugin.handle({ method: "GET", path: "/ether/health" }).body.status, "ok");
});

test("search with no credentials returns no streams and makes no request", () => {
  setup({ password: "" });
  assert.deepEqual(plugin.handle(movieReq), { status: 200, body: { streams: [] } });
  assert.equal(fake.requests.length, 0);
});

test("an IMDb id without a title is resolved through Cinemeta and cached in kv", () => {
  const cinemeta = (req: { url: string }) =>
    req.url.startsWith("https://v3-cinemeta.strem.io/meta/movie/tt0000001.json")
      ? { status: 200, body: fixtureText("cinemeta-blue-harbor") }
      : undefined;
  setup({ route: searchRoute([{ when: () => true, fixture: "movie-search" }], cinemeta) });
  const req = { method: "GET", path: "/stream/movie/tt0000001.json" };

  const res = plugin.handle(req);
  assert.equal(res.status, 200);
  assert.equal(res.body.streams.length, 2);
  const cinemetaCalls = () => fake.requests.filter((r) => r.url.includes("cinemeta")).length;
  assert.equal(cinemetaCalls(), 1);
  const cached = JSON.parse(fake.kv.get("imdb:tt0000001") as string);
  assert.equal(cached.title, "Blue Harbor");
  assert.equal(cached.year, 2015);
  // The search query used the resolved title and year.
  const searchUrl = new URL(fake.requests.find(isSearch)!.url);
  assert.equal(searchUrl.searchParams.get("gps"), "Blue Harbor 2015");

  // A later request, after the search cache has expired, does not ask Cinemeta again.
  mock.timers.tick(TTL_MS + 1000);
  plugin.handle(req);
  assert.equal(cinemetaCalls(), 1);
});

test("an IMDb id Cinemeta cannot resolve gives an empty answer", () => {
  setup({ route: (req) => (req.url.includes("cinemeta") ? { status: 404, body: "" } : undefined) });
  const res = plugin.handle({ method: "GET", path: "/stream/movie/tt0000009.json" });
  assert.deepEqual(res, { status: 200, body: { streams: [] } });
});
