import { identifySdr } from "@/lib/academiaSdr/server/progress";
import { canEditMeetings } from "@/lib/celulasSdr/editors";
import { resolveSdrKey } from "@/lib/sdrAnalytics";
import { loadSdrDashboard } from "./server";
import { hsFetchWithRetry, hsHeaders } from "@/lib/hubspot";
import { batchRead, detectProperties, loadPropertyCatalog } from "@/lib/radarAbm/server/hubspot";
import { effectiveProperties, hubspotTokenFor, loadClientSettings, loadRadarConfig, subMapping } from "@/lib/radarAbm/server/store";
import { makePersonResolver, readMaster } from "@/lib/celulasSdr/sheets";
import { HS, listMatches, sdrCompanyLists } from "./hsLists";
import { supabaseAdmin } from "@/lib/supabase";

// ¿Quien inició sesión puede trabajar esta empresa? Líderes de célula e Ingri
// (MEETING_EDITOR_EMAILS) cualquiera; un SDR, solo las empresas de su cartera.
// Mismo criterio que registrar en la ficha y cambiar status.
export async function canWorkCompany(email: string, clientId: string, sub: string | null, hs: string): Promise<boolean> {
  if (canEditMeetings(email)) return true;
  const me = await identifySdr(email).catch(() => ({ sdrName: null }));
  const key = me.sdrName ? resolveSdrKey(me.sdrName) : null;
  if (!key) return false;
  const mine = (await loadSdrDashboard({ sdr: key, email })).sdr;
  const client = mine ? Object.entries(mine.accts ?? {}).find(([, a]) => a.id === clientId && (a.sub ?? null) === sub)?.[0] : undefined;
  if (!mine || !client) return false;
  if (mine.companies.some((c) => c.c === client && c.hs === hs)) return true;
  // HubSpot propio del cliente (16-dic-2026, Simplex): la empresa puede ser del SDR por
  // su lista «Empresas - <nombre>» o por la propiedad SDR aunque Pulso aún no la traiga
  return await liveOwnsCompany(clientId, sub, hs, me.sdrName!, key).catch(() => false);
}

async function liveOwnsCompany(clientId: string, sub: string | null, hs: string, sdrName: string, key: string): Promise<boolean> {
  const settings = await loadClientSettings(clientId);
  if (settings.hubspot_source !== "client") return false;
  const token = await hubspotTokenFor(clientId, settings.hubspot_source);
  // 1) Propiedad SDR de la empresa
  const { data: cl } = await supabaseAdmin().from("clients").select("name").eq("id", clientId).maybeSingle();
  const [cfg, { catalog }] = await Promise.all([loadRadarConfig(), loadPropertyCatalog(token)]);
  const mapping = sub ? subMapping(cfg, settings, sub) : effectiveProperties(cfg, settings);
  const P = Object.fromEntries(detectProperties(mapping, catalog, sub || (cl as { name?: string } | null)?.name || "").map((d) => [d.key, d]));
  const sdrProp = P.companySdr?.property;
  if (sdrProp) {
    const [row] = await batchRead("companies", [hs], [sdrProp], token);
    const raw = row?.properties?.[sdrProp];
    if (raw) {
      const label = (P.companySdr?.options ?? []).find((o) => o.value === raw)?.label ?? raw;
      const sheet = process.env.GOOGLE_SHEETS_MEETINGS_ID;
      const resolve = sheet ? makePersonResolver((await readMaster(sheet, []).catch(() => ({ people: [] }))).people) : null;
      return resolveSdrKey(resolve ? resolve(label).name : label) === key;
    }
  }
  // 2) Listas «Empresas - <SDR>» que contienen la empresa
  const lists = (await sdrCompanyLists(token)) ?? [];
  const mineLists = new Set(lists.filter((l) => listMatches(l, sdrName)).map((l) => l.listId));
  if (!mineLists.size) return false;
  const r = await hsFetchWithRetry(`${HS}/crm/v3/lists/records/0-2/${hs}/memberships`, { headers: hsHeaders(token) });
  if (!r.ok) return false;
  const j = await r.json();
  return ((j.results ?? []) as { listId: string | number }[]).some((m) => mineLists.has(String(m.listId)));
}
