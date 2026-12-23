import { describe, expect, it } from "vitest";
import { puedeModerar, puedeVer, esDuena } from "@/lib/gestionComercial/access";
import { armarPropuesta, calzan, desdeArchivo, embudo, enRango, interesa, leerArchivo, leerOferta, limpiarProb, negocios, porMes, PROB, sinCitas, validar, type Correo, type Seguimiento, proponente } from "@/lib/gestionComercial/rules";

// Empresas y personas inventadas.
const COTE = "jkarmy@bullseye-abm.com", CONSU = "ccontador@bullseye-abm.com";
const seg = (o: Partial<Seguimiento>): Seguimiento => ({ ...desdeArchivo({ id: "a", empresa: "Uno", contacto: "Ana", email: "ana@uno.cl", etapa: "En seguimiento", accion: "Llamar", contexto: "", fecha: "2026-12-28", hora: "" }, "x", "t")!, ...o });
const correo = (o: Partial<Correo>): Correo => ({ id: "1", de: "ana@uno.cl", deNombre: "Ana", para: [CONSU], asunto: "Propuesta", fecha: 1, lista: false, cuerpo: "Hola", ...o });

describe("permisos", () => {
  it("Consuelo e Ingri moderan; Cote ve y propone; el resto no entra", () => {
    expect([CONSU, "ihincapie@bullseye-abm.com", COTE, "otra@bullseye-abm.com"].map((e) => [puedeModerar(e), puedeVer(e)])).toEqual([[true, true], [true, true], [false, true], [false, false]]);
    expect(esDuena("ihincapie@bullseye-abm.com")).toBe(false);
    expect(["jguajardo@bullseye-abm.com", "cruizclavijo@bullseye-abm.com"].map((e) => [puedeModerar(e), puedeVer(e)])).toEqual([[false, true], [false, true]]);
    expect([proponente({ origen: "cote", por: "jguajardo@bullseye-abm.com" }), proponente({ origen: "cote", por: "correo" }), proponente({ origen: "correo", por: "correo" })]).toEqual(["Jaime", "Cote", ""]);
    expect(puedeVer(null)).toBe(false);
  });
});
describe("archivo de seguimientos", () => {
  it("lee el bloque de datos del HTML y rechaza lo demás", () => {
    expect(leerArchivo('<html><script id="datos" type="application/json">[{"id":"a"}]</script><script>x</script>')).toEqual([{ id: "a" }]);
    expect(() => leerArchivo("<html></html>")).toThrow();
  });
  it("saca la oferta mensual y no inventa la que es por el total", () => {
    expect(leerOferta("Algo. Oferta: 55 UF + 3 UF.")).toEqual({ monto: 55, variable: 3, moneda: "UF" });
    expect(leerOferta("Oferta: USD 2.117 al mes + USD 110 por reunión.")).toEqual({ monto: 2117, variable: 110, moneda: "USD" });
    expect(leerOferta("Oferta: USD 2.000 al mes con X o 1.800 sin, + USD 125 por reunión.")).toEqual({ monto: 2000, variable: 125, moneda: "USD" });
    expect(leerOferta("Propuesta de 6 meses por USD 20.000.").monto).toBeNull();
  });
  it("descarta enlaces que no son https y filas sin fecha", () => {
    expect(desdeArchivo({ id: "b", empresa: "B", accion: "x", etapa: "Interno", fecha: "2026-12-28", enlace: "javascript:alert(1)" }, "x", "t")!.enlace).toBe("");
    expect(desdeArchivo({ id: "b", empresa: "B", accion: "x", etapa: "Interno", fecha: "2026-02-31" }, "x", "t")).toBeNull();
  });
});
it("valida los campos", () => {
  expect(validar({ empresa: "A", accion: "b", etapa: "Otra", fecha: "2026-12-28" }).error).toContain("etapa");
  expect(validar({ empresa: "A", accion: "b", etapa: "Interno", fecha: "2026-12-28", monto: "x" }).error).toContain("monto");
});
it("embudo: cada empresa una vez, en su etapa más avanzada, sin mezclar monedas ni contar internos", () => {
  const t = embudo([
    seg({ id: "1", etapa: "En seguimiento", monto: 50 }), seg({ id: "2", etapa: "Cerrar en enero", fecha: "2026-12-20" }),
    seg({ id: "3", empresa: "Dos", etapa: "Cerrar en enero", monto: 2000, moneda: "USD" }), seg({ id: "4", empresa: "Tres", etapa: "Interno" }), seg({ id: "5", empresa: "Cuatro", estado: "cerrado" }),
  ], "2026-12-23");
  expect(t.find((x) => x.etapa === "Cerrar en enero")).toEqual({ etapa: "Cerrar en enero", negocios: 2, atrasados: 1, montos: { UF: 50, USD: 2000 }, sinMonto: 0 });
  expect(t.reduce((n, x) => n + x.negocios, 0)).toBe(2);
});
describe("correos", () => {
  it("salta boletines, robots e internos; lee prospectos y a Cote", () => {
    expect(interesa([correo({})], COTE)).toBe(true);
    expect(interesa([correo({ lista: true })], COTE)).toBe(false);
    expect(interesa([correo({ de: "no-reply@algo.com" })], COTE)).toBe(false);
    expect(interesa([correo({ de: "alertas@notificaciones.bullseye-abm.com" })], COTE)).toBe(false);
    expect(interesa([correo({ de: "otra@bullseye-abm.com" })], COTE)).toBe(false);
    expect(interesa([correo({ de: COTE })], COTE)).toBe(true);
  });
  it("calza por correo y si no por dominio, nunca por dominio gratuito", () => {
    const s = [seg({}), seg({ id: "g", email: "x@gmail.com" })];
    expect(calzan(s, ["otro@uno.cl"]).map((x) => x.id)).toEqual(["a"]);
    expect(calzan(s, ["z@gmail.com"])).toEqual([]);
  });
  it("corta el texto citado", () => expect(sinCitas("Dale, avancemos.\n\nEl lun, 21 dic 2026 a las 10:00, Consuelo <c@b.cl>\nescribió:\n> hola")).toBe("Dale, avancemos."));
  it("la IA no puede apuntar a un seguimiento inexistente, a una fecha pasada ni a un correo ajeno al hilo", () => {
    const ctx = { segs: [seg({})], hoy: "2026-12-23", ext: ["ana@uno.cl"] };
    const base = { relevante: true, empresa: "Uno", contacto: "Ana", email: "otro@x.cl", etapa: "Inventada", accion: "Enviar contrato", contexto: "", resumen: "r" };
    const p = armarPropuesta({ ...base, seguimiento_id: "zzz", fecha: "2026-12-01", fecha_explicita: true }, ctx)!;
    expect(p).toMatchObject({ segId: null, datos: { fecha: "2026-12-28", sugerida: true, email: "ana@uno.cl", etapa: "En seguimiento" } });
    expect(armarPropuesta({ ...base, seguimiento_id: "a", fecha: "2027-01-05", fecha_explicita: true }, ctx)).toMatchObject({ segId: "a", datos: { fecha: "2027-01-05", sugerida: false } });
    expect(armarPropuesta({ relevante: false }, ctx)).toBeNull();
  });
});

describe("cierres y proyección", () => {
  const cambio = { dia: "2026-12-23", uf: 40000, dolar: 1000 }, o = { divisa: "USD" as const, cambio, prob: PROB };
  const segs = [
    seg({ id: "1", etapa: "Cerrar en enero", monto: 50 }), seg({ id: "1b", etapa: "En seguimiento" }), // misma empresa: una vez
    seg({ id: "2", empresa: "Dos", monto: 1000, moneda: "USD", cierreEst: "2027-03-10", prob: 0 }),
    seg({ id: "3", empresa: "Tres" }), seg({ id: "4", empresa: "Cuatro", etapa: "Interno" }),
    seg({ id: "5", empresa: "Cinco", monto: 10, estado: "cerrado", cierre: "Ganado", cerradoEl: "2026-12-20" }), seg({ id: "5b", empresa: "Cinco" }),
    seg({ id: "6", empresa: "Seis", estado: "cerrado", cierre: "Perdido", cerradoEl: "2026-12-20" }),
  ];
  it("convierte, pondera y no cuenta dos veces lo ganado", () => {
    const l = negocios(segs, o);
    expect(l.map((n) => [n.empresa, n.ganado, n.cierre, n.valor, n.proyectado])).toEqual([["Cinco", true, "2026-12-20", 400, 400], ["Uno", false, "2027-01-31", 2000, 1400], ["Dos", false, "2027-03-10", 1000, 0], ["Tres", false, "", null, null]]);
    expect(negocios(segs, { ...o, divisa: "CLP" })[1].valor).toBe(2_000_000);
    expect(negocios(segs, { ...o, cambio: null }).map((n) => n.valor)).toEqual([null, null, 1000, null]);
  });
  it("por mes no se salta meses y el filtro deja fuera lo que no tiene fecha", () => {
    const l = negocios(segs, o);
    expect(porMes(l).map((m) => [m.mes, m.porCerrar, m.ganados, m.ofertado, m.ganado])).toEqual([["2026-12", 0, 1, 0, 400], ["2027-01", 1, 0, 2000, 0], ["2027-02", 0, 0, 0, 0], ["2027-03", 1, 0, 1000, 0]]);
    expect(l.filter((n) => enRango(n, "2027-01-01", "2027-01-31")).map((n) => n.empresa)).toEqual(["Uno"]);
    expect(l.filter((n) => enRango(n, "", ""))).toHaveLength(4); expect(porMes([])).toEqual([]);
  });
  it("valida cierre y probabilidad", () => {
    const b = { empresa: "A", accion: "b", etapa: "Interno", fecha: "2026-12-28" };
    expect(validar({ ...b, prob: 101 }).error).toContain("probabilidad"); expect(validar({ ...b, prob: "x" }).error).toContain("probabilidad");
    expect(validar({ ...b, cierreEst: "2027-02-31" }).error).toContain("cierre"); expect(validar(b).error).toBeNull();
    expect(limpiarProb({ "Reunión nueva": 0, Reactivar: 500, x: 1 })).toEqual({ ...PROB, "Reunión nueva": 0 });
  });
});
