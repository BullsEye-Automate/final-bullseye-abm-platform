// Reporte SDR 360 — datos del servidor. Reutiliza las mismas fuentes de
// Células SDR (planilla de metas, reuniones ya sincronizadas y llamadas de
// Allo por día × SDR × cliente, con su caché por mes) y el stock que el
// Centro de prospección calcula cada viernes (centro_intel). El cálculo
// está en compute.ts.
import { loadBase } from "@/lib/celulasSdr/server/base";
import { loadAlloMonth } from "@/lib/celulasSdr/server/allo";
import { chileToday, shiftMonth } from "@/lib/celulasSdr/calendar";
import { supabaseAdmin } from "@/lib/supabase";
import type { CallDay, DataWarning } from "@/lib/celulasSdr/types";
import { buildReport360, prevBusinessDay, type Report360, type StockInput } from "./compute";

export type Report360Data = Report360 & { warnings: DataWarning[] };

const chileDay = (iso: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));

async function loadStock(parents: Set<string>, names: Map<string, string>, warnings: DataWarning[]): Promise<StockInput[]> {
  try {
    const since = new Date(Date.now() - 15 * 86_400_000).toISOString().slice(0, 10);
    const { data, error } = await supabaseAdmin()
      .from("centro_intel")
      .select("client_id, semana, generated_at, result")
      .eq("status", "ok")
      .gte("semana", since)
      .order("semana", { ascending: false });
    if (error) throw new Error(error.message);
    const seen = new Set<string>();
    const out: StockInput[] = [];
    for (const r of (data ?? []) as any[]) {
      if (seen.has(r.client_id) || !parents.has(r.client_id)) continue;
      seen.add(r.client_id);
      const s = r.result?.stock;
      out.push({
        clientId: r.client_id,
        client: names.get(r.client_id) ?? "Cliente",
        diasStock: s && typeof s.diasStock === "number" ? s.diasStock : null,
        sinGestion: Number(s?.sinGestion ?? 0),
        ritmoDiario: Number(s?.ritmoDiario ?? 0),
        at: chileDay(r.generated_at ?? new Date().toISOString()),
      });
    }
    return out;
  } catch (err) {
    warnings.push({ source: "Centro de prospección", message: `No se pudo leer el stock de la semana: ${(err as Error).message}` });
    return [];
  }
}

export async function buildReport360Data(day = chileToday()): Promise<Report360Data> {
  const month = day.slice(0, 7);
  const prevMonth = prevBusinessDay(day).slice(0, 7);
  const base = await loadBase(month);
  const warnings: DataWarning[] = [...base.warnings];

  // Allo: mes en curso, mes del día hábil anterior (el 1 de mes es el mes
  // pasado) y los 2 meses anteriores para las tasas. Los meses cerrados
  // vienen del caché largo de Células SDR. Si falla el mes en curso el
  // reporte no se envía (sin llamadas de ayer no tiene sentido).
  const months = Array.from(new Set([shiftMonth(month, -2), shiftMonth(month, -1), prevMonth, month]));
  const calls: CallDay[] = [];
  for (const m of months) {
    try {
      const r = await loadAlloMonth(m);
      calls.push(...r.calls);
      warnings.push(...r.warnings);
    } catch (err) {
      if (m === month || m === prevMonth) throw new Error(`No se pudieron leer las llamadas de Allo (${m}): ${(err as Error).message}`);
      warnings.push({ source: "Allo", message: `Sin llamadas de ${m} para las tasas: ${(err as Error).message}` });
    }
  }

  const parents = new Set<string>();
  for (const g of base.goals) if (g.month === month) parents.add(g.client.split("~")[0]);
  const names = new Map(base.clients.map((c) => [c.id, c.name]));
  const stock = await loadStock(parents, names, warnings);

  const report = buildReport360({ today: day, base, calls, stock });
  return { ...report, warnings };
}
