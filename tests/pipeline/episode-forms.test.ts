import { test } from "node:test";
import assert from "node:assert/strict";
import { installFakeEther } from "../helpers/fake-ether.ts";
import { PLUGIN_PATH } from "../helpers/plugin-path.ts";
import { isSearch } from "../helpers/easynews.ts";
const plugin = await import(PLUGIN_PATH);

let n = 0;
const row = (fn: string, size = 3e9) => ({ hash: "h" + (++n), id: "i" + n, fn, extension: ".mkv", size, runtime: 6000, type: "VIDEO", timestamp: 1700000000 + n, sig: "s" + n, subject: "x", poster: "p" });
const body = (names: string[], extra: any = {}) => JSON.stringify({ downURL: "https://dl.example/dl", dlFarm: "f", dlPort: "443", sid: "SID", numPages: 1, data: names.map((x) => row(x)), ...extra });
function run(names: string[], req: any, settings: any = {}) {
  const f = installFakeEther({ settings, route: (r) => isSearch(r) ? { status: 200, body: body(names) } : undefined });
  const res = plugin.handle(req);
  return { res, f, names: (res.body.streams || []).map((s: any) => s.ether.releaseName) };
}
const ep = (s: number, e: number, title = "Pine Valley", year?: string) => ({ method: "GET", path: `/stream/series/tt1:${s}:${e}.json`, query: { title, ...(year ? { year } : {}) } });
const found = (name: string, s: number, e: number) => run([name], ep(s, e)).names.length === 1;

// Positive: every spelling is found for each episode it contains.
test("finds S01E01E02 for ep1 and ep2", () => {
  assert.ok(found("Pine.Valley.S01E01E02.1080p.WEB.x264", 1, 1));
  assert.ok(found("Pine.Valley.S01E01E02.1080p.WEB.x264", 1, 2));
});
test("finds S01E01-E02 for ep1 and ep2", () => {
  assert.ok(found("Pine.Valley.S01E01-E02.1080p.WEB.x264", 1, 1));
  assert.ok(found("Pine.Valley.S01E01-E02.1080p.WEB.x264", 1, 2));
});
test("finds S01E01E02E03 for ep2 and ep3", () => {
  assert.ok(found("Pine.Valley.S01E01E02E03.1080p.WEB.x264", 1, 2));
  assert.ok(found("Pine.Valley.S01E01E02E03.1080p.WEB.x264", 1, 3));
});
test("finds 1x03", () => assert.ok(found("Pine.Valley.1x03.720p.HDTV.x264", 1, 3)));
test("finds S01.E03", () => assert.ok(found("Pine.Valley.S01.E03.1080p.WEB.x264", 1, 3)));
test("finds Season.1.Episode.3", () => assert.ok(found("Pine.Valley.Season.1.Episode.3.1080p", 1, 3)));
test("finds three-digit episodes in single and multi forms", () => {
  assert.ok(found("Pine.Valley.S01E100.1080p.WEB.x264", 1, 100));
  assert.ok(found("Pine.Valley.S01E100E101.1080p.WEB.x264", 1, 101));
});

// Negative: a wrong episode is worse than no result.
test("does not find S01E01E02 for ep3", () => assert.ok(!found("Pine.Valley.S01E01E02.1080p.WEB.x264", 1, 3)));
test("does not find S01E01-E02 for ep3", () => assert.ok(!found("Pine.Valley.S01E01-E02.1080p.WEB.x264", 1, 3)));
test("does not find S01E10E11 for ep1", () => assert.ok(!found("Pine.Valley.S01E10E11.1080p.WEB.x264", 1, 1)));
test("does not find 1x03 for another episode, season or a resolution string", () => {
  assert.ok(!found("Pine.Valley.1x03.720p.HDTV.x264", 1, 4));
  assert.ok(!found("Pine.Valley.1x03.720p.HDTV.x264", 2, 3));
  assert.ok(!found("Pine.Valley.1920x1080.x264", 1, 3));
  assert.ok(!found("Pine.Valley.720x480.DVDRip", 1, 3));
  assert.ok(!found("Pine.Valley.1920x1080.x264", 19, 20));
});
test("season must still match", () => {
  assert.ok(!found("Pine.Valley.S02E03.1080p.WEB.x264", 1, 3));
  assert.ok(!found("Pine.Valley.S02E01E02E03.1080p.WEB.x264", 1, 3));
  assert.ok(!found("Pine.Valley.S02.E03.1080p.WEB.x264", 1, 3));
  assert.ok(!found("Pine.Valley.Season.2.Episode.3.1080p", 1, 3));
});
test("season pack S01 still skipped", () => assert.ok(!found("Pine.Valley.S01.1080p.WEB.x264", 1, 3)));
test("decoy show with the same prefix is rejected", () => {
  assert.ok(!found("Pine.Valley.S01E03.Extras.Other.Show.1080p", 1, 13));
  assert.ok(!found("Pine.Valley.S01E03.1080p", 1, 13));
});

// Regression: existing good and bad matches.
test("plain and decorated single episodes still match", () => {
  assert.ok(found("Pine.Valley.S01E03.1080p.WEB.x264", 1, 3));
  assert.ok(found("Pine Valley - S01E03 - Title 1080p", 1, 3));
  assert.ok(found("Pine.Valley.S00E01.1080p.WEB.x264", 0, 1));
  assert.ok(found("Pine.Valley.S01E100.1080p.WEB.x264", 1, 100));
});
test("wrong show with the same episode is rejected", () => {
  assert.ok(!found("Other.Show.S01E03.1080p.WEB.x264", 1, 3));
  assert.ok(!found("Other.Show.1x03.720p.HDTV.x264", 1, 3));
});

// An episode number ends at a non-digit; a longer number is a different episode.
test("four-digit episodes are not read as their first three digits", () => {
  assert.ok(!found("Pine.Valley.S01E1000.1080p.WEB.x264", 1, 100));
  assert.ok(!found("Pine.Valley.S01E1071.1080p.WEB.x264", 1, 107));
  assert.ok(!found("Pine.Valley.1x1000.720p.HDTV.x264", 1, 100));
  assert.ok(!found("Pine.Valley.S01E1000E1001.1080p.WEB.x264", 1, 100));
  assert.ok(!found("Pine.Valley.S01.E1000.1080p.WEB.x264", 1, 100));
  assert.ok(!found("Pine.Valley.Season.1.Episode.1000.1080p", 1, 100));
});
test("genuine E100, E107 and E1000 requests still match their own files", () => {
  assert.ok(found("Pine.Valley.S01E100.1080p.WEB.x264", 1, 100));
  assert.ok(found("Pine.Valley.S01E107.1080p.WEB.x264", 1, 107));
  assert.ok(found("Pine.Valley.S01E1000.1080p.WEB.x264", 1, 1000));
  assert.ok(found("Pine.Valley.S01E1071.1080p.WEB.x264", 1, 1071));
  assert.ok(found("Pine.Valley.1x1000.720p.HDTV.x264", 1, 1000));
});
test("a season or episode that is the tail or head of a longer number is not matched", () => {
  assert.ok(!found("Pine.Valley.10x03.720p.HDTV.x264", 0, 3));
  assert.ok(!found("Pine.Valley.10x03.720p.HDTV.x264", 1, 3));
  assert.ok(!found("Pine.Valley.S011E03.1080p.WEB.x264", 1, 3));
  assert.ok(!found("Pine.Valley.1x030.720p.HDTV.x264", 1, 3));
});
test("a dash range with mismatched zero padding is not expanded", () => {
  assert.ok(!found("Pine.Valley.S01E01-E020.1080p.WEB.x264", 1, 2));
  assert.ok(found("Pine.Valley.S01E01-E02.1080p.WEB.x264", 1, 2));
});
test("the standard SxxEyy form wins over a Season.N.Episode.M form in the same name", () => {
  assert.ok(found("Pine.Valley.S01E03.Season.2.Episode.4.1080p", 1, 3));
  assert.ok(!found("Pine.Valley.S01E03.Season.2.Episode.4.1080p", 2, 4));
  assert.ok(found("Pine.Valley.Season.2.Episode.4.1080p", 2, 4));
});
