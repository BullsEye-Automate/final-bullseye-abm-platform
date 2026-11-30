import { NextRequest, NextResponse } from "next/server";
import { runAlloSignals } from "@/lib/alloSignalsRun";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Analiza con Claude las llamadas conectadas de los últimos 3 días de cada
// cliente con número de Allo (señales comerciales). Idempotente por
// allo_call_id. Lógica en lib/alloSignalsRun.ts (corregida tras la auditoría
// del 30-nov-2026). ?client_id= uno solo.
export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret && (req.headers.get("authorization") ?? "") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const summary = await runAlloSignals({ deadline: Date.now() + 260_000, clientId: req.nextUrl.searchParams.get("client_id") ?? undefined, trigger: "cron" });
    return NextResponse.json({ ok: true, summary });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
