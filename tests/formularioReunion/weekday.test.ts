import { describe, expect, it } from "vitest";
import { fixWeekdays, weekdayEs } from "@/lib/formularioReunion/weekday";
import { dateLabel, emailSubject } from "@/lib/formularioReunion/compose";

describe("día de la semana de la reunión", () => {
  it("calcula el día correcto", () => {
    expect(weekdayEs("04/12/2026")).toBe("viernes");
    expect(weekdayEs("2026-12-04")).toBe("viernes");
    expect(weekdayEs("07/12/2026")).toBe("lunes");
    expect(weekdayEs("31/02/2026")).toBe("");
  });

  it("corrige el día que escribe la IA junto a una fecha", () => {
    expect(fixWeekdays("La reunión del jueves 04/12/2026 es clave.", 2026)).toBe("La reunión del viernes 04/12/2026 es clave.");
    expect(fixWeekdays("Jueves, 4/12 a las 10:00", 2026)).toBe("Viernes, 4/12 a las 10:00");
    expect(fixWeekdays("el jueves 4 de diciembre de 2026", 2026)).toBe("el viernes 4 de diciembre de 2026");
    expect(fixWeekdays("el miércoles 2 de diciembre", 2026)).toBe("el miércoles 2 de diciembre");
    expect(fixWeekdays("sin fechas: jueves por la tarde", 2026)).toBe("sin fechas: jueves por la tarde");
  });

  it("el asunto del correo lleva el día correcto", () => {
    expect(dateLabel("2026-12-04", true)).toBe("Viernes 04/12/2026");
    const s = emailSubject({ cliente: "Ki", empresa: "Caja Arequipa", pais: "Perú", contacto: "", cargo: "", fecha: "04/12/2026", hora: "10:45" });
    expect(s).toBe("Nueva reunión agendada: Ki / Caja Arequipa – Viernes 04/12/2026, 10:45 AM (hora de Perú)");
  });
});
