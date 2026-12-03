import { supabaseAdmin } from "@/lib/supabase";
import { APP_URL, CENTRO_LEADER, esc, sendCentroMail, wrapMail } from "./mail";
import type { StockInfo } from "./stock";

// Correo del viernes a la líder de prospección con el stock que necesita cada
// cliente para la semana siguiente (dic-2026, reemplaza a la inteligencia).
// Se envía una vez por semana, cuando ya se calculó todo (clave en allo_response_cache).

const DAY = 86_400_000;
const n = (x: number | null | undefined) => (x ?? 0).toLocaleString("es-CL");
const RANK = { alta: 0, media: 1, baja: 2 } as Record<string, number>;
const COLOR = { alta: "#c0392b", media: "#b7791f", baja: "#2e7d32" } as Record<string, string>;

type Row = { client_id: string; status: string; result: { prioridad?: string; empresas_sugeridas?: number; stock?: StockInfo } | null; numbers: { meta?: { meta: number; realizadas: number; cumplida: boolean } } | null };

export async function sendStockMail(semana: string, force = false): Promise<{ sent: boolean; clientes: number; reason?: string }> {
  const db = supabaseAdmin();
  const key = `centro_stock_mail:${semana}`;
  if (!force) {
    const { data } = await db.from("allo_response_cache").select("cache_key").eq("cache_key", key).maybeSingle();
    if (data) return { sent: false, clientes: 0, reason: "ya enviado" };
  }
  const { data: rows } = await db.from("centro_intel").select("client_id, status, result, numbers").eq("semana", semana).eq("status", "ok");
  const list = (rows ?? []) as Row[];
  if (!list.length) return { sent: false, clientes: 0, reason: "sin datos" };
  const { data: cl } = await db.from("clients").select("id, name").in("id", list.map((r) => r.client_id));
  const name = new Map(((cl ?? []) as { id: string; name: string }[]).map((c) => [c.id, c.name]));
  list.sort((a, b) => (RANK[a.result?.prioridad ?? "baja"] - RANK[b.result?.prioridad ?? "baja"]) || ((b.result?.empresas_sugeridas ?? 0) - (a.result?.empresas_sugeridas ?? 0)));
  const total = list.reduce((s, r) => s + (r.result?.empresas_sugeridas ?? 0), 0);
  const th = "padding:6px 8px;border-bottom:2px solid #e3e1f0;text-align:right;font-size:12px;color:#555";
  const td = "padding:6px 8px;border-bottom:1px solid #eee;text-align:right;font-size:13px";
  const body = `<p>Stock que necesita cada cliente para la semana que parte el lunes ${esc(semana)}, según lo que gestionaron los SDR esta semana. Objetivo: cubrir 10 días hábiles de trabajo.</p>
<p><b>Total sugerido: ${n(total)} empresas a prospectar.</b></p>
<table style="border-collapse:collapse;width:100%"><thead><tr>
<th style="${th};text-align:left">Cliente</th><th style="${th}">Prioridad</th><th style="${th}">Gestionados esta semana</th><th style="${th}">Sin gestionar</th><th style="${th}">En camino</th><th style="${th}">Días de stock</th><th style="${th}">Empresas a prospectar</th><th style="${th}">Meta del mes</th></tr></thead><tbody>
${list.map((r) => {
    const s = r.result?.stock; const p = r.result?.prioridad ?? "baja"; const g = r.numbers?.meta;
    return `<tr><td style="${td};text-align:left"><b>${esc(name.get(r.client_id) ?? r.client_id)}</b></td><td style="${td};color:${COLOR[p]};font-weight:bold">${esc(p)}</td><td style="${td}">${s ? `${n(s.gestionadosSemana)} <span style="color:#888">(${n(s.ritmoDiario)}/día)</span>` : "–"}</td><td style="${td}">${n(s?.sinGestion)}</td><td style="${td}">${s?.enCaminoEmpresas ? `${n(s.enCaminoEmpresas)} emp. ≈ ${n(s.enCaminoContactos)}` : "–"}</td><td style="${td}">${s?.diasStock == null ? "–" : n(s.diasStock)}</td><td style="${td}"><b>${n(r.result?.empresas_sugeridas)}</b></td><td style="${td}">${g ? `${n(g.realizadas)}/${n(g.meta)}${g.cumplida ? " ✓" : ""}` : "–"}</td></tr>`;
  }).join("")}</tbody></table>
<p style="font-size:12px;color:#666">Gestionados = contactos que los SDR tocaron por primera vez esta semana. En camino = empresas aprobadas por el cliente que esperan búsqueda de contactos. Prioridad alta: menos de 5 días de stock (o menos de 10 con la meta del mes en riesgo). Es la base de la propuesta del Plan semanal de esta tarde.</p>`;
  await sendCentroMail({ to: [CENTRO_LEADER], subject: `Stock para la semana del ${semana}: ${n(total)} empresas a prospectar`, html: wrapMail(`Stock para la semana del ${semana}`, body, { href: `${APP_URL}/centro-prospeccion?tab=centro`, label: "Abrir el Centro de prospección" }) });
  await db.from("allo_response_cache").upsert({ cache_key: key, response: { at: new Date().toISOString(), clientes: list.length } as object, expires_at: new Date(Date.now() + 30 * DAY).toISOString() });
  return { sent: true, clientes: list.length };
}
