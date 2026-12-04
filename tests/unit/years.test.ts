import { test } from "node:test";
import assert from "node:assert/strict";
import { _internals as I } from "../../src/plugin.ts";

test("yearHits finds year-like numbers with their position", () => {
  assert.deepEqual(I.yearHits("Blade.Runner.1982.2007.Final.Cut"), [
    { year: 1982, index: 13 },
    { year: 2007, index: 18 },
  ]);
  assert.deepEqual(I.yearHits(""), []);
  assert.deepEqual(I.yearHits("No year here 720p"), []);
});

test("yearHits ignores numbers inside longer digit runs and out-of-range numbers", () => {
  assert.deepEqual(I.yearHits("x264 12345 1899 2030"), []);
});

const titleCtx: Array<[string, number | undefined, number[]]> = [
  ["1917", 2019, []], // outside the 1920-2029 year range, so never a year hit
  ["2012", 2009, [2012]],
  ["Wonder Woman 1984", 2020, [1984]],
  ["Blade Runner 2049", 2017, []], // 2049 is outside the year range too
  ["Blade Runner 1982", 1982, []], // trailing year equal to the request year is the year
  ["Blade Runner", 1982, []],
  ["1984", 1984, [1984]], // the whole title, even if equal to the year
  ["Сталкер 1979", 1979, []],
  ["Wonder Woman 1984", undefined, [1984]],
];
for (const [title, year, nums] of titleCtx) {
  test(`yearContextFromTitle(${JSON.stringify(title)}, ${year}) -> title numbers ${JSON.stringify(nums)}`, () => {
    const ctx = I.yearContextFromTitle(title, year);
    assert.equal(ctx.year, year);
    assert.deepEqual(ctx.titleNumbers, nums);
  });
}

test("yearContextFromPhrase: a lone number is the year when none is known", () => {
  assert.deepEqual(I.yearContextFromPhrase("Blade Runner 1982"), { year: 1982, titleNumbers: [] });
});

test("yearContextFromPhrase: with several numbers the last is the year", () => {
  assert.deepEqual(I.yearContextFromPhrase("Wonder Woman 1984 2020"), { year: 2020, titleNumbers: [1984] });
});

test("yearContextFromPhrase: a known year pops only a trailing match", () => {
  assert.deepEqual(I.yearContextFromPhrase("Wonder Woman 1984 2020", 2020), { year: 2020, titleNumbers: [1984] });
  assert.deepEqual(I.yearContextFromPhrase("Wonder Woman 1984", 2020), { year: 2020, titleNumbers: [1984] });
  assert.deepEqual(I.yearContextFromPhrase("Some Movie", undefined), { titleNumbers: [] });
});

test("releaseYear without context is the first year-like number", () => {
  assert.equal(I.releaseYear("Blade.Runner.1982.2007.Final.Cut")?.year, 1982);
  assert.equal(I.releaseYear("No.Year.Here.1080p"), null);
});

test("releaseYear skips the title's own numbers, each once", () => {
  const ctx = { year: 2020, titleNumbers: [1984] };
  assert.equal(I.releaseYear("Wonder.Woman.1984.2020.1080p", ctx)?.year, 2020);
  assert.equal(I.releaseYear("Wonder.Woman.1984.1080p", ctx), null);
  // Skipped once only: a second 1984 is then a release year.
  assert.equal(I.releaseYear("Wonder.Woman.1984.1984.1080p", ctx)?.year, 1984);
});

test("releaseYear: a title that is a year ('1917') still finds the release year after it", () => {
  const ctx = I.yearContextFromTitle("1917", 2019);
  assert.equal(I.releaseYear("1917.2019.1080p.BluRay.x264.mkv", ctx)?.year, 2019);
});

test("withoutReleaseYears removes release years but keeps the title's numbers", () => {
  const ctx = { year: 2020, titleNumbers: [1984] };
  assert.equal(I.withoutReleaseYears("wonder woman 1984 2020", ctx), "wonder woman 1984");
  assert.equal(I.withoutReleaseYears("blade runner 1982"), "blade runner");
  assert.equal(I.withoutReleaseYears("no year"), "no year");
});

const torrentTitles: Array<[string, { title: string; year?: number }, number[]?]> = [
  ["The.Matrix.1999.1080p.BluRay.x264.mkv", { title: "The.Matrix", year: 1999 }],
  ["Some.Movie.1080p.WEB-DL.mkv", { title: "Some.Movie", year: undefined }],
  ["Movie.Name.S01E02.720p.mkv", { title: "Movie.Name", year: undefined }],
];
for (const [name, want] of torrentTitles) {
  test(`parseTorrentTitle(${name})`, () => {
    assert.deepEqual(I.parseTorrentTitle(name), want);
  });
}

test("parseTorrentTitle with a title year and a release year", () => {
  const ctx = I.yearContextFromTitle("Wonder Woman 1984", 2020);
  const r = I.parseTorrentTitle("Wonder.Woman.1984.2020.1080p.BluRay.x264.mkv", ctx);
  assert.equal(r.year, 2020);
  assert.equal(r.title, "Wonder.Woman.1984");
});

test("parseTorrentTitle: the title '2012' is not mistaken for a release year", () => {
  const ctx = I.yearContextFromTitle("2012", 2009);
  const r = I.parseTorrentTitle("2012.2009.1080p.BluRay.x264.mkv", ctx);
  assert.equal(r.year, 2009);
  assert.equal(r.title, "2012");
});
