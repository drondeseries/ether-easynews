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
