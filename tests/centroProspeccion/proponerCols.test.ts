import { describe, expect, it } from "vitest";
import { mapColumns } from "@/lib/centroProspeccion/proponerCols";

describe("mapColumns", () => {
  it("reconoce las columnas del listado al instante", () => {
    const c = mapColumns(["Empresa", "Sitio web", "LinkedIn de la empresa", "País", "Industria", "Tamaño aproximado (empleados)", "Calce ICP (%)", "Por qué encaja", "Fuente"]);
    expect(c).toEqual({ empresa: 0, web: 1, linkedin: 2, pais: 3, industria: 4, tamano: 5, fit: 6, porque: 7, fuente: 8 });
  });
  it("reconoce las columnas de la tarea programada", () => {
    const c = mapColumns(["Empresa", "Sitio web", "LinkedIn de la empresa", "País", "Industria", "Tamaño aproximado (empleados)", "Por qué encaja", "Nombre de fantasía"]);
    expect(c.empresa).toBe(0);
    expect(c.web).toBe(1);
    expect(c.linkedin).toBe(2);
    expect(c.fit).toBe(-1);
    expect(c.porque).toBe(6);
  });
  it("sin columna Empresa exacta usa la que nombra a la empresa", () => {
    const c = mapColumns(["#", "Razón social", "Web", "LinkedIn"]);
    expect(c.empresa).toBe(1);
    expect(c.web).toBe(2);
    expect(c.linkedin).toBe(3);
  });
});
