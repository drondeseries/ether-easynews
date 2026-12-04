import { test } from "node:test";
import assert from "node:assert/strict";
import { installFakeEther } from "./helpers/fake-ether.ts";
import { PLUGIN_PATH } from "./helpers/plugin-path.ts";

test("the plugin loads and answers an unknown route with 404", async () => {
  installFakeEther();
  const plugin = await import(PLUGIN_PATH);
  const res = plugin.handle({ method: "GET", path: "/nope" });
  assert.equal(res.status, 404);
});
