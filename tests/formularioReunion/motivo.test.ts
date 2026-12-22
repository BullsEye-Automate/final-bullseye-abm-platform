import { describe, expect, it } from "vitest";
import { motivoColumnFor, scoreRow } from "@/lib/formularioReunion/motivo";

const row = { Empresa: " Colun", Contacto: "Ignacio Navarro", "Responsable de la reunión": "Pamela Alveal", "Fecha de la reunión": "09/12/2026", "ID Reunión": "abc" };

describe("motivo de reagendamiento / no realización", () => {
  it("columna según el estado", () => {
    expect(motivoColumnFor("Reagendar")).toBe("Motivo del reagendamiento");
    expect(motivoColumnFor("No")).toBe("Motivo de no realización");
    expect(motivoColumnFor("Si")).toBeNull();
    expect(motivoColumnFor("Pendiente")).toBeNull();
  });
  it("calza por ID Reunión", () => {
    expect(scoreRow(row, 5, { id: "abc" })).toBeGreaterThan(0);
    expect(scoreRow(row, 5, { id: "otro" })).toBe(0);
  });
  it("exige empresa y responsable; la fila informada suma", () => {
    expect(scoreRow(row, 5, { empresa: "colun", responsable: "Pamela Alveal" })).toBeGreaterThan(0);
    expect(scoreRow(row, 5, { empresa: "Colun", responsable: "Otra SDR" })).toBe(0);
    expect(scoreRow(row, 5, { empresa: "Carozzi" })).toBe(0);
    const t = { empresa: "Colun", contacto: "Ignacio Navarro", fecha: "9/12/2026", row: 5 };
    expect(scoreRow(row, 5, t)).toBeGreaterThan(scoreRow(row, 6, t));
  });
});
