import { describe, expect, it } from "vitest";
import { delNegocio, ultimaNota, type Reunion } from "@/lib/gestionComercial/reuniones";
import { calzarInicial, creacion, leerInicial, mezclarInicial, validar, type Seguimiento } from "@/lib/gestionComercial/rules";

// Empresas y personas inventadas.
const H = ["Empresa", "Contacto", "Correo", "Etapa", "Próximo paso", "Fecha del próximo seguimiento", "Contexto", "Oferta al mes", "Valor por reunión", "Moneda (UF o USD)", "Cierre estimado", "Probabilidad (%)", "Comentarios"];
const seg = (o: Partial<Seguimiento>): Seguimiento => ({ id: "uno", v: 1, estado: "activo", cierre: "", cerradoEl: "", agendado: false, enlace: "", novedad: "", origen: "archivo", historial: [], at: "", by: "", empresa: "Uno", contacto: "", email: "", etapa: "En seguimiento", accion: "Llamar", contexto: "", fecha: "2026-12-28", hora: "10:00", monto: 40, variable: null, moneda: "UF", sugerida: true, cierreEst: "", prob: null, servicios: [], vendedor: "", propuesta: "", agendo: "", ...o });
const una = (r: unknown[]) => leerInicial([H, r]).filas[0];

describe("pestaña «Inicial»", () => {
  it("lee fechas y montos como texto o como número de Sheets", () => {
    const t = una(["Uno", "", "", "Cerrar en enero", "Llamar", "28-12-2026", "", "2.100", "2,5", "usd", "31-01-2027", "", "Hola"]);
    expect(t).toMatchObject({ comentario: "Hola", datos: { fecha: "2026-12-28", monto: 2100, variable: 2.5, moneda: "USD", cierreEst: "2027-01-31" } });
    expect(una(["Uno", "", "", "", "", 46384, "", 2100, "", "UF", "", 0.3]).datos).toEqual({ empresa: "Uno", fecha: "2026-12-28", monto: 2100, moneda: "UF", prob: 30 });
  });
  it("salta filas vacías y explica las malas", () => {
    const r = leerInicial([H, [], ["Uno", "", "", "Firmado"], ["Dos", "", "", "", "", "", "", "por definir"], ["Tres", "", "", "", "", "", "", "5", "", "CLF"], ["", "Ana"]]);
    expect(r.filas).toEqual([]);
    expect(r.errores).toEqual(["Fila 3 (Uno): Elige una etapa.", "Fila 4 (Dos): El monto no es válido.", "Fila 5 (Tres): la moneda debe ser UF o USD.", "Fila 6: falta la empresa."]);
    expect(() => leerInicial([["Hola"]])).toThrow("Empresa");
  });
  it("con varios seguimientos elige el del mismo paso", () => {
    const l = [seg({}), seg({ id: "dos", accion: "Enviar caso", fecha: "2026-12-30" })];
    expect(calzarInicial(l, una(["UNO", "", "", "", "Enviar caso"]))).toMatchObject({ seg: { id: "dos" }, seguro: true });
    expect(calzarInicial(l, una(["Uno", "", "", "", "Otra cosa"]))).toMatchObject({ seguro: false });
    expect(calzarInicial(l, una(["Nueva"]))).toBeNull();
  });
  it("manda la planilla solo si nadie editó el negocio", () => {
    const f = una(["Uno", "Ana", "", "Cerrar en enero", "", "29-12-2026", "", "50", "3", "UF", "31-01-2027"]);
    expect(mezclarInicial(seg({}), f, true)).toMatchObject({ contacto: "Ana", etapa: "Cerrar en enero", accion: "Llamar", fecha: "2026-12-29", hora: "", monto: 50, cierreEst: "2027-01-31" });
    expect(mezclarInicial(seg({ v: 2 }), f, true)).toMatchObject({ contacto: "Ana", etapa: "En seguimiento", fecha: "2026-12-28", hora: "10:00", monto: 40, variable: 3, cierreEst: "2027-01-31" });
  });
  it("servicios: acepta varios, ordena, y avisa de los que no existen", () => {
    expect(validar({ servicios: ["Peitho", "Consultoría", "Peitho", "Otro"] }).datos.servicios).toEqual(["Consultoría", "Peitho"]);
    const l = (x: string) => leerInicial([["Empresa", "Tipo de servicio"], ["Uno", x]]);
    expect(l("peitho, generacion de demanda").filas[0].datos.servicios).toEqual(["Generación de demanda", "Peitho"]);
    expect(l("Marketing").errores[0]).toContain("servicio no reconocido (marketing)");
    expect(mezclarInicial(seg({ v: 2 }), l("Peitho").filas[0], true).servicios).toEqual(["Peitho"]);
    expect(mezclarInicial(seg({ v: 2, servicios: ["Consultoría"] }), l("Peitho").filas[0], true).servicios).toEqual(["Consultoría"]);
  });
  it("vendedor: acepta nombre completo o primer nombre, y avisa de los que no existen", () => {
    const l = (x: string) => leerInicial([["Empresa", "Vendedor"], ["Uno", x]]);
    expect(l("Jose Karmy").filas[0].datos.vendedor).toBe("José Karmy");
    expect(l("consuelo").filas[0].datos.vendedor).toBe("Consuelo Contador");
    expect(l("Otra Persona").errores[0]).toContain("vendedor no reconocido (Otra Persona)");
    expect(l("").filas[0].datos).toEqual({ empresa: "Uno" });
    expect(mezclarInicial(seg({ v: 2, vendedor: "José Karmy" }), l("Consuelo").filas[0], true).vendedor).toBe("José Karmy");
    expect(mezclarInicial(seg({ v: 2 }), l("Consuelo").filas[0], true).vendedor).toBe("Consuelo Contador");
  });
  it("no mezcla monedas en un negocio ya editado", () => {
    expect(mezclarInicial(seg({ v: 2 }), una(["Uno", "", "", "", "", "", "", "2.000", "120", "USD"]), true)).toMatchObject({ monto: 40, variable: null, moneda: "UF" });
  });
});

describe("ficha", () => {
  const r = (o: Partial<Reunion>): Reunion => ({ id: "r", empresa: "Uno", contacto: "", cargo: "", fecha: "2026-12-01", hora: "", responsable: "", estado: "Realizada", exito: 3, sinNota: "", peithoId: null, ...o });
  it("toma la nota de la última reunión puntuada", () => {
    expect(ultimaNota(seg({}), [r({}), r({ fecha: "2026-12-10", exito: 5 }), r({ fecha: "2026-12-20", exito: null }), r({ empresa: "Dos", fecha: "2026-12-22" })])?.exito).toBe(5);
    expect(delNegocio(seg({ contacto: "Ana Prueba" }), r({ empresa: "Marca", contacto: "Ana  Prueba" }))).toBe(true);
    expect(delNegocio(seg({ contacto: "Ana" }), r({ empresa: "Marca", contacto: "Ana" }))).toBe(false);
  });
  it("da la fecha de creación, exacta o la del primer registro", () => {
    expect(creacion(seg({ creado: "2026-12-23" }))).toEqual({ dia: "2026-12-23", exacta: true });
    expect(creacion(seg({ id: `s${Date.parse("2026-12-23T15:00:00Z").toString(36)}abcdef` }))).toEqual({ dia: "2026-12-23", exacta: true });
    expect(creacion(seg({ historial: [{ f: "2026-12-10", n: "" }, { f: "2026-11-02", n: "" }] }))).toEqual({ dia: "2026-11-02", exacta: false });
  });
});
