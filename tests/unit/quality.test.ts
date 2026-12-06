import { test } from "node:test";
import assert from "node:assert/strict";
import { _internals as I } from "../../src/plugin.ts";

test("extractQuality", () => {
  const cases: Array<[string[], string]> = [
    [["Movie.2020.1080p.BluRay.mkv"], "1080p"],
    [["Movie.2020.720P.mkv"], "720p"],
    [["Movie.2020.2160p.UHD.mkv"], "2160p"],
    [["Movie.2020.4K.mkv"], "2160p"],
    [["Movie.UHD.mkv"], "2160p"],
    [["Movie.FHD.mkv"], "1080p"],
    [["Movie.480i.mkv"], "480i"],
    [["Movie.2020.mkv"], ""],
    [["", "Movie.1080p.mkv"], "1080p"],
    [["Movie.mkv", "1080p"], "1080p"],
    [[], ""],
  ];
  for (const [input, want] of cases) assert.equal(I.extractQuality(...input), want, input.join(" | "));
});

test("extractReleaseMarkers: season, episode, year, quality", () => {
  assert.deepEqual(I.extractReleaseMarkers("Show.Name.S02E05.1080p.WEB-DL.mkv"), { season: 2, episode: 5, quality: "1080p" });
  assert.deepEqual(I.extractReleaseMarkers("Show.Name.2x07.720p.mkv"), { season: 2, episode: 7, quality: "720p" });
  assert.deepEqual(I.extractReleaseMarkers("Movie.2019.mkv"), { year: 2019 });
  assert.deepEqual(I.extractReleaseMarkers(""), {});
  assert.equal(I.extractReleaseMarkers("Movie.2019.mkv", "2160p").quality, "2160p", "the hint wins");
});

test("extractReleaseMarkers: season-only and non-English season words", () => {
  assert.equal(I.extractReleaseMarkers("Show.Name.S03.Complete.1080p").season, 3);
  assert.equal(I.extractReleaseMarkers("Show.Name.Season.4.1080p").season, 4);
  assert.equal(I.extractReleaseMarkers("Show.Name.Staffel.2.1080p").season, 2);
  assert.equal(I.extractReleaseMarkers("Show.Name.S03.Complete.1080p").episode, undefined);
});

test("extractReleaseMarkers: episode ranges", () => {
  const m = I.extractReleaseMarkers("Show.Name.S01E01-E03.1080p.mkv");
  assert.equal(m.season, 1);
  assert.equal(m.episode, 1);
  assert.deepEqual(m.episodes, [1, 2, 3]);
  assert.deepEqual(I.extractReleaseMarkers("Show.S01E05-E02.mkv").episodes, undefined, "a backwards range is not a range");
});

test("extractReleaseMarkers: the year context skips a title that holds a year", () => {
  const ctx = { year: 2020, titleNumbers: [1984] };
  assert.equal(I.extractReleaseMarkers("Wonder.Woman.1984.2020.1080p.mkv", "", ctx).year, 2020);
  assert.equal(I.extractReleaseMarkers("Wonder.Woman.1984.2020.1080p.mkv").year, 1984, "without it the first number wins");
});

// The trash filter lives inside filterAndMapPayloads. One fixture row per name.
function row(fn: string, over: Record<string, unknown> = {}) {
  return {
    hash: "h-" + fn, itemId: "", fn, displayFn: fn, ext: ".mkv", sig: "", size: 2 * 1024 ** 3, subject: "", poster: "",
    posted: 1700000000, durRaw: 6000, fullres: "", passwd: false, virus: false, ftype: "VIDEO", alangs: [], slangs: [],
    vcodec: "", acodec: "", bps: 0, ...over,
  };
}
const settings = (over: Record<string, unknown> = {}) => I.normalizeSettings({ username: "u", strictMatch: false, ...over });
function filter(names: string[], query: string, over: Record<string, unknown> = {}) {
  const payload = { downURL: "https://dl.example.invalid", dlFarm: "f", dlPort: "443", sid: "s", numPages: 1, rows: names.map((n) => row(n)) };
  const tokens = new Set<string>(I.tokenize(query));
  return I.filterAndMapPayloads([payload], settings(over), {}, tokens, query).map((c: any) => c.fn);
}

test("trash rejection: CAM, TS and screeners are dropped", () => {
  const bad = [
    "Some.Movie.2020.CAM.x264.mkv", "Some.Movie.2020.HDCAM.mkv", "Some.Movie.2020.HD-TS.mkv", "Some.Movie.2020.TS.mkv",
    "Some.Movie.2020.TELESYNC.mkv", "Some.Movie.2020.DVDSCR.mkv", "Some.Movie.2020.SCR.mkv", "Some.Movie.2020.Screener.mkv",
    "Some.Movie.2020.HC.1080p.mkv", "Some.Movie.2020.3D.SBS.mkv",
  ];
  assert.deepEqual(filter(bad, "Some Movie"), []);
});

test("trash rejection: ordinary names are kept", () => {
  const good = ["Some.Movie.2020.1080p.BluRay.x264.mkv", "Some.Movie.2020.WEB-DL.mkv", "Some.Movie.2020.Camping.mkv", "Some.Movie.2020.Tsunami.mkv"];
  assert.deepEqual(filter(good, "Some Movie"), good);
});

test("trash rejection: a title that itself contains the marker word is kept", () => {
  assert.deepEqual(filter(["Hot.Tub.Time.Machine.TS.2010.mkv"], "Hot Tub Time Machine TS"), ["Hot.Tub.Time.Machine.TS.2010.mkv"]);
  assert.deepEqual(filter(["Cam.2018.1080p.WEB-DL.mkv"], "Cam"), ["Cam.2018.1080p.WEB-DL.mkv"], "searching for 'Cam' must find the film Cam");
});

test("trash rejection can be turned off", () => {
  assert.deepEqual(filter(["Some.Movie.2020.CAM.x264.mkv"], "Some Movie", { discardLowQuality: false }), ["Some.Movie.2020.CAM.x264.mkv"]);
});

// S9 / N3: passworded posts are dropped unless the user opts in.
test("passworded posts: dropped by default, kept when allowPassworded is true", () => {
  const run = (over: Record<string, unknown>) => {
    const payload = { downURL: "https://dl.example.invalid", dlFarm: "f", dlPort: "443", sid: "s", numPages: 1, rows: [row("Blue.Harbor.2015.1080p", { passwd: true })] };
    const query = "Blue Harbor";
    return I.filterAndMapPayloads([payload], settings(over), {}, new Set<string>(I.tokenize(query)), query).map((c: any) => c.fn);
  };
  assert.deepEqual(run({}), [], "default drops it");
  assert.deepEqual(run({ allowPassworded: false }), []);
  assert.deepEqual(run({ allowPassworded: true }), ["Blue.Harbor.2015.1080p"], "an explicit true is honoured");
  assert.equal(I.normalizeSettings({}).allowPassworded, false);
});
