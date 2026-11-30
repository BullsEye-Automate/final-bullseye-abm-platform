import type { SupabaseClient } from "@supabase/supabase-js";
import { peithoConfigured } from "@/lib/peithoIntegration";
import { EXTERNAL_PROCESSES } from "@/lib/aiProcesses";
import type { UsageRow } from "@/lib/aiCostReport";

// Costo de Claude de Peitho para /admin/uso-ia (dic-2026). Peitho registra sus
// llamadas en su propia base (ai_usage_log del proyecto «peitho») y las expone
// sumadas en GET /integration-usage (peitho-backend/src/routes/integration.ts),
// con la misma clave de integración que usa el resto del portal. Aquí se
// convierten en filas del informe de costos, área «Peitho».

type PeithoUsageRow = {
  proceso: string;
  area: string | null;
  dueno: string | null;
  key_name: string | null;
  model: string;
  client_external_id: string | null;
  client_name: string | null;
  calls: number;
  meetings: number;
  input_tokens: number | string;
  output_tokens: number | string;
  cache_read_tokens: number | string;
  cache_creation_tokens: number | string;
  web_searches: number;
  cost_usd: number;
};

export type PeithoUsageResult = {
  ok: boolean;
  error?: string;
  rows: UsageRow[];
  // Clientes de Peitho que no calzan con un cliente del portal (por ID Cliente).
  clientNames: Record<string, string>;
  calls: number;
  cost: number;
};

const TIMEOUT_MS = 10_000;

export async function fetchPeithoUsage(db: SupabaseClient, from: Date, to: Date): Promise<PeithoUsageResult> {
  const empty: PeithoUsageResult = { ok: false, rows: [], clientNames: {}, calls: 0, cost: 0 };
  if (!peithoConfigured()) return { ...empty, error: "Falta PEITHO_BACKEND_URL / PEITHO_INTEGRATION_KEY" };

  let data: { rows?: PeithoUsageRow[]; error?: string };
  try {
    const url = `${process.env.PEITHO_BACKEND_URL!.replace(/\/+$/, "")}/integration-usage?from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}`;
    const res = await fetch(url, {
      headers: { "x-peitho-integration-key": process.env.PEITHO_INTEGRATION_KEY! },
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    data = await res.json().catch(() => ({ error: `Peitho respondió ${res.status}` }));
    if (!res.ok) return { ...empty, error: data.error ?? `Peitho respondió ${res.status}` };
  } catch (err) {
    return { ...empty, error: err instanceof Error ? err.message : "No se pudo conectar con Peitho" };
  }

  // external_id de Peitho = "ID Cliente" de la Maestra = id o slug del cliente en el portal.
  const ext = [...new Set((data.rows ?? []).map((r) => r.client_external_id).filter((x): x is string => !!x))];
  const byExt = new Map<string, string>();
  if (ext.length) {
    const uuids = ext.filter((x) => /^[0-9a-f-]{36}$/i.test(x));
    const [{ data: byId }, { data: bySlug }] = await Promise.all([
      uuids.length ? db.from("clients").select("id").in("id", uuids) : Promise.resolve({ data: [] as { id: string }[] }),
      db.from("clients").select("id, slug").in("slug", ext),
    ]);
    for (const c of (byId ?? []) as { id: string }[]) byExt.set(c.id, c.id);
    for (const c of (bySlug ?? []) as { id: string; slug: string }[]) byExt.set(c.slug, c.id);
  }

  const clientNames: Record<string, string> = {};
  const rows: UsageRow[] = (data.rows ?? []).map((r) => {
    let clientId: string | null = r.client_external_id ? byExt.get(r.client_external_id) ?? null : null;
    if (!clientId && r.client_name) {
      // Cliente de Peitho sin calce en el portal: se muestra con su nombre.
      clientId = `peitho:${r.client_name}`;
      clientNames[clientId] = `${r.client_name} (Peitho)`;
    }
    const def = (EXTERNAL_PROCESSES as Record<string, { functionName: string }>)[r.proceso];
    return {
      created_at: to.toISOString(),
      client_id: clientId,
      function_name: def?.functionName ?? `peitho:${r.proceso}`,
      proceso: def ? r.proceso : null,
      area: "Peitho",
      dueno: r.dueno,
      key_name: r.key_name,
      model: r.model,
      input_tokens: Number(r.input_tokens) || 0,
      output_tokens: Number(r.output_tokens) || 0,
      cache_read_tokens: Number(r.cache_read_tokens) || 0,
      cache_creation_tokens: Number(r.cache_creation_tokens) || 0,
      cost_usd: Number(r.cost_usd) || 0,
      metadata: { units: Number(r.meetings) || 0, web_searches: r.web_searches },
      calls: Number(r.calls) || 0,
    };
  });

  return {
    ok: true,
    rows,
    clientNames,
    calls: rows.reduce((s, r) => s + (r.calls ?? 0), 0),
    cost: rows.reduce((s, r) => s + Number(r.cost_usd), 0),
  };
}
