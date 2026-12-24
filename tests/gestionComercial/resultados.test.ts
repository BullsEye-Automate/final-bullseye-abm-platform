import { describe, expect, it } from "vitest";
import { grupo, llamadas, origen, resultados, type FilaPlanilla } from "@/lib/gestionComercial/resultados";
import { armarPropuesta, propuestaDelContexto, tablas, validar, type Seguimiento } from "@/lib/gestionComercial/rules";

// Empresas y contactos inventados
const f = (id: string, empresa: string, ag: string, responsable: string): FilaPlanilla => ({ id, empresa, contacto_nombre: null, fecha_agendamiento: ag, fecha_reunion: ag, realizado: "Si", responsable });
const seg = (o: Partial<Seguimiento>): Seguimiento => ({ id: "x", v: 1, estado: "activo", cierre: "", cerradoEl: "", agendado: false, enlace: "", novedad: "", origen: "manual", historial: [], at: "", by: "", empresa: "Uno", contacto: "", email: "", etapa: "En seguimiento", accion: "Llamar", contexto: "", fecha: "2027-01-20", hora: "", monto: null, variable: null, moneda: "UF", sugerida: false, cierreEst: "", prob: null, servicios: [], vendedor: "", propuesta: "", agendo: "", ...o });
const FILAS = [f("1", "Empresa Uno", "2027-01-05", "Pamela Alveal"), f("2", "Empresa Uno", "2027-01-12", "Consuelo Contador"), f("3", "Empresa Dos", "2027-01-08", "Matias Abello"), f("4", "Empresa Tres", "2026-12-20", "Consuelo Contador")];
const ver = (s: Seguimiento[], d = "2027-01-01", h = "2027-01-31") => Object.fromEntries(resultados(s, FILAS, d, h).map((x) => [x.quien, [x.reuniones.length, x.propuestas.length, x.cierres.length]]));

describe("resultados por quién agendó", () => {
  it("reconoce a Pame y Mati como los escriben la planilla y Allo", () => {
    expect(["Pamela Aveal", "Pamela Alveal", "Matias Abello", "Matías Abello", "Consuelo Contador"].map(grupo)).toEqual(["Pamela Alveal", "Pamela Alveal", "Matías Abello", "Matías Abello", "Otras personas"]);
  });
  it("propuestas y cierres van a quien agendó; una reunión posterior no quita el negocio", () => {
    const s = [seg({ id: "a", empresa: "Empresa Uno", propuesta: "2027-01-15" }), seg({ id: "b", empresa: "Empresa Dos", propuesta: "2027-01-10", estado: "cerrado", cierre: "Ganado", cerradoEl: "2027-01-30" }),
      seg({ id: "c", empresa: "Empresa Tres", propuesta: "2026-12-28" }), seg({ id: "d", empresa: "Sin Planilla", propuesta: "2027-01-11" }), seg({ id: "e", empresa: "Empresa Dos", estado: "cerrado", cierre: "Perdido", cerradoEl: "2027-01-30" })];
    expect(ver(s)).toEqual({ "Pamela Alveal": [1, 1, 0], "Matías Abello": [1, 1, 1], "Otras personas": [1, 0, 0], "Sin reunión registrada": [0, 1, 0] });
    expect(ver(s, "2026-12-01", "2026-12-31")["Otras personas"]).toEqual([1, 1, 0]);
  });
  it("lo corregido a mano manda y un negocio repetido cuenta una vez", () => {
    const s = [seg({ id: "a", empresa: "Empresa Uno", propuesta: "2027-01-15", agendo: "Matías Abello" }), seg({ id: "b", empresa: "Empresa Uno", propuesta: "2027-01-15", agendo: "Matías Abello" })];
    expect(ver(s)["Matías Abello"][1]).toBe(1); expect(ver(s)["Pamela Alveal"][1]).toBe(0);
  });
  it("una reunión antigua no le gana a la que reactivó el negocio", () => {
    const l = [f("v", "Empresa Uno", "2025-01-05", "Consuelo Contador"), ...FILAS];
    expect(origen({ empresa: "Empresa Uno", contacto: "" }, l, "2027-01-15")?.id).toBe("1");
    expect(origen({ empresa: "Empresa Uno", contacto: "" }, l, "2026-12-01")?.id).toBe("v");
  });
});
it("score: solo la cuenta BullsEye, y Pame y Mati desde el 4 de enero", () => {
  const e = (d: string, s: string, c: string, score: number) => ({ d, s, c, score, calls: 10 });
  const l = [e("2027-01-03", "pamela aveal", "be", 10), e("2027-01-04", "pamela aveal", "be", 80), e("2027-01-05", "pamela aveal", "be", 71), e("2027-01-05", "pamela aveal", "otra", 20), e("2027-01-02", "consuelo contador", "be", 60)];
  const r = llamadas(l, l, "be");
  expect(r.filas).toEqual([{ quien: "Pamela Alveal", llamadas: 20, evaluadas: 2, score: 76 }, { quien: "Matías Abello", llamadas: 0, evaluadas: 0, score: null }, { quien: "Otras personas", llamadas: 10, evaluadas: 1, score: 60 }]);
  expect(r.total).toMatchObject({ llamadas: 30, evaluadas: 3 });
});
describe("fecha de la propuesta", () => {
  it("se lee del contexto solo si está escrita", () => {
    const p = (t: string) => propuestaDelContexto(t, "2026-12-23");
    expect(["Propuesta enviada el 16 oct.", "Tiene propuesta y contrato desde el 15 dic. Duda", "Postergado. Propuesta enviada el 28 de diciembre", "Se le escribió el 6 oct", "El 15 dic dijo que compartiría la propuesta con su equipo", "Propuesta enviada el 31 feb"].map(p)).toEqual(["2026-10-16", "2026-12-15", "2025-12-28", "", "", ""]);
  });
  it("se valida, se copia a la planilla y el correo no la pisa ni la inventa", () => {
    const x = { empresa: "Uno", accion: "Llamar", etapa: "En seguimiento", fecha: "2027-01-20" };
    expect(validar({ ...x, propuesta: "2027-13-01" }).error).toContain("propuesta");
    expect(validar({ ...x, propuesta: "2027-01-10", agendo: "Alguien" }).datos).toMatchObject({ propuesta: "2027-01-10", agendo: "" });
    const [t] = tablas([seg({ propuesta: "2027-01-10", agendo: "Matías Abello" })]);
    expect(t[1][t[0].indexOf("Propuesta enviada")]).toBe("2027-01-10"); expect(t[1]).toHaveLength(t[0].length);
    const ia = (seguimiento_id: string | null, propuesta_enviada: string) => armarPropuesta({ relevante: true, seguimiento_id, empresa: "Dos", accion: "Ver", propuesta_enviada }, { segs: [seg({ propuesta: "2027-01-10", agendo: "Matías Abello" })], hoy: "2027-01-15", ext: [] })!.datos;
    expect(ia("x", "2027-01-14")).toMatchObject({ propuesta: "2027-01-10", agendo: "Matías Abello" });
    expect([ia(null, "2027-01-14").propuesta, ia(null, "2027-02-14").propuesta, ia(null, "pronto").propuesta]).toEqual(["2027-01-14", "", ""]);
  });
});
