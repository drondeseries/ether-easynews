// Adult category search: GET /ether/search answers product-code searches with lazy streams.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { installFakeEther } from "../helpers/fake-ether.ts";
import { PLUGIN_PATH } from "../helpers/plugin-path.ts";
import { isSearch, json, searchText } from "../helpers/easynews.ts";

const plugin = await import(PLUGIN_PATH);
const MB = 1024 * 1024;

function row(over: Record<string, unknown>) {
  return {
    hash: "h0", id: "i0", fn: "X", extension: ".mp4", size: 2000 * MB, runtime: 7200, type: "VIDEO",
    password: false, virus: false, sig: "sig", subject: "s", poster: "p@example.invalid", ...over,
  };
}
const DATA = [
  row({ hash: "hA", id: "iA", fn: "MIDA-775", extension: ".mp4", size: 3000 * MB, sig: "sigA" }),
  row({ hash: "hB", id: "iB", fn: "MIDA-775-small", size: 100 * MB }),
  row({ hash: "hC", id: "iC", fn: "MIDA-775-pass", password: true }),
  row({ hash: "hD", id: "iD", fn: "MIDA-775-virus", virus: true }),
  row({ hash: "hE", id: "iE", fn: "MIDA-775-short", runtime: 120 }),
  row({ hash: "hF", id: "iF", fn: "MIDA-775-rar", extension: ".rar" }),
  row({ hash: "hG", id: "iG", fn: "MIDA-775-audio", extension: ".mp3", type: "AUDIO" }),
  row({ hash: "hA", id: "iA2", fn: "MIDA-775-dupe", size: 2900 * MB }),
  row({ hash: "hH", id: "iH", fn: "mida-775-hd", extension: ".mkv", size: 5000 * MB, runtime: undefined, sig: "sigH" }),
];

let fake: ReturnType<typeof installFakeEther>;
beforeEach(() => {
  fake = installFakeEther({
    route: (req) =>
      isSearch(req)
        ? json(200, { downURL: "https://members.easynews.com/dl", dlFarm: "farm1", dlPort: "443", sid: "sid1", data: DATA })
        : undefined,
  });
  fake.reset();
});

const search = (query: Record<string, string>) => plugin.handle({ method: "GET", path: "/ether/search", query });

test("category search: 6000 returns lazy streams named with extension and size, largest first", () => {
  const res = search({ query: "MIDA-775", category: "6000" });
  assert.equal(res.status, 200);
  const s = res.body.streams;
  assert.deepEqual(s.map((x: any) => x.ether.releaseName), ["mida-775-hd.mkv", "MIDA-775.mp4"]);
  assert.equal(s[1].ether.size, 3000 * MB);
  assert.ok(s.every((x: any) => x.ether.lazy === true && x.ether.id));
  assert.equal(fake.requests.length, 1);
  assert.equal(searchText(fake.requests[0]), "MIDA-775");
});

test("category search: a subcategory counts, other categories get nothing and no request", () => {
  assert.ok(search({ query: "MIDA-775", category: "6040" }).body.streams.length > 0);
  for (const category of ["2000", "3000", "", "5999"]) {
    const res = search({ query: "MIDA-775", category });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.streams, []);
  }
  assert.deepEqual(search({ query: "", category: "6000" }).body.streams, []);
  assert.equal(fake.requests.length, 1);
});

test("category search: small, password, virus, short, non-video and duplicate rows are dropped", () => {
  const names = search({ query: "MIDA-775", category: "6000" }).body.streams.map((x: any) => x.ether.releaseName);
  for (const bad of ["small", "pass", "virus", "short", "rar", "audio", "dupe"]) {
    assert.ok(!names.some((n: string) => n.includes(bad)), bad);
  }
});

test("category search: at most 20 streams", () => {
  const many = Array.from({ length: 30 }, (_, i) => row({ hash: `m${i}`, id: `m${i}`, fn: `MIDA-775-${i}`, size: (1000 + i) * MB }));
  fake.setRoute((req) => (isSearch(req) ? json(200, { downURL: "https://members.easynews.com/dl", dlFarm: "f", dlPort: "443", sid: "s", data: many }) : undefined));
  const s = search({ query: "MIDA-776", category: "6000" }).body.streams;
  assert.equal(s.length, 20);
  assert.equal(s[0].ether.size, 1029 * MB);
});

test("category search: an id opens through /ether/open to an Easynews URL", () => {
  const s = search({ query: "MIDA-775", category: "6000" }).body.streams;
  const opened = plugin.handle({ method: "GET", path: `/ether/open/${s[1].ether.id}` });
  assert.equal(opened.status, 200);
  const url = new URL(opened.body.url);
  assert.ok(url.hostname.endsWith("easynews.com"), url.hostname);
  assert.ok(url.pathname.includes("MIDA-775.mp4"), url.pathname);
  assert.equal(url.searchParams.get("sig"), "sigA");
  assert.match(opened.body.headers.Authorization, /^Basic /);
});
