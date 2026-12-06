import { test } from "node:test";
import assert from "node:assert/strict";
import { _internals as I } from "../../src/plugin.ts";

// Array rows: [0]=hash, [4]=size, [6]=subject, [7]=poster, [8]=posted,
// [10]=file name, [11]=extension, [14]=runtime, [19]=sig.
function arrayRow(over: Record<number, unknown> = {}): unknown[] {
  const row: unknown[] = new Array(20).fill("");
  Object.assign(row, { 0: "hash0001", 4: "1.5 GB", 6: "subject one", 7: "poster@example.invalid", 8: "1700000000", 10: "Some.Movie.2020.1080p", 11: ".mkv", 14: "01:40:00", 19: "sig-one" }, over);
  return row;
}

test("parseEasynewsJson reads the top-level fields", () => {
  const body = JSON.stringify({ downURL: "http://dl.example.invalid/dl/", dlFarm: "farm1", dlPort: 443, sid: "sid-1", numPages: 3, data: [] });
  const p = I.parseEasynewsJson(body);
  assert.equal(p.downURL, "https://dl.example.invalid/dl", "http is upgraded and the trailing slash is removed");
  assert.equal(p.dlFarm, "farm1");
  assert.equal(p.dlPort, "443");
  assert.equal(p.sid, "sid-1");
  assert.equal(p.numPages, 3);
  assert.deepEqual(p.rows, []);
});

test("parseEasynewsJson reads array rows", () => {
  const p = I.parseEasynewsJson(JSON.stringify({ data: [arrayRow(), arrayRow({ 0: "hash0002", 10: "Other.Movie", 4: 2048 })] }));
  assert.equal(p.rows.length, 2);
  assert.equal(p.rows[0].hash, "hash0001");
  assert.equal(p.rows[0].fn, "Some.Movie.2020.1080p");
  assert.equal(p.rows[0].ext, ".mkv");
  assert.equal(p.rows[0].size, Math.floor(1.5 * 1024 ** 3));
  assert.equal(p.rows[0].sig, "sig-one");
  assert.equal(p.rows[0].durRaw, "01:40:00");
  assert.equal(p.rows[1].size, 2048);
});

test("parseEasynewsJson reads object rows with their alternative field names", () => {
  const rows = [
    { hash: "h1", id: "item1", filename: "A.Movie.2020", ext: ".mkv", rawSize: 5000000000, type: "video", sig: "s1", fullres: "1920x1080", runtime: 6000, passwd: false, audio_tracks: ["eng", "NOR"], subtitle_tracks: "en, sv" },
    { hash: "h2", fn: "B.Movie.2020", extension: ".mp4", size: "700 MB", yres: 720, virus: 1, passwd: true },
  ];
  const p = I.parseEasynewsJson(JSON.stringify({ data: rows }));
  assert.equal(p.rows.length, 2);
  const [a, b] = p.rows;
  assert.equal(a.itemId, "item1");
  assert.equal(a.fn, "A.Movie.2020");
  assert.equal(a.size, 5000000000);
  assert.equal(a.ftype, "VIDEO");
  assert.deepEqual(a.alangs, ["eng", "nor"]);
  assert.deepEqual(a.slangs, ["en", "sv"]);
  assert.equal(b.ext, ".mp4");
  assert.equal(b.size, 700 * 1024 * 1024);
  assert.equal(b.fullres, "720p", "height becomes a resolution");
  assert.equal(b.virus, true);
  assert.equal(b.passwd, true);
});

test("parseEasynewsJson drops unusable rows", () => {
  const rows = [
    arrayRow({ 0: "" }), // no hash
    arrayRow({ 11: "" }), // no extension
    arrayRow({ 10: "._hidden.mkv" }), // macOS resource fork
    ["too", "short"],
    { ext: ".mkv", fn: "no hash" },
    null,
    42,
    arrayRow({ 0: "keepme" }),
  ];
  const p = I.parseEasynewsJson(JSON.stringify({ data: rows }));
  assert.deepEqual(p.rows.map((r: any) => r.hash), ["keepme"]);
});

test("parseEasynewsJson: empty body, missing fields and bad numPages", () => {
  for (const body of ["", "   ", undefined as any]) {
    const p = I.parseEasynewsJson(body);
    assert.deepEqual(p.rows, []);
    assert.equal(p.numPages, 1);
  }
  const p = I.parseEasynewsJson("{}");
  assert.deepEqual(p, { downURL: "", dlFarm: "", dlPort: "", sid: "", numPages: 1, rows: [] });
  assert.equal(I.parseEasynewsJson(JSON.stringify({ numPages: -4, data: "not a list" })).numPages, 1);
  assert.equal(I.parseEasynewsJson(JSON.stringify({ numPages: 2.9 })).numPages, 2);
});

test("parseEasynewsJson: an HTML page is an auth error, invalid JSON throws", () => {
  assert.throws(() => I.parseEasynewsJson("<html><body>Login</body></html>"), (e: any) => e.code === "auth");
  assert.throws(() => I.parseEasynewsJson("{not json"), SyntaxError);
});

test("parseByteSize", () => {
  const cases: Array<[unknown, number]> = [
    [1024, 1024], [1.9, 1], [0, 0], [-5, 0], [NaN, 0], [Infinity, 0],
    ["2048", 2048], ["1.5 GB", Math.floor(1.5 * 1024 ** 3)], ["700MB", 700 * 1024 ** 2], ["1 KiB", 1024],
    ["2 tb", 2 * 1024 ** 4], ["12 b", 12], ["", 0], ["abc", 0], ["12 parsecs", 0], [null, 0], [undefined, 0], [{}, 0],
  ];
  for (const [input, want] of cases) assert.equal(I.parseByteSize(input), want, String(input));
});

test("parseDurationSeconds", () => {
  const cases: Array<[unknown, number | undefined]> = [
    [null, undefined], [undefined, undefined], ["", undefined], [0, undefined], [-3, undefined],
    [90, 90], [90.7, 90], ["120", 120], ["1h 30m", 5400], ["2h", 7200], ["45m 10s", 2710], ["1:30:05", 5405], ["45:10", 2710],
    ["abc", undefined], ["1:xx", undefined],
  ];
  for (const [input, want] of cases) assert.equal(I.parseDurationSeconds(input), want, String(input));
});

test("parseDurationMs", () => {
  const cases: Array<[unknown, number]> = [
    ["15s", 15000], ["1m", 60000], ["1m30s", 90000], ["250ms", 250], ["1h", 3600000], ["1.5s", 1500],
    [2500, 2500], [0, 99], [-1, 99], ["", 99], ["soon", 99], [null, 99], ["0s", 99],
  ];
  for (const [input, want] of cases) assert.equal(I.parseDurationMs(input, 99), want, String(input));
});

test("normalizeSettings: defaults for empty input", () => {
  const s = I.normalizeSettings({});
  assert.equal(s.username, "");
  assert.equal(s.sortOrder, "size");
  assert.equal(s.minSizeMb, 100);
  assert.equal(s.minDurationSec, 360);
  assert.equal(s.maxPages, 1);
  assert.equal(s.maxResults, 25);
  assert.equal(s.strictMatch, true);
  assert.equal(s.advancedSearch, false);
});

test("normalizeSettings: values are clamped and coerced", () => {
  const s = I.normalizeSettings({
    username: "  bob  ", sortOrder: "newest", minSizeMb: "250", minDurationSec: -5, maxPages: 99, maxResults: 0,
    strictMatch: "no", advancedSearch: "YES", discardLowQuality: "maybe", customTitles: 5,
  });
  assert.equal(s.username, "bob");
  assert.equal(s.sortOrder, "newest");
  assert.equal(s.minSizeMb, 250);
  assert.equal(s.minDurationSec, 0);
  assert.equal(s.maxPages, 3);
  assert.equal(s.maxResults, 1);
  assert.equal(s.strictMatch, false);
  assert.equal(s.advancedSearch, true);
  assert.equal(s.discardLowQuality, true, "an unknown string keeps the default");
  assert.equal(s.customTitles, "");
});

test("normalizeSettings: bad values fall back to defaults", () => {
  const s = I.normalizeSettings({ sortOrder: "bogus", minSizeMb: "lots", maxPages: NaN, maxResults: 12.9, username: 7 });
  assert.equal(s.sortOrder, "size");
  assert.equal(s.minSizeMb, 100);
  assert.equal(s.maxPages, 1);
  assert.equal(s.maxResults, 12);
  assert.equal(s.username, "");
});

test("extractReleaseMarkers reads multi-episode and alternate episode forms", () => {
  const m = (t: string) => I.extractReleaseMarkers(t);
  assert.deepEqual(m("Show.S01E01E02"), { season: 1, episode: 1, episodes: [1, 2] });
  assert.deepEqual(m("Show S01E01-E02 1080p").episodes, [1, 2]);
  assert.deepEqual(m("Show.S01E01E02E03.1080p").episodes, [1, 2, 3]);
  assert.deepEqual(m("Show.S01E100E101").episodes, [100, 101]);
  assert.equal(m("Show.S01.E03").episode, 3);
  const s = m("Show.Season.1.Episode.3.1080p");
  assert.equal(s.season, 1);
  assert.equal(s.episode, 3);
  const x = m("Show.1x03.720p");
  assert.equal(x.season, 1);
  assert.equal(x.episode, 3);
  assert.equal(m("Show.S01E03").episodes, undefined);
});

test("extractReleaseMarkers does not read resolutions or backwards ranges as episodes", () => {
  assert.equal(I.extractReleaseMarkers("Show.1920x1080.x264").episode, undefined);
  assert.equal(I.extractReleaseMarkers("Show.720x480.DVDRip").episode, undefined);
  assert.equal(I.extractReleaseMarkers("Show.S01E02E01").episodes, undefined);
});
