import { test } from "node:test";
import assert from "node:assert/strict";
import { _internals as I } from "../../src/plugin.ts";

const base = {
  queryReplace: "",
  transliterateNorwegian: false,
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

test("parseQueryReplaceRules: simple format", () => {
  const rules = I.parseQueryReplaceRules("Old Name => New Name;;Foo*=>Bar\n# comment\nnot a rule\n=> orphan");
  assert.deepEqual(rules.map((r: any) => [r.core, r.to, r.anchor]), [
    ["Old Name", "New Name", "substr"],
    ["Foo", "Bar", "prefix"],
  ]);
});

test("parseQueryReplaceRules: anchors from asterisks", () => {
  const rules = I.parseQueryReplaceRules("a*=>1;;*b=>2;;*c*=>3;;d=>4");
  assert.deepEqual(rules.map((r: any) => r.anchor), ["prefix", "suffix", "contains", "substr"]);
});

test("parseQueryReplaceRules: JSON array format and bad input", () => {
  const rules = I.parseQueryReplaceRules('[{"match":"Foo","to":"Bar"},{"match":""},"junk"]');
  assert.equal(rules.length, 1);
  assert.equal(rules[0].core, "Foo");
  assert.deepEqual(I.parseQueryReplaceRules(""), []);
  assert.deepEqual(I.parseQueryReplaceRules("   "), []);
  assert.deepEqual(I.parseQueryReplaceRules("[not json"), [], "falls through to the simple format and finds no rules");
});

test("applyQueryReplace", () => {
  const rule = (s: string) => I.parseQueryReplaceRules(s);
  assert.equal(I.applyQueryReplace("Old Name S01E02", rule("Old Name=>New Name")), "New Name S01E02");
  assert.equal(I.applyQueryReplace("Old Name", rule("old name=>New Name")), "New Name", "case-insensitive");
  assert.equal(I.applyQueryReplace("Foobar Baz", rule("Foo*=>Qux")), "Qux", "prefix rule replaces the whole title head");
  assert.equal(I.applyQueryReplace("Something Foo", rule("*Foo=>Bar")), "Bar");
  assert.equal(I.applyQueryReplace("Unrelated", rule("Old=>New")), "Unrelated");
  assert.equal(I.applyQueryReplace("Unrelated", []), "Unrelated");
  assert.equal(I.applyQueryReplace("Oldest Name", rule("Old=>New")), "Oldest Name", "substr rules match whole words only");
  assert.equal(I.applyQueryReplace("A.B", rule("A.B=>X")), "X", "regex characters in a rule are escaped");
});

test("parseCustomTitles merges the built-in table with the user's", () => {
  const defaults = I.parseCustomTitles("");
  assert.deepEqual(defaults["Walking Dead"], ["The Walking Dead"]);
  const merged = I.parseCustomTitles("My Show => Alias One, Alias Two ;; Walking Dead => TWD");
  assert.deepEqual(merged["My Show"], ["Alias One", "Alias Two"]);
  assert.deepEqual(merged["Walking Dead"], ["TWD"], "a user entry replaces the built-in one");
});

test("parseCustomTitles: JSON object, underscore keys and malformed input", () => {
  const j = I.parseCustomTitles('{"My Show": ["A","B"], "_note": "ignored", "Single": "One", "Empty": []}');
  assert.deepEqual(j["My Show"], ["A", "B"]);
  assert.deepEqual(j["Single"], ["One"]);
  assert.equal(j["_note"], undefined);
  assert.equal(j["Empty"], undefined);
  const bad = I.parseCustomTitles("{broken");
  assert.deepEqual(Object.keys(bad).sort(), Object.keys(I.parseCustomTitles("")).sort());
  const skip = I.parseCustomTitles("no arrow;;x =>;;# c");
  assert.deepEqual(Object.keys(skip).sort(), Object.keys(I.parseCustomTitles("")).sort());
});

test("alternativeTitles", () => {
  assert.deepEqual(I.alternativeTitles("Walking Dead", ""), ["The Walking Dead"]);
  assert.deepEqual(I.alternativeTitles("walking dead", ""), ["The Walking Dead"], "case-insensitive");
  assert.deepEqual(I.alternativeTitles("Nothing Special", ""), []);
  assert.deepEqual(I.alternativeTitles("", ""), []);
  assert.deepEqual(I.alternativeTitles("My Show", "My Show => My Show, Other"), ["Other"], "the title itself is not an alternative");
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

test("buildOutboundQuery: replace rules run before sanitising; Norwegian letters are optional", () => {
  assert.equal(I.buildOutboundQuery("Old Name", " S01E01", { ...base, queryReplace: "Old Name=>New: Name" }), "New Name S01E01");
  assert.equal(I.buildOutboundQuery("Bjørn", "", { ...base, transliterateNorwegian: true }), "Bjoern");
  assert.equal(I.buildOutboundQuery("Bjørn", "", base), "Bjørn");
});
