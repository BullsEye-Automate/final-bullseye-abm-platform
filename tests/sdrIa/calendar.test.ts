import { describe, expect, it } from "vitest";
import { chileDay, chileToUtc, compactSlots, pickTwo, slotLabel, type Slot } from "@/lib/sdrIa/calendar";
import { withCalendarBlock } from "@/lib/sdrIa/calendarTools";

describe("hora de Chile", () => {
  it("verano (UTC-3) e invierno (UTC-4)", () => {
    expect(chileToUtc("2026-12-15", 10, 30).toISOString()).toBe("2026-12-15T13:30:00.000Z");
    expect(chileToUtc("2026-07-15", 10, 30).toISOString()).toBe("2026-07-15T14:30:00.000Z");
  });
  it("día y etiqueta", () => {
    expect(chileDay(new Date("2026-12-11T02:00:00Z"))).toBe("2026-12-10");
    expect(slotLabel(new Date("2026-12-15T13:30:00Z"))).toMatch(/^martes,? 15 de diciembre a las 10:30$/);
  });
});

const s = (dia: string, h: number): Slot => ({ inicio: `${dia}T${String(h).padStart(2, "0")}:00:00.000Z`, etiqueta: `${dia} ${h}`, dia, franja: h < 13 ? "mañana" : "tarde" });

describe("opciones", () => {
  it("una de mañana y una de tarde en días distintos", () => {
    const r = pickTwo([s("2026-12-11", 9), s("2026-12-11", 15), s("2026-12-14", 16)]);
    expect(r.map((x) => `${x.dia} ${x.franja}`)).toEqual(["2026-12-11 mañana", "2026-12-14 tarde"]);
  });
  it("máx. 3 por día, mezclando franjas", () => {
    const r = compactSlots([s("2026-12-11", 9), s("2026-12-11", 10), s("2026-12-11", 11), s("2026-12-11", 15)]);
    expect(r).toHaveLength(3);
    expect(r.some((x) => x.franja === "tarde")).toBe(true);
  });
});

describe("bloque del prompt", () => {
  it("agrega, reemplaza sin duplicar y quita la regla antigua", () => {
    const base = "## Cierre\nDisponibilidad: por ahora no tienes acceso a la agenda de Mario.\nPide el correo.";
    const once = withCalendarBlock(base, "Mario Ojeda");
    expect(once).not.toMatch(/no tienes acceso a la agenda/);
    expect(once).toMatch(/consultar_disponibilidad/);
    const twice = withCalendarBlock(once, "Mario Ojeda");
    expect(twice.match(/agenda:inicio/g)).toHaveLength(1);
    expect(withCalendarBlock(twice, null)).not.toMatch(/agenda:inicio/);
  });
});
