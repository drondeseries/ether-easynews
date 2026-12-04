// Regression tests for upstream PR #2 (0f6113b). They use only handle() and the
// fake host, so they also run against the plugin from before that PR:
//   EASYNEWS_PLUGIN=/path/to/old/plugin.ts node --test tests/pipeline/regressions.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { installFakeEther } from "../helpers/fake-ether.ts";
import { PLUGIN_PATH } from "../helpers/plugin-path.ts";
import { releaseNames, searchRoute } from "../helpers/easynews.ts";

const plugin = await import(PLUGIN_PATH);

const episodeRoute = searchRoute([
  { when: (q) => /2019/.test(q), fixture: "episode-with-year" },
  { when: () => true, fixture: "episode-plain" },
]);

function episode(shape: "flat" | "nested") {
  installFakeEther({ route: episodeRoute, fetchManyShape: shape });
  // Ether sends the show's first-air year (2019), not the episode's.
  return plugin.handle({
    method: "GET",
    path: "/stream/series/tt0000002:2:3.json",
    query: { title: "Pine Valley", year: "2019" },
  });
}

test("episode search finds the file with and without the show year, drops other episodes and packs", () => {
  const res = episode("flat");
  assert.equal(res.status, 200);
  assert.deepEqual(releaseNames(res), [
    "Pine.Valley.2019.S02E03.720p.HDTV.x264.mkv",
    "Pine.Valley.S02E03.1080p.WEB-DL.x264.mkv",
  ]);
});

// Extra terms make the plugin send two queries, which goes through http.fetchMany.
function fanout(shape: "flat" | "nested") {
  const fake = installFakeEther({
    route: searchRoute([{ when: () => true, fixture: "movie-search" }]),
    fetchManyShape: shape,
    settings: { extraTerms: "WEB-DL" },
  });
  const res = plugin.handle({
    method: "GET",
    path: "/stream/movie/tt0000001.json",
    query: { title: "Blue Harbor", year: "2015" },
  });
  return { res, fake };
}

test("fetchMany answered flat or nested gives the same streams", () => {
  const flat = fanout("flat");
  const nested = fanout("nested");
  assert.equal(flat.fake.requests.length, 2, "expected a two-query fan-out");
  assert.ok(flat.res.body.streams?.length > 0, "flat shape returned no streams");
  assert.deepEqual(releaseNames(nested.res), releaseNames(flat.res));
});

test("a title with a year in it (Wonder Woman 1984) matches its own release", () => {
  installFakeEther({ route: searchRoute([{ when: () => true, fixture: "wonder-woman-1984" }]) });
  const res = plugin.handle({
    method: "GET",
    path: "/stream/movie/tt0000003.json",
    query: { title: "Wonder Woman 1984", year: "2020" },
  });
  assert.equal(res.status, 200);
  assert.deepEqual(releaseNames(res), ["Wonder.Woman.1984.2020.1080p.WEB-DL.x264.mkv"]);
});

test("a title with a middle dot (WALL·E) matches a WALL-E release", () => {
  installFakeEther({ route: searchRoute([{ when: () => true, fixture: "wall-e" }]) });
  const res = plugin.handle({
    method: "GET",
    path: "/stream/movie/tt0000004.json",
    query: { title: "WALL·E", year: "2008" },
  });
  assert.equal(res.status, 200);
  assert.deepEqual(releaseNames(res), ["WALL-E.2008.1080p.BluRay.x264.mkv"]);
});

test("reposts of the same release (same name, same size to the MB) collapse to one stream", () => {
  installFakeEther({ route: searchRoute([{ when: () => true, fixture: "reposts" }]) });
  const res = plugin.handle({
    method: "GET",
    path: "/stream/movie/tt0000001.json",
    query: { title: "Blue Harbor", year: "2015" },
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.streams.length, 1);
});
