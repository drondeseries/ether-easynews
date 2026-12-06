// Stream links: the plugin keeps the newest MAX_BATCH_ENTRIES search batches and
// evicts the oldest (2056b1c). Only handle() and the fake host are used, so the
// ordering tests also run against the plugin from before that fix.
import { test, mock, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { installFakeEther } from "../helpers/fake-ether.ts";
import type { FakeEther } from "../helpers/fake-ether.ts";
import { PLUGIN_PATH } from "../helpers/plugin-path.ts";
import { anyTitleRoute, movieRequest, uniqueTitle } from "../helpers/easynews.ts";

const plugin = await import(PLUGIN_PATH);
const T0 = 1_800_000_000_000;
// The cap. The unfixed plugin does not export it and keeps 40.
const CAP: number = plugin._internals?.MAX_BATCH_ENTRIES ?? 40;

let fake: FakeEther;
beforeEach(() => {
  mock.timers.enable({ apis: ["Date"], now: T0 });
  fake = installFakeEther({ route: anyTitleRoute });
  fake.reset();
});
afterEach(() => mock.timers.reset());

let n = 0;
// One search at a later time than the last; returns the id of its first stream.
function search(): string {
  mock.timers.tick(1000);
  const res = plugin.handle(movieRequest(uniqueTitle(n++)));
  assert.equal(res.status, 200);
  assert.ok(res.body.streams.length > 0, "the search found streams");
  return res.body.streams[0].ether.id;
}
const open = (id: string) => plugin.handle({ method: "GET", path: `/ether/open/${id}` });
const batchKeys = (): string[] => Array.from(fake.kv.keys()).filter((k) => k.startsWith("b:"));

test("stream links: the cap is 200 batches", () => {
  assert.equal(CAP, 200);
});

test("stream links: past the cap the oldest searches expire and the newest ones open", () => {
  n = 0;
  const ids: string[] = [];
  for (let i = 0; i < CAP + 5; i++) ids.push(search());
  assert.equal(batchKeys().length, CAP);
  assert.equal(open(ids[ids.length - 1]).status, 200, "newest search opens");
  const first = open(ids[0]);
  assert.equal(first.status, 404);
  assert.equal(first.body.error.message, "Stream link expired; search again.");
  // Exactly the newest CAP searches survive.
  ids.forEach((id, i) => assert.equal(open(id).status, i >= ids.length - CAP ? 200 : 404, `search ${i}`));
});

// A fresh link survives the next search. The store is full of keys that sort
// after any new hash-style key ("b:f..."), so a batch made by the unfixed
// plugin is the alphabetically first one and the next search deletes it. With
// time-based keys the hex ones sort first and go first.
test("stream links: a fresh link survives the next searches when the store is full of old keys", () => {
  n = 0;
  const value = JSON.stringify({ "0": { downURL: "x", dlFarm: "f", dlPort: "1", sid: "s", hash: "h", itemId: "i", fn: "f", ext: ".mkv", sig: "g" } });
  for (let i = 0; i < CAP; i++) fake.kv.set("b:f" + i.toString(16).padStart(7, "0"), value);
  const a = search();
  search(); // B
  assert.equal(open(a).status, 200, "link A is still open after the next search");
});

test("stream links: old-style hex batch keys are removed before time-based ones", () => {
  n = 0;
  const value = JSON.stringify({ "0": { downURL: "x", dlFarm: "f", dlPort: "1", sid: "s", hash: "h", itemId: "i", fn: "f", ext: ".mkv", sig: "g" } });
  const old = ["00aa11bb", "7fff0000", "deadbeef"].map((h) => "b:" + h);
  for (const k of old) fake.kv.set(k, value);
  const ids: string[] = [];
  for (let i = 0; i < CAP - 1; i++) ids.push(search()); // old (3) + new (CAP-1) is 2 over the cap
  assert.equal(batchKeys().length, CAP, "the store is held at the cap");
  const left = old.filter((k) => fake.kv.has(k));
  assert.deepEqual(left, ["b:deadbeef"], "the two alphabetically first old keys were evicted");
  // No time-based batch was evicted while an old one was still there.
  const newGone = ids.filter((id) => open(id).status !== 200);
  assert.deepEqual(newGone, [], "every new batch is still open");
});

test("stream links: batch keys have no underscore and sort by time", () => {
  n = 0;
  const ids: string[] = [];
  for (let i = 0; i < 5; i++) ids.push(search());
  const keys = ids.map((id) => id.split("_")[0]);
  keys.forEach((k, i) => assert.ok(fake.kv.has("b:" + k), `batch ${i} stored under the id's key`));
  assert.ok(keys.every((k) => !k.includes("_")));
  assert.deepEqual([...keys].sort(), keys, "alphabetical order is age order");
});

// A batch id is "<batchKey>_<index>". The index must be a plain number and an
// own key of the stored map: "constructor", "toString" and "__proto__" are not.
test("stream links: prototype-style item keys answer 404", () => {
  n = 0;
  const id = search();
  const batch = id.split("_")[0];
  for (const item of ["constructor", "__proto__", "toString", "hasOwnProperty", "01x", "-1", "99999"]) {
    const res = open(`${batch}_${item}`);
    assert.equal(res.status, 404, item);
    assert.equal(res.body.error.message, "Stream link expired; search again.", item);
  }
  assert.equal(open(id).status, 200, "the real id still opens");
});

test("stream links: a batch is stored with a timestamp and opens", () => {
  n = 0;
  const id = search();
  const stored = JSON.parse(fake.kv.get("b:" + id.split("_")[0]) as string);
  assert.equal(stored.v, 2);
  assert.equal(stored.ts, Date.now());
  assert.ok(stored.items["0"].downURL !== undefined);
  assert.equal(open(id).status, 200);
});

test("stream links: an old-format batch without a timestamp still opens after an upgrade", () => {
  const target = { downURL: "x", dlFarm: "f", dlPort: "1", sid: "s", hash: "h", itemId: "i", fn: "f", ext: ".mkv", sig: "g" };
  fake.kv.set("b:old1", JSON.stringify({ "0": target, "1": target }));
  assert.equal(open("old1_0").status, 200);
  assert.equal(open("old1_1").status, 200);
  assert.equal(open("old1_2").status, 404);
  assert.equal(open("old1_constructor").status, 404);
});

test("stream links: no age cap yet, a month-old link still opens", () => {
  n = 0;
  const id = search();
  mock.timers.tick(30 * 24 * 3600 * 1000);
  assert.equal(open(id).status, 200);
});

// A save that fails must not hand out streams that open as 404.
function failPut(times: number): () => void {
  const kv = (globalThis as any).ether.kv;
  const orig = kv.put;
  let left = times;
  kv.put = (k: string, v: string) => {
    if (k.startsWith("b:") && left > 0) {
      left--;
      throw new Error("quota");
    }
    orig(k, v);
  };
  return () => {
    kv.put = orig;
  };
}

test("stream links: a save that keeps failing answers a temporary error, not streams", () => {
  n = 0;
  const restore = failPut(Infinity);
  try {
    const res = plugin.handle(movieRequest(uniqueTitle(n++)));
    assert.equal(res.status, 503);
    assert.equal(res.body.streams, undefined);
    assert.equal(res.body.error.code, "upstream_unavailable");
    assert.ok(res.body.error.retryAfterSeconds > 0);
  } finally {
    restore();
  }
});

test("stream links: a save that fails once succeeds after pruning only the oldest batches", () => {
  n = 0;
  const target = { downURL: "x", dlFarm: "f", dlPort: "1", sid: "s", hash: "h", itemId: "i", fn: "f", ext: ".mkv", sig: "g" };
  // Five old-format batches (no timestamp) and five timestamped ones; "z" sorts
  // last by key but is the newest by time.
  for (let i = 0; i < 5; i++) fake.kv.set("b:a" + i, JSON.stringify({ "0": target }));
  for (let i = 0; i < 5; i++) fake.kv.set("b:t" + i, JSON.stringify({ v: 2, ts: Date.now() - (5 - i) * 1000, items: { "0": target } }));
  fake.kv.set("b:aaaa-recent", JSON.stringify({ v: 2, ts: Date.now() - 1, items: { "0": target } }));
  const restore = failPut(1);
  try {
    mock.timers.tick(1000);
    const res = plugin.handle(movieRequest(uniqueTitle(n++)));
    assert.equal(res.status, 200);
    const id = res.body.streams[0].ether.id;
    assert.equal(open(id).status, 200, "the new link opens");
    // 11 stored, 10 % rounds up to 2, minimum 1: the two oldest go, the rest and the new one stay.
    assert.equal(batchKeys().length, 11 - 2 + 1);
    assert.equal(open("aaaa-recent_0").status, 200, "a recently written batch survives");
    assert.equal(fake.kv.has("b:t4"), true);
    const goneOld = [0, 1, 2, 3, 4].filter((i) => !fake.kv.has("b:a" + i)).length;
    assert.equal(goneOld, 2, "old-format batches count as oldest");
  } finally {
    restore();
  }
});

test("stream links: after an upgrade a failed save never drops more than 10 % of old-format batches", () => {
  n = 0;
  const target = { downURL: "x", dlFarm: "f", dlPort: "1", sid: "s", hash: "h", itemId: "i", fn: "f", ext: ".mkv", sig: "g" };
  for (let i = 0; i < 30; i++) fake.kv.set("b:old" + String(i).padStart(2, "0"), JSON.stringify({ "0": target }));
  const restore = failPut(1);
  try {
    const res = plugin.handle(movieRequest(uniqueTitle(n++)));
    assert.equal(res.status, 200);
    assert.equal(batchKeys().length, 30 - 3 + 1, "only ceil(30 / 10) = 3 are dropped, plus the new one");
  } finally {
    restore();
  }
});
