import { test } from "node:test";
import assert from "node:assert/strict";
import { _internals as I } from "../../src/plugin.ts";

const base = {
  stripStopwords: false,
} as any;

test("sanitizeOutboundQuery", () => {
  const cases: Array<[string, string]> = [
    ["Schindler's List", "Schindlers List"],
    ["Mission: Impossible", "Mission Impossible"],
    ["What If...?", "What If..."],
    ["Tom & Jerry", "Tom Jerry"],
    ["Spider-Man", "Spider-Man"],
    ["Show - Part 1", "Show Part 1"],
    ["  lots   of   space ", "lots of space"],
    ["(Parens) [and] {braces}", "Parens and braces"],
    ["", ""],
  ];
  for (const [input, want] of cases) assert.equal(I.sanitizeOutboundQuery(input), want, input);
});

test("stripStopwordsFromQuery", () => {
  assert.equal(I.stripStopwordsFromQuery("The Lord of the Rings"), "Lord Rings");
  assert.equal(I.stripStopwordsFromQuery("The Matrix"), "The Matrix", "a single remaining word keeps the original");
  assert.equal(I.stripStopwordsFromQuery("The Office"), "The Office", "keeps the query when fewer than two words would remain");
  assert.equal(I.stripStopwordsFromQuery("Up"), "Up");
});

test("alternativeTitles", () => {
  assert.deepEqual(I.alternativeTitles("Walking Dead"), ["The Walking Dead"]);
  assert.deepEqual(I.alternativeTitles("walking dead"), ["The Walking Dead"], "case-insensitive");
  assert.deepEqual(I.alternativeTitles("Nothing Special"), []);
  assert.deepEqual(I.alternativeTitles(""), []);
  assert.deepEqual(I.alternativeTitles("Fast X"), ["Fast and Furious 10"], "an alias equal to the title is skipped");
});

test("spellingVariants", () => {
  assert.deepEqual(I.spellingVariants("Amélie"), ["Amelie"]);
  assert.deepEqual(I.spellingVariants("Plain"), []);
  assert.deepEqual(I.spellingVariants(""), []);
  const v = I.spellingVariants("Bjørn Åse");
  assert.ok(v.includes("Bjoern Aase"));
  assert.ok(v.includes("Bjorn Ase"));
});

test("spelledYearTitle", () => {
  assert.equal(I.spelledYearTitle("1984"), "Nineteen Eighty Four");
  assert.equal(I.spelledYearTitle("2012"), "Twenty Twelve");
  assert.equal(I.spelledYearTitle("1917"), "Nineteen Seventeen");
  assert.equal(I.spelledYearTitle("1900"), "", "lo part below 10");
  assert.equal(I.spelledYearTitle("1905"), "", "oh-five years are skipped");
  assert.equal(I.spelledYearTitle("Wonder Woman 1984"), "");
  assert.equal(I.spelledYearTitle(""), "");
});

test("buildOutboundQuery: plain, with suffix, with stopwords", () => {
  assert.equal(I.buildOutboundQuery("Schindler's List", " 1993", base), "Schindlers List 1993");
  assert.equal(I.buildOutboundQuery("The Lord of the Rings", "", { ...base, stripStopwords: true }), "Lord Rings");
  assert.equal(I.buildOutboundQuery("The Lord of the Rings", "", base), "The Lord of the Rings");
  assert.equal(I.buildOutboundQuery("Show", " S01E02", base), "Show S01E02");
});

test("buildOutboundQuery: Norwegian letters are left alone", () => {
  assert.equal(I.buildOutboundQuery("Bjørn", "", base), "Bjørn");
});

test("collectFallbackEntries: built-in aliases feed the fallback (pinned)", () => {
  const fb = (raw: string, title: string, suffix: string, over: any = {}) =>
    I.collectFallbackEntries(raw, title, suffix, { ...base, ...over }, new Set<string>()).map((e: any) => e.outbound);
  assert.deepEqual(fb("Walking Dead 2010", "Walking Dead", " 2010"), ["Walking Dead", "The Walking Dead 2010"]);
  assert.deepEqual(fb("Walking Dead S01E02", "Walking Dead", " S01E02"), ["The Walking Dead S01E02"]);
  assert.deepEqual(fb("The Matrix 1999", "The Matrix", " 1999", { stripStopwords: true }), ["The Matrix 1999", "The Matrix"]);
  assert.deepEqual(fb("Bjørn 2001", "Bjørn", " 2001"), ["Bjørn", "Bjoern 2001", "Bjorn 2001"]);
});

test("collectFallbackEntries: ordered outbound queries (pinned)", () => {
  const fb = (raw: string, title: string, suffix: string, over: any = {}) =>
    I.collectFallbackEntries(raw, title, suffix, { ...base, ...over }, new Set<string>()).map((e: any) => e.outbound);
  // a movie with a year
  assert.deepEqual(fb("The Matrix 1999", "The Matrix", " 1999", { stripStopwords: true }), ["The Matrix 1999", "The Matrix"]);
  // an episode with a built-in alias
  assert.deepEqual(fb("Walking Dead S01E02", "Walking Dead", " S01E02"), ["The Walking Dead S01E02"]);
  // an apostrophe
  assert.deepEqual(fb("Don't Look Up 2021", "Don't Look Up", " 2021", { stripStopwords: true }), ["Dont Look Up 2021", "Dont Look Up"]);
  // the cap: six entries, the later candidates are dropped
  const capped = fb("The Walking Dead Ørn Åse 2010", "The Walking Dead Ørn Åse", " 2010", { stripStopwords: true });
  assert.deepEqual(capped, [
    "The Walking Dead Ørn Åse 2010", "Walking Dead Ørn Åse", "The Walking Dead Ørn Åse",
    "Walking Dead Oern Aase 2010", "Walking Dead Orn Ase 2010", "Walking Dead 2010",
  ]);
  // a seen query is skipped
  const seen = new Set(["The Matrix 1999"]);
  assert.deepEqual(I.collectFallbackEntries("The Matrix 1999", "The Matrix", " 1999", { ...base, stripStopwords: true }, seen).map((e: any) => e.outbound), ["The Matrix"]);
});
