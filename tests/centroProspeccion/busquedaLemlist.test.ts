import { describe, expect, it, vi } from "vitest";

const lem = vi.hoisted(() => ({ res: null as unknown }));
vi.mock("@/lib/hubspotPool", () => ({ listPoolProperties: async () => [], searchPool: async () => ({ companies: [], total: 0 }) }));
vi.mock("@/lib/lemlistDatabase", () => ({ getLemlistCompanyFilters: async () => ({ ok: false }), searchLemlistCompanies: async () => lem.res }));
vi.mock("@/lib/claude", () => ({ callClaude: async () => ({ content: [] }), HAIKU_MODEL: "x" }));
vi.mock("@/lib/wishlist", () => ({ isExcluded: () => false, lemlistCompanyToCard: (c: unknown) => c, poolCompanyToCard: (c: unknown) => c }));

import { runUnifiedSearch } from "@/lib/unifiedSearch";

const run = () => runUnifiedSearch({} as never, {
  filters: { countries: ["Chile"] }, cursor: { phase: "lemlist", hsOffset: 0, lemPage: 3 }, pageSize: 30,
  exclusions: { domains: [], names: [], keywords: [] }, lemlistKey: "k", catalog: { industryTaxonomy: "lemlist" },
});

describe("runUnifiedSearch con Lemlist", () => {
  it("una falla de Lemlist no agota la búsqueda", async () => {
    lem.res = { ok: false, status: 500, error: "x" };
    const r = await run();
    expect(r.next).toEqual({ phase: "lemlist", hsOffset: 0, lemPage: 3 });
    expect(r.sourceError).toContain("500");
  });
  it("sin más resultados sí la agota", async () => {
    lem.res = { ok: true, data: { companies: [], total: 60 } };
    const r = await run();
    expect(r.next.phase).toBe("done");
    expect(r.sourceError).toBeUndefined();
  });
});
