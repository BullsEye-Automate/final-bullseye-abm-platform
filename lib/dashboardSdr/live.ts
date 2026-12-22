import { CO_ORDER, CT_ORDER, EXCLUDE } from "@/lib/radarAbm/dictionaries";
import { batchAssociations, batchRead, detectProperties, loadPropertyCatalog, normLabel, searchAll, type DetectedProperty } from "@/lib/radarAbm/server/hubspot";
import { CONTACT_EMAIL_FIELDS, CONTACT_LINKEDIN_FIELDS, CONTACT_PHONE_FIELDS } from "@/lib/hubspotContactFields";
import { effectiveProperties, hubspotTokenFor, loadClientSettings, loadRadarConfig, subMapping, universeMode, wishlistOnly } from "@/lib/radarAbm/server/store";
import { supabaseAdmin } from "@/lib/supabase";
import { makePersonResolver, readMaster } from "@/lib/celulasSdr/sheets";
import { resolveSdrKey } from "@/lib/sdrAnalytics";
import type { SdrContact, SdrSlice } from "./types";
import { listMatches, listMembers, sdrCompanyLists } from "./hsLists";

// Dashboard SDR → «Mis listas» en vivo (26-nov-2026, pedido de BullsEye: con
// la licencia de HubSpot las listas son estáticas y el informe de Pulso ABM
// se sincroniza una vez al día, a veces con días de atraso). Lee en el momento
// de HubSpot las empresas del SDR en cada cliente de su cartera: empresas con
// "Status de la asignación - <cliente>" y "SDR - <cliente>" con valor, con los
// mismos filtros del universo de Pulso (titular "Cliente BullsEye Empresa",
// solo wishlist en Nisum / Crossnet, status excluidos de La Biblia). Solo
// lectura.

export type LiveCompany = { hs: string; n: string; st: string; pais?: string };
export type LiveClient = { ok: true; rows: LiveCompany[] } | { ok: false; error: string };
export type LiveResponse = { at: string; clients: Record<string, LiveClient> };

const canon = (s: string) => normLabel(s.replace(/\p{Extended_Pictographic}/gu, ""));
const compact = (x: string) => normLabel(x).replace(/ /g, "");
const labeler = (p: DetectedProperty | undefined) => {
  const m = new Map((p?.options ?? []).map((o) => [o.value, o.label]));
  return (v: string | null | undefined) => (v ? v.split(";").map((x) => m.get(x) ?? x).join("; ") : null);
};

export async function liveCompanies(sdrKey: string, accts: SdrSlice["accts"]): Promise<LiveResponse> {
  const spreadsheetId = process.env.GOOGLE_SHEETS_MEETINGS_ID;
  if (!spreadsheetId) throw new Error("GOOGLE_SHEETS_MEETINGS_ID no configurado");
  const master = await readMaster(spreadsheetId, []);
  const resolvePerson = makePersonResolver(master.people);
  const isMine = (raw: string | null) => !!raw?.trim() && resolveSdrKey(resolvePerson(raw.trim()).name) === sdrKey;
  // Nombre del SDR (para sus listas «Empresas - <nombre>» en HubSpot propios de clientes, ej. Simplex)
  const sdrName = master.people.find((pp) => resolveSdrKey(pp.name) === sdrKey)?.name ?? null;
  const cfg = await loadRadarConfig();
  const official = CO_ORDER.filter((s) => s !== "CONV");
  const canonMap = new Map(official.map((o) => [canon(o), o]));
  for (const [from, to] of Object.entries(cfg.companyAliases ?? {})) canonMap.set(canon(from), to);
  const db = supabaseAdmin();
  const ids = Array.from(new Set(Object.values(accts).map((a) => a.id)));
  const { data: rows } = await db.from("clients").select("id, name").in("id", ids);
  const nameOf = new Map((rows ?? []).map((r: { id: string; name: string }) => [r.id, r.name]));

  const out: LiveResponse = { at: new Date().toISOString(), clients: {} };
  // De a uno: comparten el freno de búsquedas de HubSpot (~3 req/s)
  for (const [client, a] of Object.entries(accts)) {
    try {
      const name = nameOf.get(a.id) ?? client;
      const settings = await loadClientSettings(a.id);
      if (universeMode(settings, name) === "client") { out.clients[client] = { ok: false, error: "En este cliente el status sale del ciclo de vida de HubSpot: se muestra el informe de Pulso." }; continue; }
      const token = await hubspotTokenFor(a.id, settings.hubspot_source);
      const { catalog } = await loadPropertyCatalog(token);
      const mapping = a.sub ? subMapping(cfg, settings, a.sub) : effectiveProperties(cfg, settings);
      const P = Object.fromEntries(detectProperties(mapping, catalog, a.sub || name).map((d) => [d.key, d]));
      const statusProp = P.companyStatus?.property, sdrProp = P.companySdr?.property;
      const own = settings.hubspot_source === "client";
      // HubSpot propio del cliente: también sus listas «Empresas - <SDR>» (16-dic-2026, Simplex)
      let listIds: Set<string> | null = null;
      if (own && sdrName) {
        const lists = await sdrCompanyLists(token).catch(() => null);
        const mine = (lists ?? []).filter((l) => listMatches(l, sdrName));
        if (mine.length) { listIds = new Set(); for (const l of mine) for (const id of (await listMembers(l.listId, token).catch(() => null)) ?? []) listIds.add(id); }
      }
      if (!statusProp || (!sdrProp && !listIds)) { out.clients[client] = { ok: false, error: "No se encontró la propiedad de status o de SDR de este cliente en HubSpot." }; continue; }
      // Titular de la cuenta (mismo criterio que el sync de Pulso)
      const uniCo = (catalog.companies ?? []).find((x) => x.name === (settings.properties?.universeCompanyClient || "cliente_bullseye_empresa"));
      const uniValue = (a.sub ? "" : (settings.hubspot_client_value ?? "").trim()) || a.sub || name;
      const c = compact(uniValue);
      const opt = (uniCo?.options ?? []).find((o) => compact(o.label) === c || compact(o.value) === c)
        ?? (c.length >= 4 ? (uniCo?.options ?? []).find((o) => { const l = compact(o.label); return l.length >= 4 && (l.startsWith(c) || c.startsWith(l)); }) : undefined);
      const wl = wishlistOnly(settings, name) ? P.companyWishlist?.property : null;
      const props = ["name", statusProp, ...(sdrProp ? [sdrProp] : []), "pais_g", "country", ...(uniCo && opt ? [uniCo.name] : []), ...(wl ? [wl] : [])];
      const raw = sdrProp ? await searchAll("companies", [{ filters: [{ propertyName: statusProp, operator: "HAS_PROPERTY" }, { propertyName: sdrProp, operator: "HAS_PROPERTY" }] }], props, token) : [];
      if (listIds?.size) {
        const have = new Set(raw.map((r) => r.id));
        const extra = Array.from(listIds).filter((id) => !have.has(id));
        if (extra.length) raw.push(...(await batchRead("companies", extra.slice(0, 2000), props, token)));
      }
      const stLabel = labeler(P.companyStatus), sdrLabel = labeler(P.companySdr), wlLabel = labeler(P.companyWishlist);
      const list: LiveCompany[] = [];
      for (const r of raw) {
        const p = r.properties;
        const sdrVal = sdrProp ? sdrLabel(p[sdrProp]) : null;
        // con SDR en la propiedad manda la propiedad; vacía, la lista del SDR
        if (sdrVal?.trim() ? !isMine(sdrVal) : !listIds?.has(r.id)) continue;
        if (uniCo && opt && !(p[uniCo.name] ?? "").split(";").map((x) => x.trim()).includes(opt.value)) continue;
        if (wl && !["si", "yes", "true", "1"].includes(normLabel(wlLabel(p[wl]) ?? ""))) continue;
        const label = (stLabel(p[statusProp]) ?? "").trim() || (listIds?.has(r.id) ? "Asignada" : "");
        if (!label) continue;
        const st = canonMap.get(canon(label)) ?? label;
        if (st === EXCLUDE) continue;
        list.push({ hs: r.id, n: p.name || `Empresa ${r.id}`, st, ...(p.pais_g || p.country ? { pais: (p.pais_g || p.country)! } : {}) });
      }
      out.clients[client] = { ok: true, rows: list };
    } catch (e) {
      out.clients[client] = { ok: false, error: (e as Error).message || "Error leyendo HubSpot" };
    }
  }
  return out;
}

// ── Contactos en vivo de las empresas «nuevas» (1-dic-2026, pedido de
// BullsEye: en TD Synnex las empresas recién asignadas aparecían sin
// contactos hasta el próximo sync de Pulso). Para las empresas que aún no
// están en el informe se leen de HubSpot sus contactos asociados con la misma
// regla de Pulso: «Cliente BullsEye» = el cliente (si la propiedad y la
// opción existen en ese HubSpot) o con «Asignación BullsEye por llamar» con
// valor; fuera los de otro cliente y los con status «Excluir del informe».
// Sin status de asignación quedan «Por gestionar». Solo lectura; nunca se
// devuelven teléfonos ni correos, solo si los tiene.
export type LiveContactsResponse = { at: string; contacts: SdrContact[]; errors: Record<string, string> };
const MAX_LIVE_COMPANIES = 150;

export async function liveContacts(accts: SdrSlice["accts"], wanted: Record<string, { hs: string; n: string; id: string }[]>): Promise<LiveContactsResponse> {
  const cfg = await loadRadarConfig();
  const ctCanon = new Map(CT_ORDER.map((o) => [canon(o), o]));
  for (const [from, to] of Object.entries(cfg.contactAliases ?? {})) ctCanon.set(canon(from), to);
  const db = supabaseAdmin();
  const ids = Array.from(new Set(Object.values(accts).map((a) => a.id)));
  const { data: rows } = await db.from("clients").select("id, name").in("id", ids);
  const nameOf = new Map((rows ?? []).map((r: { id: string; name: string }) => [r.id, r.name]));
  const out: LiveContactsResponse = { at: new Date().toISOString(), contacts: [], errors: {} };
  let budget = MAX_LIVE_COMPANIES;
  for (const [client, cos] of Object.entries(wanted)) {
    const a = accts[client];
    if (!a || !cos.length || budget <= 0) continue;
    const list = cos.slice(0, budget);
    budget -= list.length;
    try {
      const name = nameOf.get(a.id) ?? client;
      const settings = await loadClientSettings(a.id);
      const token = await hubspotTokenFor(a.id, settings.hubspot_source);
      const { catalog } = await loadPropertyCatalog(token);
      const mapping = a.sub ? subMapping(cfg, settings, a.sub) : effectiveProperties(cfg, settings);
      const P = Object.fromEntries(detectProperties(mapping, catalog, a.sub || name).map((d) => [d.key, d]));
      const statusProp = P.contactStatus?.property ?? null;
      const stLabel = labeler(P.contactStatus);
      // Titular del contacto («Cliente BullsEye»), mismo criterio que el sync de Pulso
      const uniCt = (catalog.contacts ?? []).find((x) => x.name === (settings.properties?.universeContactClient || "cliente_bullseye"));
      const uniValue = (a.sub ? "" : (settings.hubspot_client_value ?? "").trim()) || a.sub || name;
      const c = compact(uniValue);
      const opt = (uniCt?.options ?? []).find((o) => compact(o.label) === c || compact(o.value) === c)
        ?? (c.length >= 4 ? (uniCt?.options ?? []).find((o) => { const l = compact(o.label); return l.length >= 4 && (l.startsWith(c) || c.startsWith(l)); }) : undefined);
      const byClient = !!uniCt && !!opt;
      const ctNames = new Set((catalog.contacts ?? []).map((x) => x.name));
      const phoneProps = CONTACT_PHONE_FIELDS.filter((x) => ctNames.has(x));
      const emailProps = CONTACT_EMAIL_FIELDS.filter((x) => ctNames.has(x));
      const linkedinProps = CONTACT_LINKEDIN_FIELDS.filter((x) => ctNames.has(x));
      const assoc = await batchAssociations("companies", "contacts", list.map((x) => x.hs), token);
      const coOf = new Map<string, { hs: string; n: string; id: string }>();
      const byHs = new Map(list.map((x) => [x.hs, x]));
      for (const [co, cts] of assoc) for (const ct of cts) if (!coOf.has(ct) && byHs.has(co)) coOf.set(ct, byHs.get(co)!);
      if (!coOf.size) continue;
      const props = Array.from(new Set(["firstname", "lastname", "email", "jobtitle", "notes_next_activity_date", ...(statusProp ? [statusProp] : []), ...(uniCt ? [uniCt.name] : []), ...phoneProps, ...emailProps, ...linkedinProps]));
      const raw = await batchRead("contacts", Array.from(coOf.keys()), props, token);
      for (const r of raw) {
        const p = r.properties as Record<string, string | null>;
        const owners = (uniCt ? p[uniCt.name] ?? "" : "").split(";").map((x) => x.trim()).filter(Boolean);
        const mine = byClient && owners.includes(opt!.value);
        if (byClient && owners.length && !mine) continue; // contacto de otro cliente
        const label = (stLabel(statusProp ? p[statusProp] : null) ?? "").trim();
        const st = label ? (ctCanon.get(canon(label)) ?? label) : "";
        if (st === EXCLUDE) continue;
        if (!st && !mine) continue;
        const co = coOf.get(r.id)!;
        const next = (p.notes_next_activity_date ?? "").slice(0, 10);
        out.contacts.push({
          id: `${client}:${r.id}`, hs: r.id, co: co.id, con: co.n, c: client,
          n: [p.firstname, p.lastname].filter(Boolean).join(" ").trim() || p.email || `Contacto ${r.id}`,
          cargo: p.jobtitle ?? "", st: st || "Por gestionar",
          ...(next ? { next } : {}),
          ph: phoneProps.some((x) => (p[x] ?? "").replace(/\D/g, "").length >= 7) ? 1 : 0,
          ml: emailProps.some((x) => /@/.test(p[x] ?? "")) ? 1 : 0,
          lk: linkedinProps.some((x) => /linkedin\.com/i.test(p[x] ?? "")) ? 1 : 0,
        });
      }
    } catch (e) {
      out.errors[client] = (e as Error).message || "Error leyendo HubSpot";
    }
  }
  return out;
}

// ── Status en vivo de los contactos del informe (2-dic-2026, pedido de
// BullsEye: en Noventiq Angelo Rivera salía «No Contestó» y en HubSpot su
// «Asignación BullsEye por llamar - Noventiq» decía «Por llamar»). El status de
// cada contacto es SOLO la propiedad de asignación del cliente que se trabaja
// (la de su cuenta en HubSpot), leída en el momento; nunca uno inferido por
// actividad ni el de otro cliente. Vacía = «Por gestionar». Si en un cliente
// no se encuentra la propiedad o HubSpot falla, ese cliente queda con el
// status del informe de Pulso y se avisa.
export type LiveContactStatusResponse = { at: string; statuses: Record<string, Record<string, string>>; errors: Record<string, string> };
const MAX_LIVE_STATUS = 4000;

export async function liveContactStatuses(accts: SdrSlice["accts"], contacts: Pick<SdrContact, "c" | "hs">[]): Promise<LiveContactStatusResponse> {
  const cfg = await loadRadarConfig();
  const ctCanon = new Map(CT_ORDER.map((o) => [canon(o), o]));
  for (const [from, to] of Object.entries(cfg.contactAliases ?? {})) ctCanon.set(canon(from), to);
  const db = supabaseAdmin();
  const ids = Array.from(new Set(Object.values(accts).map((a) => a.id)));
  const { data: rows } = await db.from("clients").select("id, name").in("id", ids);
  const nameOf = new Map((rows ?? []).map((r: { id: string; name: string }) => [r.id, r.name]));
  const byClient = new Map<string, Set<string>>();
  let n = 0;
  for (const k of contacts) {
    if (!accts[k.c] || !/^\d+$/.test(k.hs) || n >= MAX_LIVE_STATUS) continue;
    const s = byClient.get(k.c) ?? new Set<string>();
    if (!s.has(k.hs)) { s.add(k.hs); n++; }
    byClient.set(k.c, s);
  }
  const out: LiveContactStatusResponse = { at: new Date().toISOString(), statuses: {}, errors: {} };
  for (const [client, hsIds] of byClient) {
    const a = accts[client];
    try {
      const name = nameOf.get(a.id) ?? client;
      const settings = await loadClientSettings(a.id);
      if (universeMode(settings, name) === "client") continue; // status por ciclo de vida: manda Pulso
      const token = await hubspotTokenFor(a.id, settings.hubspot_source);
      const { catalog } = await loadPropertyCatalog(token);
      const mapping = a.sub ? subMapping(cfg, settings, a.sub) : effectiveProperties(cfg, settings);
      const P = Object.fromEntries(detectProperties(mapping, catalog, a.sub || name).map((d) => [d.key, d]));
      const statusProp = P.contactStatus?.property ?? null;
      if (!statusProp) { out.errors[client] = "No se encontró «Asignación BullsEye por llamar» de este cliente en HubSpot."; continue; }
      const stLabel = labeler(P.contactStatus);
      const raw = await batchRead("contacts", Array.from(hsIds), [statusProp], token);
      const map: Record<string, string> = {};
      for (const r of raw) {
        const label = (stLabel(r.properties[statusProp]) ?? "").trim();
        const st = label ? (ctCanon.get(canon(label)) ?? label) : "Por gestionar";
        if (st === EXCLUDE) continue;
        map[r.id] = st;
      }
      out.statuses[client] = map;
    } catch (e) {
      out.errors[client] = (e as Error).message || "Error leyendo HubSpot";
    }
  }
  return out;
}
