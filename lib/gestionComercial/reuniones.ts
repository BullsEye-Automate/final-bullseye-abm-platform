import { addDays } from "@/lib/celulasSdr/calendar";
import type { MeetingListItem } from "@/components/peitho/app/types";
import { chileDayKey } from "@/lib/timezone";

// Vista «Reuniones» (23-dic-2026, pedido de Ingri): las reuniones comerciales
// de BullsEye (planilla, Cliente = BullsEye) con la predicción de éxito de
// Peitho (1 a 5). Reglas puras; las lecturas están en reunionesServer.ts.
export const DIAS_ATRAS = 90; // Peitho solo lista los últimos 90 días

export type Fila = { id: string; empresa: string | null; contacto_nombre: string | null; contacto_cargo?: string | null; fecha_reunion: string | null; hora?: string | null; realizado: string | null; responsable?: string | null };
export type Reunion = {
  id: string; empresa: string; contacto: string; cargo: string; fecha: string; hora: string; responsable: string;
  estado: string;
  exito: number | null;      // 1 a 5; null = sin nota
  sinNota: string;           // por qué no hay nota
  peithoId: string | null;   // solo si hay análisis que abrir
};

const compacto = (s: string | null | undefined) =>
  (s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/\b(s\.?a\.?s?|spa|ltda|limitada|inc|llc)\b/g, "").replace(/[^a-z0-9]/g, "");
// Nombres cortos solo si son iguales: «Ana» no debe calzar con «Banana»
const cerca = (a: string, b: string) => !!a && !!b && (a === b || (Math.min(a.length, b.length) >= 5 && (a.includes(b) || b.includes(a))));
export const mismaEmpresa = (a: string, b: string) => cerca(compacto(a), compacto(b));

// Las reuniones de un negocio: misma empresa o mismo contacto (nombre y apellido)
export const delNegocio = (s: { empresa: string; contacto: string }, r: Pick<Reunion, "empresa" | "contacto">) =>
  mismaEmpresa(s.empresa, r.empresa) || (/\S\s+\S/.test(s.contacto.trim()) && compacto(s.contacto) === compacto(r.contacto));
// La nota de Peitho de un negocio es la de su última reunión con puntuación
export const ultimaNota = (s: { empresa: string; contacto: string }, l: Reunion[]) =>
  l.filter((r) => r.exito !== null && delNegocio(s, r)).sort((a, b) => b.fecha.localeCompare(a.fecha))[0] ?? null;
export const tonoNota = (n: number) => (n >= 4 ? "bg-success-bg text-success-fg" : n >= 3 ? "bg-warning-bg text-warning-fg" : "bg-danger-bg text-danger-fg");

function calce(f: Fila, p: MeetingListItem): number {
  const e = compacto(f.empresa), c = compacto(f.contacto_nombre);
  const empresa = cerca(e, compacto(p.empresa_nombre)) || cerca(e, compacto((p.empresa_contraparte ?? "").split(".")[0]));
  const contacto = c.length >= 6 && (cerca(c, compacto(p.contacto_nombre)) || cerca(c, compacto(p.contraparte)));
  return (empresa ? 1 : 0) + (contacto ? 1 : 0);
}

const nota = (p: MeetingListItem) => (typeof p.prediccion_exito === "number" ? p.prediccion_exito : null);
function sinNota(p: MeetingListItem | null, futura: boolean): string {
  if (futura) return "Aún no ocurre";
  if (!p) return "Peitho no la grabó";
  return p.status === "no_show" ? "No se presentó" : p.status === "analyzed" ? "Peitho no le puso nota" : "Sin análisis todavía";
}
function estadoPlanilla(r: string | null, fecha: string, hoy: string): string {
  if (r === "Si") return "Realizada";
  if (r === "No") return "No se realizó";
  if (r === "Reagendar") return "Por reagendar";
  return fecha >= hoy ? "Por realizar" : "Falta actualizar";
}

export function unir(filas: Fila[], peitho: MeetingListItem[], hoy: string): Reunion[] {
  const pasadas = peitho.filter((p) => p.start_time).map((p) => ({ p, dia: chileDayKey(p.start_time!) }));
  // Cada reunión de Peitho va a una sola fila: primero los calces más seguros.
  // Un día de margen: la planilla usa la fecha del país de la reunión.
  const pares = filas.flatMap((f) => pasadas.flatMap(({ p, dia }) => {
    const d = (f.fecha_reunion ?? "").slice(0, 10), n = calce(f, p);
    if (!d || !n || dia < addDays(d, -1) || dia > addDays(d, 1)) return [];
    return [{ f, p, n: n * 2 + (dia === d ? 3 : 0) }];
  })).sort((a, b) => b.n - a.n);
  const deFila = new Map<string, MeetingListItem>(), usadas = new Set<string>();
  for (const { f, p } of pares) if (!deFila.has(f.id) && !usadas.has(p.id)) { deFila.set(f.id, p); usadas.add(p.id); }

  const out: Reunion[] = filas.filter((f) => f.fecha_reunion).map((f) => {
    const p = deFila.get(f.id) ?? null, fecha = f.fecha_reunion!.slice(0, 10), exito = p ? nota(p) : null;
    // Hoy puede estar pendiente aunque Peitho ya la haya analizado
    const futura = !p && (fecha > hoy || (fecha === hoy && f.realizado === "Pendiente"));
    return {
      id: f.id, empresa: (f.empresa ?? "").trim(), contacto: (f.contacto_nombre ?? "").trim(), cargo: (f.contacto_cargo ?? "").trim(), fecha,
      hora: (f.hora ?? "").trim().replace(/^(\d{1,2}:\d{2}):\d{2}$/, "$1"), responsable: (f.responsable ?? "").trim(),
      estado: estadoPlanilla(f.realizado, fecha, hoy), exito, sinNota: exito === null ? sinNota(p, futura) : "", peithoId: p?.status === "analyzed" ? p.id : null,
    };
  });
  // Las que Peitho grabó y no están en la planilla también se ven
  for (const { p, dia } of pasadas) if (!usadas.has(p.id)) {
    const exito = nota(p);
    out.push({
      id: `peitho-${p.id}`, empresa: p.empresa_nombre || p.empresa_contraparte || "Sin empresa", contacto: p.contacto_nombre || p.contraparte || "", cargo: p.contacto_cargo ?? "", fecha: dia,
      hora: new Date(p.start_time!).toLocaleTimeString("es-CL", { timeZone: "America/Santiago", hour: "2-digit", minute: "2-digit", hour12: false }), responsable: "",
      estado: "No está en la planilla", exito, sinNota: exito === null ? sinNota(p, false) : "", peithoId: p.status === "analyzed" ? p.id : null,
    });
  }
  return out.sort((a, b) => (b.fecha + b.hora.padStart(5, "0")).localeCompare(a.fecha + a.hora.padStart(5, "0")));
}
