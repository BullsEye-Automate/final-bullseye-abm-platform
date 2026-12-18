import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { filasAContratos, normValue } from "@/lib/contratos/importar";
import { validateContrato } from "@/lib/contratos/schema";

// Lee el Excel igual que scripts/contratos/cargar.ts
function leer(aoa: unknown[][]) {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa, { cellDates: true }), "Contratos");
  const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
  const wb2 = XLSX.read(buf, { cellDates: true });
  return XLSX.utils.sheet_to_json<Record<string, unknown>>(wb2.Sheets.Contratos, { defval: null, raw: true });
}

describe("lectura del Excel de contratos", () => {
  it("encabezados de la planilla de Cote, fechas de Excel y «Si»", () => {
    const rows = leer([
      ["ID", "Cliente", "Estado", "Fecha inicio", "Duración (meses)", "Renovación automática", "Aviso no renovación (días)", "Moneda", "Valor mensual", "Fecha término", "Columna rara"],
      ["td-2026", "TD SYNNEX", "Activo", new Date(2026, 11, 1), 3, "No", 90, "usd", "2.500", new Date(2027, 1, 28), "x"],
      [null, null, null, null, null, null, null, null, null, null, null],
      ["nov-2026", "Noventiq", "activo", "01-11-2026", 2, "Si", null, "USD", 2500, null, null],
    ]);
    const { filas, desconocidos, ignorados } = filasAContratos(rows);
    expect(filas).toHaveLength(2); // la fila vacía no cuenta
    expect(ignorados).toEqual(["Fecha término"]);
    expect(desconocidos).toEqual(["Columna rara"]);
    const [td, nov] = filas;
    expect(td.id).toBe("td-2026");
    expect(td.input).toMatchObject({ fechaInicio: "2026-12-01", duracionMeses: 3, renovacionAutomatica: "No", moneda: "USD", valorMensual: 2500 });
    expect(nov.input).toMatchObject({ estado: "Activo", fechaInicio: "2026-11-01", renovacionAutomatica: "Sí", diasAviso: null });
    expect(validateContrato(td.input).errors).toEqual({});
    expect(validateContrato(nov.input).errors).toEqual({});
  });
  it("normaliza valores sin inventar", () => {
    expect(normValue("fechaInicio", "1/3/2027")).toBe("2027-03-01");
    expect(normValue("valorMensual", "1.234,5")).toBe(1234.5);
    expect(normValue("estado", "Vigente")).toBe("Vigente"); // queda tal cual y la validación lo rechaza
    expect(normValue("notas", "  ")).toBeNull();
  });
});
