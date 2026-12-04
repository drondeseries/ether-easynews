// Shared pieces for the pipeline tests: fixture loading and a search router.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { FakeRequest, FakeResponse, Route } from "./fake-ether.ts";

export function fixtureText(name: string): string {
  return readFileSync(fileURLToPath(new URL(`../fixtures/${name}.json`, import.meta.url)), "utf8");
}

export const SEARCH_PATH = "/3.0/api/search";

export function isSearch(req: FakeRequest): boolean {
  return new URL(req.url).pathname === SEARCH_PATH;
}

// The query text the plugin sent to Easynews (the gps parameter).
export function searchText(req: FakeRequest): string {
  return new URL(req.url).searchParams.get("gps") || "";
}

export type SearchRule = { when: (query: string) => boolean; fixture: string };

// Answers Easynews search requests from fixtures: the first rule whose `when`
// accepts the query wins, any other search gets an empty result. Requests to
// other hosts are left unrouted (so the fake throws).
export function searchRoute(rules: SearchRule[], extra?: Route): Route {
  return (req) => {
    if (isSearch(req)) {
      const rule = rules.find((r) => r.when(searchText(req)));
      return { status: 200, body: fixtureText(rule ? rule.fixture : "empty") };
    }
    return extra ? extra(req) : undefined;
  };
}

export function json(status: number, body: unknown): FakeResponse {
  return { status, headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
}

// Releases named in a /stream answer, sorted so tests do not depend on order.
export function releaseNames(res: any): string[] {
  return (res.body.streams as any[]).map((s) => s.ether.releaseName).sort();
}

// A different title per index ("Harbor Aaa", "Harbor Aab", ...), so each search
// has its own query and cache key.
export function uniqueTitle(i: number): string {
  let n = i;
  let out = "";
  for (let k = 0; k < 3; k++) {
    out = String.fromCharCode(97 + (n % 26)) + out;
    n = Math.floor(n / 26);
  }
  return `Harbor ${out[0].toUpperCase()}${out.slice(1)}`;
}

// Answers any search with the movie fixture renamed to the title in the query,
// so every uniqueTitle() search finds two releases and stores a stream-link batch.
export const anyTitleRoute: Route = (req) => {
  if (!isSearch(req)) return undefined;
  const m = /^(harbor [a-z]{3})\b/.exec(searchText(req).toLowerCase());
  const name = m ? m[1].replace(" ", ".") : "Blue.Harbor";
  return { status: 200, body: fixtureText("movie-search").replaceAll("Blue.Harbor", name) };
};

export function movieRequest(title: string) {
  return { method: "GET", path: "/stream/movie/tt0000001.json", query: { title, year: "2015" } };
}
