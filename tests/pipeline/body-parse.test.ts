// Request bodies reach configure and testSearch as a JSON string or an object.
import { test } from "node:test";
import assert from "node:assert/strict";
import { installFakeEther } from "../helpers/fake-ether.ts";
import { PLUGIN_PATH } from "../helpers/plugin-path.ts";

const plugin = await import(PLUGIN_PATH);
const configure = (body: unknown) => plugin.handle({ method: "POST", path: "/ether/configure", body });

test("configure reads a JSON string, an object, an empty body and invalid JSON", () => {
  installFakeEther({});
  assert.deepEqual(configure(JSON.stringify({ minSizeMb: -1 })).body.errors, { "/minSizeMb": "Enter a non-negative megabyte limit." });
  assert.deepEqual(configure({ minSizeMb: -1 }).body.errors, { "/minSizeMb": "Enter a non-negative megabyte limit." });
  assert.deepEqual(configure("").body.errors, {});
  assert.deepEqual(configure("{not json").body.errors, {});
  assert.deepEqual(configure(undefined).body.errors, {});
});

test("testSearch reads a JSON string body and ignores invalid JSON", () => {
  installFakeEther({ settings: { username: "" } });
  const ask = (body: unknown) => plugin.handle({ method: "POST", path: "/ether/action/testSearch", body }).body.toast;
  assert.match(ask(JSON.stringify({ query: "Blue Harbor 2015" })), /username and password/);
  assert.match(ask("{not json"), /username and password/);
});
