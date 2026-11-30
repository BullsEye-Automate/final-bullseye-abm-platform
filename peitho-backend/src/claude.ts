import Anthropic from '@anthropic-ai/sdk';
import { pool } from './db';
import { computeCostUsd } from './aiPricing';

// Llamada central a Claude de Peitho (dic-2026, costos por proceso). Mismo
// patrón que el portal BullsEye (lib/claude.ts en main):
//  1. Cada proceso tiene su llave: process.env[envVar] y, si no está,
//     ANTHROPIC_API_KEY (fallback obligatorio — sin llaves nuevas todo sigue
//     igual que antes).
//  2. Un cliente del SDK por llave.
//  3. Cada llamada queda en la tabla ai_usage_log de la base de Peitho
//     (migración 041) con proceso, reunión, cliente, modelo, tokens, caché,
//     búsquedas web, nombre de la llave (nunca su valor) y costo.
// No crear `new Anthropic()` en otros archivos.

export const PEITHO_AI_PROCESSES = {
  peitho_brief: {
    keyName: 'peitho-brief-jkarmy',
    envVar: 'ANTHROPIC_KEY_PEITHO_BRIEF',
    descripcion: 'Brief previo a la reunión (research con búsqueda web)',
  },
  peitho_analisis: {
    keyName: 'peitho-analisis-jkarmy',
    envVar: 'ANTHROPIC_KEY_PEITHO_ANALISIS',
    descripcion: 'Análisis post-reunión (transcripción)',
  },
  peitho_sitio_web: {
    keyName: 'peitho-sitio-web-jkarmy',
    envVar: 'ANTHROPIC_KEY_PEITHO_SITIO_WEB',
    descripcion: 'Lectura del sitio web del cliente para la base de conocimiento',
  },
} as const;

export type PeithoAiProcess = keyof typeof PEITHO_AI_PROCESSES;
export const PEITHO_AREA = 'Peitho';
export const PEITHO_DUENO = 'jkarmy';

const clients = new Map<string, Anthropic>();

export function keyForProcess(proceso: PeithoAiProcess): { apiKey: string; keyName: string } {
  const def = PEITHO_AI_PROCESSES[proceso];
  const own = process.env[def.envVar]?.trim();
  if (own) return { apiKey: own, keyName: def.keyName };
  const shared = process.env.ANTHROPIC_API_KEY?.trim();
  if (!shared) throw new Error(`Falta ${def.envVar} y ANTHROPIC_API_KEY en las variables de Railway`);
  return { apiKey: shared, keyName: 'ANTHROPIC_API_KEY' };
}

function clientFor(apiKey: string): Anthropic {
  let c = clients.get(apiKey);
  if (!c) {
    c = new Anthropic({ apiKey });
    clients.set(apiKey, c);
  }
  return c;
}

export type CallContext = { meetingId?: string | null; clientId?: string | null };

export async function callClaude(
  proceso: PeithoAiProcess,
  params: Anthropic.MessageCreateParamsNonStreaming,
  options: Anthropic.RequestOptions = {},
  ctx: CallContext = {}
): Promise<Anthropic.Message> {
  const { apiKey, keyName } = keyForProcess(proceso);
  const msg = await clientFor(apiKey).messages.create(params, options);
  void logUsage(proceso, keyName, msg, params.model, ctx);
  return msg;
}

// Si la migración 041 aún no se corrió, el insert falla: se avisa una vez por
// instancia y la llamada a Claude sigue normal.
let warnedMissingTable = false;

async function logUsage(
  proceso: PeithoAiProcess,
  keyName: string,
  msg: Anthropic.Message,
  requestedModel: string,
  ctx: CallContext
): Promise<void> {
  try {
    const u = msg.usage;
    const cacheRead = u.cache_read_input_tokens ?? 0;
    const cacheCreation = u.cache_creation_input_tokens ?? 0;
    const write1h = Math.min(u.cache_creation?.ephemeral_1h_input_tokens ?? 0, cacheCreation);
    const webSearches = u.server_tool_use?.web_search_requests ?? 0;
    const webFetches = (u.server_tool_use as { web_fetch_requests?: number } | null | undefined)?.web_fetch_requests ?? 0;
    const model = msg.model || requestedModel;
    const cost = computeCostUsd({
      model,
      inputTokens: u.input_tokens,
      outputTokens: u.output_tokens,
      cacheReadTokens: cacheRead,
      cacheWrite5mTokens: cacheCreation - write1h,
      cacheWrite1hTokens: write1h,
      webSearches,
    });
    await pool.query(
      `insert into ai_usage_log
         (proceso, area, dueno, key_name, meeting_id, client_id, model,
          input_tokens, output_tokens, cache_read_tokens, cache_creation_tokens,
          web_searches, web_fetches, stop_reason, cost_usd)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
      [
        proceso, PEITHO_AREA, PEITHO_DUENO, keyName, ctx.meetingId ?? null, ctx.clientId ?? null, model,
        u.input_tokens, u.output_tokens, cacheRead, cacheCreation,
        webSearches, webFetches, msg.stop_reason ?? null, cost,
      ]
    );
  } catch (error) {
    if (!warnedMissingTable) {
      warnedMissingTable = true;
      console.warn('[claude] no se pudo registrar el uso en ai_usage_log (¿falta correr la migración 041?)', error);
    }
  }
}
