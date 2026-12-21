import { supabaseAdmin } from "@/lib/supabase";
import { alloFetchRaw, type AlloCallItem } from "@/lib/allo";
import { hsFetchWithRetry, hsHeaders } from "@/lib/hubspot";
import { callDispositions } from "@/lib/radarAbm/server/hubspot";
import { hubspotTokenFor, loadClientSettings } from "@/lib/radarAbm/server/store";

// Llamadas de Allo → HubSpot propio del cliente (pedido de Ingri, 21-dic-2026).
// En Simplex todos los SDR entran a HubSpot con un mismo usuario, así que la
// integración de Allo con HubSpot (un usuario de HubSpot por SDR) no registra
// sus llamadas. Dos veces al día (14:00 y 20:00 de Chile) se leen las llamadas
// de las líneas de Allo del cliente (`client_allo_numbers`), se busca el
// contacto por teléfono en su HubSpot y se crea la llamada asociada al contacto
// y a su empresa, con el nombre del SDR en el título (el usuario es compartido).
// Todas las llamadas (contestadas o no), entrantes y salientes. Sin IA: el
// resumen es el de Allo. Sin migración: lo ya subido y el resumen de cada
// corrida van en allo_response_cache.

const DONE_PREFIX = "allo_hs_calls:done:";   // <client_id> → { callId: { hs, at } }
const RUNS_PREFIX = "allo_hs_calls:runs:";   // <client_id> → últimas corridas
const LOOKBACK_DAYS = 2;                      // la corrida de las 14:00 vuelve a mirar ayer
const START_DAY = "2026-12-21";               // no se sube historia anterior
const KEEP_DONE_DAYS = 20;
const BUDGET_MS = 240_000;
const HS = "https://api.hubapi.com";

// Clientes con la sincronización activa (slug o nombre compacto).
// ALLO_HS_SYNC_CLIENTS reemplaza la lista (separada por comas).
export function syncClientKeys(): string[] {
  const env = (process.env.ALLO_HS_SYNC_CLIENTS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return (env.length ? env : ["simplex"]).map(compact);
}
const compact = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

type DoneMap = Record<string, { hs: string | null; at: string }>;
export type SyncRun = {
  at: string; client: string; from: string; to: string;
  calls: number; created: number; already: number; unmatched: number; errors: number;
  timedOut: boolean; error?: string;
  // Sin teléfono completo: últimos 4 dígitos, para revisar a mano
  unmatchedSample: { date: string; sdr: string; tail: string; name: string | null; company: string | null }[];
  errorSample: string[];
};

async function cacheGet<T>(key: string): Promise<T | null> {
  const { data } = await supabaseAdmin().from("allo_response_cache").select("response").eq("cache_key", key).maybeSingle();
  return (data?.response as T) ?? null;
}
async function cacheSet(key: string, value: unknown, days: number) {
  await supabaseAdmin().from("allo_response_cache").upsert(
    { cache_key: key, response: value, expires_at: new Date(Date.now() + days * 86_400_000).toISOString() },
    { onConflict: "cache_key" }
  );
}

// Llamadas de una línea en un rango, sin el caché compartido de Allo (hay que
// ver las llamadas recién hechas).
async function callsOfLine(alloNumber: string, from: string, to: string): Promise<AlloCallItem[]> {
  const out: AlloCallItem[] = [];
  const shift = (d: string, n: number) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  for (let page = 1; page <= 30; page++) {
    const body = { type: "CALL", page, size: 100, allo_number: alloNumber, sort: "DATE_DESC", date: { from: shift(from, -1), to: shift(to, 1) } };
    const res = await alloFetchRaw("/v2/api/conversations/items/search", { method: "POST", body: JSON.stringify(body) });
    if (!res.ok) throw new Error(`Allo respondió ${res.status} al leer las llamadas de ${alloNumber}`);
    const d = await res.json();
    const raw: any[] = d?.data ?? [];
    for (const r of raw) {
      const c = r?.extracted_data?.contact ?? {};
      out.push({
        id: r.id, direction: r.direction, allo_number: r.allo_number, contact_number: r.contact_number,
        user: r.user ?? null, date: r.date, duration: typeof r.duration === "number" ? r.duration : 0,
        result: r.result ?? null, recording_url: null, summary: r.summary ?? null, tags: [],
        extracted_contact: { name: c.name ?? null, company: c.company ?? null, job_title: c.job_title ?? null, emails: [] },
      });
    }
    if (!d?.pagination?.has_more || !raw.length) break;
    if (raw.every((r) => String(r?.date ?? "").slice(0, 10) < shift(from, -1))) break;
  }
  return out;
}

// Variantes del número para buscar en HubSpot: E.164 y número nacional
// (lo que guarda hs_searchable_calculated_*_number, sin código de país).
function phoneVariants(raw: string): { e164: string; national: string } | null {
  let d = String(raw ?? "").replace(/\D/g, "");
  if (d.length < 8) return null;
  let national = d;
  if (d.startsWith("56") && d.length === 11) national = d.slice(2);           // Chile
  else if (d.startsWith("52") && d.length >= 12) national = d.slice(d.length - 10); // México (con o sin 1)
  else if (d.startsWith("51") && d.length === 11) national = d.slice(2);      // Perú
  else if (d.startsWith("57") && d.length === 12) national = d.slice(2);      // Colombia
  else if (d.startsWith("54") && d.length >= 12) national = d.slice(d.length - 10); // Argentina
  return { e164: `+${d}`, national };
}

type HsContact = { id: string; company: string | null };
async function findContact(phone: string, token: string): Promise<HsContact | null> {
  const v = phoneVariants(phone);
  if (!v) return null;
  const f = (propertyName: string, value: string) => ({ filters: [{ propertyName, operator: "EQ", value }] });
  const body = {
    filterGroups: [
      f("hs_searchable_calculated_phone_number", v.national),
      f("hs_searchable_calculated_mobile_number", v.national),
      f("phone", v.e164),
      f("mobilephone", v.e164),
      f("mobilephone", v.national),
    ],
    properties: ["associatedcompanyid", "lastmodifieddate"],
    sorts: [{ propertyName: "lastmodifieddate", direction: "DESCENDING" }],
    limit: 5,
  };
  const res = await hsFetchWithRetry(`${HS}/crm/v3/objects/contacts/search`, { method: "POST", headers: hsHeaders(token), body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`HubSpot respondió ${res.status} al buscar el contacto${res.status === 403 ? " (falta permiso de lectura de contactos)" : ""}`);
  const j = await res.json();
  const r = (j.results ?? [])[0];
  return r ? { id: String(r.id), company: r.properties?.associatedcompanyid ? String(r.properties.associatedcompanyid) : null } : null;
}

// Resultado de Allo → resultado de llamada de HubSpot (por etiqueta, en
// inglés o español). Sin calce se deja vacío.
function dispositionFor(c: AlloCallItem, disp: Map<string, string>): string | null {
  const find = (re: RegExp) => { for (const [id, label] of disp) if (re.test(label)) return id; return null; };
  const r = String(c.result ?? "").toUpperCase();
  if (r === "VOICEMAIL") return find(/voicemail|buz[oó]n|mensaje de voz/i);
  if ((r === "ANSWERED" || r === "TRANSFERRED") && c.duration > 0) return find(/^connected$|^conectad/i) ?? find(/connected|conectad/i);
  if (r === "BUSY") return find(/busy|ocupad/i);
  return find(/no answer|no contest/i);
}

const fmtDur = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const RESULT_ES: Record<string, string> = { ANSWERED: "Contestada", VOICEMAIL: "Buzón de voz", TRANSFERRED: "Transferida", MISSED: "No contestada", BUSY: "Ocupado", NO_ANSWER: "No contestada", FAILED: "Fallida" };

async function createCall(c: AlloCallItem, ct: HsContact, token: string, disp: Map<string, string>): Promise<string> {
  const sdr = c.user?.name || "SDR";
  const result = RESULT_ES[String(c.result ?? "").toUpperCase()] ?? (c.result || "Sin resultado");
  const lines = [
    `<p><b>Llamada desde Allo</b> · ${esc(sdr)} · ${c.direction === "INBOUND" ? "entrante" : "saliente"} · ${esc(result)} · ${fmtDur(c.duration)}</p>`,
    c.summary ? `<p>${esc(c.summary).replace(/\n/g, "<br>")}</p>` : "",
    `<p style="color:#888">Registrada automáticamente por la plataforma BullsEye (usuario de HubSpot compartido).</p>`,
  ];
  const properties: Record<string, string> = {
    hs_timestamp: new Date(c.date).toISOString(),
    hs_call_title: `Llamada Allo · ${sdr}`,
    hs_call_body: lines.join(""),
    hs_call_direction: c.direction === "INBOUND" ? "INBOUND" : "OUTBOUND",
    hs_call_duration: String(Math.round(c.duration * 1000)),
    hs_call_status: "COMPLETED",
    hs_call_from_number: c.direction === "INBOUND" ? c.contact_number : c.allo_number,
    hs_call_to_number: c.direction === "INBOUND" ? c.allo_number : c.contact_number,
  };
  const d = dispositionFor(c, disp);
  if (d) properties.hs_call_disposition = d;
  const associations = [
    { to: { id: ct.id }, types: [{ associationCategory: "HUBSPOT_DEFINED", associationTypeId: 194 }] },
    ...(ct.company ? [{ to: { id: ct.company }, types: [{ associationCategory: "HUBSPOT_DEFINED", associationTypeId: 182 }] }] : []),
  ];
  const res = await hsFetchWithRetry(`${HS}/crm/v3/objects/calls`, { method: "POST", headers: hsHeaders(token), body: JSON.stringify({ properties, associations }) });
  if (!res.ok) {
    const t = await res.text().catch(() => "");
    throw new Error(`HubSpot respondió ${res.status} al crear la llamada${res.status === 403 ? " (falta el permiso de escritura de llamadas: crm.objects.calls.write o el de contactos)" : ""}: ${t.slice(0, 160)}`);
  }
  return String((await res.json()).id);
}

const chileDay = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(d);
export const chileHour = (d = new Date()) => Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Santiago", hour: "numeric", hourCycle: "h23" }).format(d));

async function syncClient(client: { id: string; name: string }, deadline: number): Promise<SyncRun> {
  const to = chileDay();
  const fromD = new Date(); fromD.setUTCDate(fromD.getUTCDate() - LOOKBACK_DAYS);
  const from = [chileDay(fromD), START_DAY].sort()[1];
  const run: SyncRun = { at: new Date().toISOString(), client: client.name, from, to, calls: 0, created: 0, already: 0, unmatched: 0, errors: 0, timedOut: false, unmatchedSample: [], errorSample: [] };
  try {
    const settings = await loadClientSettings(client.id);
    if (settings.hubspot_source !== "client") throw new Error("El cliente no usa su propio HubSpot.");
    const token = (await hubspotTokenFor(client.id, settings.hubspot_source))!;
    const { data: nums } = await supabaseAdmin().from("client_allo_numbers").select("allo_number").eq("client_id", client.id);
    const lines = (nums ?? []).map((n: any) => String(n.allo_number)).filter(Boolean);
    if (!lines.length) throw new Error("El cliente no tiene números de Allo asignados.");

    const done = (await cacheGet<DoneMap>(DONE_PREFIX + client.id)) ?? {};
    const disp = await callDispositions(token).catch(() => new Map<string, string>());
    const calls: AlloCallItem[] = [];
    for (const l of lines) calls.push(...await callsOfLine(l, from, to));
    const inRange = calls
      .filter((c) => { const day = chileDay(new Date(c.date)); return day >= from && day <= to; })
      .sort((a, b) => a.date.localeCompare(b.date));
    run.calls = inRange.length;

    const contactCache = new Map<string, HsContact | null>();
    for (const c of inRange) {
      if (done[c.id]?.hs) { run.already++; continue; }
      if (Date.now() > deadline) { run.timedOut = true; break; }
      try {
        const key = String(c.contact_number ?? "").replace(/\D/g, "");
        if (!contactCache.has(key)) contactCache.set(key, await findContact(c.contact_number, token));
        const ct = contactCache.get(key);
        if (!ct) {
          run.unmatched++;
          if (run.unmatchedSample.length < 40) run.unmatchedSample.push({ date: c.date, sdr: c.user?.name ?? "", tail: key.slice(-4), name: c.extracted_contact.name, company: c.extracted_contact.company });
          continue;
        }
        const id = await createCall(c, ct, token, disp);
        done[c.id] = { hs: id, at: new Date().toISOString() };
        run.created++;
      } catch (e) {
        run.errors++;
        if (run.errorSample.length < 5) run.errorSample.push((e as Error).message);
        if (/\b40[13]\b/.test((e as Error).message)) break; // sin permiso: no seguir intentando
      }
    }
    // Se guarda lo subido (sin lo antiguo) para no duplicar en la corrida siguiente
    const cutoff = Date.now() - KEEP_DONE_DAYS * 86_400_000;
    for (const [k, v] of Object.entries(done)) if (new Date(v.at).getTime() < cutoff) delete done[k];
    await cacheSet(DONE_PREFIX + client.id, done, 60);
  } catch (e) {
    run.error = (e as Error).message;
  }
  const prev = (await cacheGet<SyncRun[]>(RUNS_PREFIX + client.id)) ?? [];
  await cacheSet(RUNS_PREFIX + client.id, [run, ...prev].slice(0, 20), 90);
  return run;
}

async function syncClients(): Promise<{ id: string; name: string }[]> {
  const keys = new Set(syncClientKeys());
  const { data } = await supabaseAdmin().from("clients").select("id, name, slug");
  return (data ?? []).filter((c: any) => keys.has(compact(c.slug ?? "")) || keys.has(compact(c.name ?? ""))).map((c: any) => ({ id: c.id, name: c.name }));
}

// Corre la sincronización de todos los clientes activos en la lista.
export async function runAlloHsCallsSync(opts: { clientId?: string } = {}): Promise<SyncRun[]> {
  const deadline = Date.now() + BUDGET_MS;
  let clients = await syncClients();
  if (opts.clientId) clients = clients.filter((c) => c.id === opts.clientId);
  const out: SyncRun[] = [];
  for (const c of clients) out.push(await syncClient(c, deadline));
  return out;
}

export async function lastAlloHsRuns(): Promise<{ client: { id: string; name: string }; runs: SyncRun[] }[]> {
  const clients = await syncClients();
  return Promise.all(clients.map(async (client) => ({ client, runs: (await cacheGet<SyncRun[]>(RUNS_PREFIX + client.id)) ?? [] })));
}
