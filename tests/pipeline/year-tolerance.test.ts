import { test } from "node:test";
import assert from "node:assert/strict";
import { installFakeEther } from "../helpers/fake-ether.ts";
import { PLUGIN_PATH } from "../helpers/plugin-path.ts";
import { isSearch } from "../helpers/easynews.ts";
const plugin = await import(PLUGIN_PATH);

let n = 0;
const row = (fn: string, size = 3e9) => ({ hash: "h" + (++n), id: "i" + n, fn, extension: ".mkv", size, runtime: 6000, type: "VIDEO", timestamp: 1700000000 + n, sig: "s" + n, subject: "x", poster: "p" });
const body = (rows: Array<string | [string, number]>) => JSON.stringify({ downURL: "https://dl.example/dl", dlFarm: "f", dlPort: "443", sid: "SID", numPages: 1, data: rows.map((x) => (typeof x === "string" ? row(x) : row(x[0], x[1]))) });
function run(rows: Array<string | [string, number]>, req: any) {
  installFakeEther({ route: (r) => (isSearch(r) ? { status: 200, body: body(rows) } : undefined) });
  const res = plugin.handle(req);
  return (res.body.streams || []).map((s: any) => s.ether.releaseName) as string[];
}
const mv = (title: string, year: string) => ({ method: "GET", path: "/stream/movie/tt1.json", query: { title, year } });
const ep = (s: number, e: number, title = "Pine Valley", year?: string) => ({ method: "GET", path: `/stream/series/tt1:${s}:${e}.json`, query: { title, ...(year ? { year } : {}) } });
const finds = (name: string, title: string, year: string) => run([name], mv(title, year)).length === 1;

// Positive: a movie release one year off still matches.
test("movie 2019 request finds a 2020 release", () => assert.ok(finds("Blue.Harbor.2020.1080p.WEB-DL.x264.mkv", "Blue Harbor", "2019")));
test("movie 2019 request finds a 2018 release", () => assert.ok(finds("Blue.Harbor.2018.1080p.WEB-DL.x264.mkv", "Blue Harbor", "2019")));
test("movie exact year still matches", () => assert.ok(finds("Blue.Harbor.2019.1080p.WEB-DL.x264.mkv", "Blue Harbor", "2019")));
test("movie with a title number and a release year one off still matches", () => {
  assert.ok(finds("Wonder.Woman.1984.2021.1080p.WEB-DL.x264.mkv", "Wonder Woman 1984", "2020"));
});
test("exact year wins: only the 2019 row is listed when 2018, 2019 and 2020 rows exist", () => {
  const names = run([["Blue.Harbor.2020.1080p.x264.mkv", 9e9], ["Blue.Harbor.2019.1080p.x264.mkv", 2e9], ["Blue.Harbor.2018.1080p.x264.mkv", 8e9]], mv("Blue Harbor", "2019"));
  assert.deepEqual(names, ["Blue.Harbor.2019.1080p.x264.mkv"]);
});
test("a year-less bare name still matches", () => assert.ok(finds("Blue.Harbor.1080p.WEB-DL.x264.mkv", "Blue Harbor", "2019")));
test("sortCandidates ranks an exact-year candidate ahead of a larger one-off candidate", () => {
  const c = (hash: string, size: number, yearNear?: boolean) => ({ hash, size, postedEpoch: 1, yearNear }) as any;
  assert.deepEqual(plugin._internals.sortCandidates([c("near", 9, true), c("exact", 1)], "size").map((x: any) => x.hash), ["exact", "near"]);
  assert.deepEqual(plugin._internals.sortCandidates([c("near", 9, true), c("exact", 1)], "newest").map((x: any) => x.hash), ["exact", "near"]);
});

// Negative: a wrong film is worse than no result.
test("movie 2019 request rejects 2017 and 2021 releases", () => {
  assert.equal(finds("Blue.Harbor.2017.1080p.WEB-DL.x264.mkv", "Blue Harbor", "2019"), false);
  assert.equal(finds("Blue.Harbor.2021.1080p.WEB-DL.x264.mkv", "Blue Harbor", "2019"), false);
});
test("remakes far apart never cross", () => {
  const pairs: Array<[string, string, string, string]> = [
    ["Scarface", "1983", "Scarface.1932.1080p.BluRay.x264.mkv", "Scarface.1983.1080p.BluRay.x264.mkv"],
    ["Dune", "2021", "Dune.1984.1080p.BluRay.x264.mkv", "Dune.2021.1080p.BluRay.x264.mkv"],
    ["Blade Runner", "1982", "Blade.Runner.2049.2017.1080p.BluRay.x264.mkv", "Blade.Runner.1982.1080p.BluRay.x264.mkv"],
    ["Planet of the Apes", "1968", "Planet.of.the.Apes.2001.1080p.BluRay.x264.mkv", "Planet.of.the.Apes.1968.1080p.BluRay.x264.mkv"],
  ];
  for (const [title, year, other, own] of pairs) {
    assert.deepEqual(run([other, own], mv(title, year)), [own], `${title} ${year}`);
  }
  assert.equal(finds("Scarface.1983.1080p.BluRay.x264.mkv", "Scarface", "1932"), false);
  assert.equal(finds("Dune.2021.1080p.BluRay.x264.mkv", "Dune", "1984"), false);
  assert.equal(finds("Planet.of.the.Apes.1968.1080p.BluRay.x264.mkv", "Planet of the Apes", "2001"), false);
});
test("a one-off year does not rescue a wrong title", () => assert.equal(finds("Other.Harbor.2020.1080p.x264.mkv", "Blue Harbor", "2019"), false));

// Series: no tolerance; a year after the episode marker is an air year.
test("episode with a later air year after the marker is found", () => {
  assert.equal(run(["Pine.Valley.S05E03.2019.1080p.WEB.x264.mkv"], ep(5, 3, "Pine Valley", "2008")).length, 1);
  assert.equal(run(["Pine.Valley.2008.S05E03.1080p.WEB.x264.mkv"], ep(5, 3, "Pine Valley", "2008")).length, 1);
  assert.equal(run(["Pine.Valley.S05.E03.2019.1080p.WEB.x264.mkv"], ep(5, 3, "Pine Valley", "2008")).length, 1);
});
test("series gets no year tolerance before the marker", () => {
  assert.equal(run(["Pine.Valley.2009.S05E03.1080p.WEB.x264.mkv"], ep(5, 3, "Pine Valley", "2008")).length, 0);
  assert.equal(run(["Pine.Valley.2007.S05E03.1080p.WEB.x264.mkv"], ep(5, 3, "Pine Valley", "2008")).length, 0);
});
test("a reboot year before the marker is still rejected", () => {
  assert.equal(run(["Pine.Valley.(2024).S01E01.1080p.WEB.x264.mkv"], ep(1, 1, "Pine Valley", "2005")).length, 0);
});
test("a later air year does not rescue a wrong episode", () => {
  assert.equal(run(["Pine.Valley.S05E04.2019.1080p.WEB.x264.mkv"], ep(5, 3, "Pine Valley", "2008")).length, 0);
});

// Apostrophes.
test("apostrophe in the request matches Don.t, Dont and Don't releases", () => {
  for (const q of ["Don't Look Up", "Don’t Look Up", "Dont Look Up"]) {
    for (const rel of ["Don.t.Look.Up.2021.1080p.WEB.x264.mkv", "Dont.Look.Up.2021.1080p.WEB.x264.mkv", "Don't.Look.Up.2021.1080p.WEB.x264.mkv"]) {
      if (q === "Dont Look Up" && rel.startsWith("Don.t")) continue; // not recoverable without the apostrophe in the request
      assert.ok(finds(rel, q, "2021"), `${q} vs ${rel}`);
    }
  }
});
test("apostrophe handling does not match a different title", () => {
  assert.equal(finds("Don.Look.Down.2021.1080p.WEB.x264.mkv", "Don't Look Up", "2021"), false);
  assert.equal(finds("Don.t.Look.Up.2015.1080p.WEB.x264.mkv", "Don't Look Up", "2021"), false);
});

// A film whose TITLE is a year: the title number is never the release year, and +-1 must not
// let the title number pass for a neighbouring release year.
test("numeric titles: exact and one-off release years match", () => {
  assert.ok(finds("2012.2009.1080p.BluRay.x264.mkv", "2012", "2009"));
  assert.ok(finds("2012.2010.1080p.BluRay.x264.mkv", "2012", "2009"));
  assert.ok(finds("1917.2019.1080p.BluRay.x264.mkv", "1917", "2019"));
  assert.ok(finds("1917.2020.1080p.BluRay.x264.mkv", "1917", "2019"));
  assert.ok(finds("1941.1979.1080p.BluRay.x264.mkv", "1941", "1979"));
  assert.ok(finds("2046.2004.1080p.BluRay.x264.mkv", "2046", "2004"));
});
test("numeric titles: a release labelled with the neighbouring title number is not this film", () => {
  assert.equal(finds("2011.2009.1080p.BluRay.x264.mkv", "2012", "2009"), false);
  assert.equal(finds("2013.2009.1080p.BluRay.x264.mkv", "2012", "2009"), false);
  assert.equal(finds("2012.2011.1080p.BluRay.x264.mkv", "2012", "2009"), false);
  assert.equal(finds("2012.2013.1080p.BluRay.x264.mkv", "2012", "2009"), false);
  assert.equal(finds("1918.2019.1080p.BluRay.x264.mkv", "1917", "2019"), false);
  assert.equal(finds("1917.2021.1080p.BluRay.x264.mkv", "1917", "2019"), false);
  assert.equal(finds("2047.2004.1080p.BluRay.x264.mkv", "2046", "2004"), false);
});
test("numeric titles: a year-less release named only with the title number", () => {
  assert.ok(finds("2012.1080p.BluRay.x264.mkv", "2012", "2009"));
  assert.equal(finds("2011.1080p.BluRay.x264.mkv", "2012", "2009"), false);
});
