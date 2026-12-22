import { supabaseAdmin } from "@/lib/supabase";
import { searchAlloCallsPage, type AlloCallItem } from "@/lib/allo";
import { hsFetchWithRetry, hsHeaders } from "@/lib/hubspot";
import { batchAssociations, batchRead } from "@/lib/radarAbm/server/hubspot";
import { sendMail } from "@/lib/mailer";
import { addDays, chileToday, isBusinessDay } from "@/lib/celulasSdr/calendar";
import { TEST_RECIPIENT } from "@/lib/celulasSdr/server/alertsMail";
import { isExcludedSdr } from "@/lib/celulasSdr/engine";
import { resolveSdrKey } from "@/lib/sdrAnalytics";
import { readMasterPeople, resolveSdr } from "@/lib/respuestasLemlist/directory";
import { readMaster } from "@/lib/celulasSdr/sheets";
import { getSheetRows } from "@/lib/googleSheets";
import { isPilotClient } from "@/lib/reconfirmacion/rules";
import { personKey } from "./prevMeetings";
import {
  mailHtml, mailSubject, meetingsToConfirm, nameKey, notStarted, pendingBySdr, phoneKey, receiptRows, worthSending,
  type ReceiptRow, type CommitCall, type Commitment, type DayMeeting, type HsActivity, type SdrPending,
} from "./compromisos";

// Correo diario de compromisos a cada SDR (pedido de Ingri, 22-dic-2026: que
// salgan solos cada mañana). Reglas en ./compromisos.ts. Solo lectura en Allo y
// HubSpot. Sin IA y sin migración: el resultado del día y lo enviado van en
// allo_response_cache; el modo, en sdr_cells_config (id = "compromisos_mail").
//
// Modo (lo cambia solo Ingri desde Mi día): "apagado" por defecto — el cron no
// envía nada —, "activo" = un correo a cada SDR activo en la Maestra.
// La prueba (POST test) va siempre y solo a TEST_RECIPIENT.

export const SEND_MIN = 8 * 60 + 30;   // 8:30 de Chile (pedido de Ingri)
export const RETRY_MIN = 60;           // y hasta una hora después si algo falló
const LOOKBACK_DAYS = 30;
const HS = "https://api.hubapi.com";
const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "https://portal.bullseye-abm.com";
const CONFIG_ID = "compromisos_mail";
// Reciben este correo aunque no estén en una célula o no entren a los reportes SDR
// (pedido de Ingri, 22-dic-2026). Solo aplica aquí. No tienen vista en Mi día: su
// correo lleva la lista completa, sin el botón.
const ALSO_SEND = ["Consuelo Contador", "Adolfo Madriz"].map(resolveSdrKey);
const alsoSend = (name: string) => ALSO_SEND.includes(resolveSdrKey(name));

export type MailMode = "apagado" | "activo";
export type Snapshot = { at: string; today: string; calls: number; sdrs: SdrPending[]; lines: Record<string, string>; warnings: string[] };

// ---------- modo ----------
// Si no se puede leer, se trata como apagado: ante la duda no se envía.
export async function getMailMode(): Promise<{ mode: MailMode; by: string | null; at: string | null }> {
  const { data, error } = await supabaseAdmin().from("sdr_cells_config").select("config").eq("id", CONFIG_ID).maybeSingle();
  if (error) console.error("Compromisos SDR: no se pudo leer el modo:", error.message);
  const c = (data?.config ?? {}) as { mode?: string; by?: string; at?: string };
  return { mode: c.mode === "activo" ? "activo" : "apagado", by: c.by ?? null, at: c.at ?? null };
}
export async function setMailMode(mode: MailMode, by: string): Promise<void> {
  const { error } = await supabaseAdmin().from("sdr_cells_config").upsert({ id: CONFIG_ID, config: { mode, by, at: new Date().toISOString() } }, { onConflict: "id" });
  if (error) throw new Error(`No se pudo guardar: ${error.message}`);
}
export const canManageMail = (email: string | null | undefined) => (email ?? "").trim().toLowerCase() === TEST_RECIPIENT;

// ---------- caché ----------
async function cacheGet<T>(key: string): Promise<T | null> {
  const { data } = await supabaseAdmin().from("allo_response_cache").select("response, expires_at").eq("cache_key", key).maybeSingle();
  return data && new Date(data.expires_at).getTime() > Date.now() ? (data.response as T) : null;
}
async function cacheSet(key: string, value: unknown, days: number): Promise<void> {
  const { error } = await supabaseAdmin().from("allo_response_cache").upsert(
    { cache_key: key, response: value, expires_at: new Date(Date.now() + days * 86_400_000).toISOString() }, { onConflict: "cache_key" });
  if (error) throw new Error(`No se pudo guardar ${key}: ${error.message}`);
}
const snapKey = (day: string) => `compromisos_sdr:v1:${day}`;
const sentKey = (day: string) => `compromisos_sdr_sent:${day}`;

// ---------- lecturas ----------
async function readCalls(today: string): Promise<CommitCall[]> {
  // Tres tramos en paralelo (comparten el límite por segundo de lib/allo.ts)
  const step = LOOKBACK_DAYS / 3;
  const parts = await Promise.all([0, 1, 2].map(async (i) => {
    const to = addDays(today, -i * step), from = addDays(to, -step + 1);
    const out: AlloCallItem[] = [];
    for (let page = 1; page <= 120; page++) {
      const r = await searchAlloCallsPage({ date_from: from, date_to: to, page });
      out.push(...r.items);
      if (!r.hasMore) break;
    }
    return out;
  }));
  const seen = new Map<string, AlloCallItem>();
  for (const c of parts.flat()) seen.set(c.id, c);
  return [...seen.values()].map((c) => ({
    id: c.id, date: c.date, duration: c.duration, result: c.result, summary: c.summary,
    phone: c.contact_number, line: c.allo_number, sdr: c.user?.name ?? "", sdrEmail: c.user?.email?.toLowerCase() ?? null,
    contact: c.crm_contact?.name ?? c.extracted_contact.name, company: c.crm_contact?.company ?? c.extracted_contact.company,
  }));
}

async function hsSearch(object: string, body: Record<string, unknown>, maxPages: number): Promise<{ id: string; properties: Record<string, string | null> }[]> {
  const rows: { id: string; properties: Record<string, string | null> }[] = [];
  let after: string | undefined;
  for (let i = 0; i < maxPages; i++) {
    const r = await hsFetchWithRetry(`${HS}/crm/v3/objects/${object}/search`, { method: "POST", headers: hsHeaders(), body: JSON.stringify({ limit: 200, ...body, ...(after ? { after } : {}) }) });
    if (!r.ok) throw new Error(`HubSpot respondió ${r.status} al leer ${object}`);
    const j = await r.json();
    rows.push(...(j.results ?? []));
    after = j.paging?.next?.after;
    if (!after) break;
  }
  return rows;
}

// Actividad y tareas en el HubSpot de BullsEye. Los clientes con HubSpot propio
// (Simplex) no se revisan aquí: ahí solo cuentan las llamadas y la planilla.
async function readHubspot(pending: Commitment[], today: string): Promise<Map<string, HsActivity>> {
  const map = new Map<string, HsActivity>();
  const at = (k: string) => { if (!map.has(k)) map.set(k, { last: null, next: null, done: [] }); return map.get(k)!; };
  const iso = (v: string | null | undefined) => (v ? new Date(/^\d+$/.test(v) ? Number(v) : v).toISOString() : null);

  // 1) Tareas creadas en el período, con su contacto
  const tasks = await hsSearch("tasks", {
    filterGroups: [{ filters: [{ propertyName: "hs_createdate", operator: "GTE", value: String(Date.now() - LOOKBACK_DAYS * 86_400_000) }] }],
    properties: ["hs_timestamp", "hs_task_status", "hs_createdate", "hs_task_completion_date"],
    sorts: [{ propertyName: "hs_createdate", direction: "DESCENDING" }],
  }, 25);
  const links = tasks.length ? await batchAssociations("tasks", "contacts", tasks.map((t) => t.id)) : new Map<string, string[]>();
  const ids = [...new Set([...links.values()].flat())];
  const contacts = new Map((ids.length ? await batchRead("contacts", ids, ["firstname", "lastname", "phone", "mobilephone"]) : []).map((c) => [c.id, c.properties]));
  for (const t of tasks) {
    const p = t.properties, due = iso(p.hs_timestamp), created = iso(p.hs_createdate), completed = iso(p.hs_task_completion_date);
    for (const id of links.get(t.id) ?? []) {
      const c = contacts.get(id);
      if (!c) continue;
      const keys = [nameKey([c.firstname, c.lastname].filter(Boolean).join(" ")), ...[c.phone, c.mobilephone].filter(Boolean).map((x) => phoneKey(x!))];
      for (const k of new Set(keys)) {
        if (!k || (!k.startsWith("n:") && k.length < 8)) continue;
        const o = at(k);
        if (p.hs_task_status === "COMPLETED") { if (created && completed) o.done.push({ created, completed }); }
        else if (due && due.slice(0, 10) >= today && (!o.next || due < o.next)) o.next = due;
      }
    }
  }

  // 2) Última actividad de los contactos con algo pendiente
  const phones = [...new Set(pending.map((c) => phoneKey(c.phone)).filter((k) => k.length >= 8))];
  const values = [...new Set(pending.flatMap((c) => { const d = c.phone.replace(/\D/g, ""); return [d.slice(-9), d.slice(-10)]; }))];
  for (let i = 0; i < values.length; i += 100) {
    const chunk = values.slice(i, i + 100);
    const rows = await hsSearch("contacts", {
      filterGroups: ["hs_searchable_calculated_phone_number", "hs_searchable_calculated_mobile_number"].map((propertyName) => ({ filters: [{ propertyName, operator: "IN", values: chunk }] })),
      properties: ["phone", "mobilephone", "notes_last_contacted"],
    }, 5);
    for (const r of rows) for (const ph of [r.properties.phone, r.properties.mobilephone]) {
      const k = phoneKey(ph ?? ""), last = iso(r.properties.notes_last_contacted);
      if (phones.includes(k) && last) { const o = at(k); if (last > (o.last ?? "")) o.last = last; }
    }
  }
  return map;
}

async function readBooked(today: string): Promise<(c: Commitment) => boolean> {
  const { data, error } = await supabaseAdmin().from("meetings").select("contacto_nombre, fecha_agendamiento").gte("fecha_agendamiento", addDays(today, -LOOKBACK_DAYS)).limit(3000);
  if (error) throw new Error(error.message);
  const by = new Map<string, string>();
  for (const r of (data ?? []) as { contacto_nombre: string | null; fecha_agendamiento: string }[]) {
    const k = personKey(r.contacto_nombre ?? "");
    if (k.split(" ").length >= 2 && String(r.fecha_agendamiento) > (by.get(k) ?? "")) by.set(k, String(r.fecha_agendamiento).slice(0, 10));
  }
  // Mismo nombre (o contenido en el otro: «Edmundo Guzman» / «Edmundo Guzman Alarcon»)
  const names = [...by.entries()].map(([k, d]) => ({ w: k.split(" "), d }));
  return (c) => {
    const w = personKey(c.contact ?? "").split(" ").filter(Boolean);
    if (w.length < 2) return false;
    return names.some((x) => x.d >= c.callDay && x.w[0] === w[0] && (x.w.every((y) => w.includes(y)) || w.every((y) => x.w.includes(y))));
  };
}

// ---------- resultado del día ----------
export async function buildSnapshot(today = chileToday()): Promise<Snapshot> {
  const warnings: string[] = [];
  const calls = await readCalls(today); // si Allo falla no hay correo: se reintenta
  const first = pendingBySdr(calls, today);
  const all = first.flatMap((g) => [...g.today, ...g.late, ...g.undated, ...g.next]);
  const [hubspot, booked, lines] = await Promise.all([
    readHubspot(all, today).catch((e) => { warnings.push(`No se pudo revisar HubSpot: ${(e as Error).message}`); return undefined; }),
    readBooked(today).catch((e) => { warnings.push(`No se pudo revisar la planilla de reuniones: ${(e as Error).message}`); return undefined; }),
    lineClients().catch(() => ({} as Record<string, string>)),
  ]);
  const snap: Snapshot = { at: new Date().toISOString(), today, calls: calls.length, sdrs: pendingBySdr(calls, today, { hubspot, booked }), lines, warnings };
  await cacheSet(snapKey(today), snap, 2).catch((e) => console.error("Compromisos SDR:", (e as Error).message));
  return snap;
}
async function lineClients(): Promise<Record<string, string>> {
  const db = supabaseAdmin();
  const [{ data: nums }, { data: cl }] = await Promise.all([db.from("client_allo_numbers").select("allo_number, client_id"), db.from("clients").select("id, name")]);
  const name = new Map(((cl ?? []) as { id: string; name: string }[]).map((c) => [c.id, c.name]));
  return Object.fromEntries(((nums ?? []) as { allo_number: string; client_id: string }[]).map((n) => [n.allo_number, name.get(n.client_id) ?? ""]));
}
// Leer 30 días de Allo es pesado: si varias personas abren Mi día a la vez, lo
// calcula una sola (candado en allo_response_cache) y las demás esperan su resultado.
const lockKey = (day: string) => `compromisos_sdr_lock:${day}`;
export async function getSnapshot(fresh = false): Promise<Snapshot> {
  const today = chileToday(), db = supabaseAdmin(), key = lockKey(today), since = new Date().toISOString();
  const cached = fresh ? null : await cacheGet<Snapshot>(snapKey(today));
  if (cached) return cached;
  for (let i = 0; i < 48; i++) {
    await db.from("allo_response_cache").delete().eq("cache_key", key).lt("expires_at", new Date().toISOString());
    const { error } = await db.from("allo_response_cache").insert({ cache_key: key, response: {}, expires_at: new Date(Date.now() + 5 * 60_000).toISOString() });
    if (!error) {
      try { return await buildSnapshot(today); } finally { await db.from("allo_response_cache").delete().eq("cache_key", key); }
    }
    if (error.code !== "23505") throw new Error(error.message); // 23505 = ya lo está calculando otra persona
    await new Promise((r) => setTimeout(r, 5000));
    const done = await cacheGet<Snapshot>(snapKey(today));
    if (done && (!fresh || done.at > since)) return done;
  }
  throw new Error("Los compromisos aún se están calculando. Vuelve a intentarlo en unos minutos.");
}

// SDR del dashboard (clave) → sus compromisos. Allo y la Maestra pueden escribir
// distinto el nombre («David Steven» / «David Stevens»): manda el correo.
export async function pendingFor(snap: Snapshot, sdrKey: string): Promise<SdrPending | null> {
  const people = await readMasterPeople().catch(() => []);
  const me = people.find((p) => resolveSdrKey(p.name) === sdrKey);
  const g = snap.sdrs.find((x) => (me?.email && x.email === me.email) || resolveSdrKey(x.sdr) === sdrKey);
  return g ? { ...g, sdr: me?.name ?? g.sdr } : null;
}

// Reuniones de hoy por confirmar, por correo del SDR. La planilla se lee en vivo
// en cada correo (la copia en `meetings` puede tener horas) y de `meetings` solo
// para qué fecha y hora se reconfirmó en el portal (si se movió, no vale).
async function readToConfirm(today: string): Promise<Map<string, DayMeeting[]>> {
  const spreadsheetId = process.env.GOOGLE_SHEETS_MEETINGS_ID;
  if (!spreadsheetId) throw new Error("GOOGLE_SHEETS_MEETINGS_ID no configurado");
  const [rows, people] = await Promise.all([getSheetRows(spreadsheetId, "API Reuniones - IA"), readMasterPeople()]);
  const ids = meetingsToConfirm(rows.filter((r) => isPilotClient(r["Cliente"])).map((r) => ({ ...r, Reconfirmada: "" })), today).map((m) => m.key).filter(Boolean);
  const moved = new Map<string, string | null>();
  if (ids.length) {
    const { data, error } = await supabaseAdmin().from("meetings").select("sheet_row_key, reconfirmada_para").in("sheet_row_key", ids);
    if (error) console.error("Compromisos SDR: no se pudo leer reconfirmada_para:", error.message);
    for (const r of (data ?? []) as { sheet_row_key: string; reconfirmada_para: string | null }[]) moved.set(r.sheet_row_key, r.reconfirmada_para);
  }
  const out = new Map<string, DayMeeting[]>();
  const [h, min] = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Santiago", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date()).split(":").map(Number);
  for (const m of meetingsToConfirm(rows, today, moved)) {
    if (!notStarted(m, today, h * 60 + min)) continue; // ya empezó: no hay nada que confirmar
    const email = resolveSdr(people, m.sdr).person?.email;
    if (email) out.set(email, [...(out.get(email) ?? []), m]);
  }
  return out;
}

const empty = (sdr: string, email: string): SdrPending => ({ sdr, email, today: [], late: [], undated: [], next: [] });

// Lo que lleva el correo de un SDR: compromisos + reuniones por confirmar (null = nada)
export async function mailContent(snap: Snapshot, sdrKey: string): Promise<SdrPending | null> {
  const [g, people, meetings] = await Promise.all([pendingFor(snap, sdrKey), readMasterPeople(), readToConfirm(snap.today)]);
  const me = people.find((p) => resolveSdrKey(p.name) === sdrKey);
  const mine = meetings.get(me?.email ?? g?.email ?? "") ?? [];
  if (!g && !mine.length) return null;
  return { ...(g ?? empty(me?.name ?? sdrKey, me?.email ?? "")), meetings: mine };
}

const testBanner = (to: string) => `<div style="background:#FAEEDA;border:1px solid #E8C98F;padding:8px 10px;border-radius:6px;font-size:13px;margin-bottom:14px">Prueba: en el envío real este correo iría a <b>${to}</b>.</div>`;
export function renderMail(snap: Snapshot, g: SdrPending, test: boolean): { subject: string; html: string } {
  return {
    subject: `${test ? "[Prueba] " : ""}${mailSubject(g)}`,
    html: mailHtml(g, snap.today, { receipt: `${APP_URL}/sdr/dashboard?vista=dia&recibido=1`, link: `${APP_URL}/sdr/dashboard?vista=dia#compromisos`, logo: `${APP_URL}/brand/bullseye-logo-correo.png`, clientOf: (l) => snap.lines[l] || null, full: alsoSend(g.sdr), banner: test ? testBanner(g.email ?? "(SDR sin correo)") : undefined }),
  };
}
const from = () => process.env.CELULAS_ALERTS_FROM || "onboarding@resend.dev";
// Sale a nombre de Ingri y las respuestas le llegan a su correo (pedido suyo,
// 22-dic-2026). La dirección sigue siendo la verificada en Resend: su casilla
// @bullseye-abm.com no se puede usar de remitente sin verificar ese dominio.
const FROM_NAME = "Ingri Hincapié · BullsEye";
const REPLY_TO = [TEST_RECIPIENT];

export async function sendTest(sdrKey: string): Promise<{ to: string; subject: string }> {
  const snap = await getSnapshot();
  const g = await mailContent(snap, sdrKey);
  if (!g) throw new Error("Este SDR no tiene reuniones por confirmar ni compromisos pendientes hoy: no habría correo.");
  const m = renderMail(snap, g, true);
  await sendMail({ from: from(), fromName: FROM_NAME, replyTo: REPLY_TO, to: [TEST_RECIPIENT], subject: m.subject, html: m.html });
  return { to: TEST_RECIPIENT, subject: m.subject };
}

// ---------- «Recibido» ----------
// El botón del correo solo abre Mi día: se confirma ahí con un clic (los filtros de
// correo abren los enlaces solos). Vale el usuario de la sesión, no lo que diga la
// URL, y solo si hoy se le envió. Una fila por persona y día: queda la primera hora.
const receiptPrefix = (day: string) => `compromisos_sdr_recibido:${day}:`;
async function readReceipts(day: string): Promise<{ sent: string[]; got: Map<string, string> }> {
  const pre = receiptPrefix(day), db = supabaseAdmin();
  const [log, rows] = await Promise.all([
    db.from("allo_response_cache").select("response").eq("cache_key", sentKey(day)).maybeSingle(),
    db.from("allo_response_cache").select("cache_key, response").like("cache_key", `${pre}%`),
  ]);
  const error = log.error ?? rows.error;
  if (error) throw new Error(`No se pudo leer quién confirmó: ${error.message}`);
  const sent = ((log.data?.response ?? {}) as { to?: string[] }).to ?? [];
  const got = new Map<string, string>();
  for (const r of (rows.data ?? []) as { cache_key: string; response: { at?: string } }[]) {
    if (r.cache_key.startsWith(pre) && r.response.at) got.set(r.cache_key.slice(pre.length), r.response.at);
  }
  return { sent, got };
}
export type Receipts = { mine: { day: string; email: string; sent: boolean; at: string | null }; list: ReceiptRow[] | null };
export async function getReceipts(email: string): Promise<Receipts> {
  const day = chileToday(), { sent, got } = await readReceipts(day);
  const people = canManageMail(email) ? await readMasterPeople().catch(() => []) : null;
  return {
    mine: { day, email, sent: sent.includes(email), at: got.get(email) ?? null },
    list: people && receiptRows(sent, got, (e) => people.find((p) => p.email === e)?.name ?? null),
  };
}
export async function confirmReceipt(email: string): Promise<Receipts> {
  const now = await getReceipts(email);
  if (!now.mine.sent) throw new Error("Hoy no hay un correo de compromisos enviado a tu usuario.");
  if (now.mine.at) return now;
  const { error } = await supabaseAdmin().from("allo_response_cache").insert({ cache_key: receiptPrefix(now.mine.day) + email, response: { at: new Date().toISOString() }, expires_at: new Date(Date.now() + 90 * 86_400_000).toISOString() });
  if (error && error.code !== "23505") throw new Error(`No se pudo registrar: ${error.message}`); // 23505 = ya estaba
  return getReceipts(email);
}

// ---------- envío de la mañana ----------
export type PlanRow = { name: string; email: string; meetings: number; today: number; late: number; undated: number; subject: string; send: boolean; why?: string };
export type DailyResult = { skipped?: string; sent: string[]; errors: { to: string; error: string }[]; warnings: string[] };
type SentLog = { done: boolean; to: string[] };
const readLog = async (day: string) => (await cacheGet<SentLog>(sentKey(day))) ?? { done: false, to: [] };

// A quién le tocaría hoy y con qué: la misma lista para revisar y para enviar.
async function planDay(snap: Snapshot, sent: string[]): Promise<{ rows: PlanRow[]; content: Map<string, SdrPending> }> {
  const today = snap.today;
  // Sin la Maestra no se sabe quién está activo ni en qué célula: falla y no se envía
  const [people, meetings, master] = await Promise.all([readMasterPeople(), readToConfirm(today), readMaster(process.env.GOOGLE_SHEETS_MEETINGS_ID ?? "", [])]);
  // Solo SDR (y ALSO_SEND): activos, con correo y en una célula. La planilla y Allo también traen
  // reuniones y llamadas de quienes no son SDR (ventas, webinar, KAM).
  const inCell = new Set(master.cells.flatMap((c) => [c.leader, ...c.members]).map(resolveSdrKey));
  let prev = addDays(today, -1);
  while (!isBusinessDay(prev)) prev = addDays(prev, -1);
  const byMail = new Map(snap.sdrs.filter((g) => g.email).map((g) => [g.email!, g]));
  const rows: PlanRow[] = [], content = new Map<string, SdrPending>();
  for (const p of people) {
    const key = resolveSdrKey(p.name);
    const also = alsoSend(p.name), member = also || inCell.has(key);
    if (!p.active || !p.email || (isExcludedSdr(key) && !also) || content.has(p.email)) continue;
    const g: SdrPending = { ...(byMail.get(p.email) ?? empty(p.name, p.email)), sdr: p.name, meetings: meetings.get(p.email) ?? [] };
    const why = !member ? "No está en una célula" : sent.includes(p.email) ? "Ya se le envió hoy" : !worthSending(g, prev) ? "Sin nada nuevo hoy" : undefined;
    if (!member && !worthSending(g, prev)) continue; // ni SDR ni datos: no se lista
    content.set(p.email, g);
    rows.push({ name: p.name, email: p.email, meetings: g.meetings!.length, today: g.today.length, late: g.late.length, undated: g.undated.length, subject: mailSubject(g), send: !why, why });
  }
  return { rows: rows.sort((a, b) => Number(b.send) - Number(a.send) || a.name.localeCompare(b.name)), content };
}

export async function previewDay(): Promise<{ at: string; warnings: string[]; rows: PlanRow[] }> {
  const snap = await getSnapshot();
  return { at: snap.at, warnings: snap.warnings, rows: (await planDay(snap, (await readLog(snap.today)).to)).rows };
}

// manual = Ingri lo pide desde Mi día (el día de la activación, pasadas las 8:30)
export async function sendDaily(manual = false): Promise<DailyResult> {
  const today = chileToday();
  const none = (skipped: string): DailyResult => ({ skipped, sent: [], errors: [], warnings: [] });
  if (!isBusinessDay(today)) return none("No es día hábil");
  if ((await getMailMode()).mode !== "activo") {
    if (!manual) await getSnapshot(); // solo deja listo Mi día para la mañana; no envía nada
    return none("El envío está apagado");
  }
  if ((await readLog(today)).done) return none("Los correos de hoy ya se enviaron");

  // Una corrida a la vez: dos clics, o un clic y el cron, no duplican correos
  const db = supabaseAdmin(), lock = `compromisos_sdr_envio:${today}`;
  await db.from("allo_response_cache").delete().eq("cache_key", lock).lt("expires_at", new Date().toISOString());
  const { error: busy } = await db.from("allo_response_cache").insert({ cache_key: lock, response: {}, expires_at: new Date(Date.now() + 6 * 60_000).toISOString() });
  if (busy) return none(busy.code === "23505" ? "Ya hay un envío en curso" : `No se pudo iniciar: ${busy.message}`);
  try {
    const snap = await getSnapshot(!manual); // manual: los mismos datos que se revisaron
    const log = await readLog(today);
    const { rows, content } = await planDay(snap, log.to);
    const res: DailyResult = { sent: [], errors: [], warnings: snap.warnings };
    for (const r of rows.filter((x) => x.send)) {
      const m = renderMail(snap, content.get(r.email)!, false);
      try {
        await sendMail({ from: from(), fromName: FROM_NAME, replyTo: REPLY_TO, to: [r.email], subject: m.subject, html: m.html });
        log.to.push(r.email); res.sent.push(r.email);
        await cacheSet(sentKey(today), log, 14); // tras cada envío: un reintento no repite correos
      } catch (e) {
        res.errors.push({ to: r.email, error: (e as Error).message });
      }
    }
    if (!res.errors.length) await cacheSet(sentKey(today), { ...log, done: true }, 14);
    return res;
  } finally {
    await db.from("allo_response_cache").delete().eq("cache_key", lock);
  }
}
