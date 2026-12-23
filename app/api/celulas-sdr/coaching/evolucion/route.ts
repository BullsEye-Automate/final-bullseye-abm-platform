import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { loadAlloMonth } from "@/lib/celulasSdr/server/allo";
import { buildEvolution, prevMonth } from "@/lib/celulasSdr/coaching";
import { chileToday } from "@/lib/celulasSdr/calendar";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Evolución mensual del puntaje de Allo por SDR, por ítem de la pauta y por
// cliente (Score y coaching, reunión con Tati 23-dic-2026). Lee los meses de
// Allo con el mismo caché de Células SDR (de a uno, por el límite de Allo) y
// devuelve solo promedios: nada del prospecto.
// GET ?months=6 (3–12).
export async function GET(req: NextRequest) {
  try {
    const u = (await supabaseServer().auth.getUser()).data.user;
    if (!u || (u.app_metadata as any)?.role) return NextResponse.json({ error: "Sin sesión" }, { status: 401 });
  } catch {
    return NextResponse.json({ error: "Sin sesión" }, { status: 401 });
  }
  const n = Math.min(12, Math.max(3, Number(req.nextUrl.searchParams.get("months")) || 6));
  const months: string[] = [chileToday().slice(0, 7)];
  while (months.length < n) months.unshift(prevMonth(months[0]));
  const evals: Parameters<typeof buildEvolution>[0] = [];
  const warnings: string[] = [];
  for (const m of [...months].reverse()) {
    try {
      const r = await loadAlloMonth(m);
      for (const e of r.evals) evals.push({ d: e.d, s: e.s, c: e.c, score: e.score, crit: e.crit });
    } catch (e) {
      warnings.push(`Allo ${m}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  const evo = buildEvolution(evals, months);
  evo.warnings = warnings;
  return NextResponse.json(evo);
}
