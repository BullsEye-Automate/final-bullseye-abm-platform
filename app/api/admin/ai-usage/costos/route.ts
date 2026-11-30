import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { buildCostReport, chileMonthStart, type UsageRow } from "@/lib/aiCostReport";
import { fetchPeithoUsage } from "@/lib/peithoUsage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/ai-usage/costos?periodo=30d|mes
// Costos de IA por área, proceso, grupo (con costo por unidad), dueño,
// cliente y llave. Requiere sesión (middleware). Lee ai_usage_log paginado
// (PostgREST corta en 1.000 filas por request) y suma el costo de Peitho, que
// vive en su propia base (lib/peithoUsage.ts; si Peitho no responde, el
// informe sale igual con el aviso).
const PAGE = 1000;
const MAX_ROWS = 200_000;

async function readRows(since: string, until: string): Promise<UsageRow[]> {
  const db = supabaseAdmin();
  const out: UsageRow[] = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    // select("*"): las columnas nuevas pueden no existir si la migración
    // 20261201 aún no se corrió en esta base.
    const { data, error } = await db
      .from("ai_usage_log")
      .select("*")
      .gte("created_at", since)
      .lt("created_at", until)
      .order("created_at", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as UsageRow[]));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

export async function GET(req: NextRequest) {
  try {
    const periodo = req.nextUrl.searchParams.get("periodo") === "mes" ? "mes" : "30d";
    const now = new Date();
    const since = periodo === "mes" ? chileMonthStart(now) : new Date(now.getTime() - 30 * 86_400_000);
    const [data, peitho] = await Promise.all([
      readRows(since.toISOString(), now.toISOString()),
      fetchPeithoUsage(supabaseAdmin(), since, now),
    ]);

    const ids = [...new Set([...data, ...peitho.rows].map((r) => r.client_id).filter((x): x is string => !!x && !x.startsWith("peitho:")))];
    const clientNames: Record<string, string> = {};
    for (let i = 0; i < ids.length; i += 200) {
      const { data: cs } = await supabaseAdmin().from("clients").select("id, name").in("id", ids.slice(i, i + 200));
      for (const c of cs ?? []) clientNames[c.id] = c.name;
    }

    const report = buildCostReport([...data, ...peitho.rows], {
      from: since.toISOString(),
      to: now.toISOString(),
      clientNames: { ...clientNames, ...peitho.clientNames },
    });
    // Peitho conectado pero aún sin llamadas registradas: igual se muestra su área.
    if (peitho.ok && !report.byArea.some((a) => a.key === "Peitho")) {
      report.byArea.push({ key: "Peitho", label: "Peitho (sin llamadas registradas en el período)", calls: 0, cost: 0, input: 0, output: 0, cacheRead: 0, share: 0 });
    }
    const hasNewColumns = data.length === 0 || data.some((r) => "proceso" in r);
    return NextResponse.json({
      periodo,
      hasNewColumns,
      peitho: { ok: peitho.ok, error: peitho.error ?? null, calls: peitho.calls, cost: peitho.cost },
      ...report,
    });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Error al calcular costos" }, { status: 500 });
  }
}
