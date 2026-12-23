import { describe, expect, it } from "vitest";
import type { MeetingListItem } from "@/components/peitho/app/types";
import { mismaEmpresa, unir, type Fila } from "@/lib/gestionComercial/reuniones";

// Empresas y personas inventadas.
const HOY = "2026-12-23";
const fila = (o: Partial<Fila>): Fila => ({ id: "f", empresa: "Uno Dos SpA", contacto_nombre: "Ana Prueba", fecha_reunion: "2026-12-15", hora: "10:00:00", realizado: "Si", ...o });
const pe = (o: Partial<MeetingListItem>) => ({ id: "p", status: "analyzed", start_time: "2026-12-15T13:00:00Z", empresa_nombre: null, empresa_contraparte: "unodos.cl", contacto_nombre: null, contraparte: null, prediccion_exito: 4, ...o }) as MeetingListItem;

describe("reuniones con la nota de Peitho", () => {
  it("calza por dominio o por contacto y trae la nota", () => {
    expect(unir([fila({})], [pe({})], HOY)).toMatchObject([{ exito: 4, estado: "Realizada", hora: "10:00", peithoId: "p", sinNota: "" }]);
    expect(unir([fila({ empresa: "Otra marca" })], [pe({ contacto_nombre: "Ana Prueba" })], HOY)).toHaveLength(1);
  });
  it("no mezcla empresas parecidas ni otras fechas", () => {
    expect(mismaEmpresa("Ana", "Banana")).toBe(false);
    const r = unir([fila({ fecha_reunion: "2026-12-10" })], [pe({})], HOY);
    expect(r.map((x) => [x.estado, x.exito, x.sinNota])).toEqual([["No está en la planilla", 4, ""], ["Realizada", null, "Peitho no la grabó"]]);
  });
  it("usa cada reunión de Peitho una sola vez, en el mejor calce", () => {
    const r = unir([fila({ id: "a", contacto_nombre: "Otro Nombre", fecha_reunion: "2026-12-14" }), fila({ id: "b" })], [pe({ contacto_nombre: "Ana Prueba" })], HOY);
    expect(r.map((x) => [x.id, x.exito])).toEqual([["b", 4], ["a", null]]);
  });
  it("explica por qué no hay nota", () => {
    const uno = (f: Partial<Fila>, p: MeetingListItem[] = []) => { const r = unir([fila(f)], p, HOY)[0]; return [r.estado, r.sinNota, r.peithoId]; };
    expect(uno({ fecha_reunion: "2027-01-07", realizado: "Pendiente" })).toEqual(["Por realizar", "Aún no ocurre", null]);
    expect(uno({ fecha_reunion: HOY, realizado: "Pendiente" })).toEqual(["Por realizar", "Aún no ocurre", null]);
    expect(uno({ realizado: "Pendiente" })).toEqual(["Falta actualizar", "Peitho no la grabó", null]);
    expect(uno({ realizado: "No" }, [pe({ status: "no_show", prediccion_exito: null })])).toEqual(["No se realizó", "No se presentó", null]);
    expect(uno({}, [pe({ prediccion_exito: null })])).toEqual(["Realizada", "Peitho no le puso nota", "p"]);
  });
});
