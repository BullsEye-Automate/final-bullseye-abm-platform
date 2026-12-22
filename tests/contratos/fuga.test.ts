import { describe, expect, it } from "vitest";
import { fugaDe, type FugaCliente } from "@/lib/contratos/fuga";

const C = (cliente: string, fuga: boolean): FugaCliente => ({ cliente, fuga, cumplAnterior: 0.5, estado: "En riesgo", pctProy: 0.6 });
const TABLERO = [C("Simplex", true), C("Nisum Chile", false), C("Umine Agente", true), C("CChC – Valle", true)];

describe("riesgo de fuga en contratos", () => {
  it("cruza por el nombre de la Maestra y, si no, por el del contrato", () => {
    expect(fugaDe({ cliente: "Simplex Chile", clienteMaestra: "SIMPLEX" }, TABLERO)?.fuga).toBe(true);
    expect(fugaDe({ cliente: "Nisum", clienteMaestra: "Nisum" }, TABLERO)?.cliente).toBe("Nisum Chile");
    expect(fugaDe({ cliente: "Umine - Agente" }, TABLERO)?.fuga).toBe(true);
    expect(fugaDe({ cliente: "CChC - Valle", clienteMaestra: "CChC - Valle" }, TABLERO)?.fuga).toBe(true);
    expect(fugaDe({ cliente: "Minsait" }, TABLERO)).toBeNull();
  });
});
