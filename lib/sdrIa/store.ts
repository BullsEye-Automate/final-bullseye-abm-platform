import { supabaseAdmin } from "@/lib/supabase";

// Guardado del laboratorio en allo_response_cache (sin migración, como las
// marcas de facturación): libretos versionados y el agente de ElevenLabs de
// cada cliente.
//   sdr_ia:playbook:<client_id> → { versions: PlaybookVersion[] } (últimas 20)
//   sdr_ia:agent:<client_id>    → AgentLink
//   sdr_ia:calls:v2:<client_id>:<días> → llamadas de Allo leídas (1 año; «Releer Allo» las renueva)
const LONG_TTL = 5 * 365 * 86_400_000;

export async function readKey<T>(key: string): Promise<T | null> {
  const { data, error } = await supabaseAdmin().from("allo_response_cache").select("response, expires_at").eq("cache_key", key).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  if (data.expires_at && Date.parse(data.expires_at) < Date.now()) return null;
  return data.response as T;
}

export async function writeKey(key: string, value: unknown, ttlMs = LONG_TTL): Promise<void> {
  const { error } = await supabaseAdmin().from("allo_response_cache").upsert(
    { cache_key: key, response: value, expires_at: new Date(Date.now() + ttlMs).toISOString() },
    { onConflict: "cache_key" }
  );
  if (error) throw new Error(error.message);
}
