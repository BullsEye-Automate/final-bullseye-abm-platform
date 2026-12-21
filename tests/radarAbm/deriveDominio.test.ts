import { describe, expect, it } from "vitest";
import { deriveClientData, type FlatCompany } from "@/lib/radarAbm/derive";
import { DEFAULT_CONFIG } from "@/lib/radarAbm/dictionaries";

// Sin el dominio, la revisión de recomendaciones IA comparaba solo por nombre
describe("deriveClientData", () => {
  it("conserva el dominio de cada empresa", () => {
    const base = { ind: null, pais: "Chile", employees: 300, icp: "A", sdr: "Sin SDR", asg: "2026-12-01", st: "En gestión" };
    const companies = [{ id: "1", n: "Easy", dom: "easy.cl", ...base }, { id: "2", n: "Sin web", ...base }] as FlatCompany[];
    const r = deriveClientData({ name: "X", pipeline: false, companies, contacts: [], meetings: [], deals: [], cfg: DEFAULT_CONFIG, today: "2026-12-21" });
    expect(r.companies.map((c) => c.dom)).toEqual(["easy.cl", undefined]);
  });
});
