import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { buildCostReport, chileMonthStart, type UsageRow } from "@/lib/aiCostReport";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/ai-usage/costos?periodo=30d|mes
// Costos de IA por área, proceso, grupo (con costo por unidad), dueño,
// cliente y llave. Requiere sesión (middleware). Lee ai_usage_log paginado
// (PostgREST corta en 1.000 filas por request).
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
    const data = await readRows(since.toISOString(), now.toISOString());

    const ids = [...new Set(data.map((r) => r.client_id).filter((x): x is string => !!x))];
    const clientNames: Record<string, string> = {};
    for (let i = 0; i < ids.length; i += 200) {
      const { data: cs } = await supabaseAdmin().from("clients").select("id, name").in("id", ids.slice(i, i + 200));
      for (const c of cs ?? []) clientNames[c.id] = c.name;
    }

    const report = buildCostReport(data, { from: since.toISOString(), to: now.toISOString(), clientNames });
    const hasNewColumns = data.length === 0 || data.some((r) => "proceso" in r);
    return NextResponse.json({ periodo, hasNewColumns, ...report });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Error al calcular costos" }, { status: 500 });
  }
}
