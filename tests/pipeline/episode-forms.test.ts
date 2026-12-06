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

// Resolution and codec numbers are not episode numbers: an episode ends at a
// token boundary and a marker starts at one.
const both = (name: string, e: number) => [true, false].map((strictMatch) => run([`Pine.Valley.${name}.WEB.mkv`], ep(1, e), { strictMatch }).names.length);
const loose = (name: string, e: number) => run([`Pine.Valley.${name}.WEB.mkv`], ep(1, e), { strictMatch: false }).names.length;
const strictly = (name: string, e: number) => run([`Pine.Valley.${name}.WEB.mkv`], ep(1, e), { strictMatch: true }).names.length;

test("resolution numbers after a spelled-out episode are not episodes (both modes)", () => {
  for (const [name, e] of [["Season.1.Episode.1080p", 1080], ["S01.E1080p", 1080], ["Season.1.Ep.2160p", 2160], ["Season.1.Episode.720p", 720], ["S01.E720p", 720], ["Season.1.Ep.480p", 480]] as const) {
    assert.deepEqual(both(name, e), [0, 0], name);
  }
});
test("resolution and codec numbers glued to the marker are not episodes (non-strict)", () => {
  for (const [name, e] of [["S01E1080p", 1080], ["1x1080p", 1080], ["S01E720p", 720], ["1x720p", 720], ["DD5.1x264.1080p", 264], ["DD5.1x265.1080p", 265]] as const) {
    assert.equal(loose(name, e), 0, name);
  }
});
test("the same names are also refused in strict mode", () => {
  for (const [name, e] of [["S01E1080p", 1080], ["1x720p", 720], ["DD5.1x264.1080p", 264]] as const) {
    assert.equal(strictly(name, e), 0, name);
  }
});
test("an episode number ends at a boundary: no more digits, no letter", () => {
  assert.equal(loose("S01E10000", 1000), 0);
  assert.equal(loose("S01E10000", 100), 0);
  assert.equal(loose("S01E030", 3), 0);
  assert.equal(loose("S01E03p", 3), 0);
  assert.equal(loose("S01E03x264", 3), 0);
  assert.equal(loose("S01E2019", 20), 0);
  assert.equal(loose("S01E2019", 2019), 1);
  for (const [raw, tail] of [["S01E03.", "x"], ["S01E03 ", "x"], ["S01E03-", "x"], ["S01E03_", "x"], ["[S01E03]", ""], ["(S01E03)", ""]] as const) {
    const res = run([`Pine.Valley.${raw}${tail}.mkv`], ep(1, 3), { strictMatch: false });
    assert.equal(res.names.length, 1, raw);
  }
  assert.equal(run(["Pine Valley S01E03"], ep(1, 3), { strictMatch: false }).names.length, 1, "end of string");
  assert.equal(run(["Pine.Valley.S01E03.mkv"], ep(1, 3), { strictMatch: false }).names.length, 1);
});
test("resolution and screen-size numbers are not 1xNNNN episodes", () => {
  assert.equal(loose("1920x1080", 1080), 0);
  assert.equal(loose("3840x2160", 2160), 0);
  assert.equal(loose("1920x1080", 80), 0);
  assert.equal(loose("H.264", 264), 0);
  assert.equal(loose("x265.10bit", 265), 0);
  assert.equal(loose("5.1", 1), 0);
  assert.equal(loose("7.1", 1), 0);
  assert.equal(loose("DD5.1.x264", 264), 0);
});
test("episodes still found next to resolution and codec tags", () => {
  const cases: Array<[string, number]> = [
    ["S01E03.1080p", 3], ["S01E03-1080p", 3], ["1x03.720p.x264", 3], ["S01.E03.2160p", 3],
    ["Season.1.Episode.3.1080p", 3], ["S01E01E02.1080p", 1], ["S01E01E02.1080p", 2],
    ["S01E01-E02.720p", 1], ["S01E01-E02.720p", 2], ["S01E100", 100], ["S01E1000", 1000],
    ["S01E03.DD5.1.x264", 3],
  ];
  for (const [name, e] of cases) {
    assert.deepEqual(both(name, e), [1, 1], name + " E" + e);
  }
});
