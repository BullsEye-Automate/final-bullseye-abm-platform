import { describe, expect, it } from "vitest";
import { calcular } from "@/lib/contratos/compute";
import { agruparPorPersona, evaluar, lunesDe, PARAMETROS_DEFECTO as P, REGLAS_DEFECTO, resolverDestinatarios, responsableRenovacion, validarRegla, type Persona, type Regla } from "@/lib/contratos/alertas";
import type { ContratoData } from "@/lib/contratos/schema";

const PERSONAS: Persona[] = [
  { nombre: "Ingri", correo: "ihincapie@bullseye-abm.com" },
  { nombre: "Consuelo", correo: "ccontador@bullseye-abm.com" },
  { nombre: "Colomba", correo: "cruizclavijo@bullseye-abm.com" },
];
const c = (id: string, data: ContratoData, hoy: string, fuga = false) => ({ id, data, calc: calcular(data, hoy), fuga });
const regla = (r: Partial<Regla>): Regla => ({ activa: true, nombre: "Prueba", evento: "Fecha", campo: "Fecha término", dias: 14, frecuencia: "Una vez", para: "Responsable renovación", copia: "", estados: "", mensaje: "", ...r });

describe("responsable de la renovación (regla de la planilla de Cote)", () => {
  it("contrato inicial corto → quien lo cerró o Consuelo", () => {
    expect(responsableRenovacion({ numeroRenovacion: 0, duracionMeses: 3, cerroVendedor: "Cote" }, P)).toBe("Cote");
    expect(responsableRenovacion({ numeroRenovacion: 0, duracionMeses: 3 }, P)).toBe("Consuelo");
  });
  it("renovación o contrato largo → KAM o Ingri", () => {
    expect(responsableRenovacion({ numeroRenovacion: 1, duracionMeses: 3, kam: "Robin" }, P)).toBe("Robin");
    expect(responsableRenovacion({ numeroRenovacion: 0, duracionMeses: 12 }, P)).toBe("Ingri");
  });
});

describe("destinatarios", () => {
  it("roles, nombres y correos; sin correo queda avisado", () => {
    const r = resolverDestinatarios("Responsable renovación, Control, otro@x.com, Fulano", { duracionMeses: 3, numeroRenovacion: 0 }, P, PERSONAS);
    expect(r.correos).toEqual(["ccontador@bullseye-abm.com", "cruizclavijo@bullseye-abm.com", "otro@x.com"]);
    expect(r.sinCorreo).toEqual(["Fulano"]);
  });
  it("sin correo conocido va a quien administra", () => {
    const g = agruparPorPersona([{ regla: regla({}), contratoId: "CTR-1", cliente: "X", detalle: "", clave: "k", para: [], copia: [], sinCorreo: ["Fulano"] }], "ihincapie@bullseye-abm.com");
    expect(g.map((x) => x.correo)).toEqual(["ihincapie@bullseye-abm.com"]);
  });
});

describe("evaluar", () => {
  const data: ContratoData = { cliente: "Cliente A", estado: "Activo", fechaInicio: "2026-01-01", duracionMeses: 12, numeroRenovacion: 1, kam: "Ingri" };
  it("renovación: avisa 2 semanas antes y durante una semana, una sola vez", () => {
    const r = [regla({})]; // término 31-12-2026, 14 días antes = 17-12
    expect(evaluar(r, [c("CTR-1", data, "2026-12-16")], "2026-12-16", P, PERSONAS)).toHaveLength(0);
    const d = evaluar(r, [c("CTR-1", data, "2026-12-17")], "2026-12-17", P, PERSONAS);
    expect(d).toHaveLength(1);
    expect(d[0].para).toEqual(["ihincapie@bullseye-abm.com"]);
    expect(d[0].detalle).toContain("faltan 14 días");
    const d2 = evaluar(r, [c("CTR-1", data, "2026-12-22")], "2026-12-22", P, PERSONAS);
    expect(d2[0].clave).toBe(d[0].clave); // misma clave: no se repite
    expect(evaluar(r, [c("CTR-1", data, "2027-01-01")], "2027-01-01", P, PERSONAS)).toHaveLength(0);
  });
  it("terminados no se avisan salvo que la regla los pida", () => {
    const t = { ...data, estado: "Terminado" };
    expect(evaluar([regla({})], [c("CTR-1", t, "2026-12-17")], "2026-12-17", P, PERSONAS)).toHaveLength(0);
    expect(evaluar([regla({ estados: "Terminado" })], [c("CTR-1", t, "2026-12-17")], "2026-12-17", P, PERSONAS)).toHaveLength(1);
  });
  it("riesgo de fuga y upselling: semanal (clave por lunes)", () => {
    const [, , fuga, ups] = REGLAS_DEFECTO;
    const u = { ...data, upsellingEstado: "Identificado" };
    const lun = evaluar([fuga, ups], [c("CTR-1", u, "2026-12-14", true)], "2026-12-14", P, PERSONAS);
    const vie = evaluar([fuga, ups], [c("CTR-1", u, "2026-12-18", true)], "2026-12-18", P, PERSONAS);
    expect(lun.map((x) => x.regla.nombre)).toEqual(["Cliente en riesgo de fuga", "Upselling por trabajar"]);
    expect(vie.map((x) => x.clave)).toEqual(lun.map((x) => x.clave));
    expect(lunesDe("2026-12-20")).toBe("2026-12-14");
  });
  it("inactivas no se evalúan", () => {
    expect(evaluar([regla({ activa: false })], [c("CTR-1", data, "2026-12-17")], "2026-12-17", P, PERSONAS)).toHaveLength(0);
  });
});

describe("validarRegla", () => {
  it("pide nombre, fecha a vigilar y a quién avisar", () => {
    expect(validarRegla({ evento: "Fecha" }).errores.length).toBe(3);
    expect(validarRegla({ nombre: "x", evento: "upselling abierto", para: "Ingri", activa: "No" }).regla).toMatchObject({ evento: "Upselling abierto", activa: false, frecuencia: "Una vez" });
  });
});
