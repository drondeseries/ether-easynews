// A refused login sets the health state; a later good search whose results hold a junk-filtered
// file and a country-tagged file clears it and still returns the right streams.
import { test } from "node:test";
import assert from "node:assert/strict";
import { installFakeEther } from "../helpers/fake-ether.ts";
import { PLUGIN_PATH } from "../helpers/plugin-path.ts";
import { isSearch } from "../helpers/easynews.ts";
const plugin = await import(PLUGIN_PATH);

let n = 0;
const row = (fn: string) => ({ hash: "h" + ++n, id: "i" + n, fn, extension: ".mkv", size: 3e9, runtime: 6000, type: "VIDEO", timestamp: 1700000000 + n, sig: "s" + n, subject: "x", poster: "p" });
const body = (names: string[]) => JSON.stringify({ downURL: "https://dl.example/dl", dlFarm: "f", dlPort: "443", sid: "SID", numPages: 1, data: names.map(row) });
const health = () => plugin.handle({ method: "GET", path: "/ether/health" }).body;

test("a 401, then a good search with a junk file and country-tagged files: health clears, right streams", () => {
  let mode: "401" | "ok" = "401";
  const files = ["The.Office.US.S05E10.1080p.WEB.x264.mkv", "The.Office.UK.S05E10.1080p.WEB.x264.mkv", "The.Office.S05E10.CAM.x264.mkv"];
  installFakeEther({
    route: (r) =>
      isSearch(r)
        ? mode === "401" ? { status: 401, body: "" } : { status: 200, body: body(files) }
        : r.url.includes("cinemeta") ? { status: 200, body: JSON.stringify({ meta: { name: "The Office", releaseInfo: "2005–2013", year: "2005–2013", country: "United States" } }) } : undefined,
  });
  const req = { method: "GET", path: "/stream/series/tt0386676:5:10.json", query: {} };
  plugin.handle(req);
  assert.equal(health().status, "attention");
  mode = "ok";
  const res = plugin.handle(req);
  assert.deepEqual(health(), { status: "ok", reason: "" });
  assert.deepEqual((res.body.streams || []).map((s: any) => s.ether.releaseName), ["The.Office.US.S05E10.1080p.WEB.x264.mkv"]);
});
