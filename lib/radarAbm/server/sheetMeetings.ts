import { loadShotsByMeeting, shotsText } from "@/lib/meetingShots";
import { supabaseAdmin } from "@/lib/supabase";
import type { RadarMeeting } from "../types";
import { pickSub } from "../subAccounts";
import { isPeithoEnabled } from "@/lib/peitho";
import { loadPeithoPast, matchPeithoMeetings } from "@/lib/peithoFeedback";
import { isPilotClient, isReconfValid, pilotClients } from "@/lib/reconfirmacion/rules";

// Reconfirmación (piloto): campos de la reunión para Pulso ABM. Solo reuniones
// de clientes del piloto (por la columna Cliente de la planilla o el nombre
// del cliente en la app).
function reconfPatch(r: { reconfirmada?: boolean | null; reconfirmada_en?: string | null; reconfirmada_para?: string | null; cliente_nombre?: string | null; fecha_reunion?: string | null; hora?: string | null }, clientName: string | null | undefined, pilots: string[]): Partial<RadarMeeting> {
  if (r.reconfirmada === undefined) return {};
  if (!isPilotClient(r.cliente_nombre, pilots) && !isPilotClient(clientName, pilots)) return {};
  // Si la reunión cambió de fecha u hora después de reconfirmarla, ya no vale
  return r.reconfirmada && isReconfValid(r.reconfirmada_para, r.fecha_reunion, r.hora) ? { rcp: 1, rc: 1, rca: r.reconfirmada_en ? String(r.reconfirmada_en) : "" } : { rcp: 1, rc: 0, rca: "" };
}

// Pulso ABM — reuniones desde la planilla de reuniones (tabla meetings, la
// misma de Células SDR y del Excel de metas), no desde HubSpot: hay clientes
// con varias reuniones por empresa y la planilla es la fuente oficial.
// Cada reunión se asocia a una empresa del universo por nombre (normalizado,
// sin razón social) o por el dominio del correo del contacto, y al contacto
// por nombre. Las que no calzan con ninguna empresa se informan aparte.

const LEGAL = /\b(s\.?a\.?s?|s\.?p\.?a|spa|ltda|limitada|s\.?a\.?c|sac|inc|llc|corp|corporation|s\.?r\.?l|sl|sa de cv|cia|y cia|group|grupo|chile|peru|colombia|mexico)\b\.?/g;
const GENERIC_MAIL = new Set(["gmail.com", "hotmail.com", "outlook.com", "yahoo.com", "live.com", "icloud.com"]);

export const normCompany = (s: string | null | undefined) =>
  (s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(LEGAL, " ").replace(/[^a-z0-9]+/g, " ").trim();
const normPerson = (s: string | null | undefined) =>
  (s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z]+/g, " ").trim();
const rootDomain = (d: string | null | undefined) => (d ?? "").toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0].trim();

function meetingState(realizado: string | null | undefined): string {
  const v = (realizado ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
  if (v === "si") return "Realizada";
  if (v === "no") return "No-show";
  if (v === "reagendar") return "Reprogramada";
  return "Pendiente";
}

// Resultado de la reunión: Propuesta/Oportunidad de la planilla y, si no, la
// encuesta de feedback del cliente
function meetingResult(opp: string | null | undefined, propuesta: string | null | undefined): string | undefined {
  const o = (opp ?? "").trim().toLowerCase();
  if (o === "si" || o === "sí" || o.startsWith("oportunidad") || o.startsWith("propuesta")) return "Oportunidad";
  switch (propuesta) {
    case "Si": return "Oportunidad";
    case "Falta otra reunión":
    case "No aún": return "Seguimiento";
    case "No": return "Sin avance";
    default: return undefined;
  }
}

// Campos de la reunión que salen de la encuesta del cliente (meeting_feedback)
// y del resultado; se usan en el sync y en el "feedback en vivo" del informe
export const FEEDBACK_COLS = "meeting_id, calificacion, empresa_calificada, contacto_calificado, propuesta_comercial, comentarios_adicionales, probabilidad_cierre";
export function feedbackPatch(f: any, propuestaOportunidad: string | null | undefined): Partial<RadarMeeting> {
  const res = meetingResult(propuestaOportunidad, f?.propuesta_comercial);
  const fb = f ? [f.calificacion != null ? `Calificación ${f.calificacion}/10` : "", (f.comentarios_adicionales ?? "").trim()].filter(Boolean).join(" · ") : "";
  return {
    ...(f ? { fbk: 1 as const } : {}),
    ...(f?.calificacion != null ? { cal: Number(f.calificacion) } : {}),
    ...(f?.probabilidad_cierre != null ? { prob: Number(f.probabilidad_cierre) } : {}),
    ...(f?.propuesta_comercial ? { prop: String(f.propuesta_comercial) } : {}),
    ...(f?.comentarios_adicionales?.trim() ? { com: String(f.comentarios_adicionales).trim().slice(0, 600) } : {}),
    ...(f?.empresa_calificada != null ? { icpfit: !!f.empresa_calificada } : {}),
    ...(f?.contacto_calificado != null ? { okct: !!f.contacto_calificado } : {}),
    ...(res ? { res } : {}),
    ...(f?.propuesta_comercial === "Falta otra reunión" ? { next: true } : {}),
    ...(fb ? { fb } : {}),
  };
}

// Feedback en vivo: la encuesta del cliente de las reuniones del cliente (y de
// sus registros con nombre equivalente o de sus cuentas), para aplicarla sobre
// el informe guardado sin esperar al próximo sync. id de reunión → campos.
export async function loadFeedbackOverlay(clientId: string, subs: string[] = []): Promise<Record<string, Partial<RadarMeeting>>> {
  const supabase = supabaseAdmin();
  const { data: allClients } = await supabase.from("clients").select("id, name");
  const compactName = (s: string | null | undefined) => normCompany(s).replace(/ /g, "");
  const ownKey = compactName((allClients ?? []).find((c: any) => c.id === clientId)?.name);
  const ids = new Set<string>([clientId]);
  for (const c of allClients ?? []) {
    const k = compactName(c.name);
    if (ownKey.length >= 4 && k.length >= 4 && (k.startsWith(ownKey) || ownKey.startsWith(k))) ids.add(c.id);
    if (subs.length && pickSub(subs, c.name, null)) ids.add(c.id);
  }
  const since = new Date(Date.now() - 400 * 86400_000).toISOString().slice(0, 10);
  const meetings: { id: string; client_id: string; empresa?: string | null; contacto_nombre?: string | null; propuesta_oportunidad: string | null; realizado: string | null; reconfirmada?: boolean; reconfirmada_en?: string | null; reconfirmada_para?: string | null; cliente_nombre?: string | null; fecha_reunion?: string | null; hora?: string | null }[] = [];
  // Con la migración de reconfirmación se lee también su estado (en vivo para el cliente)
  // cliente_nombre y la reconfirmación son columnas opcionales e independientes:
  // si falta una se deja de pedir solo esa (antes, sin cliente_nombre se perdía
  // también la reconfirmación)
  let cliCol = ", cliente_nombre", recCols = ", fecha_reunion, hora, reconfirmada, reconfirmada_en, reconfirmada_para";
  for (let offset = 0; offset < 20000; offset += 1000) {
    const { data, error } = await supabase.from("meetings").select(`id, client_id, empresa, contacto_nombre, propuesta_oportunidad, realizado${recCols}${cliCol}`)
      .in("client_id", [...ids]).gte("fecha_reunion", since).order("id", { ascending: true }).range(offset, offset + 999);
    if (error && cliCol && /cliente_nombre/.test(error.message)) { cliCol = ""; offset -= 1000; continue; }
    if (error && recCols && /reconfirmada/.test(error.message)) { recCols = ""; offset -= 1000; continue; }
    meetings.push(...((data ?? []) as any[]));
    if (!data || data.length < 1000) break;
  }
  const pilots = pilotClients();
  const nameById = new Map((allClients ?? []).map((c: any) => [c.id as string, c.name as string]));
  const opp = new Map(meetings.map((m) => [m.id, m.propuesta_oportunidad]));
  const out: Record<string, Partial<RadarMeeting>> = {};
  // Estado actual de la planilla (si cambió después del último sync) y resultado
  for (const m of meetings) {
    const st = meetingState(m.realizado);
    const res = meetingResult(m.propuesta_oportunidad, null);
    out[m.id] = { st, ...(st === "Reprogramada" ? { reprog: true } : {}), ...(res ? { res } : {}), ...reconfPatch(m, nameById.get(m.client_id), pilots) };
  }
  const mids = meetings.map((m) => m.id);
  for (let i = 0; i < mids.length; i += 300) {
    const { data } = await supabase.from("meeting_feedback").select(FEEDBACK_COLS).in("meeting_id", mids.slice(i, i + 300));
    for (const f of data ?? []) out[f.meeting_id] = { ...out[f.meeting_id], ...feedbackPatch(f, opp.get(f.meeting_id)) };
  }
  // Pantallazos con comentarios del cliente (lib/meetingShots.ts): cantidad y
  // lectura de la IA, que se suman al feedback de la reunión
  try {
    const shots = await loadShotsByMeeting(mids);
    for (const [id, list] of shots) {
      const shs = shotsText(list);
      out[id] = { ...out[id], shn: list.length, ...(shs ? { shs: shs.slice(0, 1500) } : {}) };
    }
  } catch (e) {
    console.warn("[radar] No se pudieron leer los pantallazos:", (e as Error).message);
  }
  // Cliente con Peitho: el feedback de las reuniones es el análisis de Peitho
  // (pedido de BullsEye nov-2026). Se marca la reunión con análisis (pth) y su
  // predicción de éxito 1–5 (pthp); "$peitho" avisa al navegador que el
  // cliente usa Peitho (lo aplica applyFeedback). Si Peitho no responde, el
  // panel lo dice y no cae a la encuesta.
  if (await isPeithoEnabled(supabase, clientId).catch(() => false)) {
    const list = await loadPeithoPast(supabase, clientId).catch(() => null);
    const hits = list ? matchPeithoMeetings(list, meetings.map((m) => ({ id: m.id, empresa: m.empresa, contacto_nombre: m.contacto_nombre, fecha_reunion: m.fecha_reunion }))) : new Map();
    for (const [id, p] of hits) out[id] = { ...out[id], pth: 1, ...(p.prediccion_exito != null ? { pthp: Number(p.prediccion_exito) } : {}) };
    out[PEITHO_FLAG] = { pthOk: list ? 1 : 0 } as Partial<RadarMeeting>;
  }
  return out;
}
export const PEITHO_FLAG = "$peitho";

// Fecha de la primera reunión del cliente en la planilla (fecha de
// agendamiento o de reunión, la menor), sumando los registros con nombre
// equivalente. Pulso parte desde ahí cuando es antes del período global
// (dic-2026, pedido de BullsEye: en la CChC «Todo el período» mostraba solo
// jul–dic y debía mostrar desde que partieron las reuniones).
export async function firstMeetingDate(clientId: string, extraIds: string[] = []): Promise<string | null> {
  const supabase = supabaseAdmin();
  const { data: allClients } = await supabase.from("clients").select("id, name");
  const compactName = (s: string | null | undefined) => normCompany(s).replace(/ /g, "");
  const ownKey = compactName((allClients ?? []).find((c: any) => c.id === clientId)?.name);
  const ids = new Set<string>([clientId, ...extraIds]);
  if (ownKey.length >= 4) {
    for (const c of allClients ?? []) {
      const k = compactName(c.name);
      if (k.length >= 4 && (k.startsWith(ownKey) || ownKey.startsWith(k))) ids.add(c.id);
    }
  }
  let min: string | null = null;
  for (const col of ["fecha_agendamiento", "fecha_reunion"]) {
    const { data } = await supabase.from("meetings").select(col).in("client_id", [...ids])
      .not(col, "is", null).gte(col, "2020-01-01").order(col, { ascending: true }).limit(1);
    const v = String((data?.[0] as any)?.[col] ?? "").slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(v) && (!min || v < min)) min = v;
  }
  return min;
}

export async function loadSheetMeetings(input: {
  clientId: string;
  start: string;
  companies: { id: string | number; n: string; domain?: string | null }[];
  contacts: { id: string | number; co: string | number; n: string }[];
  sdrOf: (co: string | number) => string;
  // Varios clientes en la cuenta: solo las reuniones de `sub` (por la columna
  // Cliente de la planilla y el país) + las de otros registros con su nombre
  sub?: { subs: string[]; sub: string; clientIds: string[] };
}): Promise<{ meetings: RadarMeeting[]; unmatched: { empresa: string; n: number }[]; total: number; byClient: { name: string; n: number }[] }> {
  const supabase = supabaseAdmin();
  // La planilla puede tener el mismo cliente bajo otro registro con nombre
  // equivalente ("Coderslab" / "Coders Lab" / "CodersLab Chile"): se suman
  // las reuniones de todos los clientes cuyo nombre compacto calza
  const { data: allClients } = await supabase.from("clients").select("id, name");
  const compactName = (s: string | null | undefined) => normCompany(s).replace(/ /g, "");
  const own = (allClients ?? []).find((c: any) => c.id === input.clientId);
  const ownKey = compactName(own?.name);
  const clientIds = new Set<string>([input.clientId]);
  if (ownKey.length >= 4) {
    for (const c of allClients ?? []) {
      const k = compactName(c.name);
      if (k.length >= 4 && (k.startsWith(ownKey) || ownKey.startsWith(k))) clientIds.add(c.id);
    }
  }
  const ownIds = new Set(clientIds);
  for (const id of input.sub?.clientIds ?? []) clientIds.add(id);
  const nameOf = new Map((allClients ?? []).map((c: any) => [c.id, c.name as string]));
  const rows: any[] = [];
  const PAGE = 1000;
  let cliCol = ", cliente_nombre", recCols = ", reconfirmada, reconfirmada_en, reconfirmada_para";
  for (let offset = 0; offset < 100000; offset += PAGE) {
    const query = (cols: string) => supabase
      .from("meetings")
      .select(cols)
      .in("client_id", [...clientIds])
      .or(`fecha_reunion.gte.${input.start},fecha_agendamiento.gte.${input.start}`)
      .order("id", { ascending: true })
      .range(offset, offset + PAGE - 1);
    const COLS = "id, client_id, empresa, contacto_nombre, contacto_cargo, correo, fecha_agendamiento, fecha_reunion, realizado, propuesta_oportunidad, responsable, sdr_nombre, origen, pais, hora, industria";
    // cliente_nombre (columna Cliente de la planilla) y la reconfirmación
    // (migración 20261112) son opcionales: sin las columnas se lee lo demás
    // Si falta una, se deja de pedir solo esa
    let { data, error } = await query(`${COLS}${cliCol}${recCols}`);
    for (let i = 0; i < 2 && error; i++) {
      if (cliCol && /cliente_nombre/.test(error.message)) cliCol = "";
      else if (recCols && /reconfirmada/.test(error.message)) recCols = "";
      else break;
      ({ data, error } = await query(`${COLS}${cliCol}${recCols}`));
    }
    if (error) throw new Error(`No se pudieron leer las reuniones de la planilla: ${error.message}`);
    const page = (data ?? []) as any[];
    // Varios clientes en la cuenta: del registro principal, solo las que la
    // columna Cliente (o el país) asigna a esta cuenta
    rows.push(...(input.sub
      ? page.filter((r) => !ownIds.has(r.client_id) || pickSub(input.sub!.subs, r.cliente_nombre, r.pais) === input.sub!.sub)
      : page));
    if (page.length < PAGE) break;
  }

  // Encuesta de feedback del cliente (calidad de la reunión, §7)
  const feedback = new Map<string, any>();
  const ids = rows.map((r) => r.id);
  for (let i = 0; i < ids.length; i += 300) {
    const { data } = await supabase
      .from("meeting_feedback")
      .select(FEEDBACK_COLS)
      .in("meeting_id", ids.slice(i, i + 300));
    for (const f of data ?? []) feedback.set(f.meeting_id, f);
  }

  // Índices de empresas: nombre exacto, dominio y nombre compacto
  const byName = new Map<string, (string | number)[]>();
  const byDomain = new Map<string, string | number>();
  const compact = input.companies.map((c) => ({ id: c.id, k: normCompany(c.n).replace(/ /g, "") })).filter((x) => x.k.length >= 4);
  for (const c of input.companies) {
    const k = normCompany(c.n);
    if (k) byName.set(k, [...(byName.get(k) ?? []), c.id]);
    const d = rootDomain(c.domain);
    if (d) byDomain.set(d, c.id);
  }
  const matchCompany = (empresa: string, correo: string | null): string | number | null => {
    const k = normCompany(empresa);
    const exact = byName.get(k);
    if (exact?.length === 1) return exact[0];
    const dom = rootDomain((correo ?? "").split("@")[1]);
    if (dom && !GENERIC_MAIL.has(dom) && byDomain.has(dom)) return byDomain.get(dom)!;
    const kc = k.replace(/ /g, "");
    if (kc.length >= 4) {
      const hits = compact.filter((x) => x.k.startsWith(kc) || kc.startsWith(x.k));
      if (hits.length === 1) return hits[0].id;
    }
    return null;
  };
  const ctByCo = new Map<string, { id: string | number; n: string }[]>();
  for (const k of input.contacts) {
    const key = String(k.co);
    ctByCo.set(key, [...(ctByCo.get(key) ?? []), { id: k.id, n: normPerson(k.n) }]);
  }

  const meetings: RadarMeeting[] = [];
  const unmatched = new Map<string, number>();
  const pilots = pilotClients();
  for (const r of rows) {
    const empresa = (r.empresa ?? "").trim();
    const matched = matchCompany(empresa, r.correo);
    // Sin empresa en el universo igual cuenta como reunión (los totales deben
    // calzar con el Excel de metas); solo queda fuera de los cálculos por empresa
    if (matched == null) unmatched.set(empresa || "(sin empresa)", (unmatched.get(empresa || "(sin empresa)") ?? 0) + 1);
    const co = matched ?? `nc:${normCompany(empresa) || r.id}`;
    const fecha = r.fecha_reunion ?? r.fecha_agendamiento;
    const agendada = r.fecha_agendamiento ?? r.fecha_reunion;
    if (!fecha || !agendada) continue;
    const pn = normPerson(r.contacto_nombre);
    const ct = pn ? (ctByCo.get(String(co)) ?? []).find((k) => k.n === pn || k.n.startsWith(pn + " ") || pn.startsWith(k.n + " "))?.id : undefined;
    const st = meetingState(r.realizado);
    const f = feedback.get(r.id);
    meetings.push({
      id: r.id,
      // Sin contacto en HubSpot: un id propio para no fusionar interlocutores
      ct: ct ?? `mt:${pn || r.id}`,
      ...(empresa ? { emp: empresa } : {}),
      ...(r.contacto_nombre ? { ctn: String(r.contacto_nombre).trim() } : {}),
      // Datos completos de la planilla (vista Reuniones)
      ...(r.contacto_cargo ? { cargo: String(r.contacto_cargo).trim() } : {}),
      ...(r.origen ? { org: String(r.origen).trim() } : {}),
      ...(r.pais ? { pais: String(r.pais).trim() } : {}),
      // Hora e industria de la planilla (distribución por día/hora e industria en Reuniones)
      ...(r.hora ? { hora: String(r.hora).slice(0, 5) } : {}),
      ...(r.industria ? { indp: String(r.industria).trim() } : {}),
      ...(r.propuesta_oportunidad ? { oppv: String(r.propuesta_oportunidad).trim() } : {}),
      co,
      sdr: (r.responsable || r.sdr_nombre || "").trim() || input.sdrOf(co),
      agendada, fecha, st,
      ...(st === "Reprogramada" ? { reprog: true } : {}),
      // Reconfirmación con el prospecto (piloto)
      ...reconfPatch(r, nameOf.get(r.client_id), pilots),
      // Encuesta del cliente (vista Resumen feedback) y resultado
      ...feedbackPatch(f, r.propuesta_oportunidad),
    });
  }
  const perClient = new Map<string, number>();
  for (const r of rows) perClient.set(r.client_id, (perClient.get(r.client_id) ?? 0) + 1);
  return {
    byClient: Array.from(perClient.entries()).map(([id, n]) => ({ name: nameOf.get(id) ?? id, n })),
    meetings,
    unmatched: Array.from(unmatched.entries()).map(([empresa, n]) => ({ empresa, n })).sort((a, b) => b.n - a.n),
    total: rows.length,
  };
}
