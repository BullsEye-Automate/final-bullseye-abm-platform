import { describe, expect, it } from "vitest";
import { autoPicks, coachingAlerts, critAvg, lastClosedQuincena, type Review } from "@/lib/celulasSdr/coaching";

describe("lastClosedQuincena", () => {
  it("segunda quincena del mes anterior si estamos en la primera", () => {
    expect(lastClosedQuincena("2026-01-10")).toEqual({ key: "2025-12-2", from: "2025-12-16", to: "2025-12-31" });
  });
  it("primera quincena del mes si ya pasó el 15", () => {
    expect(lastClosedQuincena("2026-12-22")).toEqual({ key: "2026-12-1", from: "2026-12-01", to: "2026-12-15" });
  });
});

describe("autoPicks", () => {
  const P = { key: "2026-12-1", from: "2026-12-01", to: "2026-12-15" };
  const ev = (id: string, score: number, d = "2026-12-05", s = "ana") => ({ id, d, s, score });
  it("mejor, más baja y una al azar, siempre la misma", () => {
    const xs = [ev("a", 80), ev("b", 40), ev("c", 60), ev("d", 70), ev("z", 90, "2026-12-20")];
    const p1 = autoPicks(xs, "ana", P);
    expect(p1.map((x) => [x.e.id, x.kind])).toEqual([["a", "mejor"], ["b", "peor"], [p1[2].e.id, "azar"]]);
    expect(["c", "d"]).toContain(p1[2].e.id);
    expect(autoPicks(xs, "ana", P)).toEqual(p1);
  });
  it("con una sola llamada, solo la mejor", () => {
    expect(autoPicks([ev("a", 50)], "ana", P).length).toBe(1);
  });
});

describe("coachingAlerts", () => {
  const base = (p: Partial<Review>): Review => ({
    id: "r1", callId: "x", sdr: "ana", sdrName: "Ana", leader: null, client: null, clientName: null, callDate: "2026-12-01", dur: 60,
    prospect: null, prospectJob: null, prospectCompany: null, alloScore: 70, alloCrit: [], alloStrength: null, alloImprove: null,
    reason: null, markedBy: "x@y", markedAt: "2026-12-01T10:00:00Z", status: "por_revisar", evalDate: null, evaluator: null,
    callType: null, result: null, crit: {}, strengths: null, improve: null, feedbackDate: null, agreements: [], leaderComment: null,
    updatedAt: "", updatedBy: "", ...p,
  });
  it("acuerdo vencido, marcada sin revisar y sin sesión", () => {
    const r = base({ agreements: [{ id: "a", text: "Confirmar cargo", resp: "SDR", due: "2026-12-10", state: "En curso" }] });
    const al = coachingAlerts([r], [], "2026-12-22");
    expect(al.some((a) => a.text.includes("acuerdo vencido hace 12 días"))).toBe(true);
    expect(al.some((a) => a.text.includes("marcada hace 21 días"))).toBe(true);
    expect(al.some((a) => a.text.includes("sin sesión"))).toBe(true);
  });
  it("con sesión agendada a futuro no avisa sesión", () => {
    const al = coachingAlerts([base({ status: "feedback", feedbackDate: "2026-12-01" })], [{ id: "s", sdr: "ana", sdrName: "Ana", date: "2026-12-24", time: null, done: false, note: null, by: "", at: "" }], "2026-12-22");
    expect(al).toEqual([]);
  });
  it("promedio de criterios", () => {
    expect(critAvg({ crit: { ap: 4, de: 3, ob: null } })).toBe(3.5);
  });
});
