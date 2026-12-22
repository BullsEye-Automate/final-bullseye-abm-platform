import { supabaseAdmin } from "@/lib/supabase";
import { compactName } from "@/lib/academiaSdr/catalog";
import type { SummaryAi } from "./summary";

// Informe de reunión guardado (18-dic-2026, pedido de BullsEye): el informe
// que se le manda al cliente por cada reunión agendada (Formulario de
// reuniones y Oportunidades → Resumen de reunión) queda guardado para que
// Peitho lo muestre en el research de esa reunión y no repita las búsquedas
// web (ver /api/integracion-peitho/informe-reunion). Se guarda dos veces: por
// cliente + contacto y por cliente + empresa (respaldo cuando el contacto
// cambia de nombre). Vence a los 180 días.

export type StoredReport = {
  client_id: string | null;
  cliente: string;
  empresa: string;
  contacto: string;
  cargo: string;
  pais: string;
  fecha_reunion: string;
  // Comentario del SDR tal como lo escribió en el formulario ("" en el
  // mensaje pegado: ahí lo que contó el contacto ya va en informe.lo_que_conto)
  comentario_sdr: string;
  informe: SummaryAi;
  at: string;
};

const PREFIX = "informe_reunion:v1:";
const TTL_MS = 180 * 86400000;

function contactKey(clientKey: string, contacto: string): string | null {
  const c = compactName(contacto);
  return clientKey && c ? `${PREFIX}${clientKey}:c:${c}` : null;
}

function companyKey(clientKey: string, empresa: string): string | null {
  const e = compactName(empresa);
  return clientKey && e ? `${PREFIX}${clientKey}:e:${e}` : null;
}

// Sin datos web de la empresa el informe no le sirve a Peitho, pero sí es el
// mensaje que se le manda al cliente (lib/envioClientes): va en su propia clave.
function partialKey(clientKey: string, contacto: string): string | null {
  const c = compactName(contacto);
  return clientKey && c ? `${PREFIX}${clientKey}:p:${c}` : null;
}

export async function saveMeetingReport(clientKey: string, r: StoredReport): Promise<void> {
  const all = r.informe.sobre_empresa.texto ? [contactKey(clientKey, r.contacto), companyKey(clientKey, r.empresa)] : [partialKey(clientKey, r.contacto)];
  const keys = all.filter((k): k is string => !!k);
  if (!keys.length) return;
  const expires_at = new Date(Date.now() + TTL_MS).toISOString();
  try {
    const { error } = await supabaseAdmin()
      .from("allo_response_cache")
      .upsert(keys.map((cache_key) => ({ cache_key, response: r, expires_at })), { onConflict: "cache_key" });
    if (error) console.error("No se pudo guardar el informe de la reunión:", error.message);
  } catch (err) {
    console.error("No se pudo guardar el informe de la reunión:", err);
  }
}

async function read(key: string | null): Promise<StoredReport | null> {
  if (!key) return null;
  const { data } = await supabaseAdmin()
    .from("allo_response_cache")
    .select("response, expires_at")
    .eq("cache_key", key)
    .maybeSingle();
  if (data && new Date(data.expires_at).getTime() > Date.now()) return data.response as StoredReport;
  return null;
}

// Busca el informe de una reunión. clientKeys: id del cliente en la app y/o
// su nombre compactado (así se guardó cuando el formulario no reconoció al
// cliente). Primero por contacto; si no, por empresa (match: "empresa").
export async function findMeetingReport(
  clientKeys: string[],
  contacto: string,
  empresa: string
): Promise<{ report: StoredReport; match: "contacto" | "empresa" } | null> {
  for (const k of clientKeys) {
    const r = await read(contactKey(k, contacto));
    if (r) return { report: r, match: "contacto" };
  }
  for (const k of clientKeys) {
    const r = await read(companyKey(k, empresa));
    if (r) return { report: r, match: "empresa" };
  }
  return null;
}

// Informe sin datos web de la empresa (solo para el envío a clientes)
export async function findPartialReport(clientKeys: string[], contacto: string): Promise<StoredReport | null> {
  for (const k of clientKeys) {
    const r = await read(partialKey(k, contacto));
    if (r) return r;
  }
  return null;
}
