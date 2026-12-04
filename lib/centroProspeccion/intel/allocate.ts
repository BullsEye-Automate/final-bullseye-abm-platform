import { supabaseAdmin } from "@/lib/supabase";
import { readDoc } from "../store";
import { loadClientLinks } from "../portalLink";
import { loadProspectoraCalendar } from "./prospectoraDays";
import { PROSPECTORAS } from "./mail";
import { writeSummaryDoc, type IntelRow } from "./run";
import { isPriorityName, PRIORITY_STOCK_DAYS } from "../prioritarios";
import type { StockInfo } from "./stock";

// Reparto de la capacidad del equipo entre los clientes (4-dic-2026, pedido de
// BullsEye: el stock decía «0 empresas» para clientes con stock de sobra, pero
// cada prospectora tiene una meta de 120 empresas por semana y siempre hay que
// prospectar un mínimo por cliente).
//  1. Capacidad = suma de la meta ajustada de cada prospectora (config/metas del
//     Centro, 120 por defecto, × días hábiles de la semana ÷ 5, según feriados de
//     su país y ausencias: la misma regla del Plan semanal).
//  2. Piso por cliente (4-dic-2026, decisión de BullsEye): PISO_PRIORITARIO (40)
//     para TD Synnex y Noventiq, PISO (20) donde los SDR gestionaron contactos
//     (esta semana o en las 2 anteriores) y PISO_SIN_GESTION (10) donde no.
//     Si los pisos no caben en la capacidad no se rebajan en silencio: se avisa.
//  3. Se cubre lo que falta para el stock objetivo: primero los clientes
//     prioritarios (TD Synnex, Noventiq; objetivo 15 días), luego los de menos
//     días de stock.
//  4. Lo que sobra se reparte en proporción a lo que gestionaron los SDR esta
//     semana (los prioritarios pesan el doble).
// El resultado queda como empresas_sugeridas (lo que lee la propuesta del Plan
// semanal y las recomendaciones del domingo); la necesidad estricta de stock
// queda en result.stock.empresasNecesarias.

export const PISO = 20;
export const PISO_SIN_GESTION = 10;
export const PISO_PRIORITARIO = 40;
const DAY = 86_400_000;
const round5 = (x: number) => Math.round(x / 5) * 5;
const ceil5 = (x: number) => Math.ceil(x / 5) * 5;

export async function weekCapacity(semana: string): Promise<{ total: number; porProspectora: { email: string; meta: number; dias: number }[] }> {
  const metas = (await readDoc("config", "metas").catch(() => null))?.data as { empresasSemana?: number } | undefined;
  const base = Number(metas?.empresasSemana) > 0 ? Number(metas!.empresasSemana) : 120;
  const cal = await loadProspectoraCalendar();
  const monday = new Date(`${semana}T12:00:00Z`).getTime();
  const days = Array.from({ length: 5 }, (_, i) => new Date(monday + i * DAY).toISOString().slice(0, 10));
  const porProspectora = PROSPECTORAS.map((email) => {
    const dias = days.filter((d) => !cal.offReason(email, d)).length;
    return { email, dias, meta: Math.round((base * dias) / 5) };
  });
  return { total: porProspectora.reduce((a, p) => a + p.meta, 0), porProspectora };
}

type Row = IntelRow & { result: { empresas_sugeridas?: number; prioridad?: string; motivo_cantidad?: string; stock?: StockInfo & { necesidadPlan?: number; prioritario?: boolean } } };

export async function allocateWeek(semana: string): Promise<{ capacidad: number; asignado: number; clientes: number; faltante: number; sobrePisos?: number }> {
  const db = supabaseAdmin();
  const { data } = await db.from("centro_intel").select("*").eq("semana", semana).eq("status", "ok");
  const rows = ((data ?? []) as Row[]).filter((r) => r.result?.stock);
  if (!rows.length) return { capacidad: 0, asignado: 0, clientes: 0, faltante: 0 };
  const { data: cl } = await db.from("clients").select("id, name").in("id", rows.map((r) => r.client_id));
  const name = new Map(((cl ?? []) as { id: string; name: string }[]).map((c) => [c.id, c.name]));
  const cap = await weekCapacity(semana);

  // Necesidad de cada cliente (prioritarios: objetivo de 15 días)
  const items = rows.map((r) => {
    const s = r.result.stock!;
    const prioritario = isPriorityName(name.get(r.client_id));
    let need = s.empresasNecesarias;
    if (prioritario && s.ritmoDiario > 0) {
      const ct = Math.max(0, Math.ceil(s.ritmoDiario * PRIORITY_STOCK_DAYS) - s.sinGestion - s.enCaminoContactos);
      need = ct ? Math.ceil(ct / s.contactosPorEmpresa) : 0;
    }
    const piso = prioritario ? PISO_PRIORITARIO : s.ritmoFuente === "sin gestión" ? PISO_SIN_GESTION : PISO;
    return { r, s, prioritario, need, piso, asig: 0 };
  });

  let left = cap.total;
  for (const it of items) { it.asig = it.piso; left -= it.piso; }
  const sobrePisos = left < 0 ? -left : 0;
  // Necesidad de stock: prioritarios primero, luego menos días de stock
  const order = [...items].sort((a, b) => Number(b.prioritario) - Number(a.prioritario) || (a.s.diasStock ?? 1e9) - (b.s.diasStock ?? 1e9));
  let faltante = 0;
  for (const it of order) {
    const extra = Math.max(0, ceil5(it.need) - it.asig);
    const give = Math.min(extra, Math.max(0, left));
    it.asig += give; left -= give;
    faltante += extra - give;
  }
  // Excedente según la gestión de la semana
  if (left > 0) {
    const w = items.map((it) => (it.s.gestionadosSemana + 5) * (it.prioritario ? 2 : 1));
    const tw = w.reduce((a, b) => a + b, 0);
    const adds = items.map((_, i) => round5((left * w[i]) / tw));
    items.forEach((it, i) => { it.asig += adds[i]; });
    // Ajuste fino para que la suma calce con la capacidad
    let diff = cap.total - items.reduce((a, it) => a + it.asig, 0);
    const byWeight = items.map((it, i) => ({ it, w: w[i] })).sort((a, b) => b.w - a.w);
    for (let i = 0; diff !== 0 && i < 200; i++) {
      const t = byWeight[i % byWeight.length].it;
      const step = diff > 0 ? Math.min(5, diff) : -Math.min(5, -diff, t.asig - t.piso);
      if (step === 0) { if (i > byWeight.length * 3) break; continue; }
      t.asig += step; diff -= step;
    }
  }

  const links = await loadClientLinks();
  for (const it of items) {
    const res = it.r.result;
    const stock = { ...it.s, necesidadPlan: it.need, prioritario: it.prioritario };
    const motivo = [
      `Sugerido para el plan: ${it.asig} empresas (reparto de ${cap.total} de la semana; mínimo ${it.piso} ${it.prioritario ? "por ser cliente prioritario" : it.piso === PISO_SIN_GESTION ? "porque los SDR no gestionaron contactos en las últimas semanas" : "porque los SDR están gestionando"}).`,
      it.need ? `Necesidad de stock: ${it.need} empresas${it.prioritario ? ` (cliente prioritario: objetivo ${PRIORITY_STOCK_DAYS} días)` : ""}.` : `El stock de los SDR alcanza${it.prioritario ? ` para ${PRIORITY_STOCK_DAYS} días (cliente prioritario)` : ""}; se mantiene el mínimo para no cortar el flujo.`,
    ].join(" ");
    const prioridad = it.prioritario && res.prioridad === "baja" ? "media" : res.prioridad;
    const result = { ...res, empresas_sugeridas: it.asig, prioridad, motivo_cantidad: motivo, stock };
    const { data: saved } = await db.from("centro_intel").update({ result, updated_at: new Date().toISOString() })
      .eq("client_id", it.r.client_id).eq("semana", semana).select("*").single();
    if (saved) {
      const fichas = (links.fichasByClient.get(it.r.client_id) ?? []).filter((f) => f.data.estado !== "pausado").map((f) => f.id);
      await writeSummaryDoc(name.get(it.r.client_id) ?? it.r.client_id, fichas, saved as IntelRow).catch(() => {});
    }
  }
  return { capacidad: cap.total, asignado: items.reduce((a, it) => a + it.asig, 0), clientes: items.length, faltante, sobrePisos };
}
