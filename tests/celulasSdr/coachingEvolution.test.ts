import { describe, expect, it } from "vitest";
import { buildEvolution, itemExtremes, monthReport, monthReportText, prevMonth, type Review } from "@/lib/celulasSdr/coaching";

const c = (xs: (number | null)[]) => xs;

describe("ítems de la pauta", () => {
  it("encuentra el más bajo y el más alto", () => {
    const x = itemExtremes(c([4, 3, 2, 3, 2.5, null, 4, 5]));
    expect(x.low?.l).toBe("Discovery");
    expect(x.high?.l).toBe("Comunicación");
  });
  it("sin datos devuelve null", () => {
    expect(itemExtremes([null, null]).low).toBeNull();
  });
});

describe("evolución y reporte del mes", () => {
  const evals = [
    { d: "2026-11-10", s: "pam", c: "simplex", score: 50, crit: c([3, 3, 2, 3, 2, 3, 3, 4]) },
    { d: "2026-11-20", s: "pam", c: "simplex", score: 60, crit: c([3, 3, 2, 3, 2, 3, 3, 4]) },
    { d: "2026-12-05", s: "pam", c: "ccch", score: 65, crit: c([4, 3, 3, 3, 3, 3, 3, 4]) },
  ];
  const evo = buildEvolution(evals, ["2026-11", "2026-12"]);
  it("promedia por mes y por cliente", () => {
    expect(evo.sdr.pam["2026-11"].avg).toBe(55);
    expect(evo.sdr.pam["2026-12"].n).toBe(1);
    expect(evo.client.pam.ccch["2026-12"].avg).toBe(65);
  });
  it("compara con el mes anterior y el ítem más bajo", () => {
    const review = { sdr: "pam", sdrName: "Pamela", status: "feedback", evalDate: "2026-12-10", feedbackDate: "2026-12-11", markedAt: "2026-12-09T10:00:00Z",
      agreements: [{ id: "a", text: "Escucha activa", resp: "SDR", due: "2026-12-15", state: "En curso" }] } as unknown as Review;
    const [r] = monthReport(evo, "2026-12", [{ key: "pam", name: "Pamela" }], [review], [], "2026-12-23");
    expect(r.delta).toBe(10);
    expect(r.low?.l).toBe("Discovery");
    expect(r.lowNow).toBe(3);
    expect(r.improved).toBe(true);
    expect(r.feedbacks).toBe(1);
    expect(r.agrLate).toBe(1);
    expect(monthReportText([r], "Diciembre 2026")).toContain("Pamela: puntaje Allo 55 → 65 (+10)");
  });
  it("mes anterior cruza el año", () => {
    expect(prevMonth("2027-01")).toBe("2026-12");
  });
});
