import { hsFetchWithRetry, hsHeaders } from "@/lib/hubspot";
import { CO_ORDER, EXCLUDE } from "@/lib/radarAbm/dictionaries";
import { detectProperties, loadPropertyCatalog, normLabel, searchAll, type DetectedProperty } from "@/lib/radarAbm/server/hubspot";
import { effectiveProperties, hubspotTokenFor, loadClientSettings, loadRadarConfig, subAccounts, subMapping, universeMode, wishlistOnly } from "@/lib/radarAbm/server/store";
import { findMasterRow, readMasterClients } from "@/lib/radarAbm/server/masterClients";
import { readMasterPeople } from "@/lib/respuestasLemlist/directory";
import { makePersonResolver, readMaster } from "@/lib/celulasSdr/sheets";
import { resolveSdrKey } from "@/lib/sdrAnalytics";
import { readMonthCache, writeMonthCache } from "@/lib/celulasSdr/cache";
import { MEETING_EDITOR_EMAILS } from "@/lib/celulasSdr/editors";
import { supabaseAdmin } from "@/lib/supabase";
import { companyGroup } from "./compute";
import { HS, listMatches, listMembers, normTxt, sdrCompanyLists, type SdrList } from "./hsLists";

// Dashboard SDR → «Asignación de cuentas» (30-nov-2026, pedido de BullsEye):
// el KAM ve el universo de empresas de cada cliente leído en vivo de HubSpot
// (mismo universo de Pulso ABM: empresas con «Status de la asignación -
// <cliente>» o con el cliente como titular en «Cliente BullsEye Empresa»; solo
// wishlist en Nisum / Crossnet; sin los status excluidos) y, por defecto, las
// disponibles para asignar (sin SDR y sin gestión). Asignar escribe en HubSpot
// «SDR - <cliente>», y si la empresa no tenía status lo deja en «Asignada» y
// completa la fecha de asignación vacía. En el HubSpot propio del cliente
// (16-dic-2026, Simplex) también: además de la propiedad SDR, sus SDR se
// ordenan con listas «Empresas - <nombre>»; se leen para saber el SDR de cada
// empresa y al asignar la empresa pasa a la lista del SDR elegido (y sale de las
// de los otros SDR). Requiere en ese token escritura de empresas y listas.

export type KamAccount = { id: string; sub: string | null; name: string; writable: boolean; reason: string | null; portal: number; own?: boolean };
export type KamCompany = {
  hs: string; n: string; dom: string | null; st: string | null; sdr: string | null;
  pais: string | null; ind: string | null; asg: string | null; nct: number; last: string | null; created: string | null;
  free: boolean;   // disponible: sin SDR y sin gestión (sin status, Asignada o por gestionar)
};
export type KamSdrOption = { value: string; label: string; active: boolean };
export type KamUniverse = {
  at: string; account: KamAccount; companies: KamCompany[];
  sdrOptions: KamSdrOption[]; sdrLabel: string | null; statusLabel: string | null; warnings: string[];
};

const BULLSEYE_PORTAL = Number(process.env.HUBSPOT_PORTAL_ID || 25153925);
// Quién asigna (pedido de BullsEye 30-nov-2026): KAM (Ingri, Robin), las prospectoras
// (Gia, Javi, Nasly) y las líderes de célula (MEETING_EDITOR_EMAILS). KAM_ASSIGN_EMAILS reemplaza la lista base.
const DEFAULT_ASSIGNERS = [
  "ihincapie@bullseye-abm.com", "rarredondo@bullseye-abm.com",
  "gcondori@bullseye-abm.com", "jnazar@bullseye-abm.com", "nmoreno@bullseye-abm.com",
];
export function canAssign(email: string | null | undefined): boolean {
  const e = (email ?? "").trim().toLowerCase();
  if (!e) return false;
  const env = (process.env.KAM_ASSIGN_EMAILS ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  return [...(env.length ? env : DEFAULT_ASSIGNERS), ...MEETING_EDITOR_EMAILS].includes(e);
}

const canon = (s: string) => normLabel(s.replace(/\p{Extended_Pictographic}/gu, ""));
const compact = (x: string) => normLabel(x).replace(/ /g, "");
const labeler = (p: DetectedProperty | undefined) => {
  const m = new Map((p?.options ?? []).map((o) => [o.value, o.label]));
  return (v: string | null | undefined) => (v ? v.split(";").map((x) => m.get(x) ?? x).join("; ") : null);
};
const chileDay = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date());

// Clientes activos en la Maestra, con sus cuentas si comparten HubSpot (Nisum)
export async function listKamAccounts(): Promise<KamAccount[]> {
  const db = supabaseAdmin();
  const { data } = await db.from("clients").select("id, name, slug");
  const rows = await readMasterClients().catch(() => []);
  const active = ((data ?? []) as { id: string; name: string; slug: string | null }[])
    .filter((c) => findMasterRow(rows, c)?.active).sort((a, b) => a.name.localeCompare(b.name));
  const out: KamAccount[] = [];
  for (const c of active) {
    const s = await loadClientSettings(c.id).catch(() => null);
    const own = s?.hubspot_source === "client";
    const lifecycle = !!s && universeMode(s, c.name) === "client";
    const reason = !own && lifecycle ? "En este cliente el universo sale del ciclo de vida de HubSpot, no de una propiedad de asignación." : null;
    const subs = s ? subAccounts(s) : [];
    const portal = own ? await clientPortalId(c.id) : BULLSEYE_PORTAL;
    for (const sub of subs.length ? subs : [null]) out.push({ id: c.id, sub, name: sub || c.name, writable: !reason, reason, portal, ...(own ? { own: true } : {}) });
  }
  return out;
}

// Cuenta del HubSpot propio de un cliente (para los links); sin dato, 0 = sin link
async function clientPortalId(clientId: string): Promise<number> {
  try {
    const token = await hubspotTokenFor(clientId, "client");
    if (!token) return 0;
    const r = await fetch("https://api.hubapi.com/account-info/2026-09/details", { headers: { Authorization: `Bearer ${token}` } });
    if (!r.ok) return 0;
    const id = Number((await r.json())?.portalId);
    return Number.isFinite(id) && id > 0 ? id : 0;
  } catch { return 0; }
}

type Ctx = { token: string | undefined; P: Record<string, DetectedProperty>; name: string; settings: Awaited<ReturnType<typeof loadClientSettings>>; uniCo: { name: string } | null; uniOpt: string | null };
async function ctx(clientId: string, sub: string | null): Promise<Ctx> {
  const { data: client } = await supabaseAdmin().from("clients").select("id, name").eq("id", clientId).maybeSingle();
  if (!client) throw new Error("Cliente no encontrado");
  const [cfg, settings] = await Promise.all([loadRadarConfig(), loadClientSettings(clientId)]);
  const token = await hubspotTokenFor(clientId, settings.hubspot_source);
  const { catalog } = await loadPropertyCatalog(token);
  const mapping = sub ? subMapping(cfg, settings, sub) : effectiveProperties(cfg, settings);
  const P = Object.fromEntries(detectProperties(mapping, catalog, sub || client.name).map((d) => [d.key, d]));
  // Titular de la cuenta (mismo criterio que el sync de Pulso)
  const uniCo = (catalog.companies ?? []).find((x) => x.name === (settings.properties?.universeCompanyClient || "cliente_bullseye_empresa")) ?? null;
  const c = compact((sub ? "" : (settings.hubspot_client_value ?? "").trim()) || sub || client.name);
  const opt = (uniCo?.options ?? []).find((o) => compact(o.label) === c || compact(o.value) === c)
    ?? (c.length >= 4 ? (uniCo?.options ?? []).find((o) => { const l = compact(o.label); return l.length >= 4 && (l.startsWith(c) || c.startsWith(l)); }) : undefined);
  return { token, P, name: client.name, settings, uniCo: uniCo && opt ? { name: uniCo.name } : null, uniOpt: opt?.value ?? null };
}

export async function loadKamUniverse(account: KamAccount): Promise<KamUniverse> {
  const x = await ctx(account.id, account.sub);
  const warnings: string[] = [];
  const statusProp = x.P.companyStatus?.property ?? null, sdrProp = x.P.companySdr?.property ?? null;
  if (!statusProp) throw new Error("No se encontró la propiedad «Status de la asignación» de este cliente en HubSpot.");
  const own = x.settings.hubspot_source === "client";
  // HubSpot propio del cliente: listas «Empresas - <SDR>» → SDR de cada empresa
  const listSdr = new Map<string, string>();
  let lists: SdrList[] | null = null;
  if (own) {
    lists = await sdrCompanyLists(x.token).catch(() => null);
    if (!lists) warnings.push("No se pudieron leer las listas de HubSpot del cliente (falta el permiso crm.lists.read en su token): el SDR sale solo de la propiedad.");
    else await Promise.all(lists.map(async (l) => { for (const id of (await listMembers(l.listId, x.token).catch(() => null)) ?? []) if (!listSdr.has(id)) listSdr.set(id, l.who); }));
  }
  if (!sdrProp && !(own && lists)) warnings.push("No se encontró la propiedad «SDR - <cliente>»: no se puede asignar.");
  const prop = (k: string) => x.P[k]?.property ?? null;
  const wl = wishlistOnly(x.settings, x.name) ? prop("companyWishlist") : null;
  const props = Array.from(new Set(["name", "domain", "pais_g", "country", "industry", "createdate", "num_associated_contacts", "hs_last_sales_activity_timestamp", "notes_last_contacted",
    statusProp, ...[sdrProp, prop("companyIndustry"), prop("companyCountry"), prop("companyAssignedAt"), wl, x.uniCo?.name].filter(Boolean) as string[]]));
  // Universo: con status de asignación, o con el cliente como titular (aún sin status)
  const groups: unknown[] = [{ filters: [{ propertyName: statusProp, operator: "HAS_PROPERTY" }] }];
  if (x.uniCo && x.uniOpt) groups.push({ filters: [{ propertyName: x.uniCo.name, operator: "IN", values: [x.uniOpt] }] });
  const raw = await searchAll("companies", groups, props, x.token);
  if (raw.length >= 10_000) warnings.push("HubSpot entrega hasta 10.000 empresas por búsqueda: puede faltar parte del universo.");
  const official = CO_ORDER.filter((s) => s !== "CONV");
  const cfg = await loadRadarConfig();
  const canonMap = new Map(official.map((o) => [canon(o), o]));
  for (const [from, to] of Object.entries(cfg.companyAliases ?? {})) canonMap.set(canon(from), to);
  const stL = labeler(x.P.companyStatus), sdrL = labeler(x.P.companySdr), wlL = labeler(x.P.companyWishlist);
  const indL = labeler(x.P.companyIndustry), paisL = labeler(x.P.companyCountry);
  const companies: KamCompany[] = [];
  let outWl = 0;
  for (const r of raw) {
    const p = r.properties;
    if (x.uniCo && x.uniOpt && !(p[x.uniCo.name] ?? "").split(";").map((s) => s.trim()).includes(x.uniOpt)) continue;
    if (wl && !["si", "yes", "true", "1"].includes(normLabel(wlL(p[wl]) ?? ""))) { outWl++; continue; }
    const label = (stL(p[statusProp]) ?? "").trim();
    const st = label ? canonMap.get(canon(label)) ?? label : null;
    if (st === EXCLUDE) continue;
    const sdr = (sdrProp ? (sdrL(p[sdrProp]) ?? "").trim() || null : null) ?? listSdr.get(r.id) ?? null;
    const g = st ? companyGroup(st) : "por_gestionar";
    const ap = prop("companyAssignedAt");
    companies.push({
      hs: r.id, n: p.name || `Empresa ${r.id}`, dom: p.domain ?? null, st, sdr,
      pais: (prop("companyCountry") ? paisL(p[prop("companyCountry")!]) : null) || p.pais_g || p.country || null,
      ind: (prop("companyIndustry") ? indL(p[prop("companyIndustry")!]) : null) || p.industry || null,
      asg: ap ? (p[ap] ?? null) : null, nct: Number(p.num_associated_contacts ?? 0) || 0,
      last: p.hs_last_sales_activity_timestamp || p.notes_last_contacted || null, created: p.createdate ?? null,
      free: !sdr && g === "por_gestionar",
    });
  }
  if (wl && outWl) warnings.push(`${outWl} empresa${outWl === 1 ? "" : "s"} fuera de la wishlist no se muestra${outWl === 1 ? "" : "n"} (en este cliente solo se trabaja la wishlist).`);
  if (own && lists) warnings.push(lists.length
    ? `HubSpot propio del cliente: el SDR de cada empresa sale de la propiedad SDR o, si está vacía, de sus listas (${lists.map((l) => `«${l.name}»`).join(", ")}). Al asignar, la empresa pasa a la lista «Empresas - <SDR>» del elegido.`
    : "HubSpot propio del cliente: no hay listas «Empresas - <SDR>»; al asignar se crea la del SDR elegido.");
  return { at: new Date().toISOString(), account, companies, sdrOptions: await sdrOptions(x), sdrLabel: x.P.companySdr?.propLabel ?? null, statusLabel: x.P.companyStatus?.propLabel ?? null, warnings };
}

// Opciones de «SDR - <cliente>» (si es desplegable) o, si es texto, los SDR activos de la Maestra
async function sdrOptions(x: Ctx): Promise<KamSdrOption[]> {
  const people = await readMasterPeople().catch(() => []);
  const activeKeys = new Set(people.filter((p) => p.active).map((p) => resolveSdrKey(p.name)));
  const spreadsheetId = process.env.GOOGLE_SHEETS_MEETINGS_ID;
  const resolve = spreadsheetId ? makePersonResolver((await readMaster(spreadsheetId, []).catch(() => ({ people: [] }))).people) : null;
  const keyOf = (label: string) => resolveSdrKey(resolve ? resolve(label).name : label);
  const opts = (x.P.companySdr?.options ?? []).filter((o) => o.label?.trim());
  if (opts.length) return opts.map((o) => ({ value: o.value, label: o.label, active: activeKeys.has(keyOf(o.label)) }))
    .sort((a, b) => Number(b.active) - Number(a.active) || a.label.localeCompare(b.label));
  return people.filter((p) => p.active).map((p) => ({ value: p.name, label: p.name, active: true })).sort((a, b) => a.label.localeCompare(b.label));
}

export type AssignResult = { updated: number; statusSet: number; dateSet: number; errors: string[]; list?: string | null; listAdded?: number };
export async function assignCompanies(account: KamAccount, hsIds: string[], sdrValue: string, by: string): Promise<AssignResult> {
  if (!account.writable) throw new Error(account.reason ?? "No se puede asignar en este cliente.");
  const ids = Array.from(new Set(hsIds.filter((i) => /^\d+$/.test(i)))).slice(0, 500);
  if (!ids.length) throw new Error("Elige al menos una empresa.");
  const x = await ctx(account.id, account.sub);
  const sdrProp = x.P.companySdr?.property, statusProp = x.P.companyStatus?.property;
  const own = x.settings.hubspot_source === "client";
  if (!sdrProp && !own) throw new Error("No se encontró la propiedad «SDR - <cliente>» de este cliente.");
  const opts = x.P.companySdr?.options ?? [];
  if (sdrProp && opts.length && !opts.some((o) => o.value === sdrValue)) throw new Error("Ese SDR no es una opción de la propiedad en HubSpot.");
  if (!sdrValue.trim()) throw new Error("Elige un SDR.");
  const sdrLabel = opts.find((o) => o.value === sdrValue)?.label ?? sdrValue;
  // Valores actuales: status vacío → «Asignada»; fecha de asignación vacía → hoy
  const asignada = (x.P.companyStatus?.options ?? []).find((o) => canon(o.label) === "asignada")?.value ?? null;
  const dateProp = x.P.companyAssignedAt?.property ?? null;
  const current = await searchAllByIds(ids, [statusProp, dateProp].filter(Boolean) as string[], x.token);
  const today = chileDay();
  const res: AssignResult = { updated: 0, statusSet: 0, dateSet: 0, errors: [] };
  for (let i = 0; i < ids.length; i += 100) {
    const inputs = ids.slice(i, i + 100).map((id) => {
      const cur = current.get(id) ?? {};
      const properties: Record<string, string> = sdrProp ? { [sdrProp]: sdrValue } : {};
      if (statusProp && asignada && !cur[statusProp]) { properties[statusProp] = asignada; res.statusSet++; }
      if (dateProp && !cur[dateProp]) { properties[dateProp] = today; res.dateSet++; }
      return { id, properties };
    });
    if (inputs.every((inp) => !Object.keys(inp.properties).length)) { res.updated += inputs.length; continue; }
    const r = await hsFetchWithRetry("https://api.hubapi.com/crm/objects/2026-09/companies/batch/update", { method: "POST", headers: hsHeaders(x.token), body: JSON.stringify({ inputs }) });
    if (!r.ok) {
      const t = await r.text().catch(() => "");
      res.errors.push(r.status === 403 ? "HubSpot no dio permiso de escritura (falta crm.objects.companies.write en el token)." : `HubSpot ${r.status}: ${t.slice(0, 200)}`);
      continue;
    }
    res.updated += inputs.length;
  }
  // HubSpot propio del cliente: la empresa pasa a la lista «Empresas - <SDR>» del elegido
  if (own) {
    const lists = await sdrCompanyLists(x.token).catch(() => null);
    if (!lists) res.errors.push("No se pudieron leer las listas del HubSpot del cliente (falta crm.lists.read): la empresa no se movió de lista.");
    else {
      let target = lists.find((l) => normTxt(l.who) === normTxt(sdrLabel)) ?? lists.find((l) => listMatches(l, sdrLabel));
      if (!target) {
        // se crea con el primer nombre, como las que ya usa el cliente («Empresas - Ignacio»)
        const first = sdrLabel.trim().split(/\s+/)[0];
        const name = `Empresas - ${first.charAt(0).toUpperCase()}${first.slice(1)}`;
        const r = await hsFetchWithRetry(`${HS}/crm/lists/2026-09`, { method: "POST", headers: hsHeaders(x.token), body: JSON.stringify({ name, objectTypeId: "0-2", processingType: "MANUAL" }) });
        if (r.ok) { const l = (await r.json()).list; target = { listId: String(l.listId), name, who: first, processingType: "MANUAL" }; }
        else res.errors.push(r.status === 403 ? `No se pudo crear la lista «${name}» (falta crm.lists.write en el token del cliente).` : `No se pudo crear la lista «${name}» (HubSpot ${r.status}).`);
      }
      if (target) {
        if (target.processingType === "DYNAMIC") res.errors.push(`La lista «${target.name}» es activa (dinámica): HubSpot no deja agregar empresas a mano.`);
        else {
          for (let i = 0; i < ids.length; i += 250) {
            const r = await hsFetchWithRetry(`${HS}/crm/lists/2026-09/${target.listId}/memberships/add`, { method: "PUT", headers: hsHeaders(x.token), body: JSON.stringify(ids.slice(i, i + 250)) });
            if (r.ok) res.listAdded = (res.listAdded ?? 0) + ids.slice(i, i + 250).length;
            else { res.errors.push(r.status === 403 ? "HubSpot no dio permiso para editar listas (falta crm.lists.write en el token del cliente)." : `Lista «${target.name}»: HubSpot ${r.status}.`); break; }
          }
          res.list = target.name;
          // sale de las listas de los otros SDR (reasignación)
          if (res.listAdded) for (const l of lists) if (l.listId !== target.listId && l.processingType !== "DYNAMIC")
            await hsFetchWithRetry(`${HS}/crm/lists/2026-09/${l.listId}/memberships/remove`, { method: "PUT", headers: hsHeaders(x.token), body: JSON.stringify(ids) }).catch(() => null);
        }
      }
    }
  }
  // Trazabilidad: quién asignó qué y cuándo (últimas 500 por cuenta)
  const key = `kam_asignacion:log:${account.id}:${account.sub ?? "-"}`;
  const log = ((await readMonthCache<{ at: string; by: string; sdr: string; ids: string[] }[]>(key)) ?? []).slice(-499);
  log.push({ at: new Date().toISOString(), by, sdr: sdrLabel, ids });
  await writeMonthCache(key, log, 3 * 365 * 86_400_000).catch(() => {});
  return res;
}

export async function assignLog(account: KamAccount) {
  return (await readMonthCache<{ at: string; by: string; sdr: string; ids: string[] }[]>(`kam_asignacion:log:${account.id}:${account.sub ?? "-"}`)) ?? [];
}

async function searchAllByIds(ids: string[], props: string[], token?: string) {
  const out = new Map<string, Record<string, string | null>>();
  if (!props.length) return out;
  for (let i = 0; i < ids.length; i += 100) {
    const r = await hsFetchWithRetry("https://api.hubapi.com/crm/objects/2026-09/companies/batch/read", { method: "POST", headers: hsHeaders(token), body: JSON.stringify({ properties: props, inputs: ids.slice(i, i + 100).map((id) => ({ id })) }) });
    if (!r.ok) continue;
    for (const row of ((await r.json()).results ?? []) as { id: string; properties: Record<string, string | null> }[]) out.set(row.id, row.properties);
  }
  return out;
}
