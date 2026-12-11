import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { findMasterRow, readMasterClients } from "@/lib/radarAbm/server/masterClients";
import { classifyPending } from "@/lib/radarAbm/server/marketVoice";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Vercel Cron (L-V, ver vercel.json): clasifica las llamadas de Allo nuevas
// de cada cliente activo en la Maestra para Pulso ABM → Voz del mercado
// (lib/radarAbm/server/marketVoice.ts). Cada llamada se clasifica una sola
// vez; lo que no alcance sigue en la corrida siguiente.
const BUDGET_MS = 240_000;

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret && req.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const deadline = Date.now() + BUDGET_MS;
  const { data: clients } = await supabaseAdmin().from("clients").select("id, name, slug").eq("is_active", true);
  const rows = await readMasterClients().catch(() => null);
  const list = (clients ?? []).filter((c: { id: string; name: string; slug: string | null }) => !rows || findMasterRow(rows, c)?.active);
  const results: Record<string, unknown> = {};
  for (const c of list) {
    if (Date.now() > deadline - 20_000) break;
    results[c.name] = await classifyPending(c.id, deadline).catch((e) => ({ error: (e as Error).message }));
  }
  return NextResponse.json({ results, skipped: list.length - Object.keys(results).length });
}
