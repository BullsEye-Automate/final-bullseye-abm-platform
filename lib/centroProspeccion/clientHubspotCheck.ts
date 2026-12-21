import { supabaseAdmin } from "@/lib/supabase";
import { normalizeDomain } from "@/lib/hubspotPool";
import { searchAll } from "@/lib/radarAbm/server/hubspot";
import { hubspotTokenFor } from "@/lib/radarAbm/server/store";

// Clientes con HubSpot propio (Umine, Simplex…): antes de recomendar una
// empresa se busca su dominio en vivo en ESE HubSpot (21-dic-2026). Pulso solo
// trae las empresas con status de BullsEye; ahí también están los clientes
// actuales y las que el cliente o BullsEye trabajaron por otra vía.
// Solo lectura, una consulta por cada 100 dominios.

export type LiveHit = { level: "block" | "note"; reason: string };
export type LiveCheck = { hits: Map<string, LiveHit>; error?: string };

export function classifyLive(p: Record<string, string | null>): LiveHit {
  const name = p.name || p.domain || "empresa";
  const stage = (p.lifecyclestage ?? "").toLowerCase();
  if (stage === "customer") return { level: "block", reason: `Ya es cliente en el HubSpot del cliente («${name}»)` };
  if (stage === "opportunity") return { level: "block", reason: `Ya tiene una oportunidad en el HubSpot del cliente («${name}»)` };
  const last = (p.notes_last_contacted ?? "").slice(0, 10);
  const contacts = Number(p.num_associated_contacts) || 0;
  const detail = last ? `último contacto ${last}` : contacts ? `${contacts} contactos, sin actividad` : "sin contactos ni actividad";
  return { level: "note", reason: `Ya existe en el HubSpot del cliente: «${name}» (${detail})` };
}

/** null = el cliente se trabaja en el HubSpot de BullsEye (lo cubre Pulso). */
export async function checkClientHubspot(clientId: string, domains: (string | null | undefined)[]): Promise<LiveCheck | null> {
  const { data, error } = await supabaseAdmin().from("radar_abm_clients").select("hubspot_source").eq("client_id", clientId).maybeSingle();
  if (error) return { hits: new Map(), error: error.message };
  if ((data as { hubspot_source?: string } | null)?.hubspot_source !== "client") return null;
  const hits = new Map<string, LiveHit>();
  const list = Array.from(new Set(domains.map((d) => normalizeDomain(d)).filter((d): d is string => !!d)));
  try {
    if (!list.length) return { hits };
    const token = await hubspotTokenFor(clientId, "client");
    for (let i = 0; i < list.length; i += 100) {
      const rows = await searchAll("companies", [{ filters: [{ propertyName: "domain", operator: "IN", values: list.slice(i, i + 100) }] }],
        ["name", "domain", "lifecyclestage", "notes_last_contacted", "num_associated_contacts"], token);
      for (const r of rows) {
        const d = normalizeDomain(r.properties.domain);
        if (!d) continue;
        const h = classifyLive(r.properties);
        // Con fichas duplicadas manda la que bloquea
        if (!hits.has(d) || h.level === "block") hits.set(d, h);
      }
    }
    return { hits };
  } catch (e) {
    return { hits, error: (e as Error).message };
  }
}
