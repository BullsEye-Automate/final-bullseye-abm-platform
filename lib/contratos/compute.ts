// Contratos (BETA): campos calculados. Puro y sin Node (lo usan la página,
// la API y las pruebas). Nada de esto se guarda: se recalcula con la fecha de
// hoy en America/Santiago (chileDayKey).
import { chileDayKey } from "@/lib/timezone";
import { isValidDate, type ContratoData } from "./schema";

// Umbrales del módulo (una sola constante, como pidió BullsEye).
export const UMBRALES = {
  rojoAviso: 10,          // ≤ 10 días para la fecha límite de aviso (o vencida) → ROJO «decidir ya»
  amarilloAviso: 30,      // 11–30 días → AMARILLO «negociar»; más → VERDE «al día»
  sinFirmaDias: 30,       // > 30 días desde el inicio sin contrato firmado → no facturar mes 2
  venceRojo: 30,          // días para vencer en rojo en las tablas
  venceAmarillo: 60,      // días para vencer en amarillo; también el KPI «vencen en 60 días o menos»
} as const;

export type Semaforo = "ROJO" | "AMARILLO" | "VERDE" | "SIN_FECHAS" | null;
export const SEMAFORO_LABEL: Record<Exclude<Semaforo, null>, string> = {
  ROJO: "Rojo · decidir ya",
  AMARILLO: "Amarillo · negociar",
  VERDE: "Verde · al día",
  SIN_FECHAS: "Sin fechas",
};
export const ALERTA_SIN_ACEPTACION = "Iniciado sin aceptación escrita";
export const ALERTA_SIN_FIRMA = "30 días sin contrato firmado: no facturar mes 2";

export type Calculados = {
  fechaTermino: string | null;
  diasParaVencer: number | null;
  fechaLimiteAviso: string | null;
  diasParaLimite: number | null;
  semaforo: Semaforo;
  alertaRespaldo: string | null;
  valorTotal: number | null;
};

const DAY = 86_400_000;
const toMs = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
const fromMs = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const diffDays = (a: string, b: string) => Math.round((toMs(a) - toMs(b)) / DAY); // a − b

export function addDays(d: string, n: number): string {
  return fromMs(toMs(d) + n * DAY);
}

// Suma meses como EDATE de la planilla: si el día no existe en el mes de
// destino, queda el último día de ese mes (31-ene + 1 mes = 28-feb).
export function addMonths(d: string, n: number): string {
  const y = Number(d.slice(0, 4)), m = Number(d.slice(5, 7)) - 1, day = Number(d.slice(8, 10));
  const target = new Date(Date.UTC(y, m + n, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return fromMs(Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), Math.min(day, last)));
}

export const hoyChile = (now: Date = new Date()) => chileDayKey(now);

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null);
const fecha = (v: unknown) => { const s = str(v); return s && isValidDate(s) ? s : null; };

export function calcular(c: ContratoData, hoy: string): Calculados {
  const inicio = fecha(c.fechaInicio);
  const meses = num(c.duracionMeses);
  const fechaTermino = inicio && meses && meses > 0 ? addDays(addMonths(inicio, meses), -1) : null;
  const diasParaVencer = fechaTermino ? diffDays(fechaTermino, hoy) : null;

  const aviso = num(c.diasAviso);
  const fechaLimiteAviso = !fechaTermino ? null
    : str(c.renovacionAutomatica) === "No" || aviso == null ? fechaTermino
    : addDays(fechaTermino, -aviso);
  const diasParaLimite = fechaLimiteAviso ? diffDays(fechaLimiteAviso, hoy) : null;

  const terminado = str(c.estado) === "Terminado";
  let semaforo: Semaforo = null;
  if (!terminado) {
    if (diasParaLimite == null) semaforo = "SIN_FECHAS";
    else if (diasParaLimite <= UMBRALES.rojoAviso) semaforo = "ROJO";
    else if (diasParaLimite <= UMBRALES.amarilloAviso) semaforo = "AMARILLO";
    else semaforo = "VERDE";
  }

  let alertaRespaldo: string | null = null;
  if (str(c.etapa) && !terminado) {
    const inicioTrabajo = fecha(c.inicioImplementacion) ?? inicio;
    if (inicioTrabajo && inicioTrabajo <= hoy && !fecha(c.propuestaAceptada)) alertaRespaldo = ALERTA_SIN_ACEPTACION;
    else if (inicio && diffDays(hoy, inicio) > UMBRALES.sinFirmaDias && !fecha(c.contratoFirmado)) alertaRespaldo = ALERTA_SIN_FIRMA;
  }

  const vm = num(c.valorMensual);
  const valorTotal = vm != null && meses != null ? vm * meses : null;

  return { fechaTermino, diasParaVencer, fechaLimiteAviso, diasParaLimite, semaforo, alertaRespaldo, valorTotal };
}

// Color de «días para vencer» en las tablas
export function tonoDias(d: number | null): "rojo" | "amarillo" | null {
  if (d == null) return null;
  if (d <= UMBRALES.venceRojo) return "rojo";
  if (d <= UMBRALES.venceAmarillo) return "amarillo";
  return null;
}

export const UPSELLING_ABIERTO = ["Identificado", "En propuesta"];

export type Indicadores = {
  activos: number; porRenovar: number; enNegociacion: number; vencen60: number;
  renovRojoAmarillo: number; alertasRespaldo: number; upsellingAbierto: number; etapaPorConfirmar: number;
};

export function indicadores(rows: { data: ContratoData; calc: Calculados }[]): Indicadores {
  const out: Indicadores = { activos: 0, porRenovar: 0, enNegociacion: 0, vencen60: 0, renovRojoAmarillo: 0, alertasRespaldo: 0, upsellingAbierto: 0, etapaPorConfirmar: 0 };
  for (const { data: d, calc } of rows) {
    const estado = str(d.estado);
    if (estado === "Activo") out.activos++;
    if (estado === "Por renovar") out.porRenovar++;
    if (estado === "En negociación") out.enNegociacion++;
    if (estado !== "Terminado" && calc.diasParaVencer != null && calc.diasParaVencer <= UMBRALES.venceAmarillo) out.vencen60++;
    if (calc.semaforo === "ROJO" || calc.semaforo === "AMARILLO") out.renovRojoAmarillo++;
    if (calc.alertaRespaldo) out.alertasRespaldo++;
    if (UPSELLING_ABIERTO.includes(str(d.upsellingEstado) ?? "")) out.upsellingAbierto++;
    if (str(d.etapa) === "Por confirmar") out.etapaPorConfirmar++;
  }
  return out;
}

// Facturación mensual por moneda (nunca se suman monedas distintas). Solo
// contratos vigentes (Activo / Por renovar / En negociación) con valor mensual.
export function facturacionPorMoneda(rows: { data: ContratoData }[]): { moneda: string; total: number; contratos: number }[] {
  const acc = new Map<string, { total: number; contratos: number }>();
  for (const { data: d } of rows) {
    if (!["Activo", "Por renovar", "En negociación"].includes(str(d.estado) ?? "")) continue;
    const v = num(d.valorMensual), m = str(d.moneda);
    if (v == null || !m) continue;
    const a = acc.get(m) ?? { total: 0, contratos: 0 };
    a.total += v; a.contratos++;
    acc.set(m, a);
  }
  return ["CLP", "UF", "USD"].filter((m) => acc.has(m)).map((m) => ({ moneda: m, ...acc.get(m)! }));
}
