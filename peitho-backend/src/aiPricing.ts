// Copia de lib/aiPricing.ts del portal BullsEye (mismo repo, rama main): peitho-backend
// es un paquete aparte (Root Directory en Railway) y no puede importarlo. Si cambia
// un precio, actualizar las dos copias.
//
// Precios de la API de Claude (USD por millón de tokens).
// Fuente: https://platform.claude.com/docs/en/about-claude/pricing (leída el
// 30-nov-2026). Actualizar aquí si Anthropic cambia tarifas.
//
// Reglas de la página:
//  - Escritura de caché: 1,25x el input (5 min) o 2x (1 h), todos los modelos.
//  - Lectura de caché: 0,1x el input, salvo Opus 5.5 y Sonnet 5.5 (0,05x) y
//    Fable/Mythos 5.1 y 5.2 (0,025x). Aquí va el precio de lectura explícito.
//  - Batch API: 50% de descuento en input y output; se suma a los
//    multiplicadores de caché.
//  - Haiku 5.5 cobra más si el prompt supera 100.000 tokens (cuentan input +
//    lecturas + escrituras de caché de esa request).
//  - Búsqueda web: US$10 por 1.000 búsquedas (no tiene descuento batch).

type Price = { input: number; output: number; cacheRead: number };

const P = (input: number, output: number, cacheRead: number): Price => ({ input, output, cacheRead });

export const PRICING: Record<string, Price> = {
  "claude-fable-5-2":  P(8, 40, 0.2),
  "claude-mythos-5-2": P(8, 40, 0.2),
  "claude-fable-5-1":  P(10, 50, 0.25),
  "claude-mythos-5-1": P(10, 50, 0.25),
  "claude-fable-5":    P(10, 50, 1),
  "claude-mythos-5":   P(10, 50, 1),
  "claude-opus-5-5":   P(4, 20, 0.2),
  "claude-opus-5":     P(5, 25, 0.5),
  "claude-opus-4-8":   P(5, 25, 0.5),
  "claude-opus-4-7":   P(5, 25, 0.5),
  "claude-opus-4-6":   P(5, 25, 0.5),
  "claude-opus-4-5":   P(5, 25, 0.5),
  "claude-opus-4-1":   P(15, 75, 1.5),   // retirado
  "claude-opus-4":     P(15, 75, 1.5),   // retirado
  "claude-sonnet-5-5": P(2, 10, 0.1),
  "claude-sonnet-5":   P(2, 10, 0.2),
  "claude-sonnet-4-6": P(3, 15, 0.3),
  "claude-sonnet-4-5": P(3, 15, 0.3),
  "claude-sonnet-4":   P(3, 15, 0.3),    // retirado
  "claude-haiku-5-5":  P(0.1, 0.5, 0.01),
  "claude-haiku-4-5":  P(1, 5, 0.1),
};

// Haiku 5.5 sobre 100.000 tokens de prompt.
const HAIKU_55_LONG: Price = P(0.5, 2.5, 0.05);
const HAIKU_55_THRESHOLD = 100_000;

export const CACHE_WRITE_5M = 1.25;
export const CACHE_WRITE_1H = 2;
export const BATCH_DISCOUNT = 0.5;
export const WEB_SEARCH_USD = 0.01;

// Precio por defecto para un modelo desconocido: Sonnet 4.6 (el default de
// la app). Mejor sobreestimar que dejar el costo en 0.
const FALLBACK = PRICING["claude-sonnet-4-6"];

// "claude-haiku-4-5-20251001" → "claude-haiku-4-5"; quita prefijos de
// proveedor ("anthropic.") y sufijos de contexto ("[1m]").
export function normalizeModel(model: string): string {
  return model
    .trim()
    .toLowerCase()
    .replace(/^anthropic\./, "")
    .replace(/\[[^\]]*\]$/, "")
    .replace(/[-@]\d{8}$/, "");
}

export function isKnownModel(model: string): boolean {
  return normalizeModel(model) in PRICING;
}

export type UsageForCost = {
  model: string;
  inputTokens: number;            // input sin caché
  outputTokens: number;
  cacheReadTokens?: number;
  cacheWrite5mTokens?: number;
  cacheWrite1hTokens?: number;
  isBatch?: boolean;
  webSearches?: number;
};

export function priceFor(model: string, promptTokens = 0): Price {
  const m = normalizeModel(model);
  if (m === "claude-haiku-5-5" && promptTokens > HAIKU_55_THRESHOLD) return HAIKU_55_LONG;
  return PRICING[m] ?? FALLBACK;
}

export function computeCostUsd(u: UsageForCost): number {
  const read = u.cacheReadTokens ?? 0;
  const w5 = u.cacheWrite5mTokens ?? 0;
  const w1 = u.cacheWrite1hTokens ?? 0;
  const price = priceFor(u.model, u.inputTokens + read + w5 + w1);
  const tokens =
    u.inputTokens * price.input +
    u.outputTokens * price.output +
    read * price.cacheRead +
    w5 * price.input * CACHE_WRITE_5M +
    w1 * price.input * CACHE_WRITE_1H;
  const factor = u.isBatch ? BATCH_DISCOUNT : 1;
  return (tokens / 1_000_000) * factor + (u.webSearches ?? 0) * WEB_SEARCH_USD;
}
