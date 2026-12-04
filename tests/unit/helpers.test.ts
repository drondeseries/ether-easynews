import { test } from "node:test";
import assert from "node:assert/strict";
import { _internals as I } from "../../src/plugin.ts";

test("formatBytes", () => {
  const cases: Array<[number, string]> = [
    [0, ""], [-1, ""], [NaN, ""], [512, "512 B"], [1024, "1.0 KB"], [1536, "1.5 KB"], [1024 ** 2, "1.0 MB"],
    [1.5 * 1024 ** 3, "1.5 GB"], [2 * 1024 ** 4, "2.0 TB"], [5000 * 1024 ** 4, "5000.0 TB"],
  ];
  for (const [n, want] of cases) assert.equal(I.formatBytes(n), want, String(n));
});

test("formatDurationHms", () => {
  assert.equal(I.formatDurationHms(5405), "01:30:05");
  assert.equal(I.formatDurationHms(59), "00:00:59");
  assert.equal(I.formatDurationHms(3600.9), "01:00:00");
  assert.equal(I.formatDurationHms(0), "");
  assert.equal(I.formatDurationHms(undefined), "");
  assert.equal(I.formatDurationHms(NaN), "");
  assert.equal(I.formatDurationHms(100 * 3600), "100:00:00");
});

test("mapLanguagesIso1", () => {
  assert.deepEqual(I.mapLanguagesIso1(["eng", "NOR", "nb"]), ["en", "no"], "aliases collapse to one code");
  assert.deepEqual(I.mapLanguagesIso1(["ger", "deu", "fra"]), ["de", "fr"]);
  assert.deepEqual(I.mapLanguagesIso1(["xx", "zzz", ""]), ["xx"], "unknown two-letter codes pass through, longer ones are dropped");
  assert.deepEqual(I.mapLanguagesIso1([]), []);
});

test("fnv1aHex is the 32-bit FNV-1a hash in 8 hex digits", () => {
  assert.equal(I.fnv1aHex(""), "811c9dc5");
  assert.equal(I.fnv1aHex("a"), "e40c292c");
  assert.equal(I.fnv1aHex("foobar"), "bf9cf968");
  assert.match(I.fnv1aHex("anything at all"), /^[0-9a-f]{8}$/);
  assert.notEqual(I.fnv1aHex("abc"), I.fnv1aHex("abd"));
});

test("base64EncodeUtf8 agrees with Node's base64", () => {
  for (const s of ["", "f", "fo", "foo", "foob", "fooba", "foobar", "user:pass", "tester:test-password", "Æøå ü 日本語 🙂"]) {
    assert.equal(I.base64EncodeUtf8(s), Buffer.from(s, "utf8").toString("base64"), JSON.stringify(s));
  }
});
