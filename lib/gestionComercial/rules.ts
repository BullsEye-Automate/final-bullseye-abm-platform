import { addDays, isBusinessDay } from "@/lib/celulasSdr/calendar";

// Reglas puras de Gestión Comercial (las usan la pantalla, el servidor y las pruebas).

// Etapas de la cartera que ya usaba Consuelo. Las del embudo van en orden de avance.
export const EMBUDO = ["Reunión nueva", "En seguimiento", "Partiría en marzo", "Cerrar en enero"] as const;
export const FUERA = ["Reactivar", "Cliente", "Interno"] as const;
export const ETAPAS: string[] = [...EMBUDO, ...FUERA];
export const CIERRES = ["Ganado", "Perdido", "Completado"];
export const MONEDAS = ["UF", "USD", "CLP"];

export type Datos = {
  empresa: string; contacto: string; email: string; etapa: string; accion: string; contexto: string;
  fecha: string; hora: string; monto: number | null; variable: number | null; moneda: string; sugerida: boolean;
};
export type Hito = { f: string; n: string; by?: string; prop?: string };
export type Origen = "archivo" | "manual" | "correo" | "cote";
export type Seguimiento = Datos & {
  id: string; v: number; estado: "activo" | "cerrado"; cierre: string; cerradoEl: string;
  agendado: boolean; enlace: string; novedad: string; origen: Origen; historial: Hito[]; at: string; by: string;
};
export type Propuesta = {
  id: string; v: number; estado: "pendiente" | "aprobada" | "descartada"; origen: "correo" | "cote";
  segId: string | null; datos: Datos; resumen: string; enlace: string; asunto: string; de: string; hilo: string;
  at: string; por: string; resuelta?: { at: string; by: string };
};

const FECHA = /^\d{4}-\d{2}-\d{2}$/, HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
export const esFecha = (s: unknown): s is string => typeof s === "string" && FECHA.test(s) && !Number.isNaN(Date.parse(`${s}T12:00:00Z`)) && new Date(`${s}T12:00:00Z`).toISOString().slice(0, 10) === s;
const texto = (x: unknown, max: number) => (typeof x === "string" ? x.trim().slice(0, max) : "");
const numero = (x: unknown) => { if (x === null || x === undefined || x === "") return null; const n = Number(x); return Number.isFinite(n) && n >= 0 ? n : NaN; };

export function habil(dia: string): string {
  let d = dia;
  while (!isBusinessDay(d)) d = addDays(d, 1);
  return d;
}

export function validar(x: Record<string, unknown>): { datos: Datos; error: string | null } {
  const monto = numero(x.monto), variable = numero(x.variable);
  const datos: Datos = {
    empresa: texto(x.empresa, 160), contacto: texto(x.contacto, 160), email: texto(x.email, 200).toLowerCase(),
    etapa: texto(x.etapa, 60), accion: texto(x.accion, 400), contexto: texto(x.contexto, 3000),
    fecha: texto(x.fecha, 10), hora: texto(x.hora, 5), monto, variable,
    moneda: MONEDAS.includes(x.moneda as string) ? (x.moneda as string) : "UF", sugerida: x.sugerida === true,
  };
  const error = !datos.empresa || !datos.accion ? "Completa la empresa y qué hacer."
    : !ETAPAS.includes(datos.etapa) ? "Elige una etapa."
    : !esFecha(datos.fecha) ? "Elige una fecha."
    : datos.hora && !HORA.test(datos.hora) ? "La hora no es válida."
    : Number.isNaN(monto) || Number.isNaN(variable) ? "El monto no es válido." : null;
  return { datos, error };
}

// ---------- carga desde el archivo «Seguimientos comerciales» ----------
const plata = (s: string) => Number(s.replace(/\./g, "").replace(",", "."));
// Solo montos mensuales escritos como «Oferta: 55 UF + 3 UF» o «… USD 2.000 al mes + USD 130»
export function leerOferta(contexto: string): Pick<Datos, "monto" | "variable" | "moneda"> {
  const m = contexto.match(/(?:Oferta|Propuesta[^:.]*):\s*(?:USD\s*(\d[\d.]*)\s*al mes|(\d+(?:,\d+)?)\s*UF)/i);
  if (!m) return { monto: null, variable: null, moneda: "UF" };
  const usd = !!m[1], resto = contexto.slice(m.index! + m[0].length);
  const v = resto.match(usd ? /\+\s*USD\s*(\d[\d.]*\d|\d)/i : /\+\s*(\d+(?:,\d+)?)\s*UF/i);
  return { monto: plata(m[1] ?? m[2]), variable: v ? plata(v[1]) : null, moneda: usd ? "USD" : "UF" };
}

export function leerArchivo(contenido: string): Record<string, unknown>[] {
  const json = contenido.match(/<script[^>]*id=["']datos["'][^>]*>([\s\S]*?)<\/script>/i)?.[1] ?? contenido;
  let x: unknown;
  try { x = JSON.parse(json); } catch { throw new Error("El archivo no tiene seguimientos que se puedan leer."); }
  if (!Array.isArray(x) || !x.length) throw new Error("El archivo no tiene seguimientos que se puedan leer.");
  return x as Record<string, unknown>[];
}

export function desdeArchivo(x: Record<string, unknown>, by: string, at: string): Seguimiento | null {
  const id = texto(x.id, 80).replace(/[^A-Za-z0-9_-]/g, "");
  const oferta = "monto" in x ? {} : leerOferta(texto(x.contexto, 3000));
  const { datos, error } = validar({ ...x, ...oferta });
  if (!id || error) return null;
  const cerrado = x.estado === "cerrado", hist = Array.isArray(x.historial) ? (x.historial as Record<string, unknown>[]) : [];
  const historial = hist.filter((h) => h && esFecha(h.f)).map((h) => ({ f: h.f as string, n: texto(h.n, 600) }));
  return {
    ...datos, id, v: 1, estado: cerrado ? "cerrado" : "activo", cierre: cerrado ? (CIERRES.includes(x.cierre as string) ? (x.cierre as string) : "Completado") : "",
    cerradoEl: cerrado ? historial[historial.length - 1]?.f ?? "" : "", agendado: x.agendado === true, enlace: enlaceSeguro(x.enlace), novedad: texto(x.novedad, 600),
    origen: "archivo", historial, at, by,
  };
}
export const enlaceSeguro = (u: unknown) => (typeof u === "string" && /^https:\/\//.test(u) ? u.slice(0, 600) : "");

// ---------- embudo ----------
export type Tramo = { etapa: string; negocios: number; atrasados: number; montos: Record<string, number>; sinMonto: number };
const clave = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
// Un negocio = una empresa: dos seguimientos de la misma cuentan una vez, en su etapa más avanzada
export function embudo(segs: Seguimiento[], hoy: string): Tramo[] {
  const porEmpresa = new Map<string, Seguimiento[]>();
  for (const s of segs) if (s.estado === "activo") porEmpresa.set(clave(s.empresa), [...(porEmpresa.get(clave(s.empresa)) ?? []), s]);
  const orden = ["Reactivar", ...EMBUDO] as string[];
  const tramos = new Map<string, Tramo>(orden.map((etapa) => [etapa, { etapa, negocios: 0, atrasados: 0, montos: {}, sinMonto: 0 }]));
  for (const lista of porEmpresa.values()) {
    const suyos = lista.filter((s) => orden.includes(s.etapa)).sort((a, b) => orden.indexOf(b.etapa) - orden.indexOf(a.etapa));
    if (!suyos.length) continue;
    const t = tramos.get(suyos[0].etapa)!, conMonto = suyos.find((s) => s.monto);
    t.negocios++;
    if (suyos.some((s) => s.fecha < hoy)) t.atrasados++;
    if (conMonto) t.montos[conMonto.moneda] = (t.montos[conMonto.moneda] ?? 0) + conMonto.monto!; else t.sinMonto++;
  }
  return [...EMBUDO, "Reactivar"].map((e) => tramos.get(e)!);
}

// ---------- correos ----------
export type Correo = { id: string; de: string; deNombre: string; para: string[]; asunto: string; fecha: number; lista: boolean; cuerpo: string };
export const interno = (e: string) => /@(?:[a-z0-9-]+\.)*bullseye-abm\.com$/i.test(e);
const ROBOT = /^(?:no[-._]?reply|noreply|do[-._]?not[-._]?reply|mailer-daemon|postmaster|notifications?|notificaciones|newsletter|calendar-notification)\b/i;
export const direcciones = (h: string) => [...new Set((h.match(/[^\s<>",;:()]+@[^\s<>",;:()]+/g) ?? []).map((x) => x.toLowerCase()))];
export const externos = (hilo: Correo[]) => [...new Set(hilo.flatMap((m) => [m.de, ...m.para]))].filter((e) => e && !interno(e) && !ROBOT.test(e));

// Decide sin IA qué hilos ni siquiera se leen: boletines, avisos automáticos y
// conversaciones internas donde no escribe Cote.
export function interesa(hilo: Correo[], cote: string): boolean {
  const ult = hilo[hilo.length - 1];
  if (!ult) return false;
  if (!interno(ult.de) && (ult.lista || ROBOT.test(ult.de))) return false;
  return externos(hilo).length > 0 || hilo.some((m) => m.de === cote);
}

const GRATIS = /@(gmail|hotmail|outlook|yahoo|icloud|live|me)\./i;
export function calzan(segs: Seguimiento[], ext: string[]): Seguimiento[] {
  const activos = segs.filter((s) => s.estado === "activo" && s.email && !interno(s.email));
  const exactos = activos.filter((s) => ext.includes(s.email));
  if (exactos.length) return exactos;
  const dominios = new Set(ext.filter((e) => !GRATIS.test(e)).map((e) => e.split("@")[1]));
  return activos.filter((s) => dominios.has(s.email.split("@")[1]));
}

export function sinCitas(t: string): string {
  const lineas = t.replace(/\r/g, "").split("\n"), out: string[] = [];
  for (let i = 0; i < lineas.length; i++) {
    const l = lineas[i], dos = `${l} ${lineas[i + 1] ?? ""}`;
    if (/^\s*(El|On)\s.{5,200}(escribi[óo]|wrote):/i.test(dos) || /^-{3,}\s*(Mensaje original|Original Message)/i.test(l.trim())) break;
    if (!/^\s*>/.test(l)) out.push(l);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

// Lo que devuelve la IA nunca se guarda tal cual: se valida y se completa
export function armarPropuesta(ia: Record<string, unknown>, ctx: { segs: Seguimiento[]; hoy: string; ext: string[] }): { segId: string | null; datos: Datos; resumen: string } | null {
  if (ia.relevante !== true) return null;
  const seg = ctx.segs.find((s) => s.id === ia.seguimiento_id && s.estado === "activo") ?? null;
  const conFecha = esFecha(ia.fecha) && ia.fecha >= ctx.hoy;
  const email = texto(ia.email, 200).toLowerCase();
  const { datos, error } = validar({
    empresa: seg?.empresa || ia.empresa, contacto: seg?.contacto || ia.contacto,
    email: seg?.email || (ctx.ext.includes(email) ? email : ctx.ext.length === 1 ? ctx.ext[0] : ""),
    etapa: ETAPAS.includes(ia.etapa as string) ? ia.etapa : seg?.etapa ?? "En seguimiento",
    accion: ia.accion || seg?.accion, contexto: ia.contexto || seg?.contexto,
    fecha: conFecha ? ia.fecha : habil(addDays(ctx.hoy, 3)),
    hora: conFecha && HORA.test(String(ia.hora ?? "")) ? ia.hora : "",
    monto: seg?.monto ?? null, variable: seg?.variable ?? null, moneda: seg?.moneda ?? "UF",
    sugerida: !(conFecha && ia.fecha_explicita === true),
  });
  return error ? null : { segId: seg?.id ?? null, datos, resumen: texto(ia.resumen, 500) };
}
