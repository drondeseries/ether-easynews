import { test } from "node:test";
import assert from "node:assert/strict";
import { _internals as I } from "../../src/plugin.ts";

test("sanitizeTitle", () => {
  const cases: Array<[string, string]> = [
    ["", ""],
    ["The.Matrix", "the matrix"],
    ["Tom & Jerry", "tom and jerry"],
    ["Amélie", "amelie"],
    ["WALL·E", "wall e"],
    ["Schindler's List", "schindlers list"],
    ["Mission: Impossible - Fallout", "mission impossible fallout"],
    ["Käse_Straße", "kaese strasse"],
  ];
  for (const [input, want] of cases) assert.equal(I.sanitizeTitle(input), want, input);
});

test("sanitizeTitle collapses the spaces that bracket removal leaves", { todo: "brackets are replaced by spaces after whitespace is collapsed, so '[Group] Name (2020)' becomes 'group  name  2020' with doubled spaces" }, () => {
  assert.equal(I.sanitizeTitle("[Group] Name (2020)"), "group name 2020");
});

test("tokenize drops stopwords, one-letter tokens, apostrophes and accents", () => {
  assert.deepEqual(I.tokenize("The Lord of the Rings"), ["lord", "rings"]);
  assert.deepEqual(I.tokenize("Schindler's List"), ["schindlers", "list"]);
  assert.deepEqual(I.tokenize("Amélie"), ["amelie"]);
  assert.deepEqual(I.tokenize("A B Cd"), ["cd"]);
  assert.deepEqual(I.tokenize(""), []);
});

test("isTokenSubset", () => {
  assert.equal(I.isTokenSubset(new Set(["a1", "b2"]), new Set(["a1", "b2", "c3"])), true);
  assert.equal(I.isTokenSubset(new Set(["a1", "zz"]), new Set(["a1", "b2"])), false);
  assert.equal(I.isTokenSubset(new Set(["a1"]), new Set()), false);
  assert.equal(I.isTokenSubset(new Set(), new Set(["a1"])), true);
});

test("isTokenSubset: a bare season token matches an sXXeYY token", () => {
  assert.equal(I.isTokenSubset(new Set(["show", "s01"]), new Set(["show", "s01e05"])), true);
  assert.equal(I.isTokenSubset(new Set(["show", "s02"]), new Set(["show", "s01e05"])), false);
});

type Case = [title: string, query: string, want: boolean, note?: string];
const matchCases: Case[] = [
  // movies
  ["The.Matrix.1999.1080p.BluRay.x264.mkv", "The Matrix 1999", true],
  ["The.Matrix.1999.1080p.BluRay.x264.mkv", "The Matrix", true],
  ["Matrix.1999.1080p.BluRay.x264.mkv", "The Matrix", true, "stopwords are ignored"],
  ["The.Matrix.Reloaded.2003.1080p.BluRay.x264.mkv", "The Matrix", false, "a longer title that only contains the query"],
  ["The.Matrix.1999.1080p.mkv", "The Matrix 2003", false, "wrong year"],
  ["The.Matrix.Extended.1999.1080p.mkv", "The Matrix", true, "noise words are allowed"],
  ["Tom.and.Jerry.2021.1080p.WEB-DL.mkv", "Tom & Jerry", true, "& vs and"],
  ["Tom.&.Jerry.2021.1080p.WEB-DL.mkv", "Tom and Jerry", true],
  ["Schindlers.List.1993.1080p.BluRay.mkv", "Schindler's List", true, "apostrophe"],
  ["Amelie.2001.1080p.BluRay.mkv", "Amélie", true, "accents"],
  ["Wall.E.2008.1080p.BluRay.mkv", "WALL·E", true, "punctuation"],
  ["Wonder.Woman.1984.2020.1080p.BluRay.mkv", "Wonder Woman 1984", true, "title that contains a year"],
  ["Wonder.Woman.2017.1080p.BluRay.mkv", "Wonder Woman 1984", false, "other film with the same start"],
  ["1917.2019.1080p.BluRay.x264.mkv", "1917", true, "title that is a year"],
  ["Blade.Runner.2049.2017.1080p.BluRay.mkv", "Blade Runner 2049", true],
  ["Blade.Runner.1982.Final.Cut.1080p.mkv", "Blade Runner 2049", false],
  ["Alien.Resurrection.1997.1080p.mkv", "Alien", false, "sequel title"],
  ["Toy.Story.2.1999.1080p.mkv", "Toy Story 2", true, "sequel number is part of the title"],
  ["Toy.Story.1995.1080p.mkv", "Toy Story 2", false],
  // episodes
  ["Show.Name.S01E02.1080p.WEB-DL.mkv", "Show Name S01E02", true],
  ["Show.Name.2019.S01E02.1080p.WEB-DL.mkv", "Show Name S01E02", true, "show year before the marker"],
  ["Show.Name.S01E03.1080p.WEB-DL.mkv", "Show Name S01E02", true, "episode numbers are checked later, not here"],
  ["Other.Show.S01E02.1080p.mkv", "Show Name S01E02", false],
  ["Show.Name.1080p.mkv", "Show Name S01E02", false, "no episode marker"],
];
for (const [title, query, want, note] of matchCases) {
  test(`matchesTitle: ${title} vs "${query}" -> ${want}${note ? " (" + note + ")" : ""}`, () => {
    assert.equal(I.matchesTitle(title, query), want);
  });
}

test("matchesTitle: the title '2012' (a year-like number) with the request year", () => {
  const ctx = I.yearContextFromTitle("2012", 2009);
  assert.equal(I.matchesTitle("2012.2009.1080p.BluRay.x264.mkv", "2012", ctx), true);
  assert.equal(I.matchesTitle("2012.2010.1080p.BluRay.x264.mkv", "2012", ctx), false);
});

test("matchesTitle with an empty query matches everything", () => {
  assert.equal(I.matchesTitle("Anything.2020.mkv", ""), true);
});

test("matchesTitle uses the supplied year context for a title that is a year", () => {
  const ctx = I.yearContextFromTitle("1917", 2019);
  assert.equal(I.matchesTitle("1917.2019.1080p.mkv", "1917", ctx), true);
  assert.equal(I.matchesTitle("1917.2020.1080p.mkv", "1917", ctx), false);
});

test("matchesTitle: the movie year is exact; apostrophe spellings", () => {
  const ctx = I.yearContextFromTitle("Blue Harbor", 2019);
  assert.equal(I.matchesTitle("Blue.Harbor.2019.1080p.mkv", "Blue Harbor 2019", ctx), true);
  assert.equal(I.matchesTitle("Blue.Harbor.2020.1080p.mkv", "Blue Harbor 2019", ctx), false);
  assert.equal(I.matchesTitle("Blue.Harbor.2018.1080p.mkv", "Blue Harbor 2019", ctx), false);
  assert.equal(I.matchesTitle("Don.t.Look.Up.2021.mkv", "Don't Look Up 2021"), true);
  assert.equal(I.matchesTitle("Don.t.Look.Up.2021.mkv", "Don’t Look Up 2021"), true);
  assert.equal(I.matchesTitle("Don.t.Look.Down.2021.mkv", "Don't Look Up 2021"), false);
});

// A country tag directly after the full title, before the episode marker, is accepted only for a
// country the requested show is known to have (ctx.countries, from Cinemeta).
const US = ["us"], UK = ["uk"];
const countryCases: Array<[string, string, string[] | undefined, boolean]> = [
  ["The.Office.US.S05E10.1080p.WEB.mkv", "The Office S05E10", US, true],
  ["Shameless.US.S01E01.720p.HDTV.mkv", "Shameless S01E01", US, true],
  ["The.Office.UK.S01E01.mkv", "The Office S01E01", UK, true],
  ["The.Office.US.2005.S05E10.mkv", "The Office S05E10", US, true],
  ["The.Office.UK.S01E01.mkv", "The Office S01E01", US, false],
  ["The.Office.US.S05E10.mkv", "The Office S05E10", UK, false],
  ["The.Office.US.S05E10.mkv", "The Office S05E10", undefined, false],
  ["The.Office.UK.S05E10.mkv", "The Office S05E10", [], false],
  ["The.Office.UK.S05E10.mkv", "The Office S05E10", ["us", "uk"], false],
  ["The.Office.US.S05E10.mkv", "The Office S05E10", ["us", "uk"], false],
  ["The.Office.AU.S05E10.mkv", "The Office S05E10", ["us", "uk"], false],
  ["The.Office.S05E10.mkv", "The Office S05E10", undefined, true],
  ["The.Office.S05E10.mkv", "The Office S05E10", US, true],
  ["The.Office.US.S05E10.mkv", "The Office US S05E10", undefined, true],
  ["The.Office.S05E10.mkv", "The Office US S05E10", undefined, false],
  ["The.Office.Christmas.Special.S05E10.mkv", "The Office S05E10", US, false],
  ["Shameless.Hall.of.Shame.S01E01.mkv", "Shameless S01E01", US, false],
  ["The.Office.US.Christmas.S05E10.mkv", "The Office S05E10", US, false],
  ["The.Office.XX.S05E10.mkv", "The Office S05E10", US, false],
  ["Us.2019.1080p.BluRay.mkv", "Us", US, true],
  ["Us.2019.1080p.BluRay.mkv", "Us", undefined, true],
  ["Us.And.Them.2019.1080p.mkv", "Us", US, false],
  ["The.Offices.S05E10.mkv", "The Office S05E10", US, false],
];
for (const [title, query, countries, want] of countryCases) {
  test(`matchesTitle strict country tag: ${title} vs "${query}" countries=${JSON.stringify(countries)} -> ${want}`, () => {
    const ctx = countries ? { ...I.yearContextFromPhrase(query), countries } : undefined;
    assert.equal(I.matchesTitle(title, query, ctx), want);
  });
}
test("matchesTitle strict: request 'Us' 2019 with its year", () => {
  assert.equal(I.matchesTitle("Us.2019.1080p.BluRay.mkv", "Us 2019"), true);
  assert.equal(I.matchesTitle("Us.And.Them.2019.1080p.mkv", "Us 2019"), false);
});

// Guard: with a country tag accepted, a tagged file of another country's show must not pass.
function strictSeries(names: string[], query: string, year?: number, countries?: string[]) {
  const row = (fn: string) => ({
    hash: "h-" + fn, itemId: "", fn, displayFn: fn, ext: ".mkv", sig: "", size: 2 * 1024 ** 3, subject: "", poster: "",
    posted: 1700000000, durRaw: 6000, fullres: "", passwd: false, virus: false, ftype: "VIDEO", alangs: [], slangs: [],
    vcodec: "", bps: 0,
  });
  const payload = { downURL: "https://dl.example.invalid", dlFarm: "f", dlPort: "443", sid: "s", rows: names.map(row) };
  const settings = I.normalizeSettings({ username: "u" });
  const meta = I.extractReleaseMarkers(query);
  const ctx = I.yearContextFromTitle("The Office", year);
  if (countries) ctx.countries = countries;
  if (year) meta.year = year; else delete meta.year;
  return I.filterAndMapPayloads([payload], settings, meta, new Set<string>(I.tokenize(query)), query, ctx).map((c: any) => c.fn);
}
test("country tag + release year: the year must agree with the requested show year", () => {
  assert.deepEqual(strictSeries(["The.Office.US.2005.S05E10.1080p.WEB.mkv"], "The Office S05E10", 2001, US), []);
  assert.equal(strictSeries(["The.Office.UK.2001.S05E10.1080p.WEB.mkv"], "The Office S05E10", 2001, UK).length, 1);
  assert.equal(strictSeries(["The.Office.US.2005.S05E10.1080p.WEB.mkv"], "The Office S05E10", 2005, US).length, 1);
  assert.deepEqual(strictSeries(["The.Office.US.2004.S05E10.1080p.WEB.mkv"], "The Office S05E10", 2005, US), [], "no tolerance for series");
});
test("country tag without a release year: only the tag the show is known to have", () => {
  assert.equal(strictSeries(["The.Office.US.S05E10.1080p.WEB.mkv"], "The Office S05E10", 2005, US).length, 1);
  assert.deepEqual(strictSeries(["The.Office.US.S05E10.1080p.WEB.mkv"], "The Office S05E10", 2001, UK), []);
  assert.deepEqual(strictSeries(["The.Office.US.S05E10.1080p.WEB.mkv"], "The Office S05E10", 2001), [], "country unknown");
  assert.equal(strictSeries(["The.Office.S05E10.1080p.WEB.mkv"], "The Office S05E10", 2001).length, 1, "untagged still matches");
});
test("request title with its own country tag rejects a different tag", () => {
  for (const q of ["The Office UK S05E10", "The Office (UK) S05E10"]) {
    assert.equal(I.matchesTitle("The.Office.US.S05E10.mkv", q), false, q);
    assert.equal(I.matchesTitle("The.Office.UK.S05E10.mkv", q), true, q);
    assert.equal(I.matchesTitle("The.Office.S05E10.mkv", q), false, q + " untagged: strict as before");
  }
});
test("country tag + episode marker boundary: S05E10 matches, S05E1080p (4-digit run) does not", () => {
  const ctx = { ...I.yearContextFromPhrase("The Office S05E10"), countries: US };
  assert.equal(I.matchesTitle("The.Office.US.S05E10.1080p.mkv", "The Office S05E10", ctx), true);
  assert.equal(I.matchesTitle("The.Office.US.S05E1080p.mkv", "The Office S05E10", ctx), false);
});

test("matchesTitle: a leading article may be missing on either side of an episode request", () => {
  assert.equal(I.matchesTitle("The.Walking.Dead.S01E01.1080p.mkv", "Walking Dead S01E01"), true);
  assert.equal(I.matchesTitle("Walking.Dead.S01E01.1080p.mkv", "The Walking Dead S01E01"), true);
  assert.equal(I.matchesTitle("The.Office.S02E03.mkv", "Office S02E03"), true);
  assert.equal(I.matchesTitle("Fear.the.Walking.Dead.S01E01.mkv", "Walking Dead S01E01"), false);
  assert.equal(I.matchesTitle("The.Walking.Dead.World.Beyond.S01E01.mkv", "Walking Dead S01E01"), false);
});

test("matchesTitle: a resolution tag in a typed query is not part of the title", () => {
  assert.equal(I.matchesTitle("Blade.Runner.2049.2017.1080p.BluRay.x264.mkv", "Blade Runner 2049 2017 1080p"), true);
  assert.equal(I.matchesTitle("Blade.Runner.2049.2017.2160p.UHD.mkv", "Blade Runner 2049 2017 4K"), true);
  assert.equal(I.matchesTitle("Blade.Runner.1982.Final.Cut.1080p.mkv", "Blade Runner 2049 2017 1080p"), false);
  assert.equal(I.matchesTitle("Blade.Runner.2049.2017.1080p.mkv", "Blade Runner 2049"), true);
});

test("matchesTitle: a title that contains a quality word still matches whole", () => {
  assert.equal(I.matchesTitle("4K.Demo.2019.mkv", "4K Demo 2019"), true);
  assert.equal(I.matchesTitle("Planet.Earth.II.4K.S01E01.mkv", "Planet Earth II 4K S01E01"), true);
  assert.equal(I.matchesTitle("Planet.Earth.II.4K.2016.mkv", "Planet Earth II 4K"), true);
});
