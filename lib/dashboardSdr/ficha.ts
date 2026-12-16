import { hsFetchWithRetry, hsHeaders, fetchHSOwners } from "@/lib/hubspot";
import { CONTACT_EMAIL_FIELDS, CONTACT_LINKEDIN_FIELDS, CONTACT_PHONE_FIELDS } from "@/lib/hubspotContactFields";
import { CO_ORDER, CT_ORDER } from "@/lib/radarAbm/dictionaries";
import { batchAssociations, batchRead, detectProperties, loadPropertyCatalog, normLabel, type DetectedProperty } from "@/lib/radarAbm/server/hubspot";
import { effectiveProperties, hubspotTokenFor, loadClientSettings, loadRadarConfig, subMapping, universeMode } from "@/lib/radarAbm/server/store";
import { supabaseAdmin } from "@/lib/supabase";
import { sendMail } from "@/lib/mailer";
import { readMasterPeople, resolveSdr } from "@/lib/respuestasLemlist/directory";
import { readMonthCache } from "@/lib/celulasSdr/cache";
import { ensureHsValidationProps, HS_VALIDATION_PROPS, readAutoQuality, readValidations, saveValidation, type AutoQuality, type PhoneStatus, type PhoneValidation } from "./phoneValidation";
import { alloFetchRaw } from "@/lib/allo";
import { classifyPhone, countryFromText } from "@/lib/baseContactos/phones";
import { normTitle, scoreTitlesForClient } from "@/lib/wishlistContacts";
import type { CargaReport } from "@/lib/calidadCarga/report";

// Dashboard SDR → ficha de empresa (26-nov-2026, etapa 1 de «trabajar desde la
// app»): historial de actividades de la empresa y sus contactos leído en vivo
// de HubSpot, y registro de notas, actividades (WhatsApp / LinkedIn / correo)
// y seguimientos (tareas) que se escriben en HubSpot a nombre del SDR
// (propietario = su usuario de HubSpot, por correo). HubSpot sigue siendo la
// base: Pulso ABM, workflows e informes leen de ahí.
// No se muestran teléfonos ni correos de los contactos (solo si tienen); el
// cuerpo de los correos tampoco (solo el asunto).

const HS = "https://api.hubapi.com";
const MAX_CONTACTS = 60;
const MAX_ITEMS = 120;
const BODY_MAX = 1200;

export type FichaKind = "note" | "call" | "email" | "whatsapp" | "linkedin" | "comm" | "task" | "meeting";
export type FichaItem = {
  id: string; kind: FichaKind; at: string | null; owner: string | null; contacts: string[]; ctIds: string[];
  title: string; body: string; done?: boolean; due?: string | null; dir?: string | null; outcome?: string | null;
};
// Reunión previa del contacto en la planilla de reuniones (cualquier cliente)
export type PrevMeeting = { client: string; same: boolean; emp: string; d: string | null; st: string; opp: boolean };
export type CompanyMeeting = PrevMeeting & { ct: string; sdr: string; byContact: boolean };
export type FichaContact = {
  hs: string; n: string; cargo: string; st: string | null; ph: boolean; ml: boolean; lk: boolean;
  fit?: number | null; fitWhy?: string | null;   // calce del cargo con el ICP del cliente (0–100)
  prob?: number | null;                          // probabilidad de agendar (historia de Calidad de carga)
  prev?: PrevMeeting[];                          // reuniones que ya tuvo (aquí o con otra cuenta)
};
export type FichaInfo = { label: string; value: string; href?: string };
export type Ficha = {
  company: { hs: string; n: string; st: string | null; dom: string | null; info: FichaInfo[] };
  icp: { has: boolean; probBase: string | null };
  contacts: FichaContact[];
  // Reuniones de la planilla con esta empresa (cualquier cliente) o con sus contactos
  meetings?: CompanyMeeting[];
  items: FichaItem[];
  tasks: FichaItem[];           // seguimientos pendientes (tareas sin completar)
  writable: boolean; reason: string | null;
  at: string;
};

const canon = (s: string) => normLabel(s.replace(/\p{Extended_Pictographic}/gu, ""));
const compact = (x: string) => normLabel(x).replace(/ /g, "");
const labeler = (p: DetectedProperty | undefined) => {
  const m = new Map((p?.options ?? []).map((o) => [o.value, o.label]));
  return (v: string | null | undefined) => (v ? v.split(";").map((x) => m.get(x) ?? x).join("; ") : null);
};
const strip = (html: string | null | undefined) =>
  (html ?? "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li)>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\n{3,}/g, "\n\n").trim();
const cut = (s: string) => (s.length > BODY_MAX ? `${s.slice(0, BODY_MAX)}…` : s);

type Ctx = {
  clientId: string; clientName: string;
  token: string | undefined; writable: boolean; reason: string | null; own: boolean;
  P: Record<string, DetectedProperty>; ctClientProp: string | null; ctClientOpt: string | null;
  coAliases: Record<string, string>; ctAliases: Record<string, string>;
};

async function context(clientId: string, sub: string | null): Promise<Ctx> {
  const { data: client } = await supabaseAdmin().from("clients").select("id, name").eq("id", clientId).maybeSingle();
  if (!client) throw new Error("Cliente no encontrado");
  const [cfg, settings] = await Promise.all([loadRadarConfig(), loadClientSettings(clientId)]);
  const token = await hubspotTokenFor(clientId, settings.hubspot_source);
  const { catalog } = await loadPropertyCatalog(token);
  const mapping = sub ? subMapping(cfg, settings, sub) : effectiveProperties(cfg, settings);
  const P = Object.fromEntries(detectProperties(mapping, catalog, sub || client.name).map((d) => [d.key, d]));
  // Contactos de la cuenta: «Cliente BullsEye» del contacto = el cliente (como Pulso ABM)
  const uniCt = (catalog.contacts ?? []).find((x) => x.name === (settings.properties?.universeContactClient || "cliente_bullseye"));
  const uniValue = (sub ? "" : (settings.hubspot_client_value ?? "").trim()) || sub || client.name;
  const c = compact(uniValue);
  const opt = (uniCt?.options ?? []).find((o) => compact(o.label) === c || compact(o.value) === c)
    ?? (c.length >= 4 ? (uniCt?.options ?? []).find((o) => { const l = compact(o.label); return l.length >= 4 && (l.startsWith(c) || c.startsWith(l)); }) : undefined);
  const own = settings.hubspot_source === "client";
  return {
    clientId, clientName: client.name,
    token, P,
    // HubSpot propio del cliente: se intenta escribir; si su token es de solo lectura, HubSpot responde 403 y se avisa
    writable: true, own,
    reason: null,
    ctClientProp: uniCt && opt ? uniCt.name : null, ctClientOpt: opt?.value ?? null,
    coAliases: universeMode(settings, client.name) === "client" ? {} : cfg.companyAliases ?? {},
    ctAliases: cfg.contactAliases ?? {},
  };
}

function canonical(label: string | null, official: string[], aliases: Record<string, string>): string | null {
  if (!label) return null;
  const map = new Map(official.map((o) => [canon(o), o]));
  for (const [from, to] of Object.entries(aliases)) map.set(canon(from), to);
  return map.get(canon(label)) ?? label;
}

const ENG_TYPES = ["notes", "calls", "emails", "communications", "tasks", "meetings"] as const;
const ENG_PROPS: Record<(typeof ENG_TYPES)[number], string[]> = {
  notes: ["hs_timestamp", "hs_note_body", "hubspot_owner_id"],
  calls: ["hs_timestamp", "hs_call_title", "hs_call_body", "hs_call_disposition", "hs_call_direction", "hs_call_duration", "hubspot_owner_id", "hs_activity_type"],
  emails: ["hs_timestamp", "hs_email_subject", "hs_email_direction", "hubspot_owner_id"],
  communications: ["hs_timestamp", "hs_communication_channel_type", "hs_communication_body", "hubspot_owner_id"],
  tasks: ["hs_timestamp", "hs_task_subject", "hs_task_body", "hs_task_status", "hs_task_type", "hubspot_owner_id"],
  meetings: ["hs_timestamp", "hs_meeting_title", "hs_meeting_start_time", "hs_meeting_outcome", "hubspot_owner_id"],
};

async function dispositions(token?: string): Promise<Map<string, string>> {
  try {
    const r = await hsFetchWithRetry(`${HS}/calling/v1/dispositions`, { headers: hsHeaders(token) });
    if (!r.ok) return new Map();
    const d = (await r.json()) as { id: string; label: string }[];
    return new Map(d.map((x) => [x.id, x.label]));
  } catch { return new Map(); }
}

export async function loadFicha(clientId: string, sub: string | null, hsCompanyId: string): Promise<Ficha> {
  if (!/^\d+$/.test(hsCompanyId)) throw new Error("Id de HubSpot inválido.");
  const x = await context(clientId, sub);
  const { token, P } = x;
  const stProp = P.companyStatus?.property ?? null, ctStProp = P.contactStatus?.property ?? null;
  const prop = (k: string) => P[k]?.property ?? null;
  const coExtra = Array.from(new Set(["industry", "pais_g", "country", "city", "numberofemployees", "annualrevenue", "website", "linkedin_company_page", "description", "createdate",
    ...[prop("companyIndustry"), prop("companyCountry"), prop("companySdr"), prop("companyAssignedAt"), prop("companyNextFollowUp"), prop("companyWishlist")].filter(Boolean) as string[]]));
  // Propiedades de validación de teléfonos en HubSpot: se crean la primera vez que se abre una ficha
  // (así se pueden poner en la vista predeterminada del contacto antes de la primera validación)
  await ensureHsValidationProps(token).catch(() => null);
  const [coRow] = await batchRead("companies", [hsCompanyId], ["name", "domain", ...(stProp ? [stProp] : []), ...coExtra], token);
  if (!coRow) throw new Error("No se encontró la empresa en HubSpot.");

  // Contactos de la empresa (solo los de esta cuenta si se puede saber)
  const ctIds = (await batchAssociations("companies", "contacts", [hsCompanyId], token)).get(hsCompanyId) ?? [];
  // Teléfono / correo / LinkedIn en cualquiera de los campos que existen para lo mismo (lib/hubspotContactFields.ts)
  const ctProps = Array.from(new Set(["firstname", "lastname", "jobtitle", ...CONTACT_PHONE_FIELDS, ...CONTACT_EMAIL_FIELDS, ...CONTACT_LINKEDIN_FIELDS, ...(ctStProp ? [ctStProp] : []), ...(x.ctClientProp ? [x.ctClientProp] : [])]));
  const ctRows = ctIds.length ? await batchRead("contacts", ctIds.slice(0, 500), ctProps, token) : [];
  const ctLabel = labeler(P.contactStatus);
  const contacts: FichaContact[] = ctRows
    .filter((r) => {
      const own = x.ctClientProp && x.ctClientOpt ? (r.properties[x.ctClientProp] ?? "").split(";").map((s) => s.trim()).includes(x.ctClientOpt) : true;
      return own || (ctStProp ? !!r.properties[ctStProp] : false);
    })
    .slice(0, MAX_CONTACTS)
    .map((r) => {
      const p = r.properties;
      return {
        hs: r.id, n: [p.firstname, p.lastname].filter(Boolean).join(" ").trim() || `Contacto ${r.id}`, cargo: p.jobtitle ?? "",
        st: canonical(ctStProp ? ctLabel(p[ctStProp]) : null, CT_ORDER, x.ctAliases),
        ph: CONTACT_PHONE_FIELDS.some((k) => String(p[k] ?? "").replace(/\D/g, "").length >= 8),
        ml: CONTACT_EMAIL_FIELDS.some((k) => String(p[k] ?? "").includes("@")),
        lk: CONTACT_LINKEDIN_FIELDS.some((k) => !!p[k]),
      };
    });
  const ctName = new Map(contacts.map((c) => [c.hs, c.n]));
  const coName = coRow.properties.name || `Empresa ${hsCompanyId}`;
  const icp = await enrichContacts(x, contacts, coName);
  const meetings = await companyMeetings(x, coName, contacts).catch(() => [] as CompanyMeeting[]);

  // Actividades de la empresa y de sus contactos (una sola vez por id)
  const fromIds = [hsCompanyId];
  const byType = new Map<string, Map<string, Set<string>>>(); // tipo → id actividad → contactos
  await Promise.all(ENG_TYPES.map(async (t) => {
    const m = new Map<string, Set<string>>();
    const coAs = await batchAssociations("companies", t, fromIds, token).catch(() => new Map<string, string[]>());
    for (const id of coAs.get(hsCompanyId) ?? []) m.set(id, m.get(id) ?? new Set());
    if (contacts.length) {
      const ctAs = await batchAssociations("contacts", t, contacts.map((c) => c.hs), token).catch(() => new Map<string, string[]>());
      for (const [ct, ids] of ctAs) for (const id of ids) { const s = m.get(id) ?? new Set<string>(); s.add(ct); m.set(id, s); }
    }
    byType.set(t, m);
  }));
  const [owners, disp] = await Promise.all([fetchHSOwners(token).catch(() => []), dispositions(token)]);
  const ownerName = new Map(owners.map((o) => [String(o.id), [o.firstName, o.lastName].filter(Boolean).join(" ").trim() || o.email || String(o.id)]));
  const items: FichaItem[] = [];
  await Promise.all(ENG_TYPES.map(async (t) => {
    const m = byType.get(t)!;
    if (!m.size) return;
    const rows = await batchRead(t, [...m.keys()].slice(0, 300), ENG_PROPS[t], token).catch(() => []);
    for (const r of rows) {
      const p = r.properties;
      const ctIds = [...(m.get(r.id) ?? [])];
      const cts = ctIds.map((c) => ctName.get(c)).filter(Boolean) as string[];
      const base = { id: `${t}:${r.id}`, at: p.hs_timestamp ?? null, owner: p.hubspot_owner_id ? ownerName.get(p.hubspot_owner_id) ?? null : null, contacts: cts, ctIds };
      if (t === "notes") items.push({ ...base, kind: "note", title: "Nota", body: cut(strip(p.hs_note_body)) });
      else if (t === "calls") {
        const typ = normLabel(p.hs_activity_type ?? "");
        const kind: FichaKind = typ.includes("whatsapp") ? "whatsapp" : typ.includes("linkedin") ? "linkedin" : "call";
        const dur = Number(p.hs_call_duration ?? 0);
        items.push({ ...base, kind, title: p.hs_call_title || (kind === "call" ? "Llamada" : kind === "whatsapp" ? "WhatsApp" : "LinkedIn"), body: cut(strip(p.hs_call_body)),
          dir: p.hs_call_direction ?? null, outcome: [p.hs_call_disposition ? disp.get(p.hs_call_disposition) ?? null : null, dur ? `${Math.round(dur / 1000)} s` : null].filter(Boolean).join(" · ") || null });
      } else if (t === "emails") items.push({ ...base, kind: "email", title: p.hs_email_subject || "Correo", body: "", dir: p.hs_email_direction ?? null });
      else if (t === "communications") {
        const ch = (p.hs_communication_channel_type ?? "").toUpperCase();
        const kind: FichaKind = ch.includes("WHATS") ? "whatsapp" : ch.includes("LINKEDIN") ? "linkedin" : "comm";
        items.push({ ...base, kind, title: kind === "whatsapp" ? "WhatsApp" : kind === "linkedin" ? "LinkedIn" : "Mensaje", body: cut(strip(p.hs_communication_body)) });
      } else if (t === "tasks") items.push({ ...base, kind: "task", title: p.hs_task_subject || "Tarea", body: cut(strip(p.hs_task_body)), done: p.hs_task_status === "COMPLETED", due: p.hs_timestamp ?? null });
      else if (t === "meetings") items.push({ ...base, at: p.hs_meeting_start_time ?? p.hs_timestamp ?? null, kind: "meeting", title: p.hs_meeting_title || "Reunión", body: "", outcome: p.hs_meeting_outcome ?? null });
    }
  }));
  const tasks = items.filter((i) => i.kind === "task" && !i.done).sort((a, b) => String(a.due ?? "").localeCompare(String(b.due ?? "")));
  const history = items.filter((i) => !(i.kind === "task" && !i.done)).sort((a, b) => String(b.at ?? "").localeCompare(String(a.at ?? ""))).slice(0, MAX_ITEMS);
  return {
    company: { hs: hsCompanyId, n: coName, st: canonical(stProp ? labeler(P.companyStatus)(coRow.properties[stProp]) : null, CO_ORDER, x.coAliases), dom: coRow.properties.domain ?? null, info: companyInfo(P, coRow.properties) },
    icp, contacts, meetings, items: history, tasks, writable: x.writable, reason: x.reason, at: new Date().toISOString(),
  };
}

// ── Datos de la empresa ───────────────────────────────────────────────────
const fmtDate = (v: string | null | undefined) => {
  if (!v) return null;
  const d = new Date(/^\d+$/.test(v) ? Number(v) : v);
  return Number.isNaN(d.getTime()) ? v : new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", day: "numeric", month: "short", year: "numeric" }).format(d);
};
const fmtNum = (v: string | null | undefined) => (v && !Number.isNaN(Number(v)) ? new Intl.NumberFormat("es-CL").format(Number(v)) : v || null);
const url = (v: string | null | undefined) => (v ? (/^https?:\/\//i.test(v) ? v : `https://${v}`) : undefined);

function companyInfo(P: Record<string, DetectedProperty>, p: Record<string, string | null>): FichaInfo[] {
  const val = (k: string) => { const d = P[k]; return d?.property ? labeler(d)(p[d.property]) : null; };
  const rows: [string, string | null, string?][] = [
    ["Industria", val("companyIndustry") || p.industry || null],
    ["País", val("companyCountry") || p.pais_g || p.country || null],
    ["Ciudad", p.city || null],
    ["Empleados", fmtNum(p.numberofemployees)],
    ["Facturación anual", fmtNum(p.annualrevenue)],
    ["Sitio web", p.website || null, url(p.website)],
    ["LinkedIn", p.linkedin_company_page ? "Página de la empresa" : null, url(p.linkedin_company_page)],
    ["SDR", val("companySdr")],
    ["Wishlist", val("companyWishlist")],
    ["Asignada el", fmtDate(val("companyAssignedAt"))],
    ["Próximo seguimiento", fmtDate(val("companyNextFollowUp"))],
    ["Creada en HubSpot", fmtDate(p.createdate)],
    ["Descripción", p.description ? cut(p.description) : null],
  ];
  return rows.filter(([, v]) => !!v).map(([label, value, href]) => ({ label, value: value!, ...(href ? { href } : {}) }));
}

// ── Calce ICP, probabilidad y reuniones previas de los contactos ─────────
const FIT_OK = 60, FIT_PARTIAL = 40, MIN_SEGMENT = 25;
const chileDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(d);
const personKey = (s: string) => normLabel(s).replace(/[^a-z ]/g, "").split(" ").filter(Boolean).join(" ");

async function enrichContacts(x: Ctx, contacts: FichaContact[], coName: string): Promise<Ficha["icp"]> {
  const db = supabaseAdmin();
  let has = false, probBase: string | null = null;
  // 1) Calce del cargo con el ICP (misma IA y caché que Contactos IA / Calidad de carga)
  try {
    const titles = Array.from(new Set(contacts.map((c) => normTitle(c.cargo)).filter(Boolean)));
    if (titles.length) {
      const { scores, hasIcp } = await scoreTitlesForClient(db, x.clientId, titles);
      has = hasIcp;
      for (const c of contacts) {
        const sc = c.cargo ? scores.get(normTitle(c.cargo)) : undefined;
        c.fit = sc ? sc.fit_score : null; c.fitWhy = sc?.reason ?? null;
      }
    }
  } catch { /* sin calce: la ficha sigue */ }
  // 2) Probabilidad de agendar: tasa histórica del cliente por calce × teléfono (último informe de Calidad de carga)
  try {
    let rep: CargaReport | null = null;
    for (let i = 0; i < 4 && !rep; i++) rep = (await readMonthCache<CargaReport>(`calidad_carga:v3:${x.clientId}:30:${chileDay(new Date(Date.now() - i * 86400_000))}`)) ?? null;
    if (rep?.history?.contacts) {
      const seg = new Map(rep.history.segments.map((s) => [s.key, s]));
      const tel = (t: boolean) => rep!.history.segments.filter((s) => s.key.endsWith(t ? "|tel" : "|sintel")).reduce((a, s) => ({ n: a.n + s.n, m: a.m + s.meetings }), { n: 0, m: 0 });
      for (const c of contacts) {
        const band = c.fit == null ? "otro" : c.fit >= FIT_OK ? "calza" : c.fit >= FIT_PARTIAL ? "parcial" : "otro";
        const s = seg.get(`${band}|${c.ph ? "tel" : "sintel"}`);
        const t = tel(c.ph);
        c.prob = s && s.n >= MIN_SEGMENT ? s.meetings / s.n : t.n >= MIN_SEGMENT ? t.m / t.n : rep.history.rate;
      }
      probBase = `${rep.history.contacts} contactos importados del cliente hace 1 a 6 meses (${rep.history.meetings} con reunión)`;
    }
  } catch { /* sin probabilidad */ }
  // 3) Reuniones previas del contacto en la planilla (cualquier cliente), por nombre
  try {
    const names = Array.from(new Set(contacts.map((c) => c.n.replace(/[,()%*]/g, " ").trim()).filter((n) => n.split(/\s+/).length >= 2)));
    if (names.length) {
      const { data } = await db.from("meetings").select("client_id, empresa, contacto_nombre, fecha_reunion, realizado, propuesta_oportunidad")
        .or(names.map((n) => `contacto_nombre.ilike.${n}`).join(",")).limit(300);
      const rows = (data ?? []) as { client_id: string | null; empresa: string; contacto_nombre: string | null; fecha_reunion: string | null; realizado: string; propuesta_oportunidad: string | null }[];
      const ids = Array.from(new Set(rows.map((r) => r.client_id).filter(Boolean) as string[]));
      const { data: cl } = ids.length ? await db.from("clients").select("id, name").in("id", ids) : { data: [] };
      const cName = new Map(((cl ?? []) as { id: string; name: string }[]).map((r) => [r.id, r.name]));
      const ST: Record<string, string> = { Si: "Realizada", No: "No-show", Reagendar: "Reprogramada", Pendiente: "Pendiente" };
      const coK = compact(coName.replace(/\b(s\.?a\.?|spa|ltda|s\.?a\.?s|inc|llc)\b\.?/gi, ""));
      for (const c of contacts) {
        const k = personKey(c.n);
        const mine = rows.filter((r) => r.contacto_nombre && personKey(r.contacto_nombre) === k);
        if (!mine.length) continue;
        c.prev = mine.map((r) => {
          const empK = compact(r.empresa.replace(/\b(s\.?a\.?|spa|ltda|s\.?a\.?s|inc|llc)\b\.?/gi, ""));
          return {
            client: (r.client_id && cName.get(r.client_id)) || "Sin cliente", same: r.client_id === x.clientId,
            emp: r.empresa, d: r.fecha_reunion, st: ST[r.realizado] ?? r.realizado, opp: normLabel(r.propuesta_oportunidad ?? "") === "si",
            // otra empresa con el mismo nombre de persona: puede ser un homónimo
            ...(coK && empK && !empK.includes(coK) && !coK.includes(empK) ? { emp: `${r.empresa} (otra empresa: revisar si es la misma persona)` } : {}),
          };
        }).sort((a, b) => String(b.d ?? "").localeCompare(String(a.d ?? "")));
      }
    }
  } catch { /* sin reuniones previas */ }
  return { has, probBase };
}

// Reuniones de la planilla con esta empresa (por nombre de la empresa, cualquier cliente)
// + las reuniones previas de sus contactos que estén registradas con otra empresa
const RAZON = /\b(s\.?a\.?|spa|ltda|s\.?a\.?s|inc|llc|sac|s\.?a\.?c|s\.?a\.? de c\.?v\.?|corp|group|grupo)\b\.?/gi;
async function companyMeetings(x: Ctx, coName: string, contacts: FichaContact[]): Promise<CompanyMeeting[]> {
  const coK = compact(coName.replace(RAZON, ""));
  const words = normLabel(coName.replace(RAZON, "")).split(" ").filter((w) => w.length >= 3);
  const out: CompanyMeeting[] = [];
  const ST: Record<string, string> = { Si: "Realizada", No: "No-show", Reagendar: "Reprogramada", Pendiente: "Pendiente" };
  if (coK.length >= 3 && words.length) {
    const db = supabaseAdmin();
    // palabra más larga del nombre en la consulta; el calce exacto se revisa aquí
    const w = words.slice().sort((a, b) => b.length - a.length)[0].replace(/[,()%*]/g, "");
    const run = (cols: string) => db.from("meetings").select(cols).ilike("empresa", `%${w}%`).limit(400) as unknown as Promise<{ data: unknown[] | null; error: { message: string } | null }>;
    let res = await run("client_id, empresa, contacto_nombre, fecha_reunion, realizado, propuesta_oportunidad, responsable");
    if (res.error) res = await run("client_id, empresa, contacto_nombre, fecha_reunion, realizado, propuesta_oportunidad");
    const rows = ((res.data ?? []) as Record<string, string | null>[]).filter((r) => {
      const k = compact(String(r.empresa ?? "").replace(RAZON, ""));
      return !!k && (k === coK || (k.length >= 4 && coK.includes(k)) || (coK.length >= 4 && k.includes(coK)));
    });
    const ids = Array.from(new Set(rows.map((r) => r.client_id).filter(Boolean) as string[]));
    const { data: cl } = ids.length ? await db.from("clients").select("id, name").in("id", ids) : { data: [] };
    const cName = new Map(((cl ?? []) as { id: string; name: string }[]).map((r) => [r.id, r.name]));
    for (const r of rows) out.push({
      client: (r.client_id && cName.get(r.client_id)) || "Sin cliente", same: r.client_id === x.clientId,
      emp: r.empresa ?? "", d: r.fecha_reunion, st: ST[r.realizado ?? ""] ?? r.realizado ?? "", opp: normLabel(r.propuesta_oportunidad ?? "") === "si",
      ct: r.contacto_nombre ?? "", sdr: r.responsable ?? "", byContact: false,
    });
  }
  // reuniones previas de los contactos (pueden estar registradas con otro nombre de empresa)
  const seen = new Set(out.map((m) => `${personKey(m.ct)}|${m.d}|${m.client}`));
  for (const c of contacts) for (const m of c.prev ?? []) {
    const key = `${personKey(c.n)}|${m.d}|${m.client}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...m, ct: c.n, sdr: "", byContact: true });
  }
  return out.sort((a, b) => String(b.d ?? "").localeCompare(String(a.d ?? ""))).slice(0, 60);
}

// ── Registrar ─────────────────────────────────────────────────────────────
export type NewActivity = {
  clientId: string; sub: string | null; hsCompanyId: string; contactHs?: string | null;
  kind: "note" | "whatsapp" | "linkedin" | "email" | "task";
  body: string; subject?: string; due?: string | null;      // due = YYYY-MM-DDTHH:MM (hora de Chile) para tareas
  taskType?: "CALL" | "TODO"; byEmail: string;
};

// Fecha y hora de Chile → ISO (America/Santiago cambia de horario)
function chileToIso(local: string): string {
  const [d, t = "09:00"] = local.split("T");
  for (const off of ["-03:00", "-04:00"]) {
    const iso = new Date(`${d}T${t}:00${off}`);
    const back = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(iso).replace(" ", "T");
    if (back === `${d}T${t}`) return iso.toISOString();
  }
  return new Date(`${d}T${t}:00-03:00`).toISOString();
}

async function hsWrite(url: string, method: string, token: string | undefined, body?: unknown, own = false) {
  const r = await hsFetchWithRetry(url, { method, headers: hsHeaders(token), ...(body ? { body: JSON.stringify(body) } : {}) });
  if (!r.ok) {
    const t = await r.text().catch(() => "");
    if (r.status === 403) throw new Error(own
      ? "El token del HubSpot de este cliente es de solo lectura: para registrar desde la app, el cliente debe darnos un token de su app privada con permiso de escritura de notas, tareas y comunicaciones (Configuración → Cliente → HubSpot del cliente)."
      : `HubSpot no dio permiso para escribir (${t.slice(0, 200)}). Hay que agregar el permiso de escritura de notas, tareas y comunicaciones a la app privada de HubSpot.`);
    throw new Error(`HubSpot ${r.status}: ${t.slice(0, 200)}`);
  }
  return r.status === 204 ? null : r.json().catch(() => null);
}

const normName = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
// Usuario de HubSpot: por correo y, si no calza, por nombre (cruce con el valor de la propiedad SDR)
// strict = si HubSpot no deja listar usuarios (falta permiso del token), lanza el error en vez de responder «no encontrado»
export async function ownerIdFor(o: { emails: (string | null)[]; names: (string | null)[] }, token?: string, strict = false): Promise<string | null> {
  const owners = await fetchHSOwners(token).catch((e) => { if (strict) throw e; return []; });
  for (const e of o.emails) {
    if (!e) continue;
    const hit = owners.find((x) => (x.email ?? "").toLowerCase() === e.trim().toLowerCase());
    if (hit) return hit.id;
  }
  for (const n of o.names) {
    const t = n ? normName(n) : "";
    if (!t) continue;
    const full = owners.filter((x) => normName(`${x.firstName ?? ""} ${x.lastName ?? ""}`) === t);
    if (full.length === 1) return full[0].id;
    // "Vanessa Abarzua" ↔ "Vanessa Abarzua Pérez": nombre + primer apellido
    const pre = owners.filter((x) => { const f = normName(`${x.firstName ?? ""} ${x.lastName ?? ""}`); return f && (f.startsWith(`${t} `) || t.startsWith(`${f} `)); });
    if (pre.length === 1) return pre[0].id;
  }
  return null;
}

// Diagnóstico cuando no se encuentra al SDR: usuarios activos del HubSpot cuyo
// nombre o correo comparte el nombre o un apellido con el SDR (solo nombre y correo)
export async function similarOwners(name: string | null, email: string | null, token?: string): Promise<{ total: number; similar: { name: string; email: string | null }[] }> {
  const owners = await fetchHSOwners(token).catch(() => []);
  const words = new Set([...(name ? normName(name).split(" ") : []), ...(email ? normName(email.split("@")[0].replace(/[._-]/g, " ")).split(" ") : [])].filter((w) => w.length >= 4));
  const similar = owners.filter((x) => {
    const f = normName(`${x.firstName ?? ""} ${x.lastName ?? ""} ${(x.email ?? "").split("@")[0].replace(/[._-]/g, " ")}`).split(" ");
    return f.some((w) => words.has(w));
  }).slice(0, 8).map((x) => ({ name: `${x.firstName ?? ""} ${x.lastName ?? ""}`.trim() || "(sin nombre)", email: x.email ?? null }));
  return { total: owners.length, similar };
}

// SDR de la empresa ("SDR - <cliente>") → correo de la Maestra
async function companySdrEmail(x: Ctx, hsCompanyId: string): Promise<{ email: string | null; name: string | null; raw?: string | null }> {
  const prop = x.P.companySdr?.property;
  if (!prop) return { email: null, name: null };
  const [row] = await batchRead("companies", [hsCompanyId], [prop], x.token).catch(() => []);
  const raw = labeler(x.P.companySdr)(row?.properties?.[prop]);
  if (!raw) return { email: null, name: null };
  const r = resolveSdr(await readMasterPeople().catch(() => []), raw);
  return { email: r.ok ? r.person.email : null, name: r.person?.name ?? raw, raw };
}

const escHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const icsText = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const icsDate = (iso: string) => iso.replace(/[-:]/g, "").replace(/\.\d{3}/, "");

// Invitación de calendario (.ics): el correo trae «Agregar al calendario» en Gmail
function buildIcs(o: { uid: string; startIso: string; title: string; description: string; url: string | null }): string {
  const end = new Date(new Date(o.startIso).getTime() + 15 * 60_000).toISOString();
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//BullsEye//Seguimientos SDR//ES", "METHOD:PUBLISH", "BEGIN:VEVENT",
    `UID:${o.uid}@portal.bullseye-abm.com`, `DTSTAMP:${icsDate(new Date().toISOString())}`,
    `DTSTART:${icsDate(o.startIso)}`, `DTEND:${icsDate(end)}`,
    `SUMMARY:${icsText(o.title)}`, `DESCRIPTION:${icsText(o.description)}`, ...(o.url ? [`URL:${o.url}`] : []),
    "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${icsText(o.title)}`, "TRIGGER:-PT10M", "END:VALARM",
    "END:VEVENT", "END:VCALENDAR",
  ].join("\r\n");
}

async function mailTask(o: {
  to: string; cc: string | null; title: string; company: string; client: string; contact: string | null; body: string;
  startIso: string; type: "CALL" | "TODO"; uid: string; hsUrl: string | null;
}) {
  const from = process.env.CELULAS_ALERTS_FROM || "alertas@notificaciones.bullseye-abm.com";
  const when = new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(new Date(o.startIso));
  const listUrl = `${process.env.NEXT_PUBLIC_APP_URL || "https://portal.bullseye-abm.com"}/sdr/dashboard?vista=listas`;
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1f1b2e;max-width:560px">
<p style="margin:0 0 4px;color:#6b6580;font-size:12px">${escHtml(o.client)} · seguimiento agendado</p>
<h2 style="margin:0 0 12px;font-size:18px;color:#251762">${o.type === "CALL" ? "📞 " : ""}${escHtml(o.title)}</h2>
<table style="border-collapse:collapse;font-size:14px">
<tr><td style="padding:3px 12px 3px 0;color:#6b6580">Cuándo</td><td style="padding:3px 0"><b>${escHtml(when)}</b> (hora de Chile)</td></tr>
<tr><td style="padding:3px 12px 3px 0;color:#6b6580">Empresa</td><td style="padding:3px 0">${escHtml(o.company)}</td></tr>
${o.contact ? `<tr><td style="padding:3px 12px 3px 0;color:#6b6580">Contacto</td><td style="padding:3px 0">${escHtml(o.contact)}</td></tr>` : ""}
<tr><td style="padding:3px 12px 3px 0;color:#6b6580">Tipo</td><td style="padding:3px 0">${o.type === "CALL" ? "Llamar" : "Por hacer"}</td></tr>
</table>
${o.body ? `<p style="margin:12px 0;padding:10px 12px;background:#f4f2fb;border-radius:8px;white-space:pre-line">${escHtml(o.body)}</p>` : ""}
<p style="margin:16px 0">
<a href="${listUrl}" style="background:#251762;color:#fff;text-decoration:none;padding:9px 14px;border-radius:8px;display:inline-block">Abrir Mis listas</a>
${o.hsUrl ? ` &nbsp; <a href="${o.hsUrl}" style="color:#251762">Ver en HubSpot</a>` : ""}
</p>
<p style="color:#6b6580;font-size:12px">Adjuntamos la invitación (.ics): ábrela o usa «Agregar al calendario» para tenerla en tu Google Calendar con aviso 10 minutos antes. La tarea también quedó en HubSpot a tu nombre.</p>
</div>`;
  await sendMail({
    from, fromName: "BullsEye · Seguimientos", to: [o.to], ...(o.cc ? { cc: [o.cc] } : {}),
    subject: `Seguimiento: ${o.title} · ${o.company} — ${when}`, html,
    attachments: [{ filename: "seguimiento.ics", contentType: "text/calendar; charset=utf-8; method=PUBLISH", content: Buffer.from(buildIcs({ uid: o.uid, startIso: o.startIso, title: `${o.title} · ${o.company}`, description: [o.contact ? `Contacto: ${o.contact}` : "", o.body, o.hsUrl ?? ""].filter(Boolean).join("\n"), url: o.hsUrl }), "utf8") }],
  });
}

export async function createActivity(a: NewActivity): Promise<{ id: string; owner: boolean; mailed?: string | null; mailError?: string | null }> {
  if (!/^\d+$/.test(a.hsCompanyId) || (a.contactHs && !/^\d+$/.test(a.contactHs))) throw new Error("Id de HubSpot inválido.");
  const body = a.body.trim();
  if (!body && a.kind !== "task") throw new Error("Escribe el contenido.");
  const x = await context(a.clientId, a.sub);
  if (!x.writable) throw new Error(x.reason ?? "No se puede escribir en este HubSpot.");
  // Seguimiento: va al SDR dueño de la empresa (si lo registra la líder, igual le llega a él)
  const sdr: { email: string | null; name: string | null; raw?: string | null } = await companySdrEmail(x, a.hsCompanyId).catch(() => ({ email: null, name: null }));
  // Propietario: en el HubSpot propio del cliente, el SDR de la empresa (propiedad «SDR») cruzado con
  // los usuarios de ese HubSpot por correo o nombre; en el de BullsEye, quien registra (el seguimiento,
  // al SDR de la empresa). Si nada calza queda sin propietario y se avisa.
  const owner = x.own || a.kind === "task"
    ? await ownerIdFor({ emails: [sdr.email, ...(x.own ? [] : [a.byEmail])], names: [sdr.raw ?? null, sdr.name] }, x.token)
    : await ownerIdFor({ emails: [a.byEmail], names: [] }, x.token);
  const now = new Date().toISOString();
  const html = body.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>");
  let objectType: string; let properties: Record<string, string>;
  if (a.kind === "note") {
    objectType = "notes";
    properties = { hs_timestamp: now, hs_note_body: html };
  } else if (a.kind === "task") {
    if (!a.due) throw new Error("Falta la fecha del seguimiento.");
    objectType = "tasks";
    const startIso = chileToIso(a.due);
    // Recordatorio de HubSpot al propietario 10 minutos antes
    properties = { hs_timestamp: startIso, hs_task_subject: (a.subject || "Seguimiento").slice(0, 200), hs_task_body: html, hs_task_status: "NOT_STARTED", hs_task_type: a.taskType ?? "CALL", hs_task_reminders: String(new Date(startIso).getTime() - 10 * 60_000) };
  } else if (a.kind === "email") {
    // Correo enviado fuera de HubSpot: se registra como nota marcada
    objectType = "notes";
    properties = { hs_timestamp: now, hs_note_body: `<b>Correo enviado${a.subject ? `: ${a.subject.replace(/</g, "&lt;")}` : ""}</b><br>${html}` };
  } else {
    objectType = "communications";
    properties = { hs_timestamp: now, hs_communication_channel_type: a.kind === "whatsapp" ? "WHATS_APP" : "LINKEDIN_MESSAGE", hs_communication_logged_from: "CRM", hs_communication_body: body };
  }
  if (owner) properties.hubspot_owner_id = owner;
  const created = await hsWrite(`${HS}/crm/v3/objects/${objectType}`, "POST", x.token, { properties }, x.own) as { id?: string } | null;
  const id = String(created?.id ?? "");
  if (!id) throw new Error("HubSpot no devolvió el registro creado.");
  // Asociaciones por defecto (empresa y, si se eligió, contacto)
  await hsWrite(`${HS}/crm/v4/objects/${objectType}/${id}/associations/default/companies/${a.hsCompanyId}`, "PUT", x.token, undefined, x.own);
  if (a.contactHs) await hsWrite(`${HS}/crm/v4/objects/${objectType}/${id}/associations/default/contacts/${a.contactHs}`, "PUT", x.token, undefined, x.own);
  if (a.kind !== "task") return { id: `${objectType}:${id}`, owner: !!owner };

  // Correo al SDR con la invitación de calendario (si falla, la tarea igual quedó en HubSpot)
  const to = sdr.email ?? a.byEmail;
  try {
    const [[co], ct] = await Promise.all([
      batchRead("companies", [a.hsCompanyId], ["name"], x.token),
      a.contactHs ? batchRead("contacts", [a.contactHs], ["firstname", "lastname", "jobtitle"], x.token) : Promise.resolve([]),
    ]);
    const cp = ct[0]?.properties;
    const { data: cl } = await supabaseAdmin().from("clients").select("name").eq("id", a.clientId).maybeSingle();
    const portal = Number(process.env.HUBSPOT_PORTAL_ID) || 25153925;
    await mailTask({
      to, cc: to.toLowerCase() !== a.byEmail.toLowerCase() ? a.byEmail : null,
      title: (a.subject || "Seguimiento").slice(0, 200), company: co?.properties?.name || `Empresa ${a.hsCompanyId}`,
      client: a.sub || cl?.name || "", contact: cp ? [[cp.firstname, cp.lastname].filter(Boolean).join(" "), cp.jobtitle].filter(Boolean).join(" · ") : null,
      body, startIso: chileToIso(a.due!), type: a.taskType ?? "CALL", uid: `task-${id}`,
      hsUrl: !x.own ? `https://app.hubspot.com/contacts/${portal}/record/0-2/${a.hsCompanyId}` : null,
    });
    return { id: `${objectType}:${id}`, owner: !!owner, mailed: to };
  } catch (e) {
    console.error("Seguimiento: no se pudo enviar el correo:", e);
    return { id: `${objectType}:${id}`, owner: !!owner, mailed: null, mailError: (e as Error).message };
  }
}

export async function completeTask(clientId: string, sub: string | null, taskId: string) {
  const id = taskId.replace(/^tasks:/, "");
  if (!/^\d+$/.test(id)) throw new Error("Id de tarea inválido.");
  const x = await context(clientId, sub);
  if (!x.writable) throw new Error(x.reason ?? "No se puede escribir en este HubSpot.");
  await hsWrite(`${HS}/crm/v3/objects/tasks/${id}`, "PATCH", x.token, { properties: { hs_task_status: "COMPLETED" } }, x.own);
}

// ── Llamar con Allo: cola de marcación del SDR ────────────────────────────
// (27-nov-2026) Agrega los contactos elegidos a la cola de marcación (Power
// Dialer) de quien hace clic en Allo, por su correo. El teléfono se lee de
// HubSpot en el servidor y va solo a Allo: no se muestra en la app. Se
// prefiere el celular. Allo registra la llamada (y la sincroniza con HubSpot).
// Todos los campos de teléfono (también los antiguos: Teléfono 2/3/5, Lusha 1/2…), celular primero
const DIAL_PHONE_PROPS = CONTACT_PHONE_FIELDS;
export type DialResult = { added: number; skipped: { n: string; why: string }[]; queue: string | null };

async function alloJson(path: string, init?: RequestInit) {
  const r = await alloFetchRaw(path, init);
  const t = await r.text();
  if (!r.ok) throw new Error(`Allo respondió ${r.status}: ${t.slice(0, 200)}`);
  return t ? JSON.parse(t) : {};
}

export async function addToAlloQueue(clientId: string, sub: string | null, hsCompanyId: string, contactIds: string[], email: string): Promise<DialResult> {
  if (!contactIds.length) throw new Error("Elige al menos un contacto.");
  const users = ((await alloJson("/v2/api/users"))?.data ?? []) as { id: string; email: string }[];
  const me = users.find((u) => (u.email ?? "").toLowerCase() === email.toLowerCase());
  if (!me) throw new Error(`Tu correo (${email}) no es usuario de Allo: pide que te agreguen al equipo.`);

  const x = await context(clientId, sub);
  // Solo contactos de esta empresa
  const ofCo = new Set((await batchAssociations("companies", "contacts", [hsCompanyId], x.token)).get(hsCompanyId) ?? []);
  const ids = contactIds.filter((id) => ofCo.has(id)).slice(0, 100);
  const [coRow] = await batchRead("companies", [hsCompanyId], ["name", "domain", "pais_g", "country"], x.token);
  const rows = ids.length ? await batchRead("contacts", ids, ["firstname", "lastname", "jobtitle", "country", "pais_g", ...DIAL_PHONE_PROPS], x.token) : [];
  const skipped: DialResult["skipped"] = contactIds.filter((id) => !ofCo.has(id)).map((id) => ({ n: id, why: "no es contacto de esta empresa" }));
  const numbers: Record<string, unknown>[] = [];
  for (const r of rows) {
    const p = r.properties;
    const name = [p.firstname, p.lastname].filter(Boolean).join(" ") || `Contacto ${r.id}`;
    const hint = countryFromText(p.pais_g || p.country || coRow?.properties.pais_g || coRow?.properties.country);
    const cands = DIAL_PHONE_PROPS.map((k) => classifyPhone(p[k], hint)).filter((c): c is NonNullable<typeof c> => !!c && c.number.replace(/\D/g, "").length >= 10);
    const best = cands.find((c) => c.kind === "mobile") ?? cands.find((c) => c.kind === "maybe") ?? cands[0];
    if (!best) { skipped.push({ n: name, why: "sin teléfono en HubSpot" }); continue; }
    numbers.push({
      number: best.number,
      ...(p.firstname ? { name: p.firstname } : {}), ...(p.lastname ? { last_name: p.lastname } : {}),
      ...(p.jobtitle ? { job_title: p.jobtitle } : {}),
      ...(coRow?.properties.name ? { company: coRow.properties.name } : {}), ...(coRow?.properties.domain ? { website: coRow.properties.domain } : {}),
    });
  }
  if (!numbers.length) return { added: 0, skipped, queue: null };

  // Cola actual del SDR (Allo la crea si no tiene). Se comprueba que la cola
  // sea suya: si Allo ignorara el correo, los números quedarían en la cola del
  // dueño de la API key.
  const q = `email=${encodeURIComponent(me.email)}&user_id=${encodeURIComponent(me.id)}`;
  const res = await alloJson(`/v2/api/dialing-queues/current/numbers?${q}`, { method: "POST", body: JSON.stringify({ numbers }) });
  const data = res?.data ?? res;
  const added = Array.isArray(data?.added) ? data.added.length : Number(data?.added ?? numbers.length);
  for (const s of (Array.isArray(data?.skipped) ? data.skipped : []) as { number?: string; reason?: string }[]) {
    skipped.push({ n: s.number ? `${s.number.slice(0, 4)}…${s.number.slice(-2)}` : "número", why: s.reason === "DUPLICATE_NUMBER" ? "ya estaba en tu cola" : s.reason === "INVALID_PHONE_NUMBER" ? "teléfono inválido" : s.reason ?? "omitido" });
  }
  const queues = ((await alloJson(`/v2/api/dialing-queues?${q}&size=5`))?.data ?? []) as { id: string; name?: string; assignee_id?: string }[];
  const mine = queues.find((qq) => qq.assignee_id === me.id);
  if (!mine) throw new Error("Allo no confirmó que los números quedaran en tu cola de marcación. Revisa tu cola en Allo y avisa a Ingri.");
  return { added, skipped, queue: mine.name ?? null };
}

// ── Agendar reunión desde la ficha ────────────────────────────────────────
// (30-nov-2026) Datos para precargar el Formulario de reuniones
// (/sdr/formulario-reunion?client_id=&sub=&hs=&ct=). Se leen de HubSpot en el
// servidor y se inyectan en el formulario (no van en la URL). Correo y
// teléfono solo cuando quien agenda puede trabajar la empresa (withContactData).
export type MeetingPrefill = {
  clientes: string[];          // candidatos para el desplegable Cliente (cuenta, cliente de la app)
  empresa: string; pais: string | null; industria: string | null;
  contacto: string | null; cargo: string | null; linkedin: string | null;
  correo: string | null; telefono: string | null;
};
export async function meetingPrefill(clientId: string, sub: string | null, hsCompanyId: string, hsContactId: string | null, withContactData: boolean): Promise<MeetingPrefill> {
  if (!/^\d+$/.test(hsCompanyId) || (hsContactId && !/^\d+$/.test(hsContactId))) throw new Error("Id de HubSpot inválido.");
  const x = await context(clientId, sub);
  const prop = (k: string) => x.P[k]?.property ?? null;
  const val = (k: string, p: Record<string, string | null>) => { const d = x.P[k]; return d?.property ? labeler(d)(p[d.property]) : null; };
  const coProps = Array.from(new Set(["name", "industry", "pais_g", "country", ...[prop("companyIndustry"), prop("companyCountry")].filter(Boolean) as string[]]));
  const [co] = await batchRead("companies", [hsCompanyId], coProps, x.token);
  if (!co) throw new Error("No se encontró la empresa en HubSpot.");
  const cp = co.properties;
  const pais = val("companyCountry", cp) || cp.pais_g || cp.country || null;
  const out: MeetingPrefill = {
    clientes: Array.from(new Set([sub, x.clientName].filter(Boolean) as string[])),
    empresa: cp.name ?? "", pais, industria: val("companyIndustry", cp) || cp.industry || null,
    contacto: null, cargo: null, linkedin: null, correo: null, telefono: null,
  };
  if (hsContactId) {
    // Solo un contacto de esta empresa
    const ofCo = (await batchAssociations("companies", "contacts", [hsCompanyId], x.token)).get(hsCompanyId) ?? [];
    if (ofCo.includes(hsContactId)) {
      const [ct] = await batchRead("contacts", [hsContactId], ["firstname", "lastname", "jobtitle", "hs_linkedin_url", "email", "country", "pais_g", ...DIAL_PHONE_PROPS], x.token);
      if (ct) {
        const p = ct.properties;
        out.contacto = [p.firstname, p.lastname].filter(Boolean).join(" ") || null;
        out.cargo = p.jobtitle || null;
        out.linkedin = p.hs_linkedin_url || null;
        if (withContactData) {
          out.correo = p.email?.includes("@") ? p.email : null;
          const hint = countryFromText(p.pais_g || p.country || pais);
          const cands = DIAL_PHONE_PROPS.map((k) => classifyPhone(p[k], hint)).filter((c): c is NonNullable<typeof c> => !!c && c.number.replace(/\D/g, "").length >= 10);
          out.telefono = (cands.find((c) => c.kind === "mobile") ?? cands.find((c) => c.kind === "maybe") ?? cands[0])?.number ?? null;
        }
      }
    }
  }
  return out;
}

// ── Escribir con el agente de contenido (ficha del contacto) ─────────────
// (1-dic-2026) Datos para enviar el mensaje que genera el agente de Jaime
// (/api/agente-contenido-v2): correo (Gmail del SDR), celular (WhatsApp
// asistido) y LinkedIn (perfil, asistido). Solo para quien puede trabajar la
// empresa (la ruta lo valida); no se guardan ni se muestran en otra parte.
// details: datos de contacto que la ficha muestra (1-dic-2026, pedido de BullsEye: cargo, correos,
// cada campo de teléfono con su nombre y LinkedIn). Solo para quien puede trabajar la empresa.
export type ContactDetail = { label: string; value: string; kind: "phone" | "email" | "linkedin" | "text"; href?: string; e164?: string; field?: string; validation?: PhoneValidation | null; auto?: AutoQuality | null };
export type ContactChannels = { email: string | null; whatsapp: string | null; phone: string | null; linkedin: string | null; own: boolean; name: string; cargo: string | null; company: string; details: ContactDetail[] };
const FIELD_LABEL: Record<string, string> = {
  phone: "Número de teléfono", mobilephone: "Móvil", telefono_lemlist: "Teléfono Lemlist", bullseye_telefono_lemlist: "Teléfono Lemlist (antiguo)",
  bullseye_telefono_lusha: "Teléfono Lusha BullsEye", telefono_lusha: "Teléfono Lusha", telefono_lusha_2: "Teléfono Lusha 2",
  bullseye_telefono_clay: "Teléfono Clay", hs_whatsapp_phone_number: "WhatsApp", numero_de_telefono_2: "Teléfono 2", phone_3: "Teléfono 3",
  phone_4: "Teléfono 4", phone_5: "Teléfono 5", email: "Correo", correo_secundario: "Correo secundario", hs_additional_emails: "Otros correos",
  hs_linkedin_url: "LinkedIn", url_linkedin_bullseye: "LinkedIn (BullsEye)", linkedin_url_sales_nav: "LinkedIn (Sales Navigator)",
};
export async function contactChannels(clientId: string, sub: string | null, hsCompanyId: string, hsContactId: string): Promise<ContactChannels> {
  if (!/^\d+$/.test(hsCompanyId) || !/^\d+$/.test(hsContactId)) throw new Error("Id de HubSpot inválido.");
  const x = await context(clientId, sub);
  const ofCo = (await batchAssociations("companies", "contacts", [hsCompanyId], x.token)).get(hsCompanyId) ?? [];
  if (!ofCo.includes(hsContactId)) throw new Error("El contacto no está asociado a esta empresa.");
  const [[co], [ct]] = await Promise.all([
    batchRead("companies", [hsCompanyId], ["name", "pais_g", "country"], x.token),
    batchRead("contacts", [hsContactId], Array.from(new Set(["firstname", "lastname", "jobtitle", "country", "pais_g", ...CONTACT_EMAIL_FIELDS, ...CONTACT_LINKEDIN_FIELDS, ...DIAL_PHONE_PROPS, "city", "seniority", "hs_seniority", "hs_role"])), x.token),
  ]);
  if (!ct) throw new Error("No se encontró el contacto en HubSpot.");
  const p = ct.properties;
  const hint = countryFromText(p.pais_g || p.country || co?.properties.pais_g || co?.properties.country);
  const cands = DIAL_PHONE_PROPS.map((k) => classifyPhone(p[k], hint)).filter((c): c is NonNullable<typeof c> => !!c && c.number.replace(/\D/g, "").length >= 10);
  const details = contactDetails(p, hint);
  const nums = details.filter((d) => d.e164).map((d) => d.e164!);
  const [vals, auto] = await Promise.all([readValidations(nums), readAutoQuality(nums)]);
  for (const d of details) if (d.e164) { d.validation = vals.get(d.e164) ?? null; d.auto = auto.get(d.e164) ?? null; }
  // Para llamar: primero un número validado como correcto; nunca uno equivocado o de otra persona
  const bad = (n: string) => ["equivocado", "no_es_persona"].includes(vals.get(n)?.status ?? "") || (!vals.get(n) && auto.get(n)?.st === "malo");
  const good = cands.filter((c) => !bad(c.number));
  const valid = good.find((c) => vals.get(c.number)?.status === "correcto");
  const mobile = valid ?? good.find((c) => c.kind === "mobile") ?? good.find((c) => c.kind === "maybe") ?? null;
  return {
    email: CONTACT_EMAIL_FIELDS.map((k) => String(p[k] ?? "").split(";")[0].trim()).find((v) => v.includes("@")) ?? null,
    whatsapp: mobile ? mobile.number.replace(/\D/g, "") : null,
    // Para llamar: el celular y, si no hay, cualquier teléfono (E.164)
    phone: (mobile ?? good[0])?.number ?? null,
    linkedin: CONTACT_LINKEDIN_FIELDS.map((k) => p[k]).find(Boolean) ?? null, own: x.own,
    name: [p.firstname, p.lastname].filter(Boolean).join(" ") || `Contacto ${hsContactId}`, cargo: p.jobtitle || null,
    company: co?.properties.name ?? "",
    details,
  };
}

function contactDetails(p: Record<string, string | null>, hint: string | null): ContactDetail[] {
  const out: ContactDetail[] = [];
  const seen = new Set<string>();
  if (p.jobtitle) out.push({ label: "Cargo", value: p.jobtitle, kind: "text" });
  for (const k of CONTACT_EMAIL_FIELDS) for (const v of String(p[k] ?? "").split(";").map((x) => x.trim()).filter((x) => x.includes("@"))) {
    if (seen.has(v.toLowerCase())) continue;
    seen.add(v.toLowerCase());
    out.push({ label: FIELD_LABEL[k] ?? k, value: v, kind: "email", href: `mailto:${v}` });
  }
  // Cada campo de teléfono con su nombre (el mismo número en dos campos se muestra una vez)
  for (const k of DIAL_PHONE_PROPS) {
    const v = String(p[k] ?? "").trim();
    const d = v.replace(/\D/g, "");
    if (d.length < 8 || seen.has(d.slice(-9))) continue;
    seen.add(d.slice(-9));
    const e164 = classifyPhone(v, hint)?.number ?? (v.startsWith("+") ? `+${d}` : d);
    out.push({ label: FIELD_LABEL[k] ?? k, value: v, kind: "phone", href: `tel:${e164}`, e164, field: k });
  }
  for (const k of CONTACT_LINKEDIN_FIELDS) {
    const v = String(p[k] ?? "").trim();
    if (!v || seen.has(v.toLowerCase())) continue;
    seen.add(v.toLowerCase());
    out.push({ label: FIELD_LABEL[k] ?? k, value: v.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, ""), kind: "linkedin", href: /^https?:\/\//i.test(v) ? v : `https://${v}` });
  }
  const pais = p.pais_g || p.country;
  if (pais || p.city) out.push({ label: "Ubicación", value: [p.city, pais].filter(Boolean).join(", "), kind: "text" });
  return out;
}

// Validación de un teléfono del contacto por el SDR (ver phoneValidation.ts):
// se guarda por número y se escribe en «Validación - Número de teléfono» /
// «Validación - Teléfono Lemlist» si ese número está en esos campos del contacto.
export async function validatePhone(o: { clientId: string; sub: string | null; hsCompanyId: string; hsContactId: string; e164: string; status: PhoneStatus; by: string }): Promise<{ validation: PhoneValidation; hubspot: string | null }> {
  if (!/^\d+$/.test(o.hsCompanyId) || !/^\d+$/.test(o.hsContactId) || !/^\+\d{8,15}$/.test(o.e164)) throw new Error("Datos inválidos.");
  const x = await context(o.clientId, o.sub);
  const ofCo = (await batchAssociations("companies", "contacts", [o.hsCompanyId], x.token)).get(o.hsCompanyId) ?? [];
  if (!ofCo.includes(o.hsContactId)) throw new Error("El contacto no está asociado a esta empresa.");
  const [ct] = await batchRead("contacts", [o.hsContactId], ["country", "pais_g", ...DIAL_PHONE_PROPS], x.token);
  if (!ct) throw new Error("No se encontró el contacto en HubSpot.");
  const hint = countryFromText(ct.properties.pais_g || ct.properties.country);
  const tail = o.e164.replace(/\D/g, "").slice(-9);
  const hasNumber = DIAL_PHONE_PROPS.some((k) => String(ct.properties[k] ?? "").replace(/\D/g, "").slice(-9) === tail);
  if (!hasNumber) throw new Error("Ese número no está en el contacto.");
  const validation = await saveValidation(classifyPhone(o.e164, hint)?.number ?? o.e164, o.status, o.by);
  // HubSpot: solo los campos principales que tienen este número
  const props: Record<string, string> = {};
  for (const [field, prop] of Object.entries(HS_VALIDATION_PROPS)) {
    if (String(ct.properties[field] ?? "").replace(/\D/g, "").slice(-9) === tail) props[prop.name] = o.status;
  }
  let hubspot: string | null = null;
  if (Object.keys(props).length) {
    hubspot = await ensureHsValidationProps(x.token);
    if (!hubspot) {
      const r = await hsFetchWithRetry(`${HS}/crm/v3/objects/contacts/${o.hsContactId}`, { method: "PATCH", headers: hsHeaders(x.token), body: JSON.stringify({ properties: props }) });
      if (!r.ok) hubspot = r.status === 403 ? "HubSpot no dio permiso de escritura en contactos: la validación quedó solo en la app." : `HubSpot ${r.status}: la validación quedó solo en la app.`;
    }
  }
  return { validation, hubspot };
}
