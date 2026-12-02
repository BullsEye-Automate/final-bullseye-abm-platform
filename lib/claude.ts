import Anthropic from "@anthropic-ai/sdk";
import { logAiUsage } from "@/lib/aiUsageLogger";
import { processDef, type AiProcess } from "@/lib/aiProcesses";

export const CLAUDE_MODEL = process.env.CLAUDE_MODEL || "claude-sonnet-4-6";
export const HAIKU_MODEL  = process.env.CLAUDE_HAIKU_MODEL || "claude-haiku-4-5-20251001";

// ─── Llamada central a Claude ────────────────────────────────────────────────
// TODA llamada a la API de Claude pasa por callClaude(proceso, params, ctx):
//  1. Elige la llave del proceso (lib/aiProcesses.ts): process.env[envVar] y,
//     si no está, ANTHROPIC_API_KEY (fallback obligatorio).
//  2. Mantiene un cliente del SDK por llave.
//  3. Registra la llamada en ai_usage_log (área, proceso, dueño, cliente,
//     modelo, tokens de input/output/caché, nombre de la llave, costo).
// No crear clientes `new Anthropic(...)` en otros archivos.

const clients = new Map<string, Anthropic>();

type KeyChoice = { apiKey: string; keyName: string };

export function keyForProcess(proceso: AiProcess): KeyChoice {
  const def = processDef(proceso);
  const own = process.env[def.envVar]?.trim();
  if (own) return { apiKey: own, keyName: def.keyName };
  const shared = process.env.ANTHROPIC_API_KEY?.trim();
  if (!shared) throw new Error(`Falta ${def.envVar} y ANTHROPIC_API_KEY. Setearla en .env.local o en Vercel.`);
  // Se registra con el nombre de la variable, no del proceso: así se ve en
  // /admin/uso-ia qué procesos siguen con la llave compartida.
  return { apiKey: shared, keyName: "ANTHROPIC_API_KEY" };
}

function clientFor(apiKey: string): Anthropic {
  let c = clients.get(apiKey);
  if (!c) {
    c = new Anthropic({ apiKey });
    clients.set(apiKey, c);
  }
  return c;
}

export type CallContext = {
  clientId?: string | null;
  userId?: string | null;
  // Unidades de trabajo de la llamada (ej. empresas evaluadas en un lote),
  // para el costo por unidad de /admin/uso-ia. Ver `unidad` en aiProcesses.
  units?: number;
  metadata?: Record<string, unknown>;
};

export async function callClaude(
  proceso: AiProcess,
  params: Anthropic.MessageCreateParamsNonStreaming,
  ctx: CallContext = {}
): Promise<Anthropic.Message> {
  const def = processDef(proceso);
  const { apiKey, keyName } = keyForProcess(proceso);
  const msg = await clientFor(apiKey).messages.create(params);
  const u = msg.usage;
  void logAiUsage({
    clientId: ctx.clientId ?? null,
    userId: ctx.userId ?? null,
    functionName: def.functionName,
    model: msg.model || params.model,
    inputTokens: u.input_tokens,
    outputTokens: u.output_tokens,
    cacheReadTokens: u.cache_read_input_tokens ?? 0,
    cacheCreationTokens: u.cache_creation_input_tokens ?? 0,
    cacheCreation1hTokens: u.cache_creation?.ephemeral_1h_input_tokens ?? 0,
    webSearches: u.server_tool_use?.web_search_requests ?? 0,
    isBatch: false,
    area: def.area,
    proceso,
    dueno: def.dueno,
    keyName,
    metadata: ctx.units != null ? { ...(ctx.metadata ?? {}), units: ctx.units } : ctx.metadata,
  });
  return msg;
}

/** Devuelve el modelo configurado para el cliente, o el default global si no tiene uno asignado. */
export async function getClientModel(db: any, clientId: string): Promise<string> {
  try {
    const { data } = await db
      .from("client_configs")
      .select("claude_model")
      .eq("client_id", clientId)
      .maybeSingle();
    return data?.claude_model ?? CLAUDE_MODEL;
  } catch {
    return CLAUDE_MODEL;
  }
}
