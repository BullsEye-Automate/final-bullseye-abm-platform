import { describe, expect, it } from "vitest";
import { armar, grupoContacto, grupoEmpresa, SIN_SDR, tasas } from "@/lib/gestionComercial/carteraSdr";

const E = (id: string, estado: string, sdr = "Ana", titular = "BullsEye") => ({ id, estado, sdr, titular });
const C = (id: string, estado: string, sdr = "Ana", titular = "BullsEye", empresa = "") => ({ id, estado, sdr, titular, empresa });
const quien = (n: string) => ({ nombre: n === "Ana P" ? "Ana" : n, activo: true });

describe("cartera por SDR", () => {
  it("agrupa los estados tal como están escritos en HubSpot", () => {
    expect(["Asignada", "En gestión", "Gestionada por linkedin", "En seguimiento", "Reunión Agendada", "Clientes", "Gestionada - sin contactos Fit", "Gestionada- sin comunicación", "Sin contactos - (ya nutrida)", "Sin interés ahora - Retomar"].map(grupoEmpresa))
      .toEqual(["asignada", "gestion", "gestion", "seguimiento", "reunion", "reunion", "sinFit", "otras", "otras", "otras"]);
    expect(["Hacer seguimiento", "Por llamar", "Hot Calling", "Reunión agendada", "No llamar, ya se agendo reunión con la empresa", "No contesto la llamada"].map(grupoContacto))
      .toEqual(["seguimiento", "porLlamar", "porLlamar", "reunion", "otros", "otros"]);
  });
  it("cuenta por persona, deja fuera lo de otro cliente y calcula la conversión", () => {
    const r = armar(
      [E("1", "Asignada"), E("2", "En gestión", "Ana P"), E("3", "Reunión Agendada"), E("4", "En gestión", "Ana", "Otro"), E("5", "", "Beto"), E("6", "En seguimiento", "", "")],
      [C("a", "Hacer seguimiento"), C("b", "Reunión agendada", "Ana", "Otro;BullsEye"), C("c", "Por llamar", "", "", "5"), C("d", "Por llamar", ""), C("e", "Hacer seguimiento", "Ana", "Otro")], quien);
    expect(r.filas.map((f) => [f.sdr, f.empresas, f.contactos])).toEqual([["Ana", 3, 2], ["Beto", 0, 1], [SIN_SDR, 1, 1]]);
    expect(tasas(r.filas[0])).toEqual({ trabajo: 2 / 3, empresas: 1 / 2, contactos: 1 / 2 });
    expect(tasas(r.filas[1])).toEqual({ trabajo: null, empresas: null, contactos: null });
    expect(r.filas[0].listaE.map((x) => [x.id, x.g]).sort()).toEqual([["1", "asignada"], ["2", "gestion"], ["3", "reunion"]]);
    expect(r.filas[0].listaC.map((x) => x.id).sort()).toEqual(["a", "b"]);
    expect(r.deOtro).toEqual({ empresas: 1, contactos: 1 }); expect([r.total.empresas, r.total.contactos]).toEqual([4, 4]);
  });
});
