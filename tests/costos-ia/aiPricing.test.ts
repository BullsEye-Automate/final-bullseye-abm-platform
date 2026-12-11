import { describe, expect, it } from "vitest";
import { computeCostUsd, isKnownModel, normalizeModel } from "@/lib/aiPricing";

const M = 1_000_000;
const near = (a: number, b: number) => expect(a).toBeCloseTo(b, 6);

describe("precios de Claude", () => {
  it("normaliza nombres con fecha o prefijo", () => {
    expect(normalizeModel("claude-haiku-4-5-20251001")).toBe("claude-haiku-4-5");
    expect(normalizeModel("anthropic.claude-opus-5-5")).toBe("claude-opus-5-5");
    expect(isKnownModel("claude-sonnet-4-6")).toBe(true);
    expect(isKnownModel("gpt-5")).toBe(false);
  });

  it("precios base de la página oficial", () => {
    near(computeCostUsd({ model: "claude-sonnet-4-6", inputTokens: M, outputTokens: M }), 3 + 15);
    near(computeCostUsd({ model: "claude-sonnet-5", inputTokens: M, outputTokens: M }), 2 + 10);
    near(computeCostUsd({ model: "claude-sonnet-5-5", inputTokens: M, outputTokens: M }), 2 + 10);
    near(computeCostUsd({ model: "claude-haiku-4-5-20251001", inputTokens: M, outputTokens: M }), 1 + 5);
    near(computeCostUsd({ model: "claude-haiku-5-5", inputTokens: 10_000, outputTokens: 0 }), 10_000 * 0.1 / M);
    near(computeCostUsd({ model: "claude-opus-4-8", inputTokens: M, outputTokens: M }), 5 + 25);
    near(computeCostUsd({ model: "claude-opus-5-5", inputTokens: M, outputTokens: M }), 4 + 20);
  });

  it("caché: lectura 0,1x (0,05x en Opus/Sonnet 5.5), escritura 1,25x (5 min) y 2x (1 h)", () => {
    near(computeCostUsd({ model: "claude-sonnet-4-6", inputTokens: 0, outputTokens: 0, cacheReadTokens: M }), 0.3);
    near(computeCostUsd({ model: "claude-sonnet-5-5", inputTokens: 0, outputTokens: 0, cacheReadTokens: M }), 0.1);
    near(computeCostUsd({ model: "claude-opus-5-5", inputTokens: 0, outputTokens: 0, cacheReadTokens: M }), 0.2);
    near(computeCostUsd({ model: "claude-fable-5-2", inputTokens: 0, outputTokens: 0, cacheReadTokens: M }), 0.2);
    near(computeCostUsd({ model: "claude-sonnet-4-6", inputTokens: 0, outputTokens: 0, cacheWrite5mTokens: M }), 3.75);
    near(computeCostUsd({ model: "claude-sonnet-4-6", inputTokens: 0, outputTokens: 0, cacheWrite1hTokens: M }), 6);
  });

  it("Haiku 5.5 sobre 100.000 tokens de prompt (contando caché) cobra la tarifa alta", () => {
    near(computeCostUsd({ model: "claude-haiku-5-5", inputTokens: 50_000, outputTokens: 0, cacheReadTokens: 60_000 }),
      (50_000 * 0.5 + 60_000 * 0.05) / M);
  });

  it("batch: 50% sobre tokens y caché; la búsqueda web no se descuenta", () => {
    near(computeCostUsd({ model: "claude-sonnet-4-6", inputTokens: M, outputTokens: M, cacheReadTokens: M, isBatch: true, webSearches: 2 }),
      (3 + 15 + 0.3) / 2 + 0.02);
  });

  it("modelo desconocido: precio de Sonnet 4.6 (no queda en 0)", () => {
    near(computeCostUsd({ model: "modelo-raro", inputTokens: M, outputTokens: 0 }), 3);
  });
});

describe("fila de ai_usage_log", async () => {
  const { buildUsageRow } = await import("@/lib/aiUsageLogger");
  it("separa la escritura de caché de 1 h y suma la búsqueda web", () => {
    const row = buildUsageRow({
      functionName: "formulario_reunion_resumen", model: "claude-sonnet-4-6", inputTokens: 1000, outputTokens: 500,
      cacheReadTokens: 2000, cacheCreationTokens: 3000, cacheCreation1hTokens: 1000, webSearches: 3,
      area: "SDR", proceso: "sdr_resumen_reunion", dueno: "ihincapie", keyName: "sdr-resumen-reunion-ihincapie", clientId: "c1",
    });
    const expected = (1000 * 3 + 500 * 15 + 2000 * 0.3 + 2000 * 3 * 1.25 + 1000 * 3 * 2) / 1_000_000 + 0.03;
    expect(row.cost_usd).toBeCloseTo(expected, 8);
    expect(row).toMatchObject({ area: "SDR", proceso: "sdr_resumen_reunion", key_name: "sdr-resumen-reunion-ihincapie", cache_read_tokens: 2000, cache_creation_tokens: 3000, is_batch: false, client_id: "c1" });
    expect(row.metadata).toMatchObject({ cache_creation_1h_tokens: 1000, web_searches: 3 });
  });
});
