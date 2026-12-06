// Junk (TRaSH) filter compares whole words against the query, not substrings (S3); excludeRegex keeps 1.0.10 behaviour.
// not substrings (S3). Titles such as "Cats" or "The Watch" must not let TS/TC/CAM through.
import { test } from "node:test";
import assert from "node:assert/strict";
import { installFakeEther } from "../helpers/fake-ether.ts";
import { PLUGIN_PATH } from "../helpers/plugin-path.ts";
import { isSearch } from "../helpers/easynews.ts";

const plugin = await import(PLUGIN_PATH);

let n = 0;
const row = (fn: string, size = 3e9) => ({ hash: "h" + (++n), id: "i" + n, fn, extension: ".mkv", size, runtime: 6000, type: "VIDEO", timestamp: 1700000000 + n, sig: "s" + n, subject: "x", poster: "p" });
const body = (names: string[]) => JSON.stringify({ downURL: "https://dl.example/dl", dlFarm: "f", dlPort: "443", sid: "SID", numPages: 1, data: names.map((x) => row(x)) });
function run(names: string[], req: any, settings: any = {}): string[] {
  installFakeEther({ settings, route: (r) => (isSearch(r) ? { status: 200, body: body(names) } : undefined) });
  const res = plugin.handle(req);
  return (res.body.streams || []).map((s: any) => s.ether.releaseName);
}
const mv = (title: string, year: string) => ({ method: "GET", path: "/stream/movie/tt1.json", query: { title, year } });

test("junk word is dropped when the title only contains it as a substring", () => {
  assert.deepEqual(run(["Cats.2019.TS.x264"], mv("Cats", "2019")), []);
  assert.deepEqual(run(["The.Watch.2012.TC.x264"], mv("The Watch", "2012")), []);
  assert.deepEqual(run(["The.Watch.2012.CAM"], mv("The Watch", "2012")), []);
  assert.deepEqual(run(["The.Watch.2012.HDCAM.x264"], mv("The Watch", "2012")), []);
  assert.deepEqual(run(["Camp.2012.CAM.x264"], mv("Camp", "2012")), []);
  assert.deepEqual(run(["Scam.2012.CAM.x264"], mv("Scam", "2012")), []);
  assert.deepEqual(run(["House.2012.OU.x264"], mv("House", "2012")), []);
});

test("clean and previously dropped releases behave as before", () => {
  assert.equal(run(["Cats.2019.1080p.BluRay"], mv("Cats", "2019")).length, 1);
  assert.deepEqual(run(["Dogs.2019.TS.x264"], mv("Dogs", "2019")), []);
  assert.equal(run(["Dogs.2019.TS.x264"], mv("Dogs", "2019"), { discardLowQuality: false }).length, 1);
  assert.equal(run(["Cats.2019.TS.x264"], mv("Cats", "2019"), { discardLowQuality: false }).length, 1);
});

test("a junk word searched as a whole word is kept", () => {
  assert.equal(run(["Cats.TS.2019.x264"], mv("Cats TS", "2019")).length, 1);
  assert.equal(run(["Cam.2020.1080p.BluRay"], mv("Cam", "2020")).length, 1);
});

test("multi-part junk words need every part in the query", () => {
  assert.deepEqual(run(["Dogs.2019.HD-CAM.x264"], mv("Dogs", "2019")), []);
  assert.deepEqual(run(["Dogs.2019.HD-CAM.x264"], mv("Dogs hd", "2019")), []);
  assert.equal(run(["Dogs.HD-CAM.2019.x264"], mv("Dogs hd cam", "2019"), { strictMatch: false }).length, 1);
});

// The user's own regex keeps the 1.0.10 rule (docs: "drop matching release names", no exemption
// wording): a match is spared only when it overlaps a query token, as substring in either direction.
test("excludeRegex keeps the 1.0.10 substring exemption: loose 'ts' does not drop 'Cats'", () => {
  const s = { excludeRegex: "ts|xvid" };
  assert.equal(run(["Cats.2019.1080p.BluRay"], mv("Cats", "2019"), s).length, 1);
  assert.deepEqual(run(["Dogs.2019.xvid"], mv("Dogs", "2019"), s), []);
  assert.deepEqual(run(["Dogs.2019.1080p.mkv.ts"], mv("Dogs", "2019"), s), []);
  assert.equal(run(["Dogs.xvid.2019"], mv("Dogs xvid", "2019"), s).length, 1);
  assert.equal(run(["Cats.2019.1080p.BluRay"], mv("Cats", "2019"), { excludeRegex: "\\bts\\b|xvid" }).length, 1);
});

test("every junk match is examined: a searched title word does not hide a real junk tag", () => {
  assert.deepEqual(run(["Cam.2020.TS.x264"], mv("Cam", "2020")), []);
  assert.deepEqual(run(["Cam.2020.CAM"], mv("Cam", "2020")), []); // junk word after the release year is a tag, even if it equals the title
  assert.equal(run(["Cam.2020.1080p.BluRay"], mv("Cam", "2020")).length, 1);
  assert.equal(run(["Dogs.2019.CAM"], mv("Dogs cam", "2019"), { strictMatch: false }).length, 1); // junk word searched on its own, not in the title part
});

// Known limits of the junk list (not regressions: 1.0.10 served these too). Each is a todo test that states
// the wanted behaviour; it fails today and is reported as todo, not as a failure.
test("limit: a junk word before the year cannot be told from a title of that word (Cam.CAM.2020)", { todo: "same word in the title and as a tag before the year" }, () => {
  assert.deepEqual(run(["Cam.CAM.2020.x264"], mv("Cam", "2020")), []);
});
test("limit: a junk tag after an episode marker is not seen when the title is that word (Cam.S01E01.CAM)", { todo: "episode name or tag equal to a title word" }, () => {
  const ep = { method: "GET", path: "/stream/series/tt1:1:1.json", query: { title: "Cam" } };
  assert.deepEqual(run(["Cam.S01E01.CAM.x264"], ep), []);
});
test("limit: a title word equal to a junk word with a junk tag inside the title part (The.Cam.Girl.CAM.2014)", { todo: "junk word inside the title part" }, () => {
  assert.deepEqual(run(["The.Cam.Girl.CAM.2014.x264"], mv("The Cam Girl", "2014")), []);
});
test("limit: R5 and WORKPRINT are not in the junk list", { todo: "R5 and WORKPRINT releases are served" }, () => {
  assert.deepEqual(run(["Dogs.2019.R5.x264"], mv("Dogs", "2019")), []);
  assert.deepEqual(run(["Dogs.2019.WORKPRINT.x264"], mv("Dogs", "2019")), []);
});
