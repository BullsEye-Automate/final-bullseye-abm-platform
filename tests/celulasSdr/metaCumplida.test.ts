import { describe, expect, it } from "vitest";
import { goalMet, suggestedSplit } from "@/lib/celulasSdr/engine";

describe("meta cumplida y reparto sugerido", () => {
  it("reparte en proporción a lo que falta y omite lo cumplido", () => {
    const sp = suggestedSplit([["a", 6], ["b", 0], ["c", 2]]);
    expect(sp.map((x) => x.c)).toEqual(["a", "c"]);
    expect(sp[0].p).toBeCloseTo(0.75);
    expect(sp[1].p).toBeCloseTo(0.25);
  });
  it("sin pendientes no sugiere nada", () => {
    expect(suggestedSplit([["a", 0]])).toEqual([]);
  });
  it("meta cumplida solo con meta mayor a cero", () => {
    expect(goalMet({ goal: 10, held: 10, rem: 0 })).toBe(true);
    expect(goalMet({ goal: 10, held: 9, rem: 1 })).toBe(false);
    expect(goalMet({ goal: 0, held: 3, rem: 0 })).toBe(false);
  });
});
