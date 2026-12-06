// Settings saved by older builds may still hold keys that were removed. They
// must save without an error and have no effect.
import { test } from "node:test";
import assert from "node:assert/strict";
import { installFakeEther } from "../helpers/fake-ether.ts";
import { PLUGIN_PATH } from "../helpers/plugin-path.ts";
import { _internals as I } from "../../src/plugin.ts";

const plugin = await import(PLUGIN_PATH);

// Removed keys, with values that used to fail validation where there was one.
const STALE: Record<string, unknown> = {
  maxPages: 9,
  advancedSearch: true,
  extraTerms: "WEB-DL",
  requireSubs: "eng",
  excludeRegex: "(", // used to be a validation error
  queryReplace: "Old=>New",
  transliterateNorwegian: true,
  strictMatch: false,
  customTitles: "{broken", // used to be a validation error
};

test("configure accepts a map that still holds removed settings", () => {
  installFakeEther({});
  const res = plugin.handle({ method: "POST", path: "/ether/configure", body: { username: "tester", ...STALE } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  for (const key of Object.keys(STALE)) assert.ok(!JSON.stringify(res.body).includes(key), `no error mentions ${key}`);
});

test("normalizeSettings ignores removed settings", () => {
  const s = I.normalizeSettings({ username: "u", ...STALE });
  for (const key of Object.keys(STALE)) assert.ok(!(key in s), `${key} is not a setting any more`);
});
