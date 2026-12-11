import { describe, expect, it } from "vitest";
import { buildCostReport, chileMonthStart, type UsageRow } from "@/lib/aiCostReport";

const row = (o: Partial<UsageRow>): UsageRow => ({
  created_at: "2026-11-20T12:00:00Z", client_id: null, function_name: "x", model: "claude-sonnet-4-6",
  input_tokens: 0, output_tokens: 0, cost_usd: 0, metadata: null, ...o,
});

describe("informe de costos de IA", () => {
  const data: UsageRow[] = [
    // P01 nuevo: 2 contactos con secuencia + revisión (sin unidad)
    row({ function_name: "message_generation_sequence", proceso: "cont_secuencias", area: "Contenido", dueno: "jguajardo", key_name: "cont-secuencias-contacto-jguajardo", client_id: "c1", cost_usd: 0.04, metadata: { units: 1 } }),
    row({ function_name: "message_generation_sequence", proceso: "cont_secuencias", area: "Contenido", dueno: "jguajardo", key_name: "cont-secuencias-contacto-jguajardo", client_id: "c1", cost_usd: 0.04, metadata: { units: 1 } }),
    row({ function_name: "message_review_haiku", proceso: "cont_secuencias_revision", area: "Contenido", dueno: "jguajardo", client_id: "c1", cost_usd: 0.02 }),
    // P03 antiguo (sin columnas nuevas): lote de 8 empresas
    row({ function_name: "portal_wishlist_fit", client_id: "c2", cost_usd: 0.08, metadata: { companies: 8 } }),
    // P02 antiguo: una llamada = una unidad
    row({ function_name: "allo_call_signal_analysis", client_id: "c2", cost_usd: 0.01 }),
    // Desconocido
    row({ function_name: "algo_raro", cost_usd: 0.01 }),
  ];
  const r = buildCostReport(data, { from: "a", to: "b", clientNames: { c1: "Cliente Uno", c2: "Cliente Dos" } });

  it("totales y agrupación por área (las filas antiguas se clasifican por function_name)", () => {
    expect(r.total.cost).toBeCloseTo(0.2);
    expect(Object.fromEntries(r.byArea.map((a) => [a.key, +a.cost.toFixed(4)]))).toEqual({ Contenido: 0.1, Prospección: 0.09, "Sin clasificar": 0.01 });
    expect(r.sinClasificar).toBeCloseTo(0.01);
    expect(r.sinCliente).toBeCloseTo(0.01);
  });

  it("costo por unidad: P01 por contacto (incluye la revisión), P03 por empresa evaluada", () => {
    const g = Object.fromEntries(r.byGrupo.map((x) => [x.key, x]));
    expect(g.P01).toMatchObject({ unidad: "contacto", units: 2, dueno: "jguajardo" });
    expect(g.P01.costPerUnit).toBeCloseTo(0.05);
    expect(g.P03).toMatchObject({ unidad: "empresa evaluada", units: 8 });
    expect(g.P03.costPerUnit).toBeCloseTo(0.01);
    expect(g.P02).toMatchObject({ unidad: "llamada", units: 1 });
  });

  it("por dueño, cliente (con nombre) y llave (las antiguas sin llave = ANTHROPIC_API_KEY)", () => {
    expect(r.byDueno.find((d) => d.key === "jguajardo")?.cost).toBeCloseTo(0.1);
    expect(r.byCliente.map((c) => c.label)).toEqual(["Cliente Uno", "Cliente Dos", "Sin cliente"]);
    expect(r.byKey.map((k) => k.key)).toContain("cont-secuencias-contacto-jguajardo");
    expect(r.byKey.some((k) => k.key.startsWith("ANTHROPIC_API_KEY"))).toBe(true);
  });

  it("inicio del mes en hora de Chile", () => {
    // 1-dic-2026 00:00 en Chile (verano, UTC-3) = 03:00 UTC
    expect(chileMonthStart(new Date("2026-12-15T12:00:00Z")).toISOString()).toBe("2026-12-01T03:00:00.000Z");
    // 1-jul-2026 00:00 en Chile (invierno, UTC-4) = 04:00 UTC
    expect(chileMonthStart(new Date("2026-07-10T12:00:00Z")).toISOString()).toBe("2026-07-01T04:00:00.000Z");
  });

  it("fila guardada con las columnas antiguas: la llave y la caché salen de metadata", () => {
    const r2 = buildCostReport([
      row({ function_name: "lemlist_reply_classify", cost_usd: 0.01, metadata: { key_name: "sdr-respuestas-lemlist-amadriz", cache_read_tokens: 500 } }),
      row({ function_name: "lemlist_reply_classify", cost_usd: 0.01 }),
    ], { from: "a", to: "b", clientNames: {} });
    expect(r2.byKey.map((k) => k.key).sort()).toEqual(["ANTHROPIC_API_KEY (antes del registro por llave)", "sdr-respuestas-lemlist-amadriz"]);
    expect(r2.total.cacheRead).toBe(500);
  });
});

describe("informe con filas de Peitho (agregadas)", () => {
  it("suma las llamadas agregadas, el área Peitho y el costo por reunión", () => {
    const r = buildCostReport([
      { created_at: "2026-12-01T00:00:00Z", client_id: "c1", function_name: "peitho:peitho_analisis", proceso: "peitho_analisis", area: "Peitho", dueno: "jkarmy", key_name: "peitho-analisis-jkarmy", model: "claude-sonnet-5", input_tokens: 1000, output_tokens: 100, cost_usd: 1.2, metadata: { units: 10 }, calls: 12 },
      { created_at: "2026-12-01T00:00:00Z", client_id: "peitho:Cliente X", function_name: "peitho:peitho_brief", proceso: "peitho_brief", area: "Peitho", dueno: "jkarmy", key_name: "ANTHROPIC_API_KEY", model: "claude-sonnet-5", input_tokens: 10, output_tokens: 10, cost_usd: 0.3, metadata: { units: 5 }, calls: 5 },
    ], { from: "a", to: "b", clientNames: { c1: "Cliente Uno", "peitho:Cliente X": "Cliente X (Peitho)" } });
    expect(r.total.calls).toBe(17);
    expect(r.byArea).toEqual([expect.objectContaining({ key: "Peitho", calls: 17 })]);
    const g = r.byGrupo.find((x) => x.key === "PEITHO")!;
    expect(g).toMatchObject({ unidad: "reunión", units: 15 });
    expect(g.costPerUnit).toBeCloseTo(0.1);
    expect(r.byCliente.map((c) => c.label)).toEqual(["Cliente Uno", "Cliente X (Peitho)"]);
    expect(r.sinClasificar).toBe(0);
  });
});

describe("cambio de área o dueño de un proceso", () => {
  it("el historial de P02 guardado como SDR/jkarmy se muestra en Prospección/amadriz", () => {
    const r = buildCostReport([
      { created_at: "2026-11-30T00:00:00Z", client_id: null, function_name: "allo_call_signal_analysis", proceso: "sdr_senales_llamadas", area: "SDR", dueno: "jkarmy", model: "claude-sonnet-4-6", input_tokens: 0, output_tokens: 0, cost_usd: 0.03, metadata: null },
      { created_at: "2026-11-01T00:00:00Z", client_id: null, function_name: "allo_call_signal_analysis", model: "claude-sonnet-4-6", input_tokens: 0, output_tokens: 0, cost_usd: 0.02, metadata: null },
    ], { from: "a", to: "b", clientNames: {} });
    expect(r.byArea.map((a) => a.key)).toEqual(["Prospección"]);
    expect(r.byDueno.map((d) => d.key)).toEqual(["amadriz"]);
    expect(r.byProceso.map((p) => p.key)).toEqual(["pros_senales_llamadas"]);
  });
});
