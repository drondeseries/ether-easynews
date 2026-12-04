import { test } from "node:test";
import assert from "node:assert/strict";
import { _internals as I } from "../../src/plugin.ts";

function cand(over: Record<string, unknown> = {}): any {
  return { hash: "h1", itemId: "", title: "Some.Movie.2020.1080p.mkv", size: 2_000_000_000, postedEpoch: 100, quality: "1080p", languages: [], subtitles: [], vcodec: "", acodec: "", bitrate: "", downURL: "", dlFarm: "", dlPort: "", sid: "", fn: "", ext: ".mkv", sig: "", ...over };
}

test("releaseKey: same name and megabyte-rounded size are the same release", () => {
  assert.equal(I.releaseKey(cand()), I.releaseKey(cand({ hash: "h2", size: 2_000_000_100 })));
  assert.equal(I.releaseKey(cand({ title: "SOME.MOVIE.2020.1080p.MKV" })), I.releaseKey(cand({ title: "some.movie.2020.1080p.mkv" })));
});

test("releaseKey: different size or name differ; unknown size has no key", () => {
  assert.notEqual(I.releaseKey(cand()), I.releaseKey(cand({ size: 3_000_000_000 })));
  assert.notEqual(I.releaseKey(cand()), I.releaseKey(cand({ title: "Other.mkv" })));
  assert.equal(I.releaseKey(cand({ size: 0 })), "");
});

test("CandidateSet: reposts of one release collapse; the first wins by default", () => {
  const set = new I.CandidateSet(false);
  set.add(cand({ hash: "a", postedEpoch: 100 }));
  set.add(cand({ hash: "b", postedEpoch: 200, size: 2_000_000_300 }));
  assert.deepEqual(set.values().map((c: any) => c.hash), ["a"]);
});

test("CandidateSet: with keepNewest the later post replaces the earlier one", () => {
  const set = new I.CandidateSet(true);
  set.add(cand({ hash: "a", postedEpoch: 100 }));
  set.add(cand({ hash: "b", postedEpoch: 200, size: 2_000_000_300 }));
  set.add(cand({ hash: "c", postedEpoch: 50, size: 2_000_000_400 }));
  assert.deepEqual(set.values().map((c: any) => c.hash), ["b"]);
});

test("CandidateSet: the same hash is never listed twice", () => {
  const set = new I.CandidateSet(false);
  set.add(cand({ hash: "a" }));
  set.add(cand({ hash: "a", title: "Renamed.mkv", size: 5 }));
  assert.equal(set.values().length, 1);
});

test("CandidateSet: different releases and unknown sizes are all kept", () => {
  const set = new I.CandidateSet(true);
  set.add(cand({ hash: "a" }));
  set.add(cand({ hash: "b", size: 3_000_000_000 }));
  set.add(cand({ hash: "c", size: 0 }));
  set.add(cand({ hash: "d", size: 0 }));
  assert.deepEqual(set.values().map((c: any) => c.hash).sort(), ["a", "b", "c", "d"]);
});

const list = () => [
  cand({ hash: "small-old", size: 1, postedEpoch: 10 }),
  cand({ hash: "big-mid", size: 9, postedEpoch: 20 }),
  cand({ hash: "mid-new", size: 5, postedEpoch: 30 }),
  cand({ hash: "big-new", size: 9, postedEpoch: 30 }),
];

test("sortCandidates by size, biggest first", () => {
  assert.deepEqual(I.sortCandidates(list(), "size").map((c: any) => c.size), [9, 9, 5, 1]);
});

test("sortCandidates by newest, ties broken by size", () => {
  assert.deepEqual(I.sortCandidates(list(), "newest").map((c: any) => c.hash), ["big-new", "mid-new", "big-mid", "small-old"]);
});

test("sortCandidates by relevance keeps the incoming order", () => {
  assert.deepEqual(I.sortCandidates(list(), "relevance").map((c: any) => c.hash), ["small-old", "big-mid", "mid-new", "big-new"]);
});
