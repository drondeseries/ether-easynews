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
  assert.equal(cacheKeys().length, CAP);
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
