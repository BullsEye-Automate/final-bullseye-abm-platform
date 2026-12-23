import { supabaseAdmin } from "@/lib/supabase";
import { resolveSdrKey } from "@/lib/sdrAnalytics";
import { readMaster, readAssignment, makePersonResolver } from "@/lib/celulasSdr/sheets";
import { buildClientDirectory } from "@/lib/celulasSdr/server/clientAccounts";
import { chileToday } from "@/lib/celulasSdr/calendar";
import { readMonthCache, writeMonthCache } from "@/lib/celulasSdr/cache";
import { isExcludedSdr } from "@/lib/celulasSdr/engine";
import { hubspotTokenFor, loadAllDatasets, loadClientSettings, universeMode } from "@/lib/radarAbm/server/store";
import { canEditMeetings } from "@/lib/celulasSdr/editors";
import { canMarkComisionable, loadBillingMarks } from "./billing";
import { loadStatusOverrides, overrideId, type StatusOverride } from "./statusEdit";
import { findMasterRow, readMasterClients } from "@/lib/radarAbm/server/masterClients";
import { identifySdr } from "@/lib/academiaSdr/server/progress";
import { summarize } from "./compute";
import { CT_G, PAUSA } from "@/lib/radarAbm/dictionaries";
import type { SdrCompany, SdrContact, SdrDashboardResponse, SdrIndexRow, SdrMeeting, SdrSlice } from "./types";

// Dashboard SDR: cartera de cada SDR por cliente (empresas, contactos,
// reuniones y meta del mes). Lee los informes ya sincronizados de Pulso ABM
// de cada cliente activo en la Maestra (misma fuente que Devoluciones; no
// consulta HubSpot en vivo):
//  - empresa del SDR = "SDR - <cliente>" de la empresa,
//  - contacto del SDR = "SDR Asignado - <cliente>" del contacto o, si está
//    vacío, el SDR de su empresa,
//  - reunión del SDR = "Responsable de la reunión" de la planilla,
//  - meta = pestaña "Asignación" (SDR × cliente × mes).
// Por ahora no suma actividades (decisión de BullsEye, nov-2026); solo se usa
// si una empresa o contacto tuvo algún llamado (devoluciones "sin intentos").
// El nombre de HubSpot ("Nico", "Vanesa"…) se resuelve contra la Maestra.
// Se calcula una vez para todos los SDR y se guarda por SDR en
// allo_response_cache (3 h): cada SDR descarga solo lo suyo; el índice lleva
// el resumen de cada SDR para la vista de la líder.

const VERSION = "v17";
const TTL_MS = 3 * 3600_000;
const MEETING_DAYS = 150; // reuniones con fecha o agendamiento desde hace ~5 meses
export const NO_SDR_KEY = "sin-sdr";

type IndexCache = Omit<SdrDashboardResponse, "me" | "sdr">;
// Mes en curso: claves de siempre; mes anterior: con el mes en la clave
const mk = (day: string, month: string) => (month === day.slice(0, 7) ? day : `${day}:${month}`);
const keyIndex = (day: string, month = day.slice(0, 7)) => `dashboard_sdr:${VERSION}:${mk(day, month)}:index`;
const keySdr = (day: string, sdr: string, month = day.slice(0, 7)) => `dashboard_sdr:${VERSION}:${mk(day, month)}:sdr:${sdr}`;

// Varias pestañas abiertas a la vez comparten el mismo cálculo (uno por mes)
const running = new Map<string, Promise<{ idx: IndexCache; slices: Map<string, SdrSlice> }>>();
function build(today: string, month: string) {
  let p = running.get(month);
  if (!p) { p = buildAll(today, month).finally(() => running.delete(month)); running.set(month, p); }
  return p;
}
// Meses que se pueden elegir: el actual y los 5 anteriores
export const PAST_MONTHS = 5;
export function validMonth(today: string, m?: string | null): string {
  const cur = today.slice(0, 7);
  if (!m || !/^\d{4}-\d{2}$/.test(m) || m > cur) return cur;
  const [y, mo] = cur.split("-").map(Number);
  const d = new Date(Date.UTC(y, mo - 1 - PAST_MONTHS, 1)).toISOString().slice(0, 7);
  return m < d ? d : m;
}

function daysBefore(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

// Cuenta de HubSpot de BullsEye (links a app.hubspot.com/contacts/<cuenta>/record/…)
const BULLSEYE_PORTAL = Number(process.env.HUBSPOT_PORTAL_ID) || 25153925;
// Cuenta del HubSpot propio de un cliente (con su token; sin dato, sin link)
async function clientPortalId(clientId: string): Promise<number | null> {
  try {
    const token = await hubspotTokenFor(clientId, "client");
    if (!token) return null;
    const r = await fetch("https://api.hubapi.com/account-info/v3/details", { headers: { Authorization: `Bearer ${token}` } });
    if (!r.ok) return null;
    const id = Number((await r.json())?.portalId);
    return Number.isFinite(id) && id > 0 ? id : null;
  } catch { return null; }
}

// month: mes de las metas, las reuniones y las llamadas (por defecto el de hoy).
// Mes anterior (dic-2026, pedido de BullsEye: ver cómo cerraron el mes): SDR y
// clientes = los con meta ese mes; sin los SDR / clientes del mes siguiente.
// Empresas, contactos y «Por corregir» siguen siendo el estado actual.
export async function buildAll(today: string, monthArg?: string) {
  const spreadsheetId = process.env.GOOGLE_SHEETS_MEETINGS_ID;
  if (!spreadsheetId) throw new Error("GOOGLE_SHEETS_MEETINGS_ID no configurado");
  const master = await readMaster(spreadsheetId, []);
  const resolvePerson = makePersonResolver(master.people);
  const db = supabaseAdmin();
  const { data: clientRows } = await db.from("clients").select("id, name, slug");
  const clients = (clientRows ?? []) as { id: string; name: string; slug: string | null }[];
  const masterRows = await readMasterClients();
  const active = clients.filter((c) => findMasterRow(masterRows, c)?.active).sort((a, b) => a.name.localeCompare(b.name));
  const { data: snaps } = await db.from("radar_abm_snapshots").select("client_id");
  const withSnap = new Set((snaps ?? []).map((x: { client_id: string }) => x.client_id));
  // Con informe de Pulso pero no activos en la Maestra (no entran al dashboard)
  const notActive = clients.filter((c) => withSnap.has(c.id) && !findMasterRow(masterRows, c)?.active).map((c) => c.name).sort();

  // Metas del mes: SDR × cuenta (las cuentas que comparten ID Cliente van por separado)
  const month = monthArg ?? today.slice(0, 7);
  const past = month < today.slice(0, 7);
  const rawGoals = await readAssignment(spreadsheetId, resolvePerson, [], Number(month.slice(0, 4))).catch(() => []);
  const dir = buildClientDirectory(clients, rawGoals);
  const goalBy = new Map<string, number>(); // "<sdr>|<cuenta>" → meta
  const goalPeople = new Map<string, { name: string; accounts: Map<string, string> }>(); // SDR → cuenta → nombre en Asignación
  for (const g of rawGoals) {
    if (g.month !== month || !(g.goal > 0)) continue;
    const key = resolveSdrKey(g.person);
    if (isExcludedSdr(key)) continue;
    const acc = dir.goalClientId(g.client);
    const k = `${key}|${acc}`;
    goalBy.set(k, (goalBy.get(k) ?? 0) + g.goal);
    const gp = goalPeople.get(key) ?? { name: g.person, accounts: new Map<string, string>() };
    if (!gp.accounts.has(acc)) gp.accounts.set(acc, dir.clients.get(acc)?.name ?? g.client.trim());
    goalPeople.set(key, gp);
  }
  // SDR que entran el mes siguiente (meta ya cargada para ese mes y ninguna este mes, ej. un
  // SDR nuevo): también aparecen, para que vean su cartera antes de partir (pedido de BullsEye
  // 27-nov-2026, David Stevens). Su cartera se filtra por los clientes de esa meta.
  const nextMonth = (() => { const [y, m] = month.split("-").map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`; })();
  const rawNext = past ? [] : nextMonth.slice(0, 4) === month.slice(0, 4) ? rawGoals
    : await readAssignment(spreadsheetId, resolvePerson, [], Number(nextMonth.slice(0, 4))).catch(() => []);
  const upcoming = new Map<string, { name: string; accounts: Map<string, string> }>();
  // Clientes con meta el mes siguiente de los SDR que ya tienen meta este mes (30-nov-2026,
  // Ignacio: sus empresas de Noventiq ya estaban asignadas en HubSpot y su meta parte en
  // diciembre): también entran en su cartera, con su tarjeta sin meta del mes.
  const nextExtra = new Map<string, Map<string, string>>();
  for (const g of rawNext) {
    if (g.month !== nextMonth || !(g.goal > 0)) continue;
    const key = resolveSdrKey(g.person);
    if (isExcludedSdr(key)) continue;
    const acc = dir.goalClientId(g.client);
    if (goalPeople.has(key)) {
      if (!goalPeople.get(key)!.accounts.has(acc)) {
        const m = nextExtra.get(key) ?? new Map<string, string>();
        if (!m.has(acc)) m.set(acc, dir.clients.get(acc)?.name ?? g.client.trim());
        nextExtra.set(key, m);
      }
      continue;
    }
    const up = upcoming.get(key) ?? { name: g.person, accounts: new Map<string, string>() };
    if (!up.accounts.has(acc)) up.accounts.set(acc, dir.clients.get(acc)?.name ?? g.client.trim());
    upcoming.set(key, up);
  }

  // Célula de cada persona (líder incluida)
  const cellOf = new Map<string, string>();
  for (const c of master.cells) for (const n of [c.leader, ...c.members]) cellOf.set(resolveSdrKey(n), c.leader);
  // SDR que se muestran (pedido de BullsEye): los que tienen meta este mes en
  // la pestaña "Asignación" (manda la planilla de metas). Si el mes aún no
  // tiene metas cargadas, los activos en la Maestra ("Status Responsable" =
  // Activo; sin status, solo si está en una célula). Los demás y "Sin SDR
  // asignado" no aparecen en el selector, la vista de la célula ni el correo.
  const activeKeys = new Set<string>([...goalPeople.keys(), ...upcoming.keys()]);
  if (!activeKeys.size) {
    for (const p of master.people) {
      const k = resolveSdrKey(p.name);
      if (p.active === true || (p.active === null && cellOf.has(k))) activeKeys.add(k);
    }
    for (const p of master.people) if (p.active === false) activeKeys.delete(resolveSdrKey(p.name));
  }

  const slices = new Map<string, SdrSlice>();
  const clientsOf = new Map<string, Set<string>>();
  const sources: IndexCache["sources"] = [];
  const missing: string[] = [];
  // Diagnóstico: valores de SDR de HubSpot que no quedan en una SDR activa
  const unmatched = new Map<string, { client: string; raw: string; name: string; why: string; companies: number; contacts: number }>();
  let curClient = "";
  const note = (raw: string, name: string, why: string, kind: "companies" | "contacts") => {
    const k = `${curClient}|${raw}`;
    const u = unmatched.get(k) ?? { client: curClient, raw, name, why, companies: 0, contacts: 0 };
    u[kind]++;
    unmatched.set(k, u);
  };
  const sdrOf = (raw: string | null | undefined): { key: string; name: string } | null => {
    const v = (raw ?? "").trim();
    if (!v || v === "Sin SDR") return { key: NO_SDR_KEY, name: "Sin SDR asignado" };
    const name = resolvePerson(v).name;
    const key = resolveSdrKey(name);
    if (isExcludedSdr(key)) return null;
    return { key, name };
  };
  const slice = (s: { key: string; name: string }, client: string): SdrSlice => {
    let x = slices.get(s.key);
    if (!x) { x = { key: s.key, name: s.name, companies: [], contacts: [], meetings: [], goals: {}, ctData: {}, accts: {} }; slices.set(s.key, x); }
    const cs = clientsOf.get(s.key) ?? new Set<string>();
    cs.add(client);
    clientsOf.set(s.key, cs);
    return x;
  };
  const meetingSince = [daysBefore(today, MEETING_DAYS), `${month}-01`].sort()[0];
  const seenMeetings = new Set<string>(); // ids de reuniones ya tomadas de los informes de Pulso
  // (activeKeys se arma arriba con la Maestra)
  const trackRaw = (raw: string | null | undefined, s: { key: string; name: string }, kind: "companies" | "contacts") => {
    const v = (raw ?? "").trim();
    if (s.key === NO_SDR_KEY) { note(v || "(vacío)", "Sin SDR asignado", "La empresa no tiene SDR en HubSpot", kind); return; }
    if (activeKeys.has(s.key)) return;
    const known = resolvePerson(v).known;
    const p = master.people.find((x) => resolveSdrKey(x.name) === s.key);
    note(v, s.name, !known ? "No calza con nadie de la Maestra" : p?.active === false ? "Inactiva en la Maestra" : "Sin status Activo en la Maestra", kind);
  };
  const accountOf = new Map<string, string>(); // nombre de la cuenta → id en Asignación
  // Cuenta de Asignación de un informe de Pulso. Un cliente dentro de un
  // HubSpot compartido puede ser además un cliente aparte de la app (KI
  // Technologies vive en el HubSpot de Nisum pero tiene su propio ID Cliente
  // y su meta en Asignación va a ese cliente): entonces manda ese cliente.
  // Antes caía en la cuenta principal de Nisum y el filtro «solo clientes con
  // meta» le borraba las reuniones y empresas al SDR (dic-2026, David Stevens).
  const accountOfSource = (clientId: string, sub: string | null): string => {
    if (sub) {
      const own = dir.goalClientId(sub);
      if (!own.startsWith("name:") && own.split("~")[0] !== clientId) return own;
    }
    return dir.toAccount(clientId, sub, null) ?? clientId;
  };

  const overrides = await loadStatusOverrides();
  const accts: SdrSlice["accts"] = {};
  let acct = 0;
  // De a uno: los informes grandes (Crossnet) pesan decenas de MB
  for (const cl of active) {
    if (!withSnap.has(cl.id)) { missing.push(cl.name); continue; }
    let sets: Awaited<ReturnType<typeof loadAllDatasets>>;
    try { sets = await loadAllDatasets(cl.id); } catch { missing.push(cl.name); continue; }
    const settings = await loadClientSettings(cl.id).catch(() => null);
    const editable = !!settings && settings.hubspot_source !== "client" && universeMode(settings, cl.name) !== "client";
    // Cuenta de HubSpot para los links a cada registro: la de BullsEye o la propia del cliente
    const portal = settings?.hubspot_source === "client" ? await clientPortalId(cl.id) : BULLSEYE_PORTAL;
    for (const { sub, dataset, syncedAt } of sets) {
      const client = sub || cl.name;
      curClient = client;
      accountOf.set(client, accountOfSource(cl.id, sub ?? null));
      const pre = `a${acct++}`;
      sources.push({ client, syncedAt });
      const d = dataset.client;
      accts[client] = { id: cl.id, sub: sub ?? null, edit: editable, ...(portal ? { portal } : {}) };
      // Cambios de status hechos desde el dashboard después de la última sincronización
      const ov = (type: "company" | "contact", hsId: string | number, st: string) => {
        const o = overrides.get(overrideId(cl.id, sub ?? null, type, String(hsId)));
        return o && (!syncedAt || o.at > syncedAt) ? o.st : st;
      };
      const gid = (id: string | number) => `${pre}:${id}`;
      const ctData = !!d.ctData;

      // Empresas y contactos con algún llamado
      const triedCo = new Set<string>();
      const triedCt = new Set<string>();
      for (const a of d.activities ?? []) {
        if (a.k !== "call") continue;
        triedCo.add(String(a.co));
        if (a.ct != null) triedCt.add(String(a.ct));
      }
      for (const k of d.contacts) if ((k.att ?? k.calls ?? 0) > 0) { triedCt.add(String(k.id)); triedCo.add(String(k.co)); }

      // Contactos disponibles para esta cuenta: en el HubSpot de BullsEye una
      // empresa puede tener cientos de contactos de otros clientes; solo
      // cuentan los con "Cliente BullsEye" = este cliente (pedido de BullsEye).
      // Requiere un informe de Pulso sincronizado con la marca own.
      const contacts = d.ownData ? d.contacts.filter((k) => k.own) : d.contacts;
      const ctByCo = new Map<string, typeof contacts>();
      for (const k of contacts) ctByCo.set(String(k.co), [...(ctByCo.get(String(k.co)) ?? []), k]);
      const pendSt = (st: string) => CT_G[st] === "pend" || st === PAUSA;

      // Empresas por su SDR
      const coName = new Map<string, string>();
      const coSdr = new Map<string, { key: string; name: string } | null>();
      const coSdrRaw = new Map<string, string>();
      for (const co of d.companies) {
        const id = String(co.id);
        coName.set(id, co.n);
        coSdrRaw.set(id, co.sdr ?? "");
        const s = sdrOf(co.sdr);
        coSdr.set(id, s);
        if (!s) continue;
        const row: SdrCompany = {
          id: gid(id), hs: id, c: client, n: co.n || "(sin nombre)", st: ov("company", id, co.st || "Sin status"), pais: co.pais || "", ind: co.ind ?? null,
          nct: d.ownData ? (ctByCo.get(id)?.length ?? 0) : co.nct ?? 0,
          nmg: d.ownData ? (ctByCo.get(id) ?? []).filter((k) => !pendSt(k.st)).length : co.nmg ?? 0,
          msch: co.msch ?? 0, mheld: co.mheld ?? 0, asg: co.asg || "",
          ...(co.next ? { next: co.next } : {}), ...(triedCo.has(id) ? { tr: 1 as const } : {}),
        };
        const x = slice(s, client);
        x.companies.push(row);
        trackRaw(co.sdr, s, "companies");
        x.ctData[client] = ctData;
      }

      // Contactos por su SDR (si no tiene, el de su empresa)
      const ctById = new Map(d.contacts.map((k) => [String(k.id), k]));
      const ctKey = new Map<string, string>(); // contacto → SDR (solo los disponibles para la cuenta)
      for (const ct of contacts) {
        const co = String(ct.co);
        const s = ct.sdr?.trim() && ct.sdr !== "Sin SDR" ? sdrOf(ct.sdr) : coSdr.get(co) ?? sdrOf("");
        if (!s) continue;
        const row: SdrContact = {
          id: gid(ct.id), hs: String(ct.id), co: gid(co), con: coName.get(co) ?? "", c: client, n: ct.n || "(sin nombre)", cargo: ct.cargo ?? "", st: ov("contact", ct.id, ct.st || "Sin status"),
          ...(ct.sen ? { sen: ct.sen } : {}), ...(ct.area ? { area: ct.area } : {}), ...(ct.next ? { next: ct.next } : {}),
          ...(triedCt.has(String(ct.id)) ? { tr: 1 as const } : {}),
          ...(ctData ? { ph: ct.ph ? 1 as const : 0 as const, ml: ct.ml ? 1 as const : 0 as const, lk: ct.lk ? 1 as const : 0 as const } : {}),
        };
        const x = slice(s, client);
        x.contacts.push(row);
        ctKey.set(String(ct.id), s.key);
        trackRaw(ct.sdr?.trim() && ct.sdr !== "Sin SDR" ? ct.sdr : coSdrRaw.get(co) ?? "", s, "contacts");
        x.ctData[client] = ctData;
      }

      // Llamadas del mes en la cartera del SDR (pedido de BullsEye, 23-nov-2026:
      // tasas de conversión por cuenta). Pulso no guarda quién llamó: cada
      // llamada va al SDR del contacto llamado o, sin contacto, al de la
      // empresa. Con la marca own, las llamadas a contactos de otro cliente no
      // cuentan. Conectada = "Resultado de la llamada" Conectad… (Pulso).
      const callAgg = new Map<string, { calls: number; conn: number; cts: Set<string> }>();
      for (const a of d.activities ?? []) {
        if (a.k !== "call" || !a.d || !a.d.startsWith(month)) continue;
        const ct = a.ct != null ? String(a.ct) : "";
        if (ct && d.ownData && !ctKey.has(ct)) continue;
        const key = (ct && ctKey.get(ct)) || coSdr.get(String(a.co))?.key;
        if (!key || key === NO_SDR_KEY) continue;
        const v = callAgg.get(key) ?? { calls: 0, conn: 0, cts: new Set<string>() };
        v.calls++;
        if (a.conn) v.conn++;
        if (ct) v.cts.add(ct);
        callAgg.set(key, v);
      }
      for (const [key, v] of callAgg) {
        const sl = slices.get(key);
        if (!sl) continue;
        const prev = sl.calls?.[client] ?? { calls: 0, conn: 0, cts: 0 };
        sl.calls = { ...(sl.calls ?? {}), [client]: { calls: prev.calls + v.calls, conn: prev.conn + v.conn, cts: prev.cts + v.cts.size } };
      }

      // Reuniones de la planilla por su responsable
      for (const m of d.meetings ?? []) {
        if ((m.fecha || "") < meetingSince && (m.agendada || "") < meetingSince) continue;
        const s = sdrOf(m.sdr);
        if (!s || s.key === NO_SDR_KEY) continue;
        const coId = String(m.co ?? "");
        const matched = !!coId && !coId.startsWith("nc:") && coName.has(coId);
        const k = m.ct != null ? ctById.get(String(m.ct)) : undefined;
        const row: SdrMeeting = {
          c: client, co: matched ? gid(coId) : "", con: (matched ? coName.get(coId) : m.emp) || m.emp || "",
          ctn: k?.n || m.ctn || "", ...(k?.sen ? { sen: k.sen } : {}), ...(k?.area ? { area: k.area } : {}),
          ag: m.agendada || "", f: m.fecha || "", st: m.st || "",
          id: String(m.id), ...(m.hora ? { hora: m.hora } : {}), ...(m.cargo ? { cargo: m.cargo } : {}),
          ...(m.org ? { org: m.org } : {}), ...(m.oppv ? { opp: m.oppv } : {}),
        };
        slice(s, client).meetings.push(row);
        seenMeetings.add(String(m.id));
      }
    }
  }

  // Reuniones de la planilla que no están en ningún informe de Pulso (dic-2026:
  // a David Stevens e Ignacio Cabrera no les aparecían las agendadas de KI,
  // Noventiq y Simplex). El informe de Pulso puede estar atrasado (se sincroniza
  // una vez al día) o haber dejado la reunión en otra cuenta de un HubSpot
  // compartido. Se leen de la tabla meetings (sync de la planilla cada hora) y
  // van a la cuenta de su cliente, sin empresa asociada.
  try {
    const activeIds = new Set(active.map((c) => c.id));
    const nameOfAcc = new Map<string, string>();
    for (const [client, acc] of accountOf) if (!nameOfAcc.has(acc)) nameOfAcc.set(acc, client);
    const COLS = "id, client_id, empresa, contacto_nombre, contacto_cargo, fecha_agendamiento, fecha_reunion, realizado, propuesta_oportunidad, responsable, origen, hora, pais";
    let cliCol = ", cliente_nombre";
    for (let offset = 0; offset < 50000; offset += 1000) {
      const q = (cols: string) => db.from("meetings").select(cols)
        .or(`fecha_reunion.gte.${meetingSince},fecha_agendamiento.gte.${meetingSince}`)
        .order("id", { ascending: true }).range(offset, offset + 999);
      let { data, error } = await q(COLS + cliCol);
      if (error && cliCol && /cliente_nombre/.test(error.message)) { cliCol = ""; ({ data, error } = await q(COLS)); }
      if (error) throw error;
      const page = (data ?? []) as any[];
      for (const r of page) {
        const id = String(r.id);
        if (seenMeetings.has(id) || !r.client_id || !activeIds.has(r.client_id)) continue;
        const f = r.fecha_reunion ?? "", ag = r.fecha_agendamiento ?? r.fecha_reunion ?? "";
        if (!f || !ag) continue;
        const s = sdrOf(r.responsable);
        if (!s || s.key === NO_SDR_KEY) continue;
        const acc = dir.toAccount(r.client_id, r.cliente_nombre ?? null, r.pais ?? null) ?? r.client_id;
        let client = nameOfAcc.get(acc);
        if (!client) {
          client = dir.clients.get(acc)?.name ?? clients.find((c) => c.id === r.client_id)?.name ?? "";
          if (!client) continue;
          nameOfAcc.set(acc, client);
          if (!accountOf.has(client)) accountOf.set(client, acc);
        }
        const v = String(r.realizado ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
        const st = v === "si" ? "Realizada" : v === "no" ? "No-show" : v === "reagendar" ? "Reprogramada" : "Pendiente";
        const row: SdrMeeting = {
          c: client, co: "", con: String(r.empresa ?? "").trim(), ctn: String(r.contacto_nombre ?? "").trim(),
          ag, f, st, id,
          ...(r.hora ? { hora: String(r.hora).slice(0, 5) } : {}),
          ...(r.contacto_cargo ? { cargo: String(r.contacto_cargo).trim() } : {}),
          ...(r.origen ? { org: String(r.origen).trim() } : {}),
          ...(r.propuesta_oportunidad ? { opp: String(r.propuesta_oportunidad).trim() } : {}),
        };
        slice(s, client).meetings.push(row);
        seenMeetings.add(id);
      }
      if (page.length < 1000) break;
    }
  } catch (e) {
    console.error("dashboard SDR: no se pudieron completar las reuniones desde la planilla", e);
  }

  // Solo los clientes que el SDR trabaja = los con meta este mes en
  // Asignación (pedido de BullsEye: si HubSpot lo tiene como SDR en un cliente
  // sin meta, ese cliente no aparece en su dashboard). Sin metas en el mes no
  // se filtra. Se compara por cuenta (accountOf), no por nombre.
  for (const [key, gp] of [...goalPeople, ...upcoming]) {
    const sl = slices.get(key);
    if (!sl) continue;
    const ok = (c: string) => { const a = accountOf.get(c) ?? ""; return gp.accounts.has(a) || !!nextExtra.get(key)?.has(a); };
    sl.companies = sl.companies.filter((x) => ok(x.c));
    sl.contacts = sl.contacts.filter((x) => ok(x.c));
    sl.meetings = sl.meetings.filter((x) => ok(x.c));
    if (sl.calls) for (const c of Object.keys(sl.calls)) if (!ok(c)) delete sl.calls[c];
    const cs = clientsOf.get(key);
    if (cs) for (const c of [...cs]) if (!ok(c)) cs.delete(c);
  }

  // Registro y cuenta de cada cliente de la cartera (para cambiar el status)
  for (const sl of slices.values()) for (const c of clientsOf.get(sl.key) ?? []) if (accts[c]) sl.accts[c] = accts[c];

  // Metas del mes: cada cliente con meta del SDR tiene su tarjeta, aunque en
  // Pulso no le calce ninguna empresa (nombre del cliente = el de su informe
  // de Pulso; si no tiene informe, el de la app / Asignación)
  const nameOfAccount = new Map<string, string>();
  for (const [client, acc] of accountOf) if (!nameOfAccount.has(acc)) nameOfAccount.set(acc, client);
  for (const [key, gp] of goalPeople) {
    const existing = slices.get(key);
    for (const [acc, accName] of gp.accounts) {
      const client = nameOfAccount.get(acc) ?? accName;
      const x = slice(existing ? { key, name: existing.name } : { key, name: gp.name }, client);
      x.goals[client] = goalBy.get(`${key}|${acc}`) ?? 0;
      // Registro del cliente también sin empresas en Pulso (Mis listas lo lee en vivo de HubSpot)
      if (!x.accts[client]) x.accts[client] = accts[client] ?? { id: acc.split("~")[0], sub: null, edit: false, portal: BULLSEYE_PORTAL };
    }
  }

  // SDR del mes siguiente: una tarjeta por cliente de esa meta (sin meta este mes);
  // también los clientes nuevos del mes siguiente de quienes ya tienen meta este mes
  for (const [key, up] of [...upcoming, ...[...nextExtra].map(([k, accounts]) => [k, { name: goalPeople.get(k)!.name, accounts }] as const)]) {
    const existing = slices.get(key);
    for (const [acc, accName] of up.accounts) {
      const client = nameOfAccount.get(acc) ?? accName;
      const x = slice(existing ? { key, name: existing.name } : { key, name: up.name }, client);
      if (!x.accts[client]) x.accts[client] = accts[client] ?? { id: acc.split("~")[0], sub: null, edit: false, portal: BULLSEYE_PORTAL };
    }
  }

  const index: SdrIndexRow[] = [...slices.values()]
    .filter((s) => activeKeys.has(s.key))
    .map((s) => ({
      key: s.key, name: s.name, companies: s.companies.length, contacts: s.contacts.length,
      clients: [...(clientsOf.get(s.key) ?? [])].sort(), cell: cellOf.get(s.key) ?? null, summary: summarize(s, today, month),
    }))
    .sort((a, b) => (a.key === NO_SDR_KEY ? 1 : b.key === NO_SDR_KEY ? -1 : a.name.localeCompare(b.name)));
  const cells = [...new Set(master.cells.map((c) => c.leader))].sort();
  const unmatchedList = [...unmatched.values()].sort((a, b) => a.client.localeCompare(b.client) || b.companies - a.companies);
  const idx: IndexCache = { generated: new Date().toISOString(), today, month, index, cells, sources, missing, notActive, unmatched: unmatchedList };

  await Promise.all([
    writeMonthCache(keyIndex(today, month), idx, TTL_MS),
    ...[...slices.values()].map((s) => writeMonthCache(keySdr(today, s.key, month), s, TTL_MS)),
  ]);
  return { idx, slices };
}

export async function loadSdrDashboard(opts: { sdr?: string | null; email?: string | null; fresh?: boolean; month?: string | null }): Promise<SdrDashboardResponse> {
  const today = chileToday();
  const month = validMonth(today, opts.month);
  let idx = opts.fresh ? undefined : await readMonthCache<IndexCache>(keyIndex(today, month));
  let built: Map<string, SdrSlice> | null = null;
  if (!idx) {
    const r = await build(today, month);
    idx = r.idx;
    built = r.slices;
  }

  const me = opts.email ? await identifySdr(opts.email).catch(() => ({ sdrName: null, leaderName: null })) : { sdrName: null };
  const meKey = me.sdrName ? resolveSdrKey(me.sdrName) : null;
  const wanted = opts.sdr || (meKey && idx.index.some((r) => r.key === meKey) ? meKey : null);
  let sdr: SdrSlice | null = null;
  if (wanted) {
    sdr = built?.get(wanted) ?? (await readMonthCache<SdrSlice>(keySdr(today, wanted, month))) ?? null;
    if (!sdr && idx.index.some((r) => r.key === wanted)) {
      // El índice sigue vigente pero falta el detalle: se recalcula
      const r = await build(today, month);
      idx = r.idx;
      sdr = r.slices.get(wanted) ?? null;
    }
  }
  // Cambios de status hechos desde el dashboard después de armar la caché
  if (sdr) sdr = applyOverrides(sdr, await loadStatusOverrides(), idx.sources);
  let fcReady = false;
  const canBill = await canMarkComisionable(opts.email);
  if (sdr) ({ slice: sdr, fcReady } = await withMeetingNotes(sdr, canBill));
  return { ...idx, month, me: { key: meKey, name: me.sdrName ?? null, canEditAll: canEditMeetings(opts.email), canBill }, sdr, fcReady };
}

// Comentario de cada reunión (columna "notas" de la planilla, tabla meetings)
// y la marca «Reunión comisionable» (allo_response_cache, lib/dashboardSdr/billing.ts),
// leídos en vivo. La marca solo se carga para quien puede verla.
async function withMeetingNotes(s: SdrSlice, withBilling: boolean): Promise<{ slice: SdrSlice; fcReady: boolean }> {
  const ids = [...new Set(s.meetings.map((m) => m.id).filter(Boolean) as string[])];
  const notes = new Map<string, string>();
  let marks = new Map<string, { value: boolean }>();
  try {
    const db = supabaseAdmin();
    for (let i = 0; i < ids.length; i += 200) {
      const { data } = await db.from("meetings").select("id, notas").in("id", ids.slice(i, i + 200));
      for (const r of (data ?? []) as { id: string; notas: string | null }[]) if (r.notas?.trim()) notes.set(String(r.id), r.notas.trim().slice(0, 800));
    }
    if (withBilling) marks = await loadBillingMarks();
  } catch (e) {
    console.error("Dashboard SDR: no se pudieron leer los comentarios / marcas de las reuniones:", e);
  }
  const meetings = s.meetings.map((m) => {
    if (!m.id) return m;
    const { fc: _old, ...rest } = m;
    return { ...rest, ...(notes.has(m.id) ? { nt: notes.get(m.id) } : {}), ...(marks.get(m.id)?.value ? { fc: 1 as const } : {}) };
  });
  return { slice: { ...s, meetings }, fcReady: true };
}

function applyOverrides(s: SdrSlice, overrides: Map<string, StatusOverride>, sources: IndexCache["sources"]): SdrSlice {
  if (!overrides.size) return s;
  const synced = new Map(sources.map((x) => [x.client, x.syncedAt]));
  const pick = (c: string, type: "company" | "contact", hs: string, st: string) => {
    const a = s.accts?.[c];
    if (!a || !hs) return st;
    const o = overrides.get(overrideId(a.id, a.sub, type, hs));
    const at = synced.get(c);
    return o && (!at || o.at > at) ? o.st : st;
  };
  return {
    ...s,
    companies: s.companies.map((c) => ({ ...c, st: pick(c.c, "company", c.hs, c.st) })),
    contacts: s.contacts.map((k) => ({ ...k, st: pick(k.c, "contact", k.hs, k.st) })),
  };
}
