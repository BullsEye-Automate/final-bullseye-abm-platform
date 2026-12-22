import { CT_ORDER } from "@/lib/radarAbm/dictionaries";
import { batchRead, detectProperties, loadPropertyCatalog, normLabel, type DetectedProperty } from "@/lib/radarAbm/server/hubspot";
import { effectiveProperties, hubspotTokenFor, loadClientSettings, loadRadarConfig, subAccounts, subMapping, universeMode } from "@/lib/radarAbm/server/store";
import { supabaseAdmin } from "@/lib/supabase";

// Pulso ABM → Seguimientos (22-dic-2026, pedido de BullsEye): de los contactos
// que el informe tiene en «Hacer Seguimiento», cuáles lo tienen MARCADO hoy en
// HubSpot («Asignación BullsEye por llamar - <cliente>»). Así la sección no
// muestra los que el sync deduce por actividad, sin esperar a resincronizar.
// Solo lectura. Devuelve null si el cliente no usa status de asignación
// (modo «Cliente BullsEye»): ahí manda el informe.

const MAX_IDS = 3000;
const canon = (s: string) => normLabel(s.replace(/\p{Extended_Pictographic}/gu, ""));
const labeler = (p: DetectedProperty | undefined) => {
  const m = new Map((p?.options ?? []).map((o) => [o.value, o.label]));
  return (v: string | null | undefined) => (v ? v.split(";").map((x) => m.get(x) ?? x).join("; ") : null);
};

export async function liveFollowupIds(clientId: string, ids: string[]): Promise<{ marked: string[] } | null> {
  const hsIds = Array.from(new Set(ids.map((x) => String(x).replace(/@\d+$/, "")).filter((x) => /^\d+$/.test(x)))).slice(0, MAX_IDS);
  const [cfg, settings, { data: client }] = await Promise.all([
    loadRadarConfig(),
    loadClientSettings(clientId),
    supabaseAdmin().from("clients").select("name").eq("id", clientId).maybeSingle(),
  ]);
  const name = (client as { name?: string } | null)?.name ?? "";
  if (universeMode(settings, name) === "client") return null;
  if (!hsIds.length) return { marked: [] };
  const token = await hubspotTokenFor(clientId, settings.hubspot_source);
  const { catalog } = await loadPropertyCatalog(token);
  // Con varios clientes en el HubSpot (Nisum…) se revisa la propiedad de cada cuenta
  const subs = subAccounts(settings);
  const mappings = subs.length ? subs.map((s) => ({ m: subMapping(cfg, settings, s), n: s })) : [{ m: effectiveProperties(cfg, settings), n: name }];
  const props = new Map<string, DetectedProperty>();
  for (const { m, n } of mappings) {
    const p = detectProperties(m, catalog, n).find((d) => d.key === "contactStatus");
    if (p?.property) props.set(p.property, p);
  }
  if (!props.size) throw new Error("No se encontró «Asignación BullsEye por llamar» de este cliente en HubSpot.");
  const ctCanon = new Map(CT_ORDER.map((o) => [canon(o), o]));
  for (const [from, to] of Object.entries(cfg.contactAliases ?? {})) ctCanon.set(canon(from), to);
  const raw = await batchRead("contacts", hsIds, Array.from(props.keys()), token);
  const marked: string[] = [];
  for (const r of raw) {
    const ok = Array.from(props.entries()).some(([prop, d]) => {
      const label = (labeler(d)(r.properties[prop]) ?? "").trim();
      return !!label && (ctCanon.get(canon(label)) ?? label) === "Hacer Seguimiento";
    });
    if (ok) marked.push(r.id);
  }
  return { marked };
}
