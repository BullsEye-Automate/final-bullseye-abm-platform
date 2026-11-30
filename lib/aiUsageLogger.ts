import { supabaseAdmin } from "@/lib/supabase";
import { computeCostUsd, isKnownModel } from "@/lib/aiPricing";

// Registro de cada llamada a Claude en ai_usage_log. Lo llama callClaude
// (lib/claude.ts) después de cada request; no llamarlo a mano.
// Precios en lib/aiPricing.ts (tabla oficial, con caché, batch y búsqueda web).

export type AiUsageEntry = {
  clientId?: string | null;
  userId?: string | null;
  functionName: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number;
  cacheCreationTokens?: number;      // 5 min + 1 h
  cacheCreation1hTokens?: number;    // parte de cacheCreationTokens escrita con TTL de 1 h
  isBatch?: boolean;
  webSearches?: number;
  area?: string;
  proceso?: string;
  dueno?: string;
  keyName?: string;                  // nombre de la llave (nunca su valor)
  metadata?: Record<string, unknown>;
  // Costos fuera de los tokens que no sean búsqueda web (esa se calcula sola).
  extraCostUsd?: number;
};

// Columnas que agrega supabase/20261201_ai_usage_log_procesos_migration.sql.
// Mientras la migración no se corra en una base, el insert con ellas falla:
// se reintenta sin ellas (lo nuevo queda en metadata) y se vuelve a probar a los
// 5 minutos: si PostgREST aún no había recargado el esquema después de la
// migración (error PGRST204), las filas siguientes ya vuelven a usar las columnas.
const NEW_COLUMNS = ["area", "proceso", "dueno", "key_name", "cache_read_tokens", "cache_creation_tokens", "is_batch"] as const;
const RETRY_NEW_COLUMNS_MS = 5 * 60_000;
let newColumnsRetryAt = 0;

const warnedModels = new Set<string>();

export function buildUsageRow(e: AiUsageEntry) {
  const cacheCreation = e.cacheCreationTokens ?? 0;
  const write1h = Math.min(e.cacheCreation1hTokens ?? 0, cacheCreation);
  const cost_usd =
    computeCostUsd({
      model: e.model,
      inputTokens: e.inputTokens,
      outputTokens: e.outputTokens,
      cacheReadTokens: e.cacheReadTokens ?? 0,
      cacheWrite5mTokens: cacheCreation - write1h,
      cacheWrite1hTokens: write1h,
      isBatch: e.isBatch,
      webSearches: e.webSearches,
    }) + (e.extraCostUsd ?? 0);

  const metadata: Record<string, unknown> = { ...(e.metadata ?? {}) };
  if (write1h) metadata.cache_creation_1h_tokens = write1h;
  if (e.webSearches) metadata.web_searches = e.webSearches;

  return {
    client_id: e.clientId ?? null,
    user_id: e.userId ?? null,
    function_name: e.functionName,
    model: e.model,
    input_tokens: e.inputTokens,
    output_tokens: e.outputTokens,
    cost_usd,
    metadata: Object.keys(metadata).length ? metadata : null,
    area: e.area ?? null,
    proceso: e.proceso ?? null,
    dueno: e.dueno ?? null,
    key_name: e.keyName ?? null,
    cache_read_tokens: e.cacheReadTokens ?? 0,
    cache_creation_tokens: cacheCreation,
    is_batch: e.isBatch ?? false,
  };
}

function withoutNewColumns(row: ReturnType<typeof buildUsageRow>) {
  const legacy: Record<string, unknown> = { ...row };
  const extra: Record<string, unknown> = {};
  for (const c of NEW_COLUMNS) {
    if (row[c] !== null && row[c] !== 0 && row[c] !== false) extra[c] = row[c];
    delete legacy[c];
  }
  legacy.metadata = Object.keys(extra).length ? { ...(row.metadata ?? {}), ...extra } : row.metadata;
  return legacy;
}

export async function logAiUsage(e: AiUsageEntry): Promise<void> {
  try {
    if (!isKnownModel(e.model) && !warnedModels.has(e.model)) {
      warnedModels.add(e.model);
      console.warn(`[aiUsageLogger] Modelo sin precio en lib/aiPricing.ts: ${e.model} (se usa el de Sonnet 4.6)`);
    }
    const row = buildUsageRow(e);
    const db = supabaseAdmin();
    if (Date.now() >= newColumnsRetryAt) {
      const { error } = await db.from("ai_usage_log").insert(row);
      if (!error) return;
      // 42703 = columna inexistente (Postgres); PGRST204 = PostgREST no la conoce.
      if (error.code !== "42703" && error.code !== "PGRST204" && !/column/i.test(error.message)) throw error;
      newColumnsRetryAt = Date.now() + RETRY_NEW_COLUMNS_MS;
      console.warn(`[aiUsageLogger] ai_usage_log no aceptó las columnas nuevas (${error.code}: ${error.message}). Correr supabase/20261201_ai_usage_log_procesos_migration.sql y, si ya se corrió, "notify pgrst, 'reload schema';". Se reintenta en 5 min.`);
    }
    const { error } = await db.from("ai_usage_log").insert(withoutNewColumns(row));
    if (error) throw error;
  } catch (err) {
    // El logging nunca debe romper el flujo principal
    console.warn("[aiUsageLogger] Error al registrar uso:", err);
  }
}
