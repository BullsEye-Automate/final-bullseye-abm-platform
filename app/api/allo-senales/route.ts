import { NextRequest, NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/acti/server";
import { lastAlloSignalRuns, runAlloSignals } from "@/lib/alloSignalsRun";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Seguimiento del análisis de señales de Allo (equipo BullsEye):
// GET = últimas corridas (qué analizó, errores); POST = correr ahora
// (?client_id= uno solo). Sin datos del prospecto.
export async function GET() {
  const auth = await requireInternalUser();
  if (auth.response) return auth.response;
  return NextResponse.json({ runs: await lastAlloSignalRuns() });
}

export async function POST(req: NextRequest) {
  const auth = await requireInternalUser();
  if (auth.response) return auth.response;
  try {
    const summary = await runAlloSignals({ deadline: Date.now() + 260_000, clientId: req.nextUrl.searchParams.get("client_id") ?? undefined, trigger: `manual:${auth.email}` });
    return NextResponse.json({ ok: true, summary });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
