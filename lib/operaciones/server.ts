// Tablero de Operaciones: lectura de las fuentes en el servidor (credenciales
// de Google y Allo nunca van al navegador) + caché de 10 min por período en
// allo_response_cache (clave operaciones:v4:<período>: 2026-12 | 2026-T4 | 2026). Cada fuente falla por
// separado: el tablero sale igual con el aviso de la sección afectada.
import { supabaseAdmin } from "@/lib/supabase";
import { getSheetValues } from "@/lib/googleSheets";
import { alloFetchRaw } from "@/lib/allo";
import { readDoc, readDocs } from "@/lib/centroProspeccion/store";
import { addMonths, buildDashboard, daysInMonth, periodOf, type Period, parseAssignments, parseMeetings, type AlloData, type AlloFunnel, type PlanDoc } from "./compute";
import { canonClient, newUnmatched, PeopleRegistry } from "./normalize";

const SHEET_ID = "11vYlkzNlRwmEpGbeDNWpceDlhh36-B9gIgXU_emuRRk";
const CACHE_PREFIX = "operaciones:v4:";
const CACHE_MS = 10 * 60_000;
const CACHE_ERR_MS = 2 * 60_000;

// Líneas de Allo por cliente. Se pueden reemplazar sin deploy en la fila
// id = "operaciones_lineas" de sdr_cells_config ({ lines: { cliente: [E.164] } }).
// La línea EEUU (+17869470006) es compartida y no va a ningún cliente.
export const DEFAULT_LINES: Record<string, string[]> = {
  "Acid Labs": ["+56233990234"],
  "Simplex": ["+525597219511", "+56233886587"],
  "CodersLab": ["+56233990024", "+576019158321", "+541152541216", "+5115101421"],
  "G-Talent": ["+56233990233"],
  "Umine Agente": ["+56233990168"],
  "Noventiq": ["+56233990292"],
  "Apply Digital": ["+576015898051", "+5115102417", "+56233884937"],
  "SR Soluciones Digitales": ["+56233885841"],
  "TD SYNNEX": ["+56233885844"],
  "Crossnet": ["+541152561103", "+573009159846", "+525597219500", "+56232367439", "+5117019343"],
  "BullsEye (interno)": ["+56233884944"],
  "KI Technologies": ["+56233884942", "+5143375724"],
  "Vigatec": ["+56233884939"],
  "Grupo Tress": ["+525597219513"],
  "Nisum Chile": ["+56233990235"],
  "Nisum Colombia": ["+576019189740"],
  "Nisum Perú": ["+5143375722"],
  "CChC": ["+56233990028"],
};
const LINES_ROW = "operaciones_lineas";
export async function loadLines(): Promise<{ lines: Record<string, string[]>; custom: boolean }> {
  try {
    const { data } = await supabaseAdmin().from("sdr_cells_config").select("config").eq("id", LINES_ROW).maybeSingle();
    const lines = (data?.config as { lines?: Record<string, string[]> } | null)?.lines;
    if (lines && typeof lines === "object" && Object.keys(lines).length) {
      const out: Record<string, string[]> = {};
      for (const [c, nums] of Object.entries(lines)) if (Array.isArray(nums)) out[canonClient(c)] = nums.map(String);
      return { lines: out, custom: true };
    }
  } catch (e) {
    console.error("operaciones: no se pudo leer la tabla de líneas, se usa la de código", e);
  }
  return { lines: DEFAULT_LINES, custom: false };
}
export async function saveLines(lines: Record<string, string[]>, by: string) {
  const clean: Record<string, string[]> = {};
  for (const [c, nums] of Object.entries(lines)) {
    const ok = (Array.isArray(nums) ? nums : []).map((n) => String(n).replace(/[^\d+]/g, "")).filter((n) => /^\+\d{8,15}$/.test(n));
    if (c.trim() && ok.length) clean[c.trim()] = ok;
  }
  const { error } = await supabaseAdmin().from("sdr_cells_config").upsert(
    { id: LINES_ROW, config: { lines: clean, by, at: new Date().toISOString() } }, { onConflict: "id" });
  if (error) throw new Error(error.message);
  return clean;
}

// Hoy en Chile (aaaa-mm-dd)
export function todayChile(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

// ---------- Allo ----------
// Las fechas van anidadas en "date" (confirmado con soporte de Allo); si Allo
// responde 400 se reintenta con date_from / date_to sueltos.
async function alloPost(path: string, body: Record<string, unknown>, from: string, to: string): Promise<any> {
  let res = await alloFetchRaw(path, { method: "POST", body: JSON.stringify({ ...body, date: { from, to } }) });
  if (res.status === 400) res = await alloFetchRaw(path, { method: "POST", body: JSON.stringify({ ...body, date_from: from, date_to: to }) });
  if (!res.ok) throw new Error(`Allo ${path} respondió ${res.status}`);
  return res.json();
}
const val = (x: any): number => Number(x?.value ?? x ?? 0) || 0;
function funnelOf(d: any): AlloFunnel {
  const f = d?.data?.funnel ?? d?.funnel ?? {};
  const avg = d?.data?.time_spent?.avg_conversation_time_seconds?.value;
  return {
    dials: val(f.dials?.count), connected: val(f.connected?.count), conversations: val(f.conversations?.count),
    avgConvSec: typeof avg === "number" ? avg : null,
  };
}

async function loadAllo(period: Period, today: string): Promise<AlloData> {
  const from = `${period.first}-01`;
  const monthEnd = `${period.last}-${String(daysInMonth(period.last)).padStart(2, "0")}`;
  const to = monthEnd < today ? monthEnd : today;
  const errors: string[] = [];
  const out: AlloData = { total: null, weekly: [], byClient: {}, people: [], errors };
  if (from > today) return out;
  const { lines } = await loadLines();
  const tasks: Promise<void>[] = [];
  tasks.push(alloPost("/v2/api/analytics/outbound", { granularity: "DAY" }, from, to)
    .then((d) => { out.total = funnelOf(d); })
    .catch((e) => { errors.push(`Embudo del mes: ${e.message}`); }));
  // Serie semanal desde el 1-sep-2026 hasta hoy (no depende del mes elegido)
  tasks.push(alloPost("/v2/api/analytics/outbound", { granularity: "WEEK" }, "2026-09-01", today)
    .then((d) => {
      const ts = d?.data?.time_series ?? {};
      const conn = new Map<string, number>((ts.connected ?? []).map((p: any) => [p.date, val(p)]));
      out.weekly = (ts.dials ?? []).map((p: any) => {
        const dials = val(p), c = conn.get(p.date) ?? 0;
        return { week: String(p.date), dials, connected: c, rate: dials ? c / dials : null };
      });
    })
    .catch((e) => { errors.push(`Serie semanal: ${e.message}`); }));
  tasks.push(alloPost("/v2/api/analytics/overview", {}, from, to)
    .then((d) => {
      out.people = (d?.data?.breakdown ?? []).filter((b: any) => b?.user?.name).map((b: any) => ({
        name: String(b.user.name), calls: val(b.calls), over1: val(b.calls_over1_min), talkSec: val(b.talk_time_seconds),
      }));
    })
    .catch((e) => { errors.push(`Llamadas por persona: ${e.message}`); }));
  // Una consulta por cliente con todas sus líneas (el API no desglosa por línea)
  for (const [cliente, nums] of Object.entries(lines)) {
    if (!nums.length) continue;
    tasks.push(alloPost("/v2/api/analytics/outbound", { granularity: "MONTH", allo_numbers: nums }, from, to)
      .then((d) => { out.byClient[cliente] = funnelOf(d); })
      .catch((e) => { errors.push(`${cliente}: ${e.message}`); }));
  }
  await Promise.all(tasks);
  return out;
}

// ---------- Centro de prospección ----------
const DEFAULT_PROSPECTORAS: Record<string, string> = {
  "gcondori@bullseye-abm.com": "Gia Condori",
  "jnazar@bullseye-abm.com": "Javi Nazar",
  "nmoreno@bullseye-abm.com": "Nasly Moreno",
};
async function loadPlans(): Promise<{ plans: PlanDoc[]; names: Record<string, string> }> {
  const [docs, equipo] = await Promise.all([readDocs(["plan"]), readDoc("config", "equipo").catch(() => null)]);
  const names: Record<string, string> = { ...DEFAULT_PROSPECTORAS };
  const miembros = Array.isArray(equipo?.data.miembros) ? (equipo!.data.miembros as { email?: string; nombre?: string }[]) : [];
  for (const m of miembros) if (m.email && m.nombre) names[m.email.toLowerCase()] = m.nombre;
  const num = (x: unknown) => (Number.isFinite(Number(x)) ? Number(x) : 0);
  const plans = docs.map((r) => r.data).filter((d) => typeof d.semana === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d.semana as string)).map((d) => ({
    semana: String(d.semana), email: String(d.email ?? ""), clienteId: String(d.clienteId ?? ""), meta: num(d.meta),
    estado: String(d.estado ?? ""), empresas: num(d.empresas), contactos: num(d.contactos), avance: num(d.avance),
    contactosAvance: num(d.contactosAvance), motivo: String(d.motivo ?? ""),
  }));
  return { plans, names };
}

// ---------- tablero ----------
export type OperacionesPayload = ReturnType<typeof buildDashboard> & {
  generatedAt: string;
  sources: { reuniones: string | null; asignacion: string | null; allo: string | null; prospeccion: string | null };
  diagnostics: { discarded: number; unmatchedClients: string[]; unmatchedPeople: string[]; linesCustom: boolean };
};

export async function buildOperaciones(month: string, opts: { fresh?: boolean } = {}): Promise<OperacionesPayload> {
  const key = CACHE_PREFIX + month;
  const db = supabaseAdmin();
  if (!opts.fresh) {
    try {
      const { data } = await db.from("allo_response_cache").select("response, expires_at").eq("cache_key", key).maybeSingle();
      if (data && new Date(data.expires_at).getTime() > Date.now()) return data.response as OperacionesPayload;
    } catch { /* sin caché: se calcula */ }
  }
  const today = todayChile();
  const sources: OperacionesPayload["sources"] = { reuniones: null, asignacion: null, allo: null, prospeccion: null };
  const [mtg, asg, allo, plans, lines] = await Promise.all([
    getSheetValues(SHEET_ID, "'API Reuniones - IA'!A1:L").catch((e) => { sources.reuniones = String(e?.message ?? e); return null; }),
    getSheetValues(SHEET_ID, "'Asignación'!A1:AI").catch((e) => { sources.asignacion = String(e?.message ?? e); return null; }),
    loadAllo(periodOf(month)!, today).catch((e) => { sources.allo = String(e?.message ?? e); return null; }),
    loadPlans().catch((e) => { sources.prospeccion = String(e?.message ?? e); return null; }),
    loadLines(),
  ]);
  const people = new PeopleRegistry();
  const um = newUnmatched();
  const { meetings, discarded } = mtg ? parseMeetings(mtg, people, um) : { meetings: [], discarded: 0 };
  const assignments = asg ? parseAssignments(asg, people, um) : [];
  if (allo && allo.errors.length && !allo.total) sources.allo = allo.errors.join(" · ");
  const dash = buildDashboard({
    month, today, meetings, assignments, people, allo, plans: plans?.plans ?? null, prospectoras: plans?.names ?? {},
  });
  // Personas de la planilla que no tienen columna en «Asignación» (para corregir alias)
  const asgPeople = new Set(assignments.flatMap((a) => Object.keys(a.sdr)));
  const unmatchedPeople = [...new Set(meetings.filter((m) => m.sdr && monthsBack(periodOf(month)!.last, m.fR) && !asgPeople.has(m.sdr)).map((m) => people.name(m.sdr)))].sort();
  const unmatchedClients = [...new Set([...um.clients.keys(), ...(dash.prospeccion?.unmatchedClients ?? [])])].sort();
  if (discarded || unmatchedClients.length || unmatchedPeople.length)
    console.warn(`operaciones ${month}: ${discarded} filas descartadas; clientes sin alias: ${unmatchedClients.join(", ") || "—"}; SDR sin columna en Asignación: ${unmatchedPeople.join(", ") || "—"}`);
  const payload: OperacionesPayload = {
    ...dash, generatedAt: new Date().toISOString(), sources,
    diagnostics: { discarded, unmatchedClients, unmatchedPeople, linesCustom: lines.custom },
  };
  const anyError = Object.values(sources).some(Boolean) || !!allo?.errors.length;
  try {
    await db.from("allo_response_cache").upsert(
      { cache_key: key, response: payload, expires_at: new Date(Date.now() + (anyError ? CACHE_ERR_MS : CACHE_MS)).toISOString() },
      { onConflict: "cache_key" });
  } catch (e) {
    console.error("operaciones: no se pudo guardar la caché", e);
  }
  return payload;
}
// Reunión de los últimos 3 meses hasta el mes elegido (para el aviso de alias)
function monthsBack(month: string, iso: string): boolean {
  const m = iso.slice(0, 7);
  return m <= month && m >= addMonths(month, -2);
}
