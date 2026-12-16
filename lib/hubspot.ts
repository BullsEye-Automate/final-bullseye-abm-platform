const HS = "https://api.hubapi.com";

// token: HubSpot de un cliente (client_configs.hubspot_access_token); sin
// token se usa el HubSpot de BullsEye.
export function hsHeaders(token?: string) {
  return {
    Authorization: `Bearer ${token || process.env.HUBSPOT_ACCESS_TOKEN}`,
    "Content-Type": "application/json",
  };
}

export function norm(s: string) {
  return s.toLowerCase().replace(/\s+/g, "").replace(/[^a-z0-9]/g, "");
}

export async function searchHSCompany(name: string): Promise<string | null> {
  const res = await fetch(`${HS}/crm/objects/2026-09/companies/search`, {
    method: "POST",
    headers: hsHeaders(),
    body: JSON.stringify({
      filterGroups: [{ filters: [{ propertyName: "name", operator: "EQ", value: name }] }],
      limit: 1,
    }),
  });
  if (!res.ok) return null;
  const d = await res.json();
  return d.results?.[0]?.id ?? null;
}

export async function searchHSCompanyByDomain(domain: string): Promise<string | null> {
  const res = await fetch(`${HS}/crm/objects/2026-09/companies/search`, {
    method: "POST",
    headers: hsHeaders(),
    body: JSON.stringify({
      filterGroups: [{ filters: [{ propertyName: "domain", operator: "EQ", value: domain }] }],
      limit: 1,
    }),
  });
  if (!res.ok) return null;
  const d = await res.json();
  return d.results?.[0]?.id ?? null;
}

export async function searchHSCompanyByBullseyeId(companyId: string): Promise<string | null> {
  const res = await fetch(`${HS}/crm/objects/2026-09/companies/search`, {
    method: "POST",
    headers: hsHeaders(),
    body: JSON.stringify({
      filterGroups: [{ filters: [{ propertyName: "bullseye_company_id", operator: "EQ", value: companyId }] }],
      limit: 1,
    }),
  });
  if (!res.ok) return null;
  const d = await res.json();
  return d.results?.[0]?.id ?? null;
}

export type HSCompanyRecord = {
  id: string;
  properties: {
    name?: string;
    bullseye_company_id?: string;
    createdate?: string;
    hs_object_source_label?: string;
  };
};

export async function listAllHSCompanies(
  properties: string[] = ["name", "bullseye_company_id", "createdate", "hs_object_source_label"]
): Promise<HSCompanyRecord[]> {
  const all: HSCompanyRecord[] = [];
  let after: string | undefined;
  let pages = 0;
  const MAX_PAGES = 300; // hasta 30k empresas, suficiente margen de seguridad

  do {
    const url = new URL(`${HS}/crm/objects/2026-09/companies`);
    url.searchParams.set("limit", "100");
    url.searchParams.set("properties", properties.join(","));
    if (after) url.searchParams.set("after", after);

    const res = await fetch(url.toString(), { headers: hsHeaders() });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`HubSpot ${res.status} listando empresas: ${text.slice(0, 300)}`);
    }
    const data = await res.json();
    all.push(...(data.results ?? []));
    after = data.paging?.next?.after;
    pages++;
  } while (after && pages < MAX_PAGES);

  return all;
}

// Fusiona objectIdToMerge dentro de primaryId (HubSpot mueve asociaciones/contactos
// al primario y archiva el duplicado). No se puede deshacer.
export async function mergeHSCompanies(primaryId: string, mergeId: string): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch(`${HS}/crm/objects/2026-09/companies/merge`, {
    method: "POST",
    headers: hsHeaders(),
    body: JSON.stringify({ primaryObjectId: primaryId, objectIdToMerge: mergeId }),
  });
  if (res.ok) return { ok: true };
  const text = await res.text().catch(() => "");
  return { ok: false, error: text.slice(0, 300) };
}

export async function upsertHSCompany(
  props: Record<string, string | number | null | undefined>,
  existingId?: string | null
): Promise<string | null> {
  const clean = Object.fromEntries(Object.entries(props).filter(([, v]) => v != null && v !== ""));
  if (existingId) {
    const res = await fetch(`${HS}/crm/objects/2026-09/companies/${existingId}`, {
      method: "PATCH", headers: hsHeaders(), body: JSON.stringify({ properties: clean }),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      console.warn(`[hs] PATCH company ${existingId} → ${res.status}: ${txt.slice(0, 200)}`);
      return null;
    }
    return existingId;
  }
  const res = await fetch(`${HS}/crm/objects/2026-09/companies`, {
    method: "POST", headers: hsHeaders(), body: JSON.stringify({ properties: clean }),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => "");
    console.warn(`[hs] POST company → ${res.status}: ${txt.slice(0, 200)}`);
    return null;
  }
  return (await res.json()).id ?? null;
}

export async function searchHSContact(email: string): Promise<string | null> {
  const res = await fetch(`${HS}/crm/objects/2026-09/contacts/search`, {
    method: "POST",
    headers: hsHeaders(),
    body: JSON.stringify({
      filterGroups: [{ filters: [{ propertyName: "email", operator: "EQ", value: email }] }],
      limit: 1,
    }),
  });
  if (!res.ok) return null;
  const d = await res.json();
  return d.results?.[0]?.id ?? null;
}

export async function searchHSContactByLinkedinUrl(linkedinUrl: string): Promise<string | null> {
  const res = await fetch(`${HS}/crm/objects/2026-09/contacts/search`, {
    method: "POST",
    headers: hsHeaders(),
    body: JSON.stringify({
      filterGroups: [{ filters: [{ propertyName: "hs_linkedin_url", operator: "EQ", value: linkedinUrl }] }],
      limit: 1,
    }),
  });
  if (!res.ok) return null;
  const d = await res.json();
  return d.results?.[0]?.id ?? null;
}

export async function searchHSContactByBullseyeId(contactId: string): Promise<string | null> {
  const res = await fetch(`${HS}/crm/objects/2026-09/contacts/search`, {
    method: "POST",
    headers: hsHeaders(),
    body: JSON.stringify({
      filterGroups: [{ filters: [{ propertyName: "bullseye_contact_id", operator: "EQ", value: contactId }] }],
      limit: 1,
    }),
  });
  if (!res.ok) return null;
  const d = await res.json();
  return d.results?.[0]?.id ?? null;
}

export async function upsertHSContact(
  props: Record<string, string | number | null | undefined>,
  existingId?: string | null
): Promise<string | null> {
  const clean = Object.fromEntries(Object.entries(props).filter(([, v]) => v != null && v !== ""));
  if (existingId) {
    const res = await fetch(`${HS}/crm/objects/2026-09/contacts/${existingId}`, {
      method: "PATCH", headers: hsHeaders(), body: JSON.stringify({ properties: clean }),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      throw new Error(`HubSpot PATCH contact ${existingId} → ${res.status}: ${txt.slice(0, 300)}`);
    }
    return existingId;
  }
  const res = await fetch(`${HS}/crm/objects/2026-09/contacts`, {
    method: "POST", headers: hsHeaders(), body: JSON.stringify({ properties: clean }),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => "");
    throw new Error(`HubSpot POST contact → ${res.status}: ${txt.slice(0, 300)}`);
  }
  return (await res.json()).id ?? null;
}

export async function associateContactCompany(contactId: string, companyId: string): Promise<void> {
  // Antes: PUT v3 …/associations/companies/{id}/contact_to_company (tipo 1 = empresa principal).
  // En la versión con fecha se manda el mismo tipo (HUBSPOT_DEFINED 1) en el cuerpo.
  await fetch(
    `${HS}/crm/objects/2026-09/contacts/${contactId}/associations/companies/${companyId}`,
    { method: "PUT", headers: hsHeaders(), body: JSON.stringify([{ associationCategory: "HUBSPOT_DEFINED", associationTypeId: 1 }]) }
  );
}

export async function patchHSContact(contactId: string, props: Record<string, string | number | null>): Promise<boolean> {
  const clean = Object.fromEntries(Object.entries(props).filter(([, v]) => v != null && v !== ""));
  const res = await fetch(`${HS}/crm/objects/2026-09/contacts/${contactId}`, {
    method: "PATCH", headers: hsHeaders(), body: JSON.stringify({ properties: clean }),
  });
  return res.ok;
}

// ── Actividades por SDR (Ranking SDR) ───────────────────────────────────────────
// Cuenta actividades de Correo/LinkedIn/WhatsApp registradas en HubSpot por
// cada SDR, para las columnas nuevas del Ranking SDR (ver
// app/api/analisis/actividades-hubspot/route.ts). HubSpot no tiene un objeto
// único de "actividades" — Correo vive en el objeto "emails" y LinkedIn/
// WhatsApp en "communications" (distinguidos por hs_communication_channel_type;
// confirmado con BullsEye: el filtro "Comunicación" del timeline de HubSpot
// agrupa Correos/LinkedIn/WhatsApp/SMS/Llamadas bajo ese mismo criterio). Se
// atribuye por hs_created_by_user_id (quién la registró), no por
// hubspot_owner_id (el propietario asignado puede ser otra persona).

// HubSpot limita las búsquedas (search) a unos pocos requests/segundo por
// cuenta, compartido entre todos los objetos (contacts, companies, emails,
// communications, etc. — el 429 lo confirma: "policyName":"SECONDLY",
// "groupName":"publicapi:crm:search:oauth"). Como acá se pagina por dos
// tipos de engagement en paralelo, es fácil pasarse de ese límite. Se
// espacian las requests y se reintenta automáticamente ante un 429, mismo
// patrón que lib/allo.ts.
const HS_MIN_INTERVAL_MS = 350; // ~2.8 req/s, con margen bajo el límite de HubSpot
let hsLastRequestAt = 0;
// El resto de la API (batch read, asociaciones, propiedades) tiene un límite
// mucho más alto (~19 req/s por app privada): solo se espacia un poco
const HS_BATCH_MIN_INTERVAL_MS = 90;
let hsLastBatchAt = 0;

async function throttleHS(search: boolean) {
  const now = Date.now();
  const last = search ? hsLastRequestAt : hsLastBatchAt;
  const nextSlot = Math.max(now, last + (search ? HS_MIN_INTERVAL_MS : HS_BATCH_MIN_INTERVAL_MS));
  if (search) hsLastRequestAt = nextSlot; else hsLastBatchAt = nextSlot;
  if (nextSlot > now) await new Promise((r) => setTimeout(r, nextSlot - now));
}

export async function hsFetchWithRetry(url: string, init: RequestInit, retriesLeft = 5): Promise<Response> {
  await throttleHS(/\/search(\?|$)/.test(url.split("#")[0]));
  const res = await fetch(url, init);
  if (res.status === 429 && retriesLeft > 0) {
    const retryAfterHeader = res.headers.get("Retry-After");
    const parsed = retryAfterHeader ? Number(retryAfterHeader) : NaN;
    const waitSeconds = Number.isFinite(parsed) && parsed > 0 ? parsed : 2;
    await new Promise((r) => setTimeout(r, (waitSeconds + 0.3) * 1000));
    return hsFetchWithRetry(url, init, retriesLeft - 1);
  }
  return res;
}

export type HSOwner = {
  id: string;
  userId?: number;
  email?: string;
  firstName?: string;
  lastName?: string;
};

export async function fetchHSOwners(token?: string): Promise<HSOwner[]> {
  const owners: HSOwner[] = [];
  let after: string | undefined;
  let pages = 0;
  const MAX_PAGES = 20; // 100/página — de sobra para cualquier equipo de BullsEye

  do {
    const url = new URL(`${HS}/crm/owners/2026-09`);
    url.searchParams.set("limit", "100");
    url.searchParams.set("archived", "false");
    if (after) url.searchParams.set("after", after);

    const res = await hsFetchWithRetry(url.toString(), { headers: hsHeaders(token) });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`HubSpot ${res.status} listando owners: ${text.slice(0, 300)}`);
    }
    const data = await res.json();
    for (const o of data.results ?? []) {
      owners.push({ id: o.id, userId: o.userId, email: o.email, firstName: o.firstName, lastName: o.lastName });
    }
    after = data.paging?.next?.after;
    pages++;
  } while (after && pages < MAX_PAGES);

  return owners;
}

async function searchHSEngagementsByCreator(
  objectType: "emails" | "communications",
  dateFromMs: number,
  dateToMs: number,
  extraProperties: string[],
  token?: string
): Promise<Record<string, string>[]> {
  const results: Record<string, string>[] = [];
  let after: string | undefined;
  let pages = 0;
  const MAX_PAGES = 100; // 100/página, hasta 10k por tipo — tope de seguridad

  do {
    const body: Record<string, unknown> = {
      filterGroups: [
        {
          filters: [
            { propertyName: "hs_timestamp", operator: "GTE", value: dateFromMs },
            { propertyName: "hs_timestamp", operator: "LTE", value: dateToMs },
          ],
        },
      ],
      properties: ["hs_timestamp", "hs_created_by_user_id", ...extraProperties],
      limit: 100,
      sorts: [{ propertyName: "hs_timestamp", direction: "ASCENDING" }],
    };
    if (after) body.after = after;

    const res = await hsFetchWithRetry(`${HS}/crm/objects/2026-09/${objectType}/search`, {
      method: "POST",
      headers: hsHeaders(token),
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`HubSpot ${res.status} buscando ${objectType}: ${text.slice(0, 300)}`);
    }
    const data = await res.json();
    for (const r of data.results ?? []) {
      results.push(r.properties ?? {});
    }
    after = data.paging?.next?.after;
    pages++;
  } while (after && pages < MAX_PAGES);

  return results;
}

export type HSActivityCounts = { email: number; linkedin: number; whatsapp: number };

// key del Map = hs_created_by_user_id (string) de HubSpot.
export async function fetchHSActivityCountsByCreator(
  dateFromMs: number,
  dateToMs: number
): Promise<Map<string, HSActivityCounts>> {
  const byUserId = new Map<string, HSActivityCounts>();
  const bump = (userId: string | undefined, field: keyof HSActivityCounts) => {
    if (!userId) return;
    const cur = byUserId.get(userId) || { email: 0, linkedin: 0, whatsapp: 0 };
    cur[field]++;
    byUserId.set(userId, cur);
  };

  const [emails, comms] = await Promise.all([
    searchHSEngagementsByCreator("emails", dateFromMs, dateToMs, []),
    searchHSEngagementsByCreator("communications", dateFromMs, dateToMs, ["hs_communication_channel_type"]),
  ]);

  for (const e of emails) bump(e.hs_created_by_user_id, "email");
  for (const c of comms) {
    const channel = (c.hs_communication_channel_type || "").toUpperCase();
    if (channel.includes("LINKEDIN")) bump(c.hs_created_by_user_id, "linkedin");
    else if (channel.includes("WHATS")) bump(c.hs_created_by_user_id, "whatsapp");
    // SMS y otros canales no se cuentan — fuera del alcance de este reporte.
  }

  return byUserId;
}

// Igual que fetchHSActivityCountsByCreator, pero separado por día (horario
// de Chile) — lo usa el módulo Células SDR para las tendencias diarias y
// semanales de Correo / WhatsApp / LinkedIn. key del Map =
// `${hs_created_by_user_id}|YYYY-MM-DD`.
export async function fetchHSActivityCountsByCreatorDaily(
  dateFromMs: number,
  dateToMs: number,
  token?: string
): Promise<Map<string, HSActivityCounts>> {
  const out = new Map<string, HSActivityCounts>();
  const dayOf = (ts: string | undefined) => {
    const ms = ts ? (/^\d+$/.test(ts) ? Number(ts) : Date.parse(ts)) : NaN;
    if (!isFinite(ms)) return null;
    return new Date(ms - 4 * 3600000).toISOString().slice(0, 10); // UTC-4 (Chile), ver lib/timezone.ts
  };
  const bump = (userId: string | undefined, ts: string | undefined, field: keyof HSActivityCounts) => {
    const day = dayOf(ts);
    if (!userId || !day) return;
    const key = `${userId}|${day}`;
    const cur = out.get(key) || { email: 0, linkedin: 0, whatsapp: 0 };
    cur[field]++;
    out.set(key, cur);
  };

  const [emails, comms] = await Promise.all([
    searchHSEngagementsByCreator("emails", dateFromMs, dateToMs, [], token),
    searchHSEngagementsByCreator("communications", dateFromMs, dateToMs, ["hs_communication_channel_type"], token),
  ]);
  for (const e of emails) bump(e.hs_created_by_user_id, e.hs_timestamp, "email");
  for (const c of comms) {
    const channel = (c.hs_communication_channel_type || "").toUpperCase();
    if (channel.includes("LINKEDIN")) bump(c.hs_created_by_user_id, c.hs_timestamp, "linkedin");
    else if (channel.includes("WHATS")) bump(c.hs_created_by_user_id, c.hs_timestamp, "whatsapp");
  }
  return out;
}

// ── Engagement Score ───────────────────────────────────────────────────────────
export function computeEngagementScore(opts: {
  emailSent?:           boolean;
  emailOpens?:          number;
  emailClicks?:         number;
  emailReplies?:        number;
  linkedinSent?:        boolean;
  linkedinAccepted?:    boolean;
  linkedinReplies?:     number;
  bestCallOutcome?:     string | null;
  hasRecentActivity?:   boolean;
}): number {
  let email = 0;
  if (opts.emailSent)    email += 1;
  email += Math.min((opts.emailOpens  ?? 0) *  5, 15);
  email += Math.min((opts.emailClicks ?? 0) * 15, 30);
  email += Math.min((opts.emailReplies ?? 0) * 25, 50);
  email = Math.min(email, 50);

  let linkedin = 0;
  if (opts.linkedinSent)     linkedin += 1;
  if (opts.linkedinAccepted) linkedin += 15;
  linkedin += Math.min((opts.linkedinReplies ?? 0) * 30, 60);
  linkedin = Math.min(linkedin, 50);

  const callMap: Record<string, number> = {
    interested: 50, callback: 40, timing_objection: 25,
    price_objection: 15, other_objection: 5, voicemail: 3,
  };
  const callScore = Math.min(callMap[opts.bestCallOutcome ?? ""] ?? 0, 50);

  const recency = opts.hasRecentActivity ? 10 : 0;

  return Math.min(email + linkedin + callScore + recency, 100);
}

// ── Listas HubSpot ─────────────────────────────────────────────────────────────

type HsFilter = {
  filterType: "PROPERTY";
  property: string;
  operation: Record<string, unknown>;
};

type HsFilterBranch = {
  filterBranchType: "AND" | "OR";
  filterBranches:   HsFilterBranch[];
  filters:          HsFilter[];
};

function propFilter(property: string, operation: Record<string, unknown>): HsFilter {
  return { filterType: "PROPERTY", property, operation };
}

function isKnown(property: string): HsFilter {
  return propFilter(property, { operationType: "ALL_PROPERTY", operator: "IS_KNOWN" });
}

function numGte(property: string, value: number): HsFilter {
  return propFilter(property, { operationType: "NUMBER", operator: "IS_GREATER_THAN_OR_EQUAL_TO", value });
}

function numLte(property: string, value: number): HsFilter {
  return propFilter(property, { operationType: "NUMBER", operator: "IS_LESS_THAN_OR_EQUAL_TO", value });
}

function strEq(property: string, value: string): HsFilter {
  return propFilter(property, { operationType: "STRING", operator: "IS_EQUAL_TO", value });
}

function enumAnyOf(property: string, values: string[]): HsFilter {
  return propFilter(property, { operationType: "ENUMERATION", operator: "IS_ANY_OF", values });
}

function andBranch(filters: HsFilter[], subBranches: HsFilterBranch[] = []): HsFilterBranch {
  return { filterBranchType: "AND", filterBranches: subBranches, filters };
}

function orRoot(...children: HsFilterBranch[]): HsFilterBranch {
  return { filterBranchType: "OR", filterBranches: children, filters: [] };
}

const ACTIVE_LEAD_STATUSES = ["IN_PROGRESS", "NEW", "ATTEMPTED_TO_CONTACT", "BAD_TIMING", "CONNECTED", "OPEN_DEAL"];

export function buildClientLists(clientName: string, folderId: number | null) {
  const c = strEq("bullseye_client_name", clientName);
  return [
    {
      name: `Alta interacción (priorizar) - ${clientName}`,
      folderId,
      filterBranch: orRoot(
        andBranch([c, numGte("bullseye_engagement_score", 50), enumAnyOf("hs_lead_status", ACTIVE_LEAD_STATUSES)])
      ),
    },
    {
      name: `Warm por llamar (fit 5-7 + phone) - ${clientName}`,
      folderId,
      filterBranch: orRoot(
        andBranch([c, numGte("bullseye_fit_score", 5), numLte("bullseye_fit_score", 7), enumAnyOf("hs_lead_status", ["NEW"]), isKnown("phone")]),
        andBranch([c, numGte("bullseye_fit_score", 5), numLte("bullseye_fit_score", 7), enumAnyOf("hs_lead_status", ["NEW"]), isKnown("bullseye_telefono_lusha")])
      ),
    },
    {
      name: `Hot por llamar (fit ≥ 8 + phone) - ${clientName}`,
      folderId,
      filterBranch: orRoot(
        andBranch([c, numGte("bullseye_fit_score", 8), enumAnyOf("hs_lead_status", ["NEW"]), isKnown("phone")]),
        andBranch([c, numGte("bullseye_fit_score", 8), enumAnyOf("hs_lead_status", ["NEW"]), isKnown("bullseye_telefono_lusha")])
      ),
    },
  ];
}

export async function createHSListFolder(name: string): Promise<number | null> {
  // Antes /contacts/v1/lists/folders; la versión con fecha responde { folder: { id } }.
  const res = await fetch(`${HS}/crm/lists/2026-09/folders`, {
    method: "POST",
    headers: hsHeaders(),
    body: JSON.stringify({ name }),
  });
  if (!res.ok) return null;
  const d = await res.json();
  const id = d.folder?.id ?? d.id ?? null;
  return id != null ? Number(id) : null;
}

export async function createHSList(list: {
  name: string;
  folderId: number | null;
  filterBranch: HsFilterBranch;
}): Promise<{ name: string; id: string | null; status: "created" | "error"; error?: string }> {
  const body: Record<string, unknown> = {
    name: list.name,
    objectTypeId: "0-1",
    processingType: "DYNAMIC",
    filterBranch: list.filterBranch,
  };
  if (list.folderId) body.folderId = list.folderId;

  const res = await fetch(`${HS}/crm/lists/2026-09`, {
    method: "POST",
    headers: hsHeaders(),
    body: JSON.stringify(body),
  });

  if (res.ok) {
    const d = await res.json();
    return { name: list.name, id: d.listId ?? d.id ?? null, status: "created" };
  }
  const text = await res.text().catch(() => "");
  if (text.includes("DUPLICATE_LIST_NAME") || text.includes("already exist")) {
    return { name: list.name, id: null, status: "created" };
  }
  return { name: list.name, id: null, status: "error", error: text.slice(0, 300) };
}

export async function provisionClientHubSpot(clientName: string): Promise<void> {
  if (!process.env.HUBSPOT_ACCESS_TOKEN) return;
  const folderId = await createHSListFolder(clientName).catch(() => null);
  const listDefs = buildClientLists(clientName, folderId);
  await Promise.all(listDefs.map(createHSList)).catch(() => {/* no bloquea */});
}

export type HSContactPhoneMatch = {
  contact_id: string;
  name: string | null;
  job_title: string | null;
  company_name: string | null;
};

// Los teléfonos en HubSpot no siempre están guardados en el mismo formato
// que Allo (E.164). Genera variantes razonables para el match: con "+",
// sin "+", y sin código de país (para el caso común de que se haya guardado
// solo el número local).
function phoneCandidates(e164: string): string[] {
  const noPlus = e164.startsWith("+") ? e164.slice(1) : e164;
  const candidates = new Set<string>([e164, noPlus]);
  for (const cc of ["56", "52", "57", "1", "54", "51", "593"]) {
    if (noPlus.startsWith(cc) && noPlus.length - cc.length >= 7) {
      candidates.add(noPlus.slice(cc.length));
    }
  }
  return Array.from(candidates);
}

// Busca en HubSpot los contactos correspondientes a una lista de teléfonos
// (formato E.164, como los entrega Allo) para poder mostrar nombre, cargo y
// empresa en la reportería de llamadas. Best-effort: si el teléfono está
// guardado en HubSpot con un formato distinto a los probados acá, no matchea.
export async function searchHSContactsByPhones(
  phones: string[]
): Promise<Map<string, HSContactPhoneMatch>> {
  const result = new Map<string, HSContactPhoneMatch>();
  const uniquePhones = Array.from(new Set(phones.filter(Boolean)));
  if (uniquePhones.length === 0) return result;

  const candidateToOriginal = new Map<string, string>();
  for (const phone of uniquePhones) {
    for (const c of phoneCandidates(phone)) candidateToOriginal.set(c, phone);
  }
  const allCandidates = Array.from(candidateToOriginal.keys());

  const BATCH = 100; // límite del operador IN de HubSpot
  for (let i = 0; i < allCandidates.length; i += BATCH) {
    const chunk = allCandidates.slice(i, i + BATCH);
    for (const propertyName of ["phone", "mobilephone"]) {
      const res = await fetch(`${HS}/crm/objects/2026-09/contacts/search`, {
        method: "POST",
        headers: hsHeaders(),
        body: JSON.stringify({
          filterGroups: [{ filters: [{ propertyName, operator: "IN", values: chunk }] }],
          properties: ["firstname", "lastname", "jobtitle", "company", "phone", "mobilephone"],
          limit: 100,
        }),
      });
      if (!res.ok) continue;
      const d = await res.json().catch(() => null);
      for (const rec of d?.results ?? []) {
        const props = rec.properties ?? {};
        const matchedCandidate = [props.phone, props.mobilephone].find(
          (v) => v && candidateToOriginal.has(v)
        );
        const original = matchedCandidate ? candidateToOriginal.get(matchedCandidate) : undefined;
        if (!original || result.has(original)) continue;
        const name = [props.firstname, props.lastname].filter(Boolean).join(" ").trim() || null;
        result.set(original, {
          contact_id: rec.id,
          name,
          job_title: props.jobtitle || null,
          company_name: props.company || null,
        });
      }
    }
  }
  return result;
}

// Contactos asociados a una empresa (ids), con tope para empresas muy grandes
export async function getHSCompanyContactIds(companyId: string, max = 300): Promise<string[]> {
  const ids: string[] = [];
  let after: string | undefined;
  while (ids.length < max) {
    const qs = new URLSearchParams({ limit: "500", ...(after ? { after } : {}) });
    const res = await fetch(`${HS}/crm/objects/2026-09/companies/${companyId}/associations/contacts?${qs}`, { headers: hsHeaders() });
    if (!res.ok) break;
    const d = await res.json();
    for (const r of d.results ?? []) if (r.toObjectId != null) ids.push(String(r.toObjectId));
    after = d.paging?.next?.after;
    if (!after) break;
  }
  return ids.slice(0, max);
}

// Lectura en lote de contactos (de a 100, límite de la API)
export async function batchReadHSContacts(ids: string[], properties: string[]): Promise<{ id: string; properties: Record<string, string | null> }[]> {
  const out: { id: string; properties: Record<string, string | null> }[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const res = await fetch(`${HS}/crm/objects/2026-09/contacts/batch/read`, {
      method: "POST",
      headers: hsHeaders(),
      body: JSON.stringify({ properties, inputs: ids.slice(i, i + 100).map((id) => ({ id })) }),
    });
    if (!res.ok) continue;
    const d = await res.json();
    out.push(...(d.results ?? []));
  }
  return out;
}

// ── Resultados de llamada (disposiciones) ───────────────────────────────────────
// "Resultado de la llamada": id (GUID) de disposición → etiqueta.
// La API /calling/v1/dispositions no tiene equivalente con fecha (HubSpot retira
// las versiones v1–v4 en septiembre de 2027). Las mismas etiquetas, incluidos los
// resultados personalizados, son las opciones de la propiedad hs_call_disposition
// de las llamadas: se leen de ahí (también las ocultas, para no perder la etiqueta
// de llamadas antiguas). Solo si eso falla o viene vacío se usa la v1 como respaldo.
// Nunca lanza error: sin datos devuelve un Map vacío (igual que antes).
export async function fetchCallDispositions(token?: string): Promise<Map<string, string>> {
  try {
    const r = await hsFetchWithRetry(`${HS}/crm/properties/2026-09/calls/hs_call_disposition`, { headers: hsHeaders(token) });
    if (r.ok) {
      const d = (await r.json()) as { options?: { value?: string; label?: string }[] };
      const m = new Map<string, string>();
      for (const o of d.options ?? []) if (o.value) m.set(String(o.value), String(o.label ?? o.value));
      if (m.size) return m;
    }
  } catch { /* se intenta el respaldo */ }
  try {
    const r = await hsFetchWithRetry(`${HS}/calling/v1/dispositions`, { headers: hsHeaders(token) });
    if (!r.ok) return new Map();
    const d = (await r.json()) as { id: string; label: string }[] | { results?: { id: string; label: string }[] };
    const list = Array.isArray(d) ? d : d.results ?? [];
    console.warn("[hubspot] disposiciones leídas con la API v1 (respaldo): revisar la propiedad hs_call_disposition");
    return new Map(list.map((x) => [String(x.id), String(x.label)]));
  } catch { return new Map(); }
}
