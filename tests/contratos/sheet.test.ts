import { describe, expect, it } from "vitest";
import { filasAContratos } from "@/lib/contratos/importar";
import { validateContrato } from "@/lib/contratos/schema";
import { cellFor, columnKeys, rowToRecord, sameValue, serialToIso } from "@/lib/contratos/sheetFormat";
import { nextContratoId } from "@/lib/contratos/store";

// Encabezados de la planilla «Contratos BullsEye (portal)»
const HEADERS = ["ID contrato", "ID Cliente", "Cliente en la Maestra", "Cliente", "Tipo de servicio", "Estado", "Fecha inicio",
  "Duración (meses)", "Moneda", "Valor mensual", "Renovación automática", "Aviso no renovación (días)", "Etapa", "Propuesta enviada", "Columna extra"];

describe("planilla de contratos", () => {
  it("número de serie de Sheets → fecha", () => {
    expect(serialToIso(46357)).toBe("2026-12-01");
    expect(serialToIso(46023)).toBe("2026-01-01");
    expect(serialToIso(45352)).toBe("2024-03-01");
  });

  it("lee una fila sin formato (fechas en serie, montos como número)", () => {
    const keys = columnKeys(HEADERS);
    expect(keys.slice(0, 3)).toEqual(["id", "clienteId", "clienteMaestra"]);
    expect(keys[14]).toBeNull();
    const row = ["CTR-016", "480b43a1-06a1-4a6c-b504-fc38298cbbc0", "TD Synnex", "TD SYNNEX", "Consultoría", "Activo", 46357, 3, "USD", 2500, "No", 90, "Por confirmar", 46351, "x"];
    const { filas } = filasAContratos([rowToRecord(HEADERS, keys, row)]);
    expect(filas).toHaveLength(1);
    const f = filas[0];
    expect(f.id).toBe("CTR-016");
    expect(f.clienteId).toBe("480b43a1-06a1-4a6c-b504-fc38298cbbc0");
    expect(f.clienteMaestra).toBe("TD Synnex");
    const { data, errors } = validateContrato(f.input);
    expect(errors).toEqual({});
    expect(data).toMatchObject({ fechaInicio: "2026-12-01", propuestaEnviada: "2026-11-25", duracionMeses: 3, valorMensual: 2500, renovacionAutomatica: "No", diasAviso: 90 });
  });

  it("celdas vacías quedan vacías y las filas en blanco se saltan", () => {
    const keys = columnKeys(HEADERS);
    const { filas } = filasAContratos([
      rowToRecord(HEADERS, keys, ["CTR-023", "", "Bord", "Bord", "", "Terminado"]),
      rowToRecord(HEADERS, keys, ["", "", "", ""]),
    ]);
    expect(filas).toHaveLength(1);
    expect(filas[0].clienteId).toBeNull();
    expect(validateContrato(filas[0].input).data).toMatchObject({ cliente: "Bord", estado: "Terminado", fechaInicio: null, moneda: null });
  });

  it("valor para escribir en la planilla", () => {
    expect(cellFor("fechaInicio", "2027-01-01")).toBe("2027-01-01");
    expect(cellFor("valorMensual", 2280)).toBe(2280);
    expect(cellFor("notas", "=IMPORTXML(\"x\")")).toBe("'=IMPORTXML(\"x\")");
    expect(cellFor("referenciaPropuesta", "2026")).toBe("'2026");
    expect(cellFor("notas", "Confirmar firma")).toBe("Confirmar firma");
    expect(cellFor("notas", null)).toBe("");
  });

  it("compara valores de la planilla y del portal", () => {
    expect(sameValue(3, "3")).toBe(true);
    expect(sameValue("", null)).toBe(true);
    expect(sameValue("Sí", "Sí ")).toBe(true);
    expect(sameValue(null, 0)).toBe(false);
    expect(sameValue("a", "b")).toBe(false);
  });

  it("id correlativo para contratos nuevos", () => {
    expect(nextContratoId(["CTR-001", "CTR-047", "ctr-abc", "CTR-010"])).toBe("CTR-048");
    expect(nextContratoId([])).toBe("CTR-001");
  });
});
