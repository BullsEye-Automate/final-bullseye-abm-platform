// Guardado de Score y coaching (ver lib/celulasSdr/coaching.ts). Sin
// migración: una fila por revisión / sesión en allo_response_cache
// (`coaching:rev:<id>`, `coaching:ses:<id>`, 5 años). La app manda; la
// planilla «Coaching SDR» (COACHING_SHEET_ID) es una copia para todos los SDR
// que se reescribe completa en cada cambio (pestañas «Revisiones» y
// «Sesiones»): lo que se edite a mano en la planilla se pisa.
import { supabaseAdmin } from "@/lib/supabase";
import { sendMail } from "@/lib/mailer";
import { sheetsClient } from "@/lib/contratos/sheet";
import { MEETING_EDITOR_EMAILS } from "../editors";
import { HIST_V1_IDS } from "../coachingHistory";
import { SESSION_HEADERS, SHEET_HEADERS, reviewToRow, sessionToRow, type Review, type Session } from "../coaching";

const REV = "coaching:rev:";
const SES = "coaching:ses:";
const TTL_MS = 5 * 365 * 86_400_000;

// Quién evalúa, registra acuerdos y agenda sesiones: Tatiana Zavala
// (habilitadora comercial), las líderes de célula e Ingri. Marcar una llamada
// para revisar lo puede hacer cualquier persona del equipo.
export function coachingEditors(): string[] {
  const env = (process.env.COACHING_EDITORS ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  return env.length ? env : ["tzavala@bullseye-abm.com", ...MEETING_EDITOR_EMAILS];
}
export const canEditCoaching = (email: string | null | undefined) => !!email && coachingEditors().includes(email.trim().toLowerCase());

async function loadPrefix<T>(prefix: string): Promise<T[]> {
  const db = supabaseAdmin();
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("allo_response_cache").select("response").like("cache_key", `${prefix}%`).range(from, from + 999);
    if (error) throw new Error(error.message);
    for (const r of data ?? []) if (r.response) out.push(r.response as T);
    if (!data || data.length < 1000) break;
  }
  return out;
}
export const loadReviews = () => loadPrefix<Review>(REV);
export const loadSessions = () => loadPrefix<Session>(SES);

async function put(key: string, value: unknown) {
  const { error } = await supabaseAdmin().from("allo_response_cache").upsert(
    { cache_key: key, response: value, expires_at: new Date(Date.now() + TTL_MS).toISOString() },
    { onConflict: "cache_key" }
  );
  if (error) throw new Error(`No se pudo guardar: ${error.message}`);
}
export async function getReview(id: string): Promise<Review | null> {
  const { data } = await supabaseAdmin().from("allo_response_cache").select("response").eq("cache_key", REV + id).maybeSingle();
  return (data?.response as Review) ?? null;
}
export const saveReview = (r: Review) => put(REV + r.id, r);
export const saveSession = (s: Session) => put(SES + s.id, s);
async function del(key: string) {
  const { error } = await supabaseAdmin().from("allo_response_cache").delete().eq("cache_key", key);
  if (error) throw new Error(error.message);
}
export const deleteReview = (id: string) => del(REV + id);
export const deleteSession = (id: string) => del(SES + id);

// ── Planilla «Coaching SDR» ───────────────────────────────────────────────
// Planilla «Coaching SDR» en el Drive de Ingri (22-dic-2026), compartida como
// Editor con la cuenta de servicio y con Tati. COACHING_SHEET_ID la reemplaza;
// "off" desconecta la copia.
const DEFAULT_SHEET = "16NSUFzk0ZTUBk2gCBooir4GRgI7eR7vrNA28GSC-a4s";
export function coachingSheetId(): string | null {
  const v = (process.env.COACHING_SHEET_ID ?? "").trim();
  if (v.toLowerCase() === "off") return null;
  return v || DEFAULT_SHEET;
}
export const coachingSheetUrl = (id: string) => `https://docs.google.com/spreadsheets/d/${id}/edit`;
const STATE_KEY = "coaching:planilla:estado";
export type SheetState = { ok: boolean; at: string; error?: string };

async function ensureTabs(id: string, tabs: string[]) {
  const s = sheetsClient();
  const meta = await s.spreadsheets.get({ spreadsheetId: id, fields: "sheets.properties.title" });
  const have = new Set((meta.data.sheets ?? []).map((x) => x.properties?.title ?? ""));
  const add = tabs.filter((t) => !have.has(t));
  if (add.length) {
    await s.spreadsheets.batchUpdate({ spreadsheetId: id, requestBody: { requests: add.map((title) => ({ addSheet: { properties: { title } } })) } });
  }
}

// Reescribe las dos pestañas con todo lo que hay en la app. Si falla, la app
// sigue funcionando y la pantalla muestra el aviso.
export async function syncCoachingSheet(): Promise<SheetState | null> {
  const id = coachingSheetId();
  if (!id) return null;
  let st: SheetState;
  try {
    const [reviews, sessions] = await Promise.all([loadReviews(), loadSessions()]);
    reviews.sort((a, b) => (b.markedAt > a.markedAt ? 1 : -1));
    sessions.sort((a, b) => (b.date + (b.time ?? "") > a.date + (a.time ?? "") ? 1 : -1));
    await ensureTabs(id, ["Revisiones", "Sesiones"]);
    const s = sheetsClient();
    await s.spreadsheets.values.batchClear({ spreadsheetId: id, requestBody: { ranges: ["'Revisiones'", "'Sesiones'"] } });
    await s.spreadsheets.values.batchUpdate({
      spreadsheetId: id,
      requestBody: {
        valueInputOption: "RAW",
        data: [
          { range: "'Revisiones'!A1", values: [SHEET_HEADERS, ...reviews.map(reviewToRow)] },
          { range: "'Sesiones'!A1", values: [SESSION_HEADERS, ...sessions.map(sessionToRow)] },
        ],
      },
    });
    st = { ok: true, at: new Date().toISOString() };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    st = { ok: false, at: new Date().toISOString(), error: /permission|403/i.test(msg) ? "La cuenta de servicio de la app no tiene permiso de Editor en la planilla «Coaching SDR»." : msg.slice(0, 300) };
  }
  await put(STATE_KEY, st).catch(() => {});
  return st;
}
export async function sheetState(): Promise<SheetState | null> {
  const { data } = await supabaseAdmin().from("allo_response_cache").select("response").eq("cache_key", STATE_KEY).maybeSingle();
  return (data?.response as SheetState) ?? null;
}

// SDR ya procesados en la selección automática de cada quincena: así, si
// alguien quita una llamada elegida, no vuelve a aparecer.
const AUTO_DONE = "coaching:autodone:";
export async function autoDone(period: string): Promise<Set<string>> {
  const { data } = await supabaseAdmin().from("allo_response_cache").select("response").eq("cache_key", AUTO_DONE + period).maybeSingle();
  return new Set(((data?.response as string[]) ?? []).map(String));
}
export const setAutoDone = (period: string, sdrs: Set<string>) => put(AUTO_DONE + period, [...sdrs]);

// Historial de las planillas de Tati (lib/celulasSdr/coachingHistory.ts):
// cada entrada se importa una sola vez (la marca guarda los ids ya cargados;
// la primera versión no los guardaba = HIST_V1_IDS).
const HIST_DONE = "coaching:historial:v1";
export async function historyImportedIds(): Promise<Set<string>> {
  const { data } = await supabaseAdmin().from("allo_response_cache").select("response").eq("cache_key", HIST_DONE).maybeSingle();
  if (!data) return new Set();
  const ids = (data.response as { ids?: string[] } | null)?.ids;
  return new Set(ids ?? HIST_V1_IDS);
}
export const setHistoryImported = (by: string, ids: Set<string>) => put(HIST_DONE, { by, at: new Date().toISOString(), ids: [...ids] });

// ── Aviso a la habilitadora (pedido de Ingri, 22-dic-2026) ─────────────────
// Cada llamada que alguien marca a mano para revisar le llega por correo a
// Tati (COACHING_NOTIFY_TO reemplaza el destinatario). La selección
// automática de la quincena no avisa (iría todo junto cada 15 días).
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
export async function notifyMarked(r: Review): Promise<string | null> {
  const to = (process.env.COACHING_NOTIFY_TO ?? "tzavala@bullseye-abm.com").split(",").map((x) => x.trim()).filter(Boolean);
  if (!to.length || to.map((x) => x.toLowerCase()).includes(r.markedBy.toLowerCase())) return null;
  const app = (process.env.NEXT_PUBLIC_APP_URL || "https://portal.bullseye-abm.com").replace(/\/$/, "");
  const link = `${app}/analisis/celulas-sdr?vista=coach`;
  const dmy = (d: string | null) => (d ? `${d.slice(8, 10)}-${d.slice(5, 7)}-${d.slice(0, 4)}` : "—");
  const rows: [string, string][] = [
    ["SDR", r.sdrName], ["Cliente", r.clientName ?? "—"], ["Fecha de la llamada", dmy(r.callDate)],
    ["Prospecto", [r.prospect, r.prospectJob, r.prospectCompany].filter(Boolean).join(" · ") || "—"],
    ["Puntaje de Allo", r.alloScore == null ? "—" : `${Math.round(r.alloScore)} pts`], ["Motivo", r.reason ?? "Sin motivo"],
    ["Marcada por", r.markedBy],
  ];
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1A1733;max-width:560px">
<p><b>${esc(r.markedBy)}</b> marcó una llamada para revisar en Score y coaching.</p>
<table style="border-collapse:collapse">${rows.map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0;color:#6B6884">${esc(k)}</td><td style="padding:4px 0">${esc(v)}</td></tr>`).join("")}</table>
<p style="margin-top:18px"><a href="${link}" style="background:#251762;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">Abrir Score y coaching</a></p>
<p style="color:#6B6884;font-size:12px">Ahí está la grabación, lo que dice Allo y el formulario de evaluación.</p></div>`;
  try {
    await sendMail({
      from: process.env.CELULAS_ALERTS_FROM || "alertas@notificaciones.bullseye-abm.com", fromName: "BullsEye · Coaching SDR",
      to, subject: `Llamada para revisar: ${r.sdrName}${r.clientName ? ` · ${r.clientName}` : ""}`, html,
    });
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}
