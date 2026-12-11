import { beforeEach, describe, expect, it, vi } from "vitest";

// SDK simulado: registra con qué llave se creó cada cliente.
const created: string[] = [];
vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    apiKey: string;
    constructor(o: { apiKey: string }) { this.apiKey = o.apiKey; created.push(o.apiKey); }
    messages = {
      create: async (p: { model: string }) => ({
        model: p.model,
        content: [],
        usage: {
          input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 400, cache_creation_input_tokens: 30,
          cache_creation: { ephemeral_1h_input_tokens: 0, ephemeral_5m_input_tokens: 30 },
          server_tool_use: { web_search_requests: 2 },
        },
      }),
    };
  },
}));
const logged: Record<string, unknown>[] = [];
vi.mock("@/lib/aiUsageLogger", () => ({ logAiUsage: async (e: Record<string, unknown>) => { logged.push(e); } }));

const { callClaude, keyForProcess } = await import("@/lib/claude");
const params = { model: "claude-haiku-4-5-20251001", max_tokens: 10, messages: [{ role: "user" as const, content: "hola" }] };

describe("callClaude", () => {
  beforeEach(() => {
    logged.length = 0;
    process.env.ANTHROPIC_API_KEY = "llave-compartida";
    delete process.env.ANTHROPIC_KEY_SDR_RESPUESTAS;
    delete process.env.ANTHROPIC_KEY_CONT_SECUENCIAS;
  });

  it("sin la llave del proceso usa ANTHROPIC_API_KEY y lo registra con ese nombre", () => {
    expect(keyForProcess("sdr_respuestas_lemlist")).toEqual({ apiKey: "llave-compartida", keyName: "ANTHROPIC_API_KEY" });
  });

  it("con la llave del proceso la usa y registra el nombre de la consola (nunca el valor)", async () => {
    process.env.ANTHROPIC_KEY_SDR_RESPUESTAS = "llave-sdr";
    await callClaude("sdr_respuestas_lemlist", params, { clientId: "c1", units: 1 });
    const e = logged[0];
    expect(e).toMatchObject({
      functionName: "lemlist_reply_classify", proceso: "sdr_respuestas_lemlist", area: "SDR", dueno: "amadriz",
      keyName: "sdr-respuestas-lemlist-amadriz", clientId: "c1", inputTokens: 100, outputTokens: 50,
      cacheReadTokens: 400, cacheCreationTokens: 30, webSearches: 2, isBatch: false, metadata: { units: 1 },
    });
    expect(JSON.stringify(e)).not.toContain("llave-sdr");
  });

  it("un cliente del SDK por llave (se reutiliza)", async () => {
    process.env.ANTHROPIC_KEY_CONT_SECUENCIAS = "llave-cont";
    await callClaude("cont_secuencias", params);
    await callClaude("cont_secuencias_revision", params); // misma llave, otro proceso
    await callClaude("cont_secuencias", params);
    expect(created.filter((k) => k === "llave-cont")).toHaveLength(1);
    expect(logged.map((e) => e.proceso)).toEqual(["cont_secuencias", "cont_secuencias_revision", "cont_secuencias"]);
  });

  it("sin ninguna llave falla con un mensaje claro", () => {
    delete process.env.ANTHROPIC_API_KEY;
    expect(() => keyForProcess("rep_insights_kam")).toThrow(/ANTHROPIC_KEY_REP_KAM y ANTHROPIC_API_KEY/);
  });
});
