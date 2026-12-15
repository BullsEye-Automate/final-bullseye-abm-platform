import type { SupabaseClient } from "@supabase/supabase-js";
import type { RadarDataset } from "@/lib/radarAbm/types";
import type { IntelNumbers } from "./numbers";
import type { ClientGoal } from "./goals";
import { MET_GOAL_CAP } from "./goals";

// Stock para la semana siguiente (dic-2026, pedido de BullsEye: reemplaza a la
// «Inteligencia de la semana». José Antonio prefirió dejar a Peitho las
// sugerencias de cambios de ICP y de otros tipos de empresa; el viernes la
// líder solo necesita saber cuánto stock necesita cada cliente según lo que
// gestionaron los SDR en la semana). Sin IA: todo sale de Pulso ABM y la wishlist.
//  - Gestionados en la semana: contactos que los SDR tocaron por primera vez
//    en los últimos 7 días (ritmo diario = ÷ 5 días hábiles).
//  - Stock: contactos asignados sin ninguna gestión + contactos en camino
//    (empresas aprobadas que esperan búsqueda de contactos × contactos por
//    empresa que suele encontrar el cliente).
//  - Necesario: cubrir OBJETIVO_DIAS días hábiles al ritmo de la semana.

export const OBJETIVO_DIAS = 10;
const DEFAULT_CPE = 3;
const DAY = 86_400_000;

export type StockInfo = {
  gestionadosSemana: number;
  empresasTrabajadasSemana: number;
  ritmoDiario: number;
  ritmoFuente: "semana" | "14 días" | "sin gestión";
  sinGestion: number;
  enCaminoEmpresas: number;
  enCaminoContactos: number;
  contactosPorEmpresa: number;
  diasStock: number | null;          // (sin gestionar + en camino) ÷ ritmo
  objetivoDias: number;
  contactosNecesarios: number;
  empresasNecesarias: number;
  topeMeta: boolean;                 // se limitó porque la meta del mes ya se cumplió
};

export async function computeStock(
  db: SupabaseClient, clientId: string, ds: RadarDataset | null, numbers: IntelNumbers | null, goal: ClientGoal | null, now = Date.now(),
): Promise<StockInfo | null> {
  if (!ds?.client || !numbers) return null;
  const since7 = new Date(now - 7 * DAY).toISOString().slice(0, 10);

  // Primera gestión de cada contacto y empresas con actividad en la semana
  const first = new Map<string, string>();
  const cosWeek = new Set<string>();
  for (const a of ds.client.activities ?? []) {
    if (!a.d) continue;
    if (a.d >= since7 && a.co != null) cosWeek.add(String(a.co));
    if (a.ct == null) continue;
    const k = String(a.ct);
    const p = first.get(k);
    if (!p || a.d < p) first.set(k, a.d);
  }
  const gestionadosSemana = Array.from(first.values()).filter((d) => d >= since7).length;

  let ritmo = gestionadosSemana / 5;
  let fuente: StockInfo["ritmoFuente"] = "semana";
  if (ritmo < 0.5 && numbers.ritmoDiario >= 0.5) { ritmo = numbers.ritmoDiario; fuente = "14 días"; }
  if (ritmo < 0.5) { ritmo = 0; fuente = "sin gestión"; }

  // Empresas aprobadas que esperan búsqueda de contactos y contactos por empresa
  const since90 = new Date(now - 90 * DAY).toISOString();
  const [{ count: pend }, { data: done }] = await Promise.all([
    db.from("client_wishlist").select("id", { count: "exact", head: true }).eq("client_id", clientId)
      .in("status", ["new", "in_lemlist", "in_progress"]).eq("contacts_status", "pending"),
    db.from("client_wishlist").select("contacts_found").eq("client_id", clientId)
      .in("contacts_status", ["done", "few_contacts"]).gte("contacts_searched_at", since90).limit(1000),
  ]);
  const found = ((done ?? []) as { contacts_found: number | null }[]).map((r) => Number(r.contacts_found) || 0);
  const cpe = found.length >= 5 ? Math.min(8, Math.max(1, Math.round((found.reduce((a, b) => a + b, 0) / found.length) * 10) / 10)) : DEFAULT_CPE;
  const enCaminoEmpresas = pend ?? 0;
  const enCaminoContactos = Math.round(enCaminoEmpresas * cpe);

  const sinGestion = numbers.sinGestion;
  const diasStock = ritmo > 0 ? Math.round((sinGestion + enCaminoContactos) / ritmo) : null;
  const contactosNecesarios = ritmo > 0 ? Math.max(0, Math.ceil(ritmo * OBJETIVO_DIAS) - sinGestion - enCaminoContactos) : 0;
  let empresasNecesarias = contactosNecesarios ? Math.ceil(contactosNecesarios / cpe) : 0;
  let topeMeta = false;
  if (goal?.cumplida && empresasNecesarias > MET_GOAL_CAP) { empresasNecesarias = MET_GOAL_CAP; topeMeta = true; }

  return {
    gestionadosSemana, empresasTrabajadasSemana: cosWeek.size,
    ritmoDiario: Math.round(ritmo * 10) / 10, ritmoFuente: fuente,
    sinGestion, enCaminoEmpresas, enCaminoContactos, contactosPorEmpresa: cpe,
    diasStock, objetivoDias: OBJETIVO_DIAS, contactosNecesarios, empresasNecesarias, topeMeta,
  };
}

// Prioridad para la prospección del lunes según los días de stock
export function stockPriority(s: StockInfo, goal: ClientGoal | null): "alta" | "media" | "baja" {
  if (s.diasStock == null) return "baja";
  if (s.diasStock < 5) return "alta";
  if (s.diasStock < OBJETIVO_DIAS) return goal && !goal.cumplida && goal.faltan > goal.porRealizar ? "alta" : "media";
  return "baja";
}

const n = (x: number) => x.toLocaleString("es-CL");

export function stockSummary(s: StockInfo, goal: ClientGoal | null): { resumen: string; motivo: string } {
  const ritmo = s.ritmoFuente === "sin gestión"
    ? "Los SDR no gestionaron contactos nuevos esta semana ni en las 2 anteriores"
    : s.ritmoFuente === "14 días"
      ? `Los SDR no gestionaron contactos nuevos esta semana; en las últimas 2 semanas, ${n(s.ritmoDiario)} por día`
      : `Los SDR gestionaron ${n(s.gestionadosSemana)} contactos nuevos esta semana (${n(s.ritmoDiario)} por día) en ${n(s.empresasTrabajadasSemana)} empresas`;
  const stock = `Quedan ${n(s.sinGestion)} contactos sin gestionar${s.enCaminoEmpresas ? ` y ${n(s.enCaminoEmpresas)} empresas aprobadas esperando contactos (≈ ${n(s.enCaminoContactos)} contactos)` : ""}${s.diasStock != null ? `: alcanza para ${n(s.diasStock)} días hábiles` : ""}.`;
  const need = s.diasStock == null
    ? "Sin ritmo de gestión no se calcula el stock necesario."
    : s.empresasNecesarias
      ? `Para cubrir ${s.objetivoDias} días hábiles faltan ≈ ${n(s.contactosNecesarios)} contactos: unas ${n(s.empresasNecesarias)} empresas a prospectar (${n(s.contactosPorEmpresa)} contactos por empresa).`
      : `El stock cubre los próximos ${s.objetivoDias} días hábiles: no hace falta prospectar más para este cliente la semana que viene.`;
  const meta = goal ? ` Meta de reuniones del mes: ${n(goal.realizadas)} de ${n(goal.meta)}${goal.cumplida ? " (cumplida)" : `, faltan ${n(goal.faltan)}`}.` : "";
  const tope = s.topeMeta ? ` Se limita a ${MET_GOAL_CAP} empresas porque la meta del mes ya está cumplida.` : "";
  return { resumen: `${ritmo}. ${stock} ${need}${meta}`.trim(), motivo: `${need}${tope}`.trim() };
}
