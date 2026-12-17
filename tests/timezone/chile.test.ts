import { describe, it, expect } from "vitest";
import { chileOffsetHours, toChileParts, chileDayKey, chileDayStartMs } from "@/lib/timezone";
import { callDateKey } from "@/lib/sdrAnalytics";
import { chileToday } from "@/lib/celulasSdr/calendar";

// Chile tiene horario de verano: UTC-3 (sep–abr) y UTC-4 (abr–sep).
describe("hora de Chile", () => {
  it("usa UTC-3 en verano (diciembre)", () => {
    const d = new Date("2026-12-15T12:48:26Z"); // primera llamada real del 15-dic
    expect(chileOffsetHours(d)).toBe(-3);
    expect(toChileParts(d).getUTCHours()).toBe(9); // 09:48 en Chile, no 08:48
  });

  it("usa UTC-4 en invierno (julio)", () => {
    const d = new Date("2026-07-15T13:00:00Z");
    expect(chileOffsetHours(d)).toBe(-4);
    expect(toChileParts(d).getUTCHours()).toBe(9);
  });

  it("día de Chile de una llamada nocturna", () => {
    // 23:30 UTC del 15-dic = 20:30 del 15-dic en Chile (verano)
    expect(callDateKey("2026-12-15T23:30:00Z")).toBe("2026-12-15");
    // 03:30 UTC del 16-dic = 00:30 del 16-dic en Chile (verano); antes caía el 15
    expect(chileDayKey("2026-12-16T03:30:00Z")).toBe("2026-12-16");
    // invierno: 03:30 UTC = 23:30 del día anterior
    expect(chileDayKey("2026-07-16T03:30:00Z")).toBe("2026-07-15");
    expect(chileToday(new Date("2026-12-16T03:30:00Z"))).toBe("2026-12-16");
  });

  it("inicio del día de Chile en UTC", () => {
    expect(new Date(chileDayStartMs("2026-12-16")).toISOString()).toBe("2026-12-16T03:00:00.000Z");
    expect(new Date(chileDayStartMs("2026-07-16")).toISOString()).toBe("2026-07-16T04:00:00.000Z");
  });
});
