// A country tag after the title ("The.Office.US.S05E10") is accepted only for the country Cinemeta
// records for the requested show. No country data (unknown, unmapped, no Cinemeta lookup): 1.0.10
// behaviour, tagged releases are not accepted. Cinemeta's real meta JSON carries "country" as free text
// ("United States", "United Kingdom").
import { test } from "node:test";
import assert from "node:assert/strict";
import { installFakeEther } from "../helpers/fake-ether.ts";
import { PLUGIN_PATH } from "../helpers/plugin-path.ts";
import { isSearch } from "../helpers/easynews.ts";
const plugin = await import(PLUGIN_PATH);

let n = 0;
const row = (fn: string) => ({ hash: "h" + ++n, id: "i" + n, fn, extension: ".mkv", size: 3e9, runtime: 6000, type: "VIDEO", timestamp: 1700000000 + n, sig: "s" + n, subject: "x", poster: "p" });
const body = (names: string[]) => JSON.stringify({ downURL: "https://dl.example/dl", dlFarm: "f", dlPort: "443", sid: "SID", numPages: 1, data: names.map(row) });
const isCinemeta = (r: { url: string }) => r.url.includes("cinemeta");
const FILES = ["The.Office.US.S05E10.1080p.WEB.x264.mkv", "The.Office.UK.S05E10.1080p.WEB.x264.mkv", "The.Office.S05E10.1080p.WEB.x264.mkv"];
const UNTAGGED = "The.Office.S05E10.1080p.WEB.x264.mkv";

// Presses The Office S05E10 by IMDb id only, so the plugin resolves it through Cinemeta.
function press(meta: Record<string, unknown> | null, files = FILES, kv?: Record<string, string>) {
  const f = installFakeEther({
    route: (r) => (isSearch(r) ? { status: 200, body: body(files) } : isCinemeta(r) ? (meta ? { status: 200, body: JSON.stringify({ meta }) } : { status: 404, body: "" }) : undefined),
  });
  for (const [k, v] of Object.entries(kv || {})) f.kv.set(k, v);
  const res = plugin.handle({ method: "GET", path: "/stream/series/tt0386676:5:10.json", query: {} });
  return { names: (res.body.streams || []).map((s: any) => s.ether.releaseName).sort() as string[], f };
}
const us = (names: string[]) => names.filter((x) => x.includes(".US."));
const uk = (names: string[]) => names.filter((x) => x.includes(".UK."));
const office = (country?: string) => ({ name: "The Office", releaseInfo: "2005–2013", year: "2005–2013", ...(country === undefined ? {} : { country }) });

test("US Office (country United States): the .US. file and the untagged file match, the .UK. file does not", () => {
  const { names } = press(office("United States"));
  assert.equal(us(names).length, 1);
  assert.equal(uk(names).length, 0);
  assert.ok(names.includes(UNTAGGED));
});
test("UK Office (country United Kingdom): the .UK. file matches, the .US. file does not", () => {
  const { names } = press({ ...office("United Kingdom"), releaseInfo: "2001–2003" });
  assert.equal(uk(names).length, 1);
  assert.equal(us(names).length, 0);
  assert.ok(names.includes(UNTAGGED));
});
test("country unknown (no field): neither tagged file, the untagged file still matches", () => {
  assert.deepEqual(press(office()).names, [UNTAGGED]);
});
test("country not in the tag set or not text: neither tagged file", () => {
  assert.deepEqual(press(office("France")).names, [UNTAGGED]);
  assert.deepEqual(press({ ...office(), country: ["United States"] }).names, [UNTAGGED]);
  assert.deepEqual(press(office("")).names, [UNTAGGED]);
});
const KEY = "imdb:tt0386676";
const again = () => plugin.handle({ method: "GET", path: "/stream/series/tt0386676:5:10.json", query: {} }).body.streams.map((s: any) => s.ether.releaseName).sort() as string[];
for (const c of ["United Kingdom, United States", "USA, UK", "United States, Germany"]) {
  test(`ambiguous country "${c}": no tagged file, first press and cached second press`, () => {
    const files = [...FILES, "The.Office.AU.S05E10.1080p.WEB.x264.mkv"];
    const { names } = press(office(c), files);
    assert.deepEqual(names, [UNTAGGED]);
    assert.deepEqual(again(), [UNTAGGED]);
  });
}
test('"USA, United States" is one tag: .US. accepted, .UK. not', () => {
  const { names } = press(office("USA, United States"));
  assert.equal(us(names).length, 1);
  assert.equal(uk(names).length, 0);
});
test("a cache entry holding two tags from the old format: no tagged file", () => {
  const { names } = press(null, FILES, { [KEY]: JSON.stringify({ title: "The Office", year: 2005, country: "United Kingdom, United States", countries: ["uk", "us"], ts: Date.now() }) });
  assert.deepEqual(names, [UNTAGGED]);
});
test("country names map to tags", () => {
  const files = ["US", "UK", "AU", "NZ", "CA"].map((t) => `The.Office.${t}.S05E10.mkv`);
  for (const [country, tag] of [["USA", "US"], ["United States of America", "US"], ["Great Britain", "UK"], ["England", "UK"], ["Australia", "AU"], ["New Zealand", "NZ"], ["Canada", "CA"]]) {
    assert.deepEqual(press(office(country), files).names, [`The.Office.${tag}.S05E10.mkv`], country);
  }
});
test("an old cache entry without a country still reads: title and year used, no tagged file", () => {
  const { names, f } = press(null, FILES, { "imdb:tt0386676": JSON.stringify({ title: "The Office", year: 2005, ts: Date.now() }) });
  assert.deepEqual(names, [UNTAGGED]);
  assert.equal(f.requests.filter(isCinemeta).length, 0);
});
test("the country is stored with the cached name and year and used on the next press", () => {
  const { names, f } = press(office("United States"));
  assert.equal(us(names).length, 1);
  assert.equal(JSON.parse(f.kv.get("imdb:tt0386676") as string).country, "United States");
  const again = plugin.handle({ method: "GET", path: "/stream/series/tt0386676:5:10.json", query: {} });
  assert.equal(again.body.streams.filter((s: any) => s.ether.releaseName.includes(".US.")).length, 1);
  assert.equal(f.requests.filter(isCinemeta).length, 1);
});
test("a request that carries its own title (no Cinemeta data) accepts no tagged release", () => {
  installFakeEther({ route: (r) => (isSearch(r) ? { status: 200, body: body(FILES) } : undefined) });
  const res = plugin.handle({ method: "GET", path: "/stream/series/tt0386676:5:10.json", query: { title: "The Office", year: "2005" } });
  assert.deepEqual((res.body.streams || []).map((s: any) => s.ether.releaseName), [UNTAGGED]);
});
test("movie 'Us' 2019 is unaffected by the country tag rules", () => {
  installFakeEther({ route: (r) => (isSearch(r) ? { status: 200, body: body(["Us.2019.1080p.BluRay.x264.mkv", "Us.And.Them.2019.1080p.BluRay.x264.mkv"]) } : undefined) });
  const res = plugin.handle({ method: "GET", path: "/stream/movie/tt1.json", query: { title: "Us", year: "2019" } });
  assert.deepEqual((res.body.streams || []).map((s: any) => s.ether.releaseName), ["Us.2019.1080p.BluRay.x264.mkv"]);
});
