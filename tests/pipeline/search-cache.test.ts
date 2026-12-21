// The search cache holds at most MAX_SEARCH_CACHE_ENTRIES entries (77d0a1c).
// Only handle() and the fake host are used, so it also runs against the plugin
// from before that fix.
import { test, mock, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { installFakeEther } from "../helpers/fake-ether.ts";
import type { FakeEther } from "../helpers/fake-ether.ts";
import { PLUGIN_PATH } from "../helpers/plugin-path.ts";
import { anyTitleRoute, movieRequest, uniqueTitle } from "../helpers/easynews.ts";

const plugin = await import(PLUGIN_PATH);
const T0 = 1_800_000_000_000;
const CAP = 300; // MAX_SEARCH_CACHE_ENTRIES
const SLACK = 30; // SEARCH_CACHE_PRUNE_SLACK

let fake: FakeEther;
beforeEach(() => {
  mock.timers.enable({ apis: ["Date"], now: T0 });
  fake = installFakeEther({ route: anyTitleRoute });
  fake.reset();
});
afterEach(() => mock.timers.reset());

const cacheKeys = () => Array.from(fake.kv.keys()).filter((k) => k.startsWith("sc6:"));
function search(i: number): string[] {
  const before = new Set(cacheKeys());
  mock.timers.tick(1000);
  assert.equal(plugin.handle(movieRequest(uniqueTitle(i))).status, 200);
  return cacheKeys().filter((k) => !before.has(k));
}

test("search cache: more than 300 distinct searches never leave more than 300 entries", () => {
  for (let i = 0; i < CAP + 20; i++) {
    const added = search(i);
    assert.ok(cacheKeys().length <= CAP, `search ${i}: ${cacheKeys().length} entries`);
    assert.equal(added.length, 1, `search ${i} wrote its entry`);
    assert.ok(fake.kv.has(added[0]), "and the entry just written is still stored");
  }
  // A prune cuts SLACK entries below the cap so the next writes need no delete.
  assert.ok(cacheKeys().length > CAP - SLACK - 1, `${cacheKeys().length} entries`);
});

// Every KV write is a database write on the server and can wait seconds there.
test("search cache: at the cap, a prune runs about once every SLACK writes, not on every write", () => {
  for (let i = 0; i < CAP; i++) search(i);
  const kv = (globalThis as any).ether.kv;
  const orig = kv.delete;
  let deletes = 0;
  kv.delete = (k: string) => {
    if (k.startsWith("sc6:")) deletes++;
    return orig(k);
  };
  let pruningSearches = 0;
  try {
    for (let i = CAP; i < CAP + 3 * SLACK; i++) {
      const before = deletes;
      search(i);
      if (deletes > before) pruningSearches++;
    }
  } finally {
    kv.delete = orig;
  }
  assert.ok(pruningSearches <= 4, `${pruningSearches} of ${3 * SLACK} searches deleted cache entries`);
  assert.ok(cacheKeys().length <= CAP);
});

test("search cache: a call short of time writes no cache entry and deletes nothing, but still answers with working links", () => {
  // The search itself takes 6 s of a 10 s call.
  fake = installFakeEther({ route: anyTitleRoute, limits: { deadline: "10s" } });
  fake.reset();
  const http = (globalThis as any).ether.http;
  for (const name of ["fetch", "fetchMany"]) {
    const f = http[name];
    http[name] = (...args: unknown[]) => {
      mock.timers.tick(6000);
      return f(...args);
    };
  }
  for (let i = 0; i < CAP; i++) fake.kv.set("sc6:" + i.toString(16).padStart(8, "0"), "{}");
  const kv = (globalThis as any).ether.kv;
  const orig = kv.delete;
  let deletes = 0;
  kv.delete = (k: string) => {
    deletes++;
    return orig(k);
  };
  let res;
  try {
    mock.timers.tick(1000);
    res = plugin.handle(movieRequest(uniqueTitle(0)));
  } finally {
    kv.delete = orig;
  }
  assert.equal(res.status, 200);
  assert.ok(res.body.streams.length > 0, "streams answered");
  assert.equal(deletes, 0, "no deletes");
  assert.equal(cacheKeys().length, CAP, "no cache entry written");
  const id = res.body.streams[0].ether.id;
  assert.equal(plugin.handle({ method: "GET", path: `/ether/open/${id}` }).status, 200, "the stream link was saved");
});

test("search cache: a store that is already over the cap is cut back by one search", () => {
  for (let i = 0; i < 400; i++) fake.kv.set("sc6:" + i.toString(16).padStart(8, "0"), "{}");
  const added = search(0);
  assert.ok(cacheKeys().length <= CAP, `${cacheKeys().length} entries left`);
  assert.equal(added.length, 1);
  assert.ok(fake.kv.has(added[0]), "the entry just written is still stored");
});

// Entries of the previous cache generation (written by 1.0.10) were never
// pruned and filled the store.
test("search cache: orphaned entries of the old prefix are removed, a bounded number per search", () => {
  const OLD = "sc" + "5:";
  for (let i = 0; i < 120; i++) fake.kv.set(OLD + i.toString(16).padStart(8, "0"), "{}");
  const left = () => Array.from(fake.kv.keys()).filter((k) => k.startsWith(OLD)).length;
  const added = search(0);
  assert.equal(added.length, 1, "new entry written");
  assert.ok(left() > 0 && left() < 120, `one search removes some but not all (${left()} left)`);
  for (let i = 1; i < 5; i++) search(i);
  assert.equal(left(), 0);
  assert.equal(cacheKeys().length, 5);
});

test("search cache: once a pass finds no old entries, later writes stop listing the old prefix", () => {
  const OLD = "sc" + "5:";
  search(0);
  search(1);
  const kv = (globalThis as any).ether.kv;
  const orig = kv.list;
  let oldLists = 0;
  kv.list = (p: string) => {
    if (p === OLD) oldLists++;
    return orig(p);
  };
  try {
    search(2);
    search(3);
  } finally {
    kv.list = orig;
  }
  assert.equal(oldLists, 0);
});
