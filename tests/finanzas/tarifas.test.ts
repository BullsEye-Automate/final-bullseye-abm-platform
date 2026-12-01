import { describe, expect, it } from "vitest";
import { simplexUf, tariffFor } from "@/lib/finanzas/tarifas";

describe("tarifas por cliente", () => {
  it("calza los nombres que muestra la vista", () => {
    expect(tariffFor("Nisum Chile")?.key).toBe("Nisum Chile");
    expect(tariffFor("Nisum Perú")?.key).toBe("Nisum Perú");
    expect(tariffFor("CChC")?.key).toBe("CChC");
    expect(tariffFor("Coderslab Chile")?.key).toBe("Coderslab");
    expect(tariffFor("TD Synnex")?.key).toBe("TD Synnex");
    expect(tariffFor("G-Talent")?.key).toBe("G-Talent");
    expect(tariffFor("Cliente X")).toBeNull();
  });
});

describe("Simplex: UF por tramo y cargo", () => {
  it("Chile tramo 12", () => {
    expect(simplexUf("Gerente General", "Chile", "Tramo 12").uf).toBe(2);
    expect(simplexUf("CMO", "Chile", "12").uf).toBe(1.5);
    expect(simplexUf("Gerente de Marketing", "Chile", "12").uf).toBe(1.5);
    expect(simplexUf("Subgerente de Finanzas", "Chile", "12").uf).toBe(1);
    expect(simplexUf("Subgerente General", "Chile", "12").uf).toBe(1);
    expect(simplexUf("Jefe de TI", "Chile", "12").uf).toBe(1);
    expect(simplexUf("Head of Sales", "Chile", "12").uf).toBe(1);
  });
  it("Chile tramo 13", () => {
    expect(simplexUf("Gerente de Operaciones", "Chile", "Tramo 13").uf).toBe(2);
    expect(simplexUf("Subgerente Comercial", "Chile", "13").uf).toBe(2);
    expect(simplexUf("Jefe de Compras", "Chile", "13").uf).toBe(1);
  });
  it("México usa la regla del tramo 13 aunque no tenga tramo", () => {
    expect(simplexUf("Gerente General", "México", null).uf).toBe(2);
    expect(simplexUf("Jefe de Ventas", "Mexico", null).uf).toBe(1);
  });
  it("sin tramo o cargo no reconocido queda para elegir a mano", () => {
    expect(simplexUf("Gerente General", "Chile", null).uf).toBeNull();
    expect(simplexUf("Gerente General", "Chile", "Tramo 10").uf).toBeNull();
    expect(simplexUf("Analista", "Chile", "12").uf).toBeNull();
  });
});
