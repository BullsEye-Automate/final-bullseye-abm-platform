import { describe, expect, it } from "vitest";
import { addMonths, ALERTA_SIN_ACEPTACION, ALERTA_SIN_FIRMA, calcular, facturacionPorMoneda, indicadores, UMBRALES } from "@/lib/contratos/compute";
import { fmtFecha, validateContrato, type ContratoData } from "@/lib/contratos/schema";

const HOY = "2026-12-18";

describe("casos pedidos por BullsEye al 18-12-2026", () => {
  it("TD SYNNEX: termina el 28-02-2027, VERDE, iniciado sin aceptación escrita", () => {
    const c = calcular({ cliente: "TD SYNNEX", estado: "Activo", etapa: "Por confirmar", fechaInicio: "2026-12-01", duracionMeses: 3, renovacionAutomatica: "No", diasAviso: 90 }, HOY);
    expect(fmtFecha(c.fechaTermino)).toBe("28-02-2027");
    expect(c.fechaLimiteAviso).toBe("2027-02-28"); // sin renovación automática = término
    expect(c.diasParaVencer).toBe(72);
    expect(c.semaforo).toBe("VERDE");
    expect(c.alertaRespaldo).toBe(ALERTA_SIN_ACEPTACION);
  });
  it("Grupo Tress: termina el 31-12-2026, AMARILLO", () => {
    const c = calcular({ cliente: "Grupo Tress", estado: "Por renovar", fechaInicio: "2026-01-01", duracionMeses: 12 }, HOY);
    expect(fmtFecha(c.fechaTermino)).toBe("31-12-2026");
    expect(c.diasParaLimite).toBe(13);
    expect(c.semaforo).toBe("AMARILLO");
    expect(c.alertaRespaldo).toBeNull(); // sin etapa
  });
  it("Noventiq: límite de aviso 16-12-2026, ROJO", () => {
    const c = calcular({ cliente: "Noventiq", estado: "Activo", fechaInicio: "2026-11-01", duracionMeses: 2, diasAviso: 15 }, HOY);
    expect(c.fechaTermino).toBe("2026-12-31");
    expect(fmtFecha(c.fechaLimiteAviso)).toBe("16-12-2026");
    expect(c.diasParaLimite).toBe(-2);
    expect(c.semaforo).toBe("ROJO");
  });
});

describe("fechas", () => {
  it("inicio + meses − 1 día, como EDATE de la planilla", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2027-12-31", 2)).toBe("2028-02-29"); // bisiesto
    expect(calcular({ fechaInicio: "2027-01-04", duracionMeses: 6 }, HOY).fechaTermino).toBe("2027-07-03");
    expect(calcular({ fechaInicio: "2024-05-01", duracionMeses: 23 }, HOY).fechaTermino).toBe("2026-03-31");
  });
  it("sin inicio o sin duración no hay término ni días", () => {
    const c = calcular({ estado: "Activo", duracionMeses: 6 }, HOY);
    expect(c.fechaTermino).toBeNull();
    expect(c.diasParaVencer).toBeNull();
    expect(c.semaforo).toBe("SIN_FECHAS");
  });
  it("con renovación automática y días de aviso, límite = término − aviso", () => {
    expect(calcular({ fechaInicio: "2027-01-01", duracionMeses: 6, renovacionAutomatica: "Sí", diasAviso: 90 }, HOY).fechaLimiteAviso).toBe("2027-04-01");
  });
  it("muestra dd-mm-aaaa y «Sin dato»", () => {
    expect(fmtFecha("2027-02-28")).toBe("28-02-2027");
    expect(fmtFecha(null)).toBe("Sin dato");
  });
});

describe("semáforo", () => {
  const conLimite = (dias: number) => {
    // término = hoy + dias, sin renovación automática → límite = término
    const t = new Date(Date.UTC(2026, 11, 18 + dias + 1)); // inicio para 1 mes
    const inicio = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() - 1, t.getUTCDate())).toISOString().slice(0, 10);
    return calcular({ estado: "Activo", fechaInicio: inicio, duracionMeses: 1, renovacionAutomatica: "No" }, HOY);
  };
  it("bordes 10 / 11 / 30 / 31", () => {
    expect(conLimite(UMBRALES.rojoAviso).semaforo).toBe("ROJO");
    expect(conLimite(UMBRALES.rojoAviso + 1).semaforo).toBe("AMARILLO");
    expect(conLimite(UMBRALES.amarilloAviso).semaforo).toBe("AMARILLO");
    expect(conLimite(UMBRALES.amarilloAviso + 1).semaforo).toBe("VERDE");
    expect(conLimite(-40).semaforo).toBe("ROJO"); // vencida
  });
  it("vacío si el estado es Terminado", () => {
    expect(calcular({ estado: "Terminado", fechaInicio: "2026-01-01", duracionMeses: 6 }, HOY).semaforo).toBeNull();
  });
});

describe("alerta de respaldo", () => {
  const base = { estado: "Activo", etapa: "Por confirmar", duracionMeses: 6 };
  it("solo con etapa y no terminado", () => {
    expect(calcular({ ...base, etapa: null, fechaInicio: "2026-12-01" }, HOY).alertaRespaldo).toBeNull();
    expect(calcular({ ...base, estado: "Terminado", fechaInicio: "2026-12-01" }, HOY).alertaRespaldo).toBeNull();
  });
  it("la implementación manda sobre el inicio del servicio", () => {
    expect(calcular({ ...base, fechaInicio: "2027-01-04", inicioImplementacion: "2026-12-01" }, HOY).alertaRespaldo).toBe(ALERTA_SIN_ACEPTACION);
    expect(calcular({ ...base, fechaInicio: "2027-01-04" }, HOY).alertaRespaldo).toBeNull();
    expect(calcular({ ...base, fechaInicio: HOY }, HOY).alertaRespaldo).toBe(ALERTA_SIN_ACEPTACION); // hoy cuenta
  });
  it("con aceptación: más de 30 días sin firma → no facturar mes 2", () => {
    const ok = { ...base, propuestaAceptada: "2026-10-01" };
    expect(calcular({ ...ok, fechaInicio: "2026-11-18" }, HOY).alertaRespaldo).toBeNull(); // 30 días justos
    expect(calcular({ ...ok, fechaInicio: "2026-11-17" }, HOY).alertaRespaldo).toBe(ALERTA_SIN_FIRMA);
    expect(calcular({ ...ok, fechaInicio: "2026-11-17", contratoFirmado: "2026-11-20" }, HOY).alertaRespaldo).toBeNull();
  });
});

describe("valor total, indicadores y facturación", () => {
  it("valor total solo si hay valor mensual y duración", () => {
    expect(calcular({ valorMensual: 28, duracionMeses: 3 }, HOY).valorTotal).toBe(84);
    expect(calcular({ duracionMeses: 3 }, HOY).valorTotal).toBeNull();
  });
  it("no suma monedas distintas", () => {
    const f = facturacionPorMoneda([
      { data: { estado: "Activo", moneda: "USD", valorMensual: 2500 } },
      { data: { estado: "Por renovar", moneda: "USD", valorMensual: 2280 } },
      { data: { estado: "Activo", moneda: "UF", valorMensual: 28 } },
      { data: { estado: "Terminado", moneda: "UF", valorMensual: 60 } },
      { data: { estado: "Activo", moneda: "UF" } },
    ]);
    expect(f).toEqual([{ moneda: "UF", total: 28, contratos: 1 }, { moneda: "USD", total: 4780, contratos: 2 }]);
  });
  it("indicadores", () => {
    const rows = ([
      { estado: "Activo", fechaInicio: "2026-11-01", duracionMeses: 2, diasAviso: 15, upsellingEstado: "Identificado" },
      { estado: "Por renovar", fechaInicio: "2026-01-01", duracionMeses: 12, etapa: "Por confirmar" },
      { estado: "Terminado", fechaInicio: "2026-01-01", duracionMeses: 1, upsellingEstado: "Ganado" },
    ] as ContratoData[]).map((data) => ({ data, calc: calcular(data, HOY) }));
    expect(indicadores(rows)).toEqual({ activos: 1, porRenovar: 1, enNegociacion: 0, vencen60: 2, renovRojoAmarillo: 2, alertasRespaldo: 1, upsellingAbierto: 1, etapaPorConfirmar: 1 });
  });
});

describe("validación del formulario", () => {
  it("listas cerradas, fechas, números y link https", () => {
    const { errors } = validateContrato({ cliente: "X", estado: "Vigente", fechaInicio: "2026-02-30", duracionMeses: "0", valorMensual: "-5", linkContrato: "http://x" });
    expect(Object.keys(errors).sort()).toEqual(["duracionMeses", "estado", "fechaInicio", "linkContrato", "valorMensual"]);
  });
  it("vacío queda null y el cliente es obligatorio", () => {
    const r = validateContrato({ cliente: " Acme ", valorMensual: "", diasAviso: "0", valorMensualX: "ignorado" });
    expect(r.errors).toEqual({});
    expect(r.data).toEqual({ cliente: "Acme", valorMensual: null, diasAviso: 0 });
    expect(validateContrato({}).errors.cliente).toBeTruthy();
  });
});
